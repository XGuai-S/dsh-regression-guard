# 功能链路回归保护（dsh-regression-guard）

DeepSeek Harness（DSH）插件，用来防止 AI 修改已有项目时把之前做好的功能弄丢。

安装后提供两样东西：

1. **全局规则**（[rules.md](rules.md)）：在每个会话的系统提示词里加入“功能链路回归保护”规则。改前先读文件，不整文件重写；只回归受影响链路，改公共代码时加上调用方；用 `git log` 找出被改文件修过的 Bug 列为缺陷回归项；用 `git status` / `git diff` 对比改动（非 Git 项目先备份再对比）；先跑相关测试再跑全量，并汇报未验证项。不依赖模型判断是否加载，所有项目都生效，已打开的会话从下一条消息起生效。
2. **Skill `engineering-change-review`**：通用工程变更评审。加载时自动附上全局规则作为基础流程，再加上风险等级（P0～P3）、八维代码审查（逻辑漏洞、边界异常、性能瓶颈、内存泄漏、兼容性、资源、配置、异常处理，每个发现输出问题、风险等级和修复方案）、按需执行项和汇报格式。输入 `/engineering-change-review` 或说“启动【通用工程变更评审Skill】”即可显式调用。

规则只在 `rules.md` 维护一份，全局规则和 Skill 共用。

3. **改动自查**：以下情况插件会先拦下这次调用，要求模型自查，不弹窗打扰你：
   - 用 `write` 整文件覆盖一个已有的非空文件；
   - 用 `edit` 一次替换文件 80% 以上的内容（文件不少于 200 字符），相当于整文件重写；
   - 用 `edit` 一次净删除 50 行以上。

   模型自查无误后，用完全相同的参数再调用一次即可执行；参数有变化会再拦一次。新建文件、普通 `edit`、以及本会话自己新建的文件都不拦截。注意：通过终端命令（如 PowerShell 重定向）写文件不经过这个检查。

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
- 全局规则每次请求会多占几百字的 token。
- 规则只能引导模型，不能替代测试。项目里有 Git 提交和测试时，回归验证才真正可靠。
- 如果 `~/.dsh/skills` 里已有同名 Skill，本机文件优先，插件内置的那份不会显示。
- 安装或更新插件后请重启 DSH。热加载可能报 “HMR transactions cannot be nested”，此时包文件已更新，但要重启才会加载新代码。

## 发布新版本

1. 修改 `rules.md` 或 Skill，提升 `package.json` 版本号。
2. `node scripts/check.mjs` 自检通过后提交。
3. `node scripts/release.mjs` 把当前提交写入 `market.json`，再次运行自检，提交并推送。

## 许可证

MIT
