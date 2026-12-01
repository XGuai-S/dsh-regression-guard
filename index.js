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
