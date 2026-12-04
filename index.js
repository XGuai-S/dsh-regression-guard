import { createHash } from 'node:crypto'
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
  // file is held once so the model reviews it itself; the identical retry passes.
  // No user prompt. Files this session created pass through.
  ctx.inject(['tools', 'fs', 'workingDirectory'], (ctx) => {
    const created = createdFiles()
    const held = sessionKeys()
    ctx.on('tools/pre-execute', async (exec, next) => {
      const kind = await assessFileChange(ctx, exec, created)
      if (!kind) return next()
      const fingerprint = fingerprintOf(exec)
      if (held.has(exec.agent, fingerprint)) {
        const decision = await next()
        if (decision.kind === 'allow') held.delete(exec.agent, fingerprint)
        return decision
      }
      held.add(exec.agent, fingerprint)
      return {
        kind: 'deny',
        reason: `${REASONS[kind]}${RETRY_HINT}`,
        info: { name: 'RegressionGuard', code: 'REGRESSION_GUARD_SELF_CHECK', reason: kind },
      }
    })
  })
}

// One shared self-review prompt; the kind only tags which condition fired.
const SELF_CHECK = '功能链路回归保护：这次改动会整体覆盖已有文件，或一次删除大段内容。请先自查：是否已读过它的当前全文？新内容是否保留原有的全部函数、路由、导出、配置项、UI 入口和兜底分支？删掉的部分是否都有意移除、且没有调用方仍在使用？'
export const REASONS = { overwrite: SELF_CHECK, rewrite: SELF_CHECK, deletion: SELF_CHECK }

export const RETRY_HINT = '自查无误后，用完全相同的参数再调用一次即可执行；有问题就修正后再调用。'

// A stable identity for one exact tool call, so only an unchanged retry passes.
export function fingerprintOf(exec) {
  return createHash('sha256').update(`${exec.name}\0${JSON.stringify(exec.arguments ?? null)}`).digest('hex')
}

// Thresholds: an edit whose old_string covers at least this share of a file
// (of at least MIN_FILE_CHARS) counts as a rewrite; a net loss of at least
// DELETION_LINES lines counts as a large deletion.
export const LIMITS = { rewriteShare: 0.8, minFileChars: 200, deletionLines: 50, trackedPerSession: 1000 }

// Per-session bounded key sets: files created by `write` in each session (so
// rewriting them later is not mistaken for overwriting project code), and
// calls held for self-review.
export function sessionKeys() {
  const bySession = new Map()
  return {
    has: (agent, key) => bySession.get(agent.id)?.has(key) ?? false,
    delete: (agent, key) => bySession.get(agent.id)?.delete(key),
    add(agent, key) {
      let set = bySession.get(agent.id)
      if (!set) bySession.set(agent.id, set = new Set())
      if (set.size >= LIMITS.trackedPerSession) set.delete(set.values().next().value)
      set.add(key)
    },
  }
}

export const createdFiles = sessionKeys

const lineCount = (text) => (text.match(/\n/g)?.length ?? 0) + (text === '' ? 0 : 1)

export async function assessFileChange(ctx, exec, created) {
  if ((exec.name !== 'write' && exec.name !== 'edit') || !exec.agent) return undefined
  const args = exec.arguments ?? {}
  if (typeof args.file_path !== 'string' || args.file_path === '') return undefined
  let stage = 'resolve'
  try {
    const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
    const target = await ctx.fs.resolve(args.file_path, { cwd, signal: exec.signal })
    const key = target.targetKey ?? target.displayPath
    stage = 'stat'
    const info = await ctx.fs.stat(target, exec.signal)
    if (info?.type !== 'file') {
      if (!info && exec.name === 'write') created.add(exec.agent, key)
      return undefined
    }
    if (created.has(exec.agent, key)) return undefined
    if (exec.name === 'write') return (info.size ?? 1) > 0 ? 'overwrite' : undefined

    const oldString = typeof args.old_string === 'string' ? args.old_string : ''
    const newString = typeof args.new_string === 'string' ? args.new_string : ''
    if (oldString === '') return undefined
    stage = 'read'
    const text = await ctx.fs.readText(target, exec.signal)
    // A short old_string replaced globally is a rename, not a rewrite.
    // Require the search text itself to be long enough, so "x" -> "y" globally
    // is not mistaken for a whole-file rewrite.
    const occurrences = args.replace_all ? Math.max(1, text.split(oldString).length - 1) : 1
    if (oldString.length >= LIMITS.minFileChars && text.length >= LIMITS.minFileChars && oldString.length * occurrences >= text.length * LIMITS.rewriteShare) {
      return 'rewrite'
    }
    const removed = (lineCount(oldString) - lineCount(newString)) * occurrences
    return removed >= LIMITS.deletionLines ? 'deletion' : undefined
  } catch (error) {
    // Path resolution may fail for invalid paths; let the tool validate those.
    if (stage === 'resolve') return undefined
    // A real I/O failure must surface, not silently bypass the guard.
    throw new Error(`Regression guard: cannot inspect ${stage} for ${exec.name}`, { cause: error })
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
