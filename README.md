# 功能链路回归保护（dsh-regression-guard）

DeepSeek Harness（DSH）插件，用来防止 AI 修改已有项目时把之前做好的功能弄丢。

安装后提供三项功能：

1. **全局规则**：每个会话都带一段“功能链路回归保护”规则——改前先读、用 `edit` 定点改、只回归受影响链路、改后 diff 对比、跑相关测试并汇报未验证项。所有项目都生效，已打开的会话从下一条消息起生效。全文见 [rules.md](rules.md)。
2. **Skill `engineering-change-review`**：只列额外要求（风险等级 P0～P3、按影响范围分级的审查要点、三行汇报），基础流程见系统提示词里的全局规则，不重复加载。输入 `/engineering-change-review` 或说“启动【通用工程变更评审Skill】”调用。全文见 [SKILL.md](skills/engineering-change-review/SKILL.md)。
3. **改动自查**：整文件覆盖、大段替换或删除已有文件时，插件拦下调用，要求模型自查；用相同参数再调用一次即放行，不弹窗。新建文件、普通 `edit` 不拦。终端命令写文件不受此检查。

规则只在 `rules.md` 维护一份，放在系统提示词里；Skill 只写自己的额外部分，不重复。

## 安装

**从插件市场安装（可搜索）**

1. DSH 打开 **插件 → 发现**，添加市场源：
   `https://raw.githubusercontent.com/XGuai-S/dsh-regression-guard/main/market.json`
2. 搜索“回归”或 `regression`，点击安装。

**直接从仓库安装**

在 **插件 → 添加插件** 里填写：
`git+https://github.com/XGuai-S/dsh-regression-guard.git`

## 限制

- 使用 minimal 预设的会话不生效：该预设把自己的提示词设为完整提示词，会屏蔽其他段落。
- 全局规则每次请求会多占约 400 字的 token。
- 规则只能引导模型，不能替代测试。项目里有 Git 提交和测试时，回归验证才真正可靠。
- 如果 `~/.dsh/skills` 里已有同名 Skill，本机文件优先，插件内置的那份不会显示。
- 安装或更新插件后请重启 DSH。热加载可能报 “HMR transactions cannot be nested”，此时包文件已更新，但要重启才会加载新代码。

## 关闭插件

停用后三项功能一起关闭，不能单独关。系统提示词从下一条消息起更新，已打开的会话也一样；改动自查立即失效，Skill 从列表消失。已写进会话记录的旧内容无法撤回：在那个会话里说明“不再按本插件流程做”，或开新会话即可。若停用后规则仍在，重启 DSH。

## 贡献与发布

维护者流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

MIT
