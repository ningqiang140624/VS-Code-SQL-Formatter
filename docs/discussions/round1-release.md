# Round 1 · 发布与工程化调研（Release Engineering）

> 调研时间：2026-12-30。实测环境：Windows / Node v22.23.4 / npm 10.9.9。
> 实测工具版本：`@vscode/vsce@4.1.1`（要求 Node ≥ 22）、`ovsx@1.5.0`、`esbuild@0.28.2`、`sql-formatter@15.10.1`（解包 3.1 MB）、`vitest@5.1.2`、`@vscode/test-electron@4.0.0`。
> 实测探针（`/tmp/release-probe/ext`，未进入本仓库）：esbuild 生产构建把 `sql-formatter@15.10.1` 打进单文件 `dist/extension.js`（287.41 KB），`vsce package --no-dependencies` 产出 6 文件、77.11 KB 的 VSIX；`vsce ls --no-dependencies` 仅列 `LICENSE / package.json / README.md / dist/extension.js`。
> 参考：[Open VSX Publishing Extensions](https://github.com/EclipseFdn/open-vsx.org/wiki/Publishing-Extensions)、[Managing Namespaces](https://github.com/EclipseFdn/open-vsx.org/wiki/Managing-Namespaces)、[vsce README](https://github.com/microsoft/vscode-vsce)、[VS Code Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)、[Bundling](https://code.visualstudio.com/api/working-with-extensions/bundling-extension)、参考仓库 `sql-formatter-org/sql-formatter-vscode@master`。

## 1. Open VSX 发布完整流程与硬性要求

1. **Eclipse 账号**：`https://accounts.eclipse.org/user/register` 注册，**GitHub Username 必须填 `ningqiang140624`**（须与登录 open-vsx.org 的 GitHub 账号一致，否则签不了协议）。
2. **登录并签 Publisher Agreement**：open-vsx.org 右上角头像 → GitHub 授权登录 → `https://open-vsx.org/user-settings/profile` → *Log in with Eclipse* → *Show Publisher Agreement* → 读到底点 Agree。不签则无法发布。
3. **创建 Access Token**：`https://open-vsx.org/user-settings/tokens` → Generate New Token（建议本地、CI 各一枚，便于吊销）；token 只显示一次。
4. **创建命名空间**（`publisher` 必须等于命名空间，合法字符：字母/数字/`-` `+` `$` `~`）：
   ```bash
   npx ovsx create-namespace ningqiang140624 -p $OVSX_PAT   # 仅首次；已存在则失败，无法再用该名
   ```
   创建只给 **contributor** 权限；要消除 "not a verified publisher" 警告须 **claim ownership**：在 `https://github.com/EclipseFdn/open-vsx.org/issues` 用 namespace 模板开 issue。要求：该 GitHub ID 至少 1 年历史；命名空间与现有命名空间/被抢注目标足够不同；若同名 namespace 已是 VS Code Marketplace publisher 账号，须证明对该账号有写权限；已有 owner 的 namespace 不能认领。
5. **打包**（官方要求必须用 vsce 产出 VSIX，其他方式不可靠）：`npx @vscode/vsce package --no-dependencies`。
6. **发布**：
   ```bash
   npx ovsx publish ./sql-formatter-validator-0.1.0.vsix -p $OVSX_PAT
   # 或交由 ovsx 打包（内部调 vsce，会跑 vscode:prepublish；有 yarn.lock 时加 --yarn）
   npx ovsx publish -p $OVSX_PAT
   ```
   `ovsx` 读 `OVSX_PAT` / `OVSX_REGISTRY_URL` 环境变量；`publish` 支持 `-i/--packagePath`、`--skip-duplicate`（版本已存在时静默成功，CI 幂等必备）、`--no-dependencies`、`--pre-release`、`--baseContentUrl/--baseImagesUrl`、`--trusted-publishing`（OIDC，首版不依赖）。`ovsx verify-pat ningqiang140624` 可在发布前校验 token（无 token 时会交互式索要 PAT，CI 里必须传 `OVSX_PAT`）。
7. **发布后**：新扩展先显示 *Deactivated*，异步处理约 5–10 秒后激活；未认领命名空间前页面带 "not a verified publisher" 警告。
8. **发布时自动扫描**（wiki 明确列出，均可能导致拒收/隔离为 under review）：secret 探测（泄漏 API key/token/密码；误报可在同行加 `// secret-detector:ignore`）、blocklist 文件哈希比对、命名空间相似度（typosquatting）、**与 VS Code Marketplace 的 `publisher.extension` 匹配**——若 Marketplace 已存在 `ningqiang140624.sql-formatter-validator` 而同名 Open VSX 命名空间你不是 owner，会一直卡在 under review（实测 Marketplace 当前 404，风险低）。

### 1.1 package.json 字段清单（必填 / 推荐）

| 字段 | 级别 | 本项目取值 / 说明 |
|---|---|---|
| `publisher` | 必填 | `ningqiang140624`（= Open VSX namespace = GitHub 账号；vsce/ovsx 均校验） |
| `name` | 必填 | `sql-formatter-validator`（小写字母数字连字符；全局唯一，扩展删除后名字也不可复用；不改） |
| `displayName` | 必填 | `SQL Formatter & Validator`（也需唯一） |
| `description` | 必填 | 一句话，含 sql / format / validate 关键词，便于搜索 |
| `version` | 必填 | `0.1.0` 起步，严格 semver；不要用 `1.2.3-beta` 做预发布 tag，预发布用 `--pre-release` + 奇数 minor |
| `engines.vscode` | 必填 | `^1.85.0`（建议，见 §6） |
| `categories` | 推荐 | `["Formatters","Linters","Programming Languages"]`（用 Marketplace 受控词表；`Formatters`/`Linters` 已有先例） |
| `keywords` | 推荐 | ≤ 30 个（实测硬限制 30，超了报 "exceeded the number of allowed tags"）：sql, formatter, linter, validator, mysql, postgresql, tsql… |
| `icon` | 强烈推荐 | 相对路径 PNG，**≥128×128，禁止 SVG**（vsce 拒绝用户 SVG）；放 `media/icon.png` |
| `license` + `LICENSE` | 必填 | `"license": "MIT"` + 根目录 `LICENSE`（vsce 默认要求 license 文件，否则需 `--skip-license`，但 Open VSX 页面靠它展示） |
| `repository` | 必填 | `{type:"git", url:"https://github.com/ningqiang140624/VS-Code-SQL-Formatter.git"}`；**缺它时 README 的相对链接会让 vsce 直接报错**（探针实测） |
| `bugs` | 推荐 | `{url:"https://github.com/ningqiang140624/VS-Code-SQL-Formatter/issues"}` |
| `homepage` | 推荐 | 可省（= repo）；有文档站点再加 |
| `galleryBanner` | 推荐 | `{color:"#1f2937", theme:"dark"}`（十六进制） |
| `activationEvents` | 推荐 | `[]`（见 §6） |
| `contributes` | 必填（功能） | `commands`（format / validate / formatDocument）、`configuration`、`menus`（editor/context）、`languages` 无需重复注册 `sql`（内置），可加 `documentSelector` 类配置 |
| `capabilities` | 推荐 | `{untrustedWorkspaces:{supported:true}, virtualWorkspaces:true}`（纯文本处理，不依赖 workspace 信任，避免受限模式被禁用） |
| `main` | 必填 | `./dist/extension.js` |
| `scripts["vscode:prepublish"]` | 必填 | 生产构建（vsce/ovsx 打包前自动执行） |
| `dependencies` / `devDependencies` | — | 运行时依赖仅 `sql-formatter`（+校验器）；其余全进 devDependencies（vsce 自动忽略 devDependencies） |

### 1.2 Open VSX 与 VS Code Marketplace 的关键差异

- 身份模型：Marketplace 用预先注册的 publisher；Open VSX 用 namespace，`publisher` 与之一一对应，**不自动验证归属**，靠 claim ownership；namespace 本身没有自助改名，只能开 issue 让管理员改（有依赖扩展时改名会失败）——所以 `ningqiang140624` 现在就定死，不要先用别的名字试水。
- `vsce publish` 只打 Marketplace；Open VSX 必须 `ovsx publish`（同一个 VSIX 可两边发）。Open VSX 支持 `--pre-release` 字段，但生态里旧版 vsce 的 pre-release 语义以 Open VSX API 的 `preRelease` 为准，首版先只发稳定版。
- 没有 Marketplace 的认证/托管/私有扩展体系；发布入口有网页拖拽（`/user-settings/extensions` 或 Publish Extension）与 ovsx 两种，CI 走 ovsx。
- 额外扫描与隔离（§1.8），且无人工预审，靠自动化 + 事后举报。
- README：vsce 在打包时按 `repository` 把相对链接/图片重写为 `https://github.com/<owner>/<repo>/blob/main/...`（Windows 上探针实测：无 `repository` 且含相对链接会报错；可用 `--githubBranch`/`--baseContentUrl`/`--baseImagesUrl` 覆盖）。Open VSX 展示的是 VSIX 内已重写后的 README。约定：**README 内图片、文档链接一律写绝对 https URL**；图片不得为 SVG，除非来自可信 badge 提供方（shields/badgen 可）；禁止 `.env`/secrets 被打包（vsce 也会拦截并提示）。
- 许可：Open VSX 不强制开源，但 `license` 字段与 `LICENSE` 文件是页面元数据与合规基础；若从 Marketplace 二进制直接搬运的闭源扩展不适用于我们。
- 平台属性：Windows 打包会丢 POSIX 文件权限位（对纯 JS bundle 无影响，但 CI 用 `ubuntu-latest` 更稳）。

## 2. 推荐工程脚手架

**依赖划分**：`dependencies` 只放**运行时会 require** 的包：`sql-formatter`（MIT，实测 minify 后 287 KB）；校验器（如 `node-sql-parser@5.4.0`，npm 解包 **92 MB**，必须评估 bundle 体积/是否按需加载或换轻量方案）。其余全放 `devDependencies`：`typescript`、`esbuild`、`@types/vscode@~1.85.0`、`@types/node@^22`、`@vscode/vsce`、`ovsx`、`eslint`、`@typescript-eslint/*`、`vitest`、`@vscode/test-cli`(可选)。

**打包方式结论：bundle 单文件 + `vsce package --no-dependencies` 更稳**。理由：vsce 不会替你 `npm install`，默认只把 `node_modules` 里的生产依赖原样拷进 VSIX；依赖探测依赖 `npm ls`/lockfile 状态，hoisting、workspace、平台可选依赖都可能翻车，且包体大、文件多、加载慢。bundle 后 `node_modules` 整体进 `.vscodeignore`，VSIX 只有 `dist/extension.js` + manifest + README/LICENSE/CHANGELOG/icon，且天然为 web 版留路。代价：需保留第三方 license 声明（esbuild `legalComments: 'eof'` 或附 `THIRD-PARTY-NOTICES.md`），不能 bundle 原生模块（本项目无）。注意：`--no-dependencies` 仍会执行 `vscode:prepublish`（实测）。

**目录结构**：
```
├─ src/
│  ├─ extension.ts           # activate/deactivate：仅做 vscode 适配与注册
│  ├─ vscode/                # provider、commands、config 读取（import vscode）
│  └─ core/                  # 纯逻辑，禁止 import vscode：format.ts / config.ts / validate.ts / dialect.ts
├─ test/                     # vitest 单测（core 层）+ fixtures/*.sql
├─ media/icon.png            # 128×128 PNG
├─ dist/extension.js         # 构建产物，git 忽略
├─ esbuild.js  tsconfig.json  vitest.config.ts  eslint.config.mjs
├─ package.json  package-lock.json  .vscodeignore  .gitignore
├─ README.md  CHANGELOG.md  LICENSE  SECURITY.md
└─ .github/workflows/release.yml
```
**tsconfig 关键项**（配合 esbuild；esbuild 只剥类型不做类型检查，故 `tsc --noEmit` 单独把关）：
```json
{ "compilerOptions": { "target": "ES2022", "lib": ["ES2022"], "module": "NodeNext", "moduleResolution": "NodeNext",
    "strict": true, "noEmit": true, "isolatedModules": true, "skipLibCheck": true, "forceConsistentCasingInFileNames": true,
    "noUnusedLocals": true, "noFallthroughCasesInSwitch": true, "types": ["node"] }, "include": ["src", "test"] }
```
（`module: NodeNext` 要求源码用相对路径写 `./foo.js` 导入，与 esbuild 兼容；若嫌麻烦可改 `module: commonjs` + `moduleResolution: bundler`，但 esbuild 的 `format: cjs` 不变。）

**esbuild.js**（官方范式 + 选项差异）：
```js
const esbuild = require('esbuild');
const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');
(async () => {
  const ctx = await esbuild.context({
    entryPoints: ['src/extension.ts'], bundle: true, format: 'cjs', platform: 'node',
    outfile: 'dist/extension.js', external: ['vscode'],
    minify: production, sourcemap: !production, sourcesContent: false, legalComments: 'eof', logLevel: 'warning',
    // 将来 web 版：追加 entryPoints 改为浏览器入口、platform: 'browser'、external 去掉 vscode、outfile dist/web.js
  });
  if (watch) await ctx.watch(); else { await ctx.rebuild(); await ctx.dispose(); }
})().catch(e => { console.error(e); process.exit(1); });
```
- 生产：`--production`（minify、无 sourcemap）；开发：默认（带 inline 外部 sourcemap、不压缩）。sourcemap 只在开发产物出现，VSIX 中排除 `**/*.map`。
- `external: ['vscode']` 必须；不要 external 任何运行时库。

**npm scripts**：
```json
{
  "compile": "node esbuild.js",
  "watch": "node esbuild.js --watch",
  "check-types": "tsc --noEmit",
  "lint": "eslint src test",
  "test": "vitest run",
  "test:watch": "vitest",
  "package": "npm run check-types && node esbuild.js --production",
  "vscode:prepublish": "npm run package",
  "vsix": "vsce package --no-dependencies --out dist-vsix/sql-formatter-validator-$npm_package_version.vsix",
  "publish:ovsx": "ovsx publish --no-dependencies -p $OVSX_PAT",
  "publish:ovsx:vsix": "ovsx publish dist-vsix/sql-formatter-validator-*.vsix -p $OVSX_PAT --skip-duplicate"
}
```
Windows PowerShell 下 `$OVSX_PAT` 换 `$env:OVSX_PAT`；`vsix` 脚本的 `$npm_package_version` 在 cmd/PowerShell 不展开，跨平台建议改为 `node -e` 或固定 `--out build/` 输出不带版本号、由 CI 重命名。

## 3. 测试策略

- **必做：不启动 Electron 的纯逻辑单测**。`src/core` 零 `vscode` 依赖，直接 `vitest run`（或 `node --test` + `tsx`；推荐 vitest：原生 TS、快、watch 好用）。可测单元：① `format(sql, options)`（方言、关键字大小写、缩进、换行、幂等性：format(format(x))==format(x)、空输入、多语句、注释保留）；② `mapConfig(rawSettings, editorOptions)` 配置映射（默认值、非法枚举回退、`tabSize/insertSpaces` 与 override 优先级——用表驱动测试）；③ `validate(sql, dialect)`（合法/非法/多语句/方言差异，断言行列号）；④ `detectDialect({languageId, fileName, sqlText})` 方言推断；⑤ 纯函数 `resolveDocumentSelector` 等。核心原则：把 `vscode.workspace.getConfiguration` 结果先归一化成普通对象再喂给 core，provider 只是薄壳。
- **可选：`@vscode/test-electron` 集成测试**。成本：CI 下载约 100 MB VS Code + Electron；Linux 需 xvfb（`xvfb-run -a`）；启动 10–30 s；扩展宿主崩溃/版本漂移易 flaky；对 VSCodium/Theia 等 Open VSX 下游无覆盖。收益：仅验证 command 注册、provider 触发、配置读取、编辑区替换这类"胶水"。**建议：首版不做**，用 `F5 Extension Development Host` 手工冒烟 + 把适配层压到 ≤100 行并做 review；等出现真实的 activation/Command 注册回归（≥0.2）再把 1 个 smoke 用例（format 文档 → 断言文本）放进独立的 `integration` workflow（workflow_dispatch 或 nightly，PR 不跑）。Web 版若做，再用 `@vscode/test-web` 跑同一 smoke。

## 4. CI/CD

**`.github/workflows/release.yml`**：`push` tag `v*` + `workflow_dispatch`（`publish` 布尔输入，默认 false）；跑在 `ubuntu-latest`，Node 22。
```yaml
name: release
on:
  push:
    tags: ['v*']
  workflow_dispatch:
    inputs:
      publish: { type: boolean, default: false }
permissions:
  contents: read
concurrency: { group: release-${{ github.ref }}, cancel-in-progress: false }
jobs:
  release:
    runs-on: ubuntu-latest
    environment: openvsx            # 可在 repo Settings→Environments 配 required reviewer，发布需人工批准
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm run lint && npm run check-types && npm test
      - name: Check tag matches package.json version
        if: startsWith(github.ref, 'refs/tags/v')
        run: test "v$(node -p "require('./package.json').version")" = "${GITHUB_REF_NAME}"
      - run: npx vsce package --no-dependencies --out build/extension.vsix
      - uses: actions/upload-artifact@v4
        with: { name: vsix, path: build/extension.vsix }
      - name: Publish to Open VSX
        if: startsWith(github.ref, 'refs/tags/v') || inputs.publish
        env: { OVSX_PAT: '${{ secrets.OVSX_PAT }}' }
        run: npx ovsx publish build/extension.vsix -p "$OVSX_PAT" --skip-duplicate
```
要点：`vsce`/`ovsx` 在 devDependencies 中钉版本，`npx` 不联网取 latest（避免工具升级导致发布行为漂移）；secrets 只以 `OVSX_PAT` 形式注入 env，**绝不写进仓库、日志、package.json**；`permissions: contents: read` 最小权限；可选 job 末尾用 `gh release create "$GITHUB_REF_NAME" build/extension.vsix --generate-notes` 附 VSIX（需 `contents: write`）。`workflow_dispatch` 仅验证构建时保持 publish=false。

**本地发布**（顺序：先验证、后发布，版本号一旦发布不可覆盖，只能 unpublish 后重发新版本）：
```bash
npm version patch            # 改 package.json + 生成 commit 与 tag v0.1.1
git push --follow-tags       # 触发 CI（或手动跑 workflow_dispatch 并勾选 publish）
# 纯本地兜底：
npm ci && npm run lint && npm test && npm run package
npx vsce package --no-dependencies --out build/extension.vsix
npx vsce verify build/extension.vsix                     # vsce 4.x 离线校验 VSIX 结构
npx ovsx verify-pat ningqiang140624 -p "$OVSX_PAT"       # 首次前校验 token/namespace
npx ovsx publish build/extension.vsix -p "$OVSX_PAT" --skip-duplicate
```

**`.gitignore`**：`node_modules/`、`dist/`、`build/`、`out/`、`*.vsix`、`.vscode-test/`、`.vscode-test-web/`、`coverage/`、`.env`、`.env.*`、`!.env.example`、`*.log`、`.DS_Store`、`Thumbs.db`、`.tmp-*/`、`.workbuddy/`（本地代理产物）。token 只存在于 shell 环境变量 / GitHub Secrets / 密码管理器。`.vscode/` 下仅提交 `settings.json`、`tasks.json`、`launch.json`、`extensions.json`，不提交任何凭据。

## 5. 版本与变更管理

- **version**：`0.x` 阶段 minor 可破坏；首版 `0.1.0`，首个对外可用版 `1.0.0`。发布前 `npm version` 同步改 `package.json` 与 tag；CI 校验 tag==version。预发布用 `ovsx publish --pre-release`（版本号用奇数 minor 或 semver 预发布标签前先确认 Open VSX 展示逻辑，首版不做）。
- **CHANGELOG.md**：保留 Keep a Changelog 结构（Added/Changed/Fixed），vsce 会把 CHANGELOG 收进 VSIX 并在页面展示版本说明；每次发版必填，与 tag 对应。
- **README.md**：包含一句话定位、features、安装（Open VSX / VSIX / Marketplace）、命令表、设置表（`sqlFormatter.*`）、方言支持表、已知限制、License。badges：发布前只放 CI badge；发布后加 Open VSX 徽章 `![Open VSX](https://img.shields.io/open-vsx/v/ningqiang140624/sql-formatter-validator)` 与下载量 `.../open-vsx/dt/...`（shields 属可信 SVG 来源），可选并列 badgen 的 Marketplace 徽章（参考仓库做法）。badge 全部 https，不放相对路径。
- **LICENSE：选 MIT**。理由：依赖 `sql-formatter` 与参考扩展均为 MIT，生态默认预期，最短最宽松、用户/企业零顾虑；bundle 第三方 MIT 代码时保留其版权与许可声明即可（`legalComments: 'eof'` + 可选 `THIRD-PARTY-NOTICES.md`）。Apache-2.0 多出专利条款与 NOTICE 维护成本，对本项目无收益。
- **SECURITY.md**：建议有（一段话：通过 GitHub Security Advisories 私密上报、支持版本、响应时限），成本极低；Open VSX 有 secret 扫描与举报机制，有披露渠道更专业。**CONTRIBUTING.md**：单人项目可选，README 里一句 "Issues/PRs welcome" 足够，等有外部贡献再补。CODE_OF_CONDUCT 首版不需要。
- **打包体积控制**：`.vscodeignore` 排除 `.vscode/**`、`.github/**`、`src/**`、`test/**`、`docs/**`、`node_modules/**`、`.tmp-*/**`、`esbuild.js`、`vitest.config.*`、`tsconfig.json`、`eslint.config.*`、`package-lock.json`、`**/*.map`、`**/*.ts`、`*.vsix`、`build/**`、`.gitignore`、`.env*`；保留 `dist/extension.js`、`media/icon.png`、`README.md`、`CHANGELOG.md`、`LICENSE`。`vsce ls --no-dependencies` 应只剩这 5 项左右。用 `npx vsce package --no-dependencies` 的 "Packaged: N files" 与产物大小做每次发版自检（探针：单 `sql-formatter` 为 77 KB VSIX）。vsce 对单文件体积的 "is large" 只是提示，不是失败。

## 6. 发布风险清单

1. **命名冲突/抢注检查（2026-12-30 真实查询）**：
   - `GET https://open-vsx.org/api/ningqiang140624/sql-formatter-validator` → **404**；`.../ningqiang140624`（namespace）→ **404**；备选 `sql-formatter-and-validator`、`sql-validator-formatter` 亦 404。
   - Open VSX 搜索 `sql formatter`：total 1112。头部竞品：`GuTheSoftware.sqlinform`（dl 95,555）、`ReneSaarsoo.sql-formatter-vsc` v4.2.5（dl 12,305，参考仓库的官方扩展）、`zovo.zovo-sql-formatter`（dl 2,977）、`pbrooks.maxdop`（dl 4,125）、`ppreeper.rusq-sql`（dl 1,050）、`vatsalgandhi93.sql-dialect-formatter`、`nifty.nifty-sql`、`zecro.sql-format-desk`、`Aiven.aiven-sql-optimizer-extension`。搜索 `sql formatter validator` total 1448，无同名/近似同名；`Formatters` 分类下 509 个。`validator` 后缀已有 `antaalt.shader-validator` 等，不构成冲突。
   - Microsoft Marketplace：`ningqiang140624.sql-formatter-validator` 与 `/publishers/ningqiang140624` 均 **404**（无 Marketplace publisher，故 Open VSX 认领时无需证明 Marketplace 写权限；但反过来若以后要上 Marketplace 需先注册同名 publisher）。
   - GitHub `ningqiang140624/VS-Code-SQL-Formatter` 200（仓库存在）；`github.com/ningqiang140624` 个人页本次请求超时（000），**需人工确认账号注册已满 1 年**（claim ownership 硬条件）。
2. **publisher/GitHub 一致性**：`publisher`、Open VSX 命名空间、Eclipse 账号的 GitHub Username 三者都必须是 `ningqiang140624`；写错任一处会导致 namespace 创建失败或协议/认领对不上。不建议用组织或品牌名（如 `sql-tools`），除非能证明与 GitHub ID 对齐。
3. **engines.vscode 选型**：建议 `^1.85.0`（2023-11）。理由：覆盖 VSCodium、Eclipse Theia、Cursor/Windsurf、Gitpod/Che 等 Open VSX 下游；1.85 内置 Node 18 满足工具链；所需的 `vscode.languages.registerDocumentFormattingEditProvider`、`Diagnostic`、`WorkspaceEdit` 全是老 API。不建议 ≥1.90：Open VSX 用户大量停留在 LTS/下游版本，抬高门槛只减少安装量无功能收益。注意 `.d.ts` 用 `@types/vscode@1.85.x` 钉住，避免误用新 API。
4. **activationEvents 默认行为**：VS Code ≥1.74 会根据 `contributes.commands`、`contributes.languages` 等自动生成隐式激活事件，因此写 `"activationEvents": []` + 命令/语言贡献即可，不要写 `"*"`（vsce 需 `--allow-star-activation` 才放行，且拖慢启动）。若提供"保存时自动格式化"且监听 `onWillSaveTextDocument`/`onDidChangeConfiguration`，才显式加 `onStartupFinished`。`onLanguage:sql` 仅在未通过 `contributes.languages` 声明时手写；由于内置 `sql` 由 VS Code 提供，formatter provider 用 `documentSelector: [{language:'sql'}]` 注册即可，不必抢注语言。
5. **`capabilities` vs `contributes`**：`capabilities` 是工作区信任/虚拟工作区声明（`untrustedWorkspaces.supported: true`、`virtualWorkspaces: true`），纯文本格式化不执行 workspace 代码、不读文件，应声明为支持，避免 Restricted Mode 与虚拟文件系统（vscode.dev）下被禁用；`contributes` 是命令/配置/菜单/语言等 UI 贡献点，两者不可互替。校验器若读取 `.sql` 配置文件或外部方言包，再按实际情况收紧 `untrustedWorkspaces`。
6. **bundled 体积上限**：Open VSX 文档未公布硬性文件大小上限，但异步处理时长与页面体积随文件数/体积上涨；真正的膨胀源是校验库——`node-sql-parser@5.4.0` 解包 92 MB，直接 bundle 可能数 MB 起步，需实测。对策：先确认校验器选型与 minify 后体积（预算 VSIX < 1 MB、单 JS < 1.5 MB），超预算则拆成懒加载或换手写 Pratt/关键字级校验器。esbuild 体积报告可用 `--metafile` 搭配 `npx esbuild-visualizer`（devDependency）。
7. **README/badges 其他坑**：相对链接在缺 `repository` 时会阻断打包（已实测）；README 图片禁 SVG（shields 等可信源除外）；不要放 `.env`/带 token 的示例；`keywords` 别超 30。
8. **发布不可逆性**：同一版本号重复发布会失败（`--skip-duplicate` 可幂等）；发布后只能 `ovsx unpublish` 整版或删版本，用户侧缓存清理有延迟，所以 CI 先测试后发布、tag 与版本强校验。

## 7. 与其他角色的争议点（需产品/研发拍板）

1. **首版要不要 Webview 配置面板？** 发布工程师立场：**不要**。`contributes.configuration` 的 Settings UI 已足够（分组、`enumDescriptions`、`markdownDescription` 即可做到接近参考扩展的体验），webview 增加 CSP/XSS 面、打包体积、激活成本，且在 Theia 等 Open VSX 下游的 webview 实现差异较大、测试成本翻倍。若产品坚持要"可视化面板"，建议放到 0.3+ 并做成只读的 `WebviewPanel` 演示，配置真源仍在 settings。
2. **是否首版就支持 Web extension（vscode.dev / github.dev）？** 纯 `sql-formatter` + 纯 JS 校验器理论上可行（core 层零 Node API、esbuild 加 `platform:'browser'` + `browser` 入口），但会使构建/测试矩阵 ×2，`@vscode/test-web` 维护成本高，且 Open VSX 上 web 版扩展安装量目前有限。建议：**架构上保持 core 纯函数、不引入 Node 内置模块**（这点必须从第一天遵守），首版只发 `node` 单文件；把 web 入口列入 1.x roadmap，等 core 稳定后增量交付。
3. **是否首版就上 CI 自动发布？** CI 自动**构建+测试+打包**首版就上；自动**发布到 Open VSX** 建议保守：首版发布走本地/`workflow_dispatch`（`publish` 手选）验证 namespace、Publisher Agreement、扫描结果与页面展示；等 1–2 次成功发布、namespace owner 认领完成、workflow 的 `environment: openvsx` 审批保护配置好之后，再切到 push tag 自动发布。否则首版若因未认领/secret 误报被隔离，自动流水线会不断产出无法回滚的版本号。
