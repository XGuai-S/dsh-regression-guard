# 维护者发布流程

1. 修改 `rules.md` 或 Skill，提升 `package.json` 版本号。
2. `node scripts/check.mjs` 自检。
3. 提交后运行 `node scripts/release.mjs`，它会把当前提交写入 `market.json`。
4. 再运行一次自检，提交并推送。

市场索引 `market.json` 保留全部历史版本，不要裁剪——旧版本用于回滚，且 DSH 升级校验可能依赖完整版本链。

发布脚本：

- `scripts/check.mjs`：校验规则/Skill 结构、插件注册、拦截行为测试、包与市场索引格式。
- `scripts/release.mjs`：把当前版本和提交写入 `market.json`。
