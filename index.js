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
  // Hard check: overwriting an existing non-empty file with the `write` tool
  // needs the user's approval. New files and edit-based changes pass through.
  ctx.inject(['tools', 'fs', 'workingDirectory'], (ctx) => {
    ctx.on('tools/pre-execute', async (exec, next) => {
      if (!(await isExistingFileOverwrite(ctx, exec))) return next()
      return {
        kind: 'ask',
        reason: OVERWRITE_REASON.zh,
        displayReason: OVERWRITE_REASON,
      }
    })
  })
}

export const OVERWRITE_REASON = {
  en: 'Regression guard: this write replaces an existing file in full. Prefer edit for targeted changes; approve only if a full rewrite is intended and every existing feature is kept.',
  zh: '功能链路回归保护：这次 write 会整文件覆盖一个已有文件。优先用 edit 定点修改；确认是有意重写且已保留全部原有功能时再批准。',
}

export async function isExistingFileOverwrite(ctx, exec) {
  if (exec.name !== 'write' || !exec.agent) return false
  const path = exec.arguments?.file_path
  if (typeof path !== 'string' || path === '') return false
  try {
    const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
    const target = await ctx.fs.resolve(path, { cwd, signal: exec.signal })
    const info = await ctx.fs.stat(target, exec.signal)
    return info?.type === 'file' && (info.size ?? 1) > 0
  } catch {
    // Unresolvable paths are left to the write tool's own validation.
    return false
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
