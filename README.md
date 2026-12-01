# 功能链路回归保护（dsh-regression-guard）

DeepSeek Harness（DSH）插件，用来防止 AI 修改已有项目时把之前做好的功能弄丢。

安装后提供两样东西：

1. **全局规则**：在每个会话的系统提示词里加入“功能链路回归保护”规则。改前先读文件，不整文件重写，用 `git status` 记录基线，改后用 `git diff` 检查非预期删除，跑已有测试，并汇报未验证项。不依赖模型判断是否加载，所有项目都生效，已打开的会话从下一条消息起生效。
2. **Skill `engineering-change-review`**：通用工程变更评审。四步流程：改前建立功能链路基线、定点修改、改后回归验证、八维代码审查（逻辑漏洞、边界异常、性能瓶颈、内存泄漏、兼容性、资源、配置、异常处理），每个发现输出问题、风险等级和修复方案。输入 `/engineering-change-review` 或说“启动【通用工程变更评审Skill】”即可显式调用。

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

## 许可证

MIT
