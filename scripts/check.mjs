// Self-check before publishing: node scripts/check.mjs
import { readFileSync } from 'node:fs'
import { RULES, REASONS, RETRY_HINT, apply, readSkill, assessFileChange, createdFiles } from '../index.js'

const failures = []
const check = (ok, message) => { if (!ok) failures.push(message) }
const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))

// Rules text: concise, but every core action preserved.
check(RULES.startsWith('## 功能链路回归保护'), 'rules.md must start with the section heading')
check(RULES.length < 600, `rules.md should stay under 600 chars (got ${RULES.length})`)
for (const phrase of ['局部改动只回归自身链路', '调用方', 'FEATURES.md', '默认不做', 'git log', 'git status', 'git diff', '临时目录', '.regression-backup/', '对比完删除备份', '需解除 P0/P1 阻塞时做', '只做第 1 条', '未验证', '不得声称完成']) {
  check(RULES.includes(phrase), `rules.md is missing "${phrase}"`)
}

// Skill
const skill = readSkill()
check(skill.name === 'engineering-change-review', `unexpected skill name: ${skill.name}`)
check(Boolean(skill.description), 'skill description is empty')
check(Boolean(skill.whenToUse), 'skill whenToUse is empty')
check(skill.body.startsWith('# 通用工程变更评审'), 'skill body must start with its title')
check(!skill.body.includes(RULES), 'skill body must not duplicate the global rules already in the system prompt')
check(skill.body.includes('基础流程见系统提示词'), 'skill must point to the system-prompt rules instead of repeating them')
for (const section of ['## 风险等级', '## 八维审查', '## 按需执行', '## 汇报格式']) {
  check(skill.body.includes(section), `skill body is missing "${section}"`)
}
check(skill.body.includes('## 八维审查（按影响范围分级）'), 'skill must grade review by impact scope')
check(skill.body.includes('判断依据是改动影响范围，不是行数'), 'skill must explicitly reject line-count grading')
check(skill.body.includes('公共代码、核心链路或新功能'), 'skill must cover all eight dimensions for shared/core/new work')
check(skill.body.includes('默认不做，仅用户明确要求时'), 'skill must default optional sections to off')
check(skill.body.includes('只写三行'), 'skill report format must be shortened to three lines')

// Plugin registration against a fake context
const sections = []
const providers = []
const listeners = []
const big = Array.from({ length: 300 }, (_, i) => `line ${i}`).join('\n') + '\n'
const files = new Map([['C:\\proj\\a.js', 'const a = 1\n'], ['C:\\proj\\empty.txt', ''], ['C:\\proj\\big.js', big]])
const fakeCtx = {
  systemPrompt: { section: (s) => sections.push(s) },
  skills: { registerProvider: (p) => providers.push(p()) },
  on: (name, fn) => listeners.push({ name, fn }),
  workingDirectory: { ensure: async () => 'C:\\proj' },
  fs: {
    resolve: async (path, { cwd }) => {
      const full = /^[A-Z]:\\/.test(path) ? path : `${cwd}\\${path}`
      return { targetKey: full.toLowerCase(), displayPath: full }
    },
    stat: async (t) => files.has(t.displayPath) ? { type: 'file', size: files.get(t.displayPath).length } : undefined,
    readText: async (t) => files.get(t.displayPath),
  },
}
apply({ ...fakeCtx, inject: (deps, fn) => fn(fakeCtx) })
check(sections.length === 1 && sections[0].text === RULES && sections[0].name === 'local:regression-guard', 'system prompt section not registered correctly')
check(providers.length === 1, 'skill provider not registered')
if (providers.length === 1) {
  const [candidate] = await providers[0].list()
  const loaded = await providers[0].get(candidate)
  check(loaded.content === skill.body, 'provider.get() returned unexpected content')
}

// File-change guard
const pre = listeners.filter((l) => l.name === 'tools/pre-execute')
check(pre.length === 1, 'tools/pre-execute listener not registered')
if (pre.length === 1) {
  const s1 = { id: 's1' }
  const s2 = { id: 's2' }
  const lines = (from, to) => big.split('\n').slice(from, to).join('\n')
  const decide = async (agent, name, args) => {
    const d = await pre[0].fn({ name, arguments: args, agent }, async () => ({ kind: 'allow' }))
    if (d.kind === 'allow') return 'allow'
    const kind = d.info?.reason
    const wellFormed = d.kind === 'deny' && d.info?.code === 'REGRESSION_GUARD_SELF_CHECK' && d.reason === REASONS[kind] + RETRY_HINT
    return wellFormed ? kind : `malformed ${d.kind}`
  }
  const cases = [
    [s1, 'write', { file_path: 'a.js', content: 'x' }, 'overwrite', 'relative existing file'],
    [s1, 'write', { file_path: 'C:\\proj\\a.js', content: 'x' }, 'overwrite', 'absolute existing file'],
    [s1, 'write', { file_path: 'new.js', content: 'x' }, 'allow', 'new file'],
    [s1, 'write', { file_path: 'empty.txt', content: 'x' }, 'allow', 'empty existing file'],
    [s1, 'write', {}, 'allow', 'missing file_path'],
    [s1, 'edit', { file_path: 'a.js', old_string: '1', new_string: '2' }, 'allow', 'small edit'],
    [s1, 'edit', { file_path: 'big.js', old_string: big.trim(), new_string: big.trim() + ' changed' }, 'rewrite', 'edit replacing whole file'],
    [s1, 'edit', { file_path: 'big.js', old_string: lines(10, 70), new_string: '' }, 'deletion', 'edit deleting 60 lines'],
    [s1, 'edit', { file_path: 'big.js', old_string: lines(10, 20), new_string: '' }, 'allow', 'edit deleting 10 lines'],
    [s1, 'edit', { file_path: 'big.js', old_string: 'line', new_string: 'row', replace_all: true }, 'allow', 'short replace_all must not be treated as rewrite'],
    [s1, 'edit', { file_path: 'big.js', old_string: 'line 1\nline 2', new_string: 'x', replace_all: true }, 'allow', 'short repeated search must not be treated as rewrite'],
  ]
  for (const [agent, name, args, expected, label] of cases) {
    const got = await decide(agent, name, args)
    check(got === expected, `file guard (${label}): expected ${expected}, got ${got}`)
  }
  // Self-check flow: an identical retry passes once; a changed call is held again.
  const retryArgs = { file_path: 'big.js', old_string: lines(100, 170), new_string: '' }
  check(await decide(s1, 'edit', retryArgs) === 'deletion', 'self-check: first call must be held')
  check(await decide(s1, 'edit', retryArgs) === 'allow', 'self-check: identical retry must pass')
  check(await decide(s1, 'edit', retryArgs) === 'deletion', 'self-check: a later repeat must be held again')
  check(await decide(s1, 'edit', { ...retryArgs, new_string: 'x' }) === 'deletion', 'self-check: changed arguments must be held')
  check(await decide(s2, 'edit', retryArgs) === 'deletion', 'self-check: another session must not reuse the hold')
  // new.js now exists on disk: its creator may rewrite it, another session may not.
  files.set('C:\\proj\\new.js', 'created in session s1\n')
  check(await decide(s1, 'write', { file_path: 'new.js', content: 'y' }) === 'allow', 'file guard: creator session should rewrite its own file freely')
  check(await decide(s2, 'write', { file_path: 'new.js', content: 'y' }) === 'overwrite', 'file guard: other sessions must still be asked')
  const broken = await assessFileChange({ ...fakeCtx, fs: { resolve: async () => { throw new Error('x') } } }, { name: 'write', arguments: { file_path: 'a.js' }, agent: s1 }, createdFiles())
  check(broken === undefined, 'file guard must pass through when the path cannot be resolved')
  // A real I/O failure (stat/read) must surface, not silently bypass the guard.
  let ioError = false
  try {
    await assessFileChange({ ...fakeCtx, fs: { ...fakeCtx.fs, stat: async () => { throw new Error('EIO') } } }, { name: 'write', arguments: { file_path: 'a.js' }, agent: s1 }, createdFiles())
  } catch { ioError = true }
  check(ioError, 'file guard must surface a real I/O error')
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
