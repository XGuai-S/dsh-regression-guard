// Self-check before publishing: node scripts/check.mjs
import { readFileSync } from 'node:fs'
import { RULES, apply, readSkill } from '../index.js'

const failures = []
const check = (ok, message) => { if (!ok) failures.push(message) }
const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))

// Rules text
check(RULES.startsWith('## 功能链路回归保护'), 'rules.md must start with the section heading')
for (const phrase of ['局部改动只回归自身链路', '调用方', '缺陷回归', 'git status', 'git diff', '临时目录', '先运行与改动相关的测试', '未验证']) {
  check(RULES.includes(phrase), `rules.md is missing "${phrase}"`)
}

// Skill
const skill = readSkill()
check(skill.name === 'engineering-change-review', `unexpected skill name: ${skill.name}`)
check(Boolean(skill.description), 'skill description is empty')
check(Boolean(skill.whenToUse), 'skill whenToUse is empty')
check(skill.body.startsWith('# 通用工程变更评审'), 'skill body must start with its title')
check(skill.body.includes(RULES), 'skill body must include rules.md')
for (const section of ['## 风险等级', '## 八维审查', '## 按需执行', '## 汇报格式']) {
  check(skill.body.includes(section), `skill body is missing "${section}"`)
}

// Plugin registration against a fake context
const sections = []
const providers = []
apply({
  systemPrompt: { section: (s) => sections.push(s) },
  inject: (deps, fn) => fn({ skills: { registerProvider: (p) => providers.push(p()) } }),
})
check(sections.length === 1 && sections[0].text === RULES && sections[0].name === 'local:regression-guard', 'system prompt section not registered correctly')
check(providers.length === 1, 'skill provider not registered')
if (providers.length === 1) {
  const [candidate] = await providers[0].list()
  const loaded = await providers[0].get(candidate)
  check(loaded.content === skill.body, 'provider.get() returned unexpected content')
}

// Package and market index
const pkg = readJson('../package.json')
const market = readJson('../market.json')
check(pkg.files.includes('rules.md'), 'package.json files must include rules.md')
const entry = market.plugins?.find((p) => p.name === pkg.name)
check(market.format === 1 && entry, 'market.json must be format 1 and list this plugin')
if (entry) {
  const seen = new Set()
  for (const v of entry.versions) {
    check(/^[0-9a-f]{40}$/.test(v.source?.commit ?? ''), `version ${v.version}: commit must be a 40-char SHA`)
    check(Number.isInteger(v.publishTimestamp), `version ${v.version}: publishTimestamp must be an integer`)
    check(!seen.has(v.version), `duplicate version ${v.version}`)
    seen.add(v.version)
  }
}

if (failures.length) {
  console.error(`check failed:\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log(`check passed (package ${pkg.version}, market latest ${entry.versions[0].version})`)
