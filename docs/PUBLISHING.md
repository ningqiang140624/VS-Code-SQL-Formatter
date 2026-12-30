# 发布到 Open VSX 指南

> 目标扩展 ID：`ningqiang140624.sql-formatter-validator`（publisher 必须与 Open VSX 命名空间、Eclipse 账号中的 GitHub 用户名一致）。
> 参考：<https://github.com/eclipse-openvsx/openvsx/wiki/Publishing-Extensions>

## 1. 一次性准备

1. **注册 Eclipse 账号**：<https://accounts.eclipse.org/user/register>，`GitHub Username` 填 `ningqiang140624`。
2. **登录并签署 Publisher Agreement**：登录 <https://open-vsx.org> → 头像 → Settings → *Log in with Eclipse* →
   *Show Publisher Agreement* → 同意全部条款。
3. **创建 Access Token**：<https://open-vsx.org/user-settings/tokens> → Generate New Token。建议本地与 CI 各生成一枚，便于吊销。
   Token 只显示一次，只保存在环境变量 / GitHub Secrets 中，**不要写入仓库或 `.env` 并提交**。
4. **创建命名空间**（仅首次）：

   ```bash
   npx ovsx create-namespace ningqiang140624 -p "$OVSX_PAT"
   ```

   创建者初始只有 **contributor** 权限，命名空间处于「无 owner」状态，扩展会显示 ⚠️ *not a verified
   publisher* 警告。需要另外 **claim ownership** 后才会变成已验证发布者：

   1. 用 GitHub 账号 `ningqiang140624` 登录 <https://open-vsx.org>（Eclipse 账号需关联该 GitHub 账号）。
   2. 打开 <https://github.com/EclipseFdn/open-vsx.org/issues/new/choose>，选择 **Claim namespace ownership**。
   3. 填写 `Namespace` = `ningqiang140624`；勾选 *The namespace is not currently owned*；
      勾选 *The GitHub ID making this request has at least 12 months of public history*；
        - 表单里只勾选 **Option 3** 标题下的实际复选框 *Not a VS Code Marketplace Publisher*；
       - 下面的 `- [ ] The namespace matches the GitHub ID making this request` 是说明区的 Markdown
         任务列表，在填表页**不可点击**，提交后在 issue 正文里编辑勾选即可，或在 *Claim evidence* 里直接写明
         “Namespace matches my GitHub ID `ningqiang140624`”。
   4. 在 **Claim evidence** 附上仓库地址 `https://github.com/ningqiang140624/VS-Code-SQL-Formatter` 并提交 issue。
   5. 维护者批准并把你的账号设为 namespace owner 后，命名空间变为 *verified*；已发布的版本由该命名空间的
      contributor 发布，无需重新上传就会显示盾牌标记（若页面仍有缓存，刷新或重新发布一次即可）。

## 2. 本地构建与校验

```bash
npm ci
npm run check-types
npm test
npm run package                         # 生产构建 dist/extension.js
npx vsce package --no-dependencies --out build/sql-formatter-validator.vsix
npx vsce ls --no-dependencies           # 仅应列出 dist/extension.js、package.json、README*、CHANGELOG、LICENSE、SECURITY、THIRD-PARTY-NOTICES、icon
```

> 打包使用 `--no-dependencies`：运行时代码已经被 esbuild 打进 `dist/extension.js`，`node_modules` 不进入 VSIX。
> `vscode:prepublish` 会自动执行 `npm run package`。

## 3. 发布

```bash
export OVSX_PAT=...                     # PowerShell: $env:OVSX_PAT = "..."
npx ovsx verify-pat ningqiang140624 -p "$OVSX_PAT"
npx ovsx publish build/sql-formatter-validator.vsix -p "$OVSX_PAT" --skip-duplicate
```

- 同一版本号不可重复发布；`--skip-duplicate` 让 CI 在版本已存在时幂等成功。
- 发布后扩展先显示为 *Deactivated*，数秒后激活；刷新 <https://open-vsx.org/extension/ningqiang140624/sql-formatter-validator> 检查描述、README、图标、分类是否正常。
- 如需撤回：`npx ovsx unpublish ningqiang140624.sql-formatter-validator -p "$OVSX_PAT"`（谨慎操作，用户侧缓存有延迟）。

## 4. GitHub Actions 构建与发布

仓库内置两个工作流：

- `.github/workflows/ci.yml`：push 到 `main` / PR 时执行类型检查、单元测试、生产构建和 VSIX 打包，并上传
  `vsix` artifact（不创建 Release）。
- `.github/workflows/release.yml`：
  - 推送 `v*` 标签时校验 tag 与 `package.json` 的 `version` 一致，运行测试、打包 VSIX，并创建或更新该标签的
    GitHub Release：标题为标签名，正文取自 `CHANGELOG.md` 对应版本段落，附件为
    `build/sql-formatter-validator.vsix`；同时上传 `vsix` artifact。
  - `workflow_dispatch` 手动触发时默认只验证打包；勾选 `publish` 后额外发布到 Open VSX（用于手动补发，需配置
    `OVSX_PAT`）。

启用步骤：

1. 发布 GitHub Release 无需额外配置：工作流已声明 `contents: write`，直接推送 `v*` 标签即可（若仓库策略限制写权限，在
   `Settings → Actions → General → Workflow permissions` 允许）。
2. 如需手动发布到 Open VSX：在仓库 `Settings → Secrets and variables → Actions` 新建 `OVSX_PAT`，再通过
   **Actions → release → Run workflow** 勾选 `publish`。

## 5. 版本发布流程

```bash
# 1. 更新 CHANGELOG.md 与 package.json 的 version（遵循 semver）
# 2. 提交并打标签
git add -A && git commit -m "release: v0.1.0"
git tag v0.1.0
git push origin main
git push origin v0.1.0
```

`release.yml` 会校验 `v<tag>` 与 `package.json` 的 `version` 一致，随后创建/更新该标签对应的 GitHub Release 并上传
VSIX。标签推送后到仓库的 **Releases** 页面确认附件已生成。

## 6. 发布前检查清单

- [ ] `npm run check-types`、`npm test` 全部通过
- [ ] `package.json` 的 `publisher` = `ningqiang140624`，`name` = `sql-formatter-validator`，`version` 为合法 semver
- [ ] `LICENSE`（MIT）与 `CHANGELOG.md` 已更新；`THIRD-PARTY-NOTICES.md` 与依赖版本一致
- [ ] `media/icon.png` 存在且为 128×128 PNG
- [ ] `README.md`（中文，Open VSX 默认展示）/ `README.en.md` 中的链接均为绝对 https 地址（Open VSX 不重写相对链接）
- [ ] `package.nls.json`（中文默认）与 `package.nls.en.json` 均被打进 VSIX，且键集合一致、所有 `%key%` 都有对应翻译
- [ ] `npx vsce ls --no-dependencies` 输出含 `package.nls.json`、`package.nls.en.json`、`README.en.md`，且不含 `src/`、`test/`、`docs/`、`node_modules/`、`.tmp-*`、`*.map`、`vitest.config.*`
- [ ] `grep -r "ovsx_\|OVSX_PAT=" -n . --exclude-dir=node_modules` 无真实 token
- [ ] 在干净的 VS Code / VSCodium 配置中安装 VSIX，手工验证：格式化文档、格式化选区、格式化当前语句、保存格式化、错误波浪线、状态栏菜单、切换方言、应用预设、代码提示（`FROM` 后表名、`别名.` 后列名、`CREATE TABLE (` 内类型）

## 7. 常见问题

| 现象 | 处理 |
| --- | --- |
| `Namespace not found` | 先执行 `npx ovsx create-namespace ningqiang140624 -p "$OVSX_PAT"` |
| 页面显示 *not a verified publisher of the namespace* | 这是 `ovsx create-namespace` 后的正常状态：命名空间还没有 owner。按 §1 第 4 步提交 *Claim namespace ownership* issue；获批后自动变为 verified，**不影响安装与更新**，期间无需重传 |
| 发布卡在 *under review* | 可能触发了同名扩展 / 命名空间相似性扫描；确认 VS Code Marketplace 无同名 `ningqiang140624.sql-formatter-validator`，必要时在 open-vsx 仓库提 issue |
| `vsce` 报 README 相对链接错误 | 检查 `package.json` 的 `repository` 字段，并把 README 图片/链接改为绝对 URL |
| 用户反馈安装后扩展未激活 | 确认 `activationEvents` 覆盖对应语言，或命令面板执行任一 `SQL:` 命令触发激活 |
