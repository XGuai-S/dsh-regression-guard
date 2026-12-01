import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const inject = ['systemPrompt']

const TEXT = `## 功能链路回归保护（全局规则）
修改已有项目的代码、配置或结构时，必须遵守以下规则；纯问答和只读分析不适用。
1. 改前先读：修改任何文件前先读取它的当前内容，不凭记忆重写。
2. 局部修改：已有文件优先用 edit 做定点替换。除新建文件或用户明确要求外，不用 write 整文件覆盖已有文件；确需重写时，先读全文并逐项保留原有功能。
3. 建立基线：动手前列出受影响的功能链路（入口 → 分支 → 依赖 → 逻辑 → 输出）。项目中有 FEATURES.md 或 AGENTS.md 功能清单时，以清单为准。改动公共函数、公共组件、配置项、接口或数据结构时，先搜索出所有调用方和引用处，把它们所在的链路一并列入回归范围。
4. 改前改后对比：在 Git 仓库中，改前运行 git status 记录基线，改后用 git diff 审查。出现非预期删除（函数、路由、导出、配置项、UI 入口、分支或兜底逻辑）时，必须恢复或说明理由。
5. 回归验证：改完运行项目已有的测试、构建或类型检查，并逐条确认受影响链路仍然可用。无法验证的链路标记为“未验证”，不得声称已完成。
6. 汇报：说明改了什么、保留了哪些原有功能、验证结果和未验证项。`

export function apply(ctx) {
  ctx.systemPrompt.section({
    name: 'local:regression-guard',
    order: 10150,
    interpolate: false,
    text: TEXT,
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

function readSkill() {
  const raw = readFileSync(SKILL_URL, 'utf8')
  const body = raw.replace(/^---[\s\S]*?^---\s*$/m, '').trimStart()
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
