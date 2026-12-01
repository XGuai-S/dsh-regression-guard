import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const inject = ['systemPrompt']

// rules.md is the single source of the base workflow: it is the global
// system-prompt section and is also prepended to the bundled skill body.
export const RULES = readFileSync(new URL('./rules.md', import.meta.url), 'utf8').trim()

export function apply(ctx) {
  ctx.systemPrompt.section({
    name: 'local:regression-guard',
    order: 10150,
    interpolate: false,
    text: RULES,
  })
  ctx.inject(['skills'], (ctx) => {
    ctx.skills.registerProvider(() => skillProvider)
  })
  // Hard check on file tools: a full rewrite or a large deletion of an existing
  // file needs the user's approval. Files this session created pass through.
  ctx.inject(['tools', 'fs', 'workingDirectory'], (ctx) => {
    const created = createdFiles()
    ctx.on('tools/pre-execute', async (exec, next) => {
      const reason = await assessFileChange(ctx, exec, created)
      if (!reason) return next()
      return { kind: 'ask', reason: reason.zh, displayReason: reason }
    })
  })
}

export const REASONS = {
  overwrite: {
    en: 'Regression guard: this write replaces an existing file in full. Prefer edit for targeted changes; approve only if a full rewrite is intended and every existing feature is kept.',
    zh: '功能链路回归保护：这次 write 会整文件覆盖一个已有文件。优先用 edit 定点修改；确认是有意重写且已保留全部原有功能时再批准。',
  },
  rewrite: {
    en: 'Regression guard: this edit replaces most of an existing file at once. Approve only if a full rewrite is intended and every existing feature is kept.',
    zh: '功能链路回归保护：这次 edit 一次替换了已有文件的大部分内容，相当于整文件重写。确认是有意重写且已保留全部原有功能时再批准。',
  },
  deletion: {
    en: 'Regression guard: this edit deletes a large block of an existing file. Approve only if every removed function, branch, and config is intentionally dropped.',
    zh: '功能链路回归保护：这次 edit 会删除已有文件中的一大段内容。确认删掉的函数、分支和配置都是有意移除时再批准。',
  },
}

// Thresholds: an edit whose old_string covers at least this share of a file
// (of at least MIN_FILE_CHARS) counts as a rewrite; a net loss of at least
// DELETION_LINES lines counts as a large deletion.
export const LIMITS = { rewriteShare: 0.8, minFileChars: 200, deletionLines: 50, trackedPerSession: 1000 }

// Files created by `write` in each session, so rewriting them later is not
// mistaken for overwriting existing project code. Bounded per session.
export function createdFiles() {
  const bySession = new Map()
  return {
    has: (agent, key) => bySession.get(agent.id)?.has(key) ?? false,
    add(agent, key) {
      let set = bySession.get(agent.id)
      if (!set) bySession.set(agent.id, set = new Set())
      if (set.size >= LIMITS.trackedPerSession) set.delete(set.values().next().value)
      set.add(key)
    },
  }
}

const lineCount = (text) => (text.match(/\n/g)?.length ?? 0) + (text === '' ? 0 : 1)

export async function assessFileChange(ctx, exec, created) {
  if ((exec.name !== 'write' && exec.name !== 'edit') || !exec.agent) return undefined
  const args = exec.arguments ?? {}
  if (typeof args.file_path !== 'string' || args.file_path === '') return undefined
  try {
    const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
    const target = await ctx.fs.resolve(args.file_path, { cwd, signal: exec.signal })
    const key = target.targetKey ?? target.displayPath
    const info = await ctx.fs.stat(target, exec.signal)
    if (info?.type !== 'file') {
      if (!info && exec.name === 'write') created.add(exec.agent, key)
      return undefined
    }
    if (created.has(exec.agent, key)) return undefined
    if (exec.name === 'write') return (info.size ?? 1) > 0 ? REASONS.overwrite : undefined

    const oldString = typeof args.old_string === 'string' ? args.old_string : ''
    const newString = typeof args.new_string === 'string' ? args.new_string : ''
    if (oldString === '') return undefined
    const text = await ctx.fs.readText(target, exec.signal)
    const occurrences = args.replace_all ? Math.max(1, text.split(oldString).length - 1) : 1
    if (text.length >= LIMITS.minFileChars && oldString.length * occurrences >= text.length * LIMITS.rewriteShare) {
      return REASONS.rewrite
    }
    const removed = (lineCount(oldString) - lineCount(newString)) * occurrences
    return removed >= LIMITS.deletionLines ? REASONS.deletion : undefined
  } catch {
    // Unresolvable or unreadable paths are left to the tool's own validation.
    return undefined
  }
}

const SKILL_URL = new URL('./skills/engineering-change-review/SKILL.md', import.meta.url)
const SKILL_DIR = fileURLToPath(new URL('./skills/engineering-change-review/', import.meta.url))
const INVOCATION = { modelInvocable: true, userInvocable: true }

function frontmatterField(text, key) {
  const match = new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(text.split(/^---\s*$/m)[1] ?? '')
  return match?.[1].trim()
}

export function readSkill() {
  const raw = readFileSync(SKILL_URL, 'utf8')
  const extra = raw.replace(/^---[\s\S]*?^---\s*$/m, '').trim()
  const [title, ...rest] = extra.split('\n')
  // Keep the skill title first, then the shared base rules, then skill-only sections.
  const body = `${title}\n\n${RULES}\n\n${rest.join('\n').trim()}\n`
  return {
    name: frontmatterField(raw, 'name'),
    description: frontmatterField(raw, 'description'),
    whenToUse: frontmatterField(raw, 'whenToUse'),
    body,
  }
}

const skillProvider = {
  name: 'regression-guard',
  async list() {
    const skill = readSkill()
    return [{
      name: skill.name,
      description: skill.description,
      ...skill.whenToUse ? { whenToUse: skill.whenToUse } : {},
      invocation: INVOCATION,
      provider: 'regression-guard',
      source: 'bundled',
      resourceBase: { kind: 'directory', path: SKILL_DIR },
      rank: 600,
      locator: SKILL_URL,
    }]
  },
  async get(candidate) {
    const skill = readSkill()
    return {
      name: candidate.name,
      description: candidate.description,
      ...candidate.whenToUse ? { whenToUse: candidate.whenToUse } : {},
      invocation: INVOCATION,
      provider: 'regression-guard',
      source: 'bundled',
      resourceBase: candidate.resourceBase,
      content: skill.body,
    }
  },
}
