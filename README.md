<p align="center">
  <img src="public/icons/128.png" alt="Tab Station" width="96">
</p>

# Tab Station — 标签工作站

Tab Station 是一个 Chrome Manifest V3 扩展，把所有窗口中的真实标签页集中到一个管理页里操作。它不是只读的标签列表，而是一个「写穿式」操控台：拖拽、移动、关闭、去重都会直接作用于浏览器中的真实标签页。

扩展附带「稍后阅读」与「已保存窗口」两类本地持久化数据。这两类数据与设置保存在 `chrome.storage.local`，实时标签页由 Chrome 管理。站点图标的加载方式见[权限与隐私](#权限与隐私)。

## 功能特性

- **集中管理真实标签页**：在一个页面查看并操作所有窗口的标签页；支持拖拽排序、跨窗口移动、关闭窗口和拆分到新窗口。点击扩展图标或使用快捷键打开管理页，不接管浏览器新标签页。
- **三种模式**：全部模式跨窗口按域名聚合，窗口模式按窗口分区展示，已保存窗口展示可复用的窗口卡片。管理页默认进入哪一个标签页视图（全部 / 窗口）可在设置页配置。
- **管理页搜索**：按 `/` 聚焦搜索框，按标题或 URL 筛选真实标签页，已保存窗口可按名称或窗口内条目匹配。切换模式保留搜索词，搜索不影响全局计数和去重范围。
- **地址栏搜索**：输入 `ts` 后按 Tab，再输入关键词。扩展依次匹配打开的标签页、稍后阅读和已保存窗口。前两类按标题或 URL 匹配，已保存窗口只匹配名称。每类最多提供 3 条建议，合计最多 6 条。
- **一键去重**：忽略 URL 中的 `#` 及其后内容，跨窗口识别重复标签页。组内有固定标签时保留所有固定标签，否则保留最近访问的一页。按钮标明将关闭的页数，悬停或用 Tab 聚焦可预览，点击直接执行。搜索期间仍全局去重。点击行内重复数徽标只清理该组，包括搜索未显示的成员。
- **稍后阅读**：保存时关闭源标签页；打开时自动从清单移除，也支持直接删除或在新窗口打开。
- **已保存窗口**：将窗口保存为模板式快照，可反复恢复；已保存窗口支持重命名，条目支持排序、单条打开和删除。
- **本地优先与多语言界面**：数据仅保存在本机，界面支持简体中文、英语、俄语、韩语、日语和法语；可手动选择或自动跟随浏览器语言，未匹配时默认英语。点击管理页右上角的齿轮打开设置，点击「返回标签管理」回到管理页。顶栏按钮可切换浅色和深色并同步保存，在设置页选择「自动」可恢复跟随系统。

## 安装体验

推荐从 [Chrome 网上应用店安装 Tab Station](https://chromewebstore.google.com/detail/tab-station/lokmoobdaddobicjomigbfpnflkfedjh)。如需手动加载指定版本或调试本地改动，可选择以下方式。

### 方式一：下载打包产物（无需 Node 环境）

1. 在仓库的 [Releases](https://github.com/0xkangl/tabstation/releases) 页面下载最新的 `tab-station-<version>.zip`。
2. 解压到一个固定目录——Chrome 会持续引用该目录，删掉扩展就失效。
3. 打开 Chrome 的 `chrome://extensions/`，开启右上角的「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择解压出的目录（目录里应能直接看到 `manifest.json`）。

### 方式二：从源码构建

1. 安装 [Node.js](https://nodejs.org/) 26 LTS（与 CI 一致），并按 `package.json` 的 `packageManager` 字段使用 pnpm（当前为 `pnpm@12.29.0`）。
2. 在仓库根目录安装依赖并构建：

   ```bash
   pnpm install
   pnpm build
   ```

3. 打开 Chrome 的 `chrome://extensions/`。
4. 开启右上角的「开发者模式」。
5. 点击「加载已解压的扩展程序」，选择仓库下的 `dist/` 目录。

### 打开与设置

装好后，点击工具栏中的 Tab Station 图标，或使用默认快捷键 `Ctrl+Shift+E`（macOS 为 `Command+Shift+E`）打开管理页。默认全局共用一个管理页，首次打开进入全部模式。通过管理页右上角的齿轮或扩展「选项」进入设置页，可改为每个窗口一个管理页、调整默认视图，或开启保存窗口后自动关闭原窗口（默认关闭此选项）。手动关闭或保存后自动关闭前，扩展会再次核对标签页。如果期间有标签页增删、移动、导航或固定状态变化，会保留窗口并提示，已经保存的快照仍可使用。

在设置页的「每个区块默认展示条数」中可选择 6 条、8 条（默认）、12 条或全部显示。旧设置中的 16 条按 8 条生效。

## 开发指南

开始修改前先阅读 [AGENTS.md](AGENTS.md) 的项目规则与文档索引，以及 [CONTEXT.md](CONTEXT.md) 的领域词汇表。

项目使用 React 19、TypeScript、Vite 和 Vitest。扩展没有传统 dev server 或 HMR；`pnpm dev` 运行的是产物型 watch 构建，输出到 `dist/`。

类型检查使用 TypeScript 7（`typescript7` 别名提供 `tsc`），ESLint 通过 `typescript` 别名使用 TS 6 API，遵循 [TypeScript 官方并行安装方案](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0)。

```bash
make install     # pnpm install
make dev         # vite build --watch
make build       # tsc --noEmit && vite build
make package     # 构建并把 dist/ 打成 tab-station-<version>.zip
make test        # vitest run
make lint        # eslint .
make typecheck   # tsc --noEmit
make fmt         # prettier --write .
make check       # fmt-check + lint + typecheck + test
```

日常开发流程：

1. 执行 `make dev` 启动 watch 构建。
2. 在 `chrome://extensions/` 中加载或刷新 `dist/` 扩展。
3. 修改管理页或设置页后，刷新对应 Chrome 标签页即可。
4. 修改 `background.ts`、`manifest.json` 或 `_locales/` 后，需要点击扩展卡片上的刷新按钮。

更完整的 MV3 调试说明见[本地调试手册](docs/local-debugging.md)。

`node scripts/performance.mjs` 可测量当前域名分组与批量稍后阅读算法；`--compare` 与运行时 `HEAD` 对比，适合测量尚未提交的算法改动。结果仅代表本机算法微基准，不能替代真实 Chrome 扩展验收。

## 持续集成与发布

仓库通过 GitHub Actions 提供两条自动化流水线，定义在 `.github/workflows/`。

| 流水线 | 触发条件 | 做什么 |
| --- | --- | --- |
| `ci.yml` | push 到 `main`、针对 `main` 的 PR | `make check` + `make build` |
| `release.yml` | 推送 `v*` 形式的 tag | 校验版本 → `make check` → `make package` → 创建 GitHub Release 并上传 zip |

本地复现 CI 时使用 Node.js 26，先执行 `pnpm install --frozen-lockfile`，再运行 `make check` 和 `make build`。

### 版本号的唯一来源

版本号只写在 `package.json` 的 `version` 字段里。

- `public/manifest.json` **不含** `version` 字段，构建时由 Vite 插件从 `package.json` 注入到 `dist/manifest.json`。所以 `public/` 目录本身不是一个可加载的扩展目录，加载和分发一律用 `dist/`。
- git tag 不是版本来源，而是一次断言：Release 流水线会校验 tag（去掉 `v` 前缀）与 `package.json` 的 `version` 严格相等，不一致就立即失败，不会产出 Release。

### 发布一个版本

```bash
# 1. 修改 package.json 的 version，例如 0.1.0 -> 0.2.0
# 2. 本地自检并确认产物可用
make check
make package

# 3. 提交并推送版本变更
git add package.json && git commit -m "chore: release v0.2.0" && git push

# 4. 打同名 tag 并推送，触发 Release 流水线
git tag v0.2.0 && git push origin v0.2.0
```

tag 名中带连字符（如 `v0.2.0-beta.1`）会被自动标记为预发布。Release 说明由 GitHub 依据提交记录自动生成。

流水线失败时的常见原因：tag 与 `package.json` 版本不一致；或仓库 Settings → Actions → Workflow permissions 未允许写入，导致创建 Release 返回 403。

### 更新 Chrome 网上应用店版本

`release.yml` 只发布 GitHub Release。更新商店版本需另行上传对应的 zip 并提交审核。提交前请按实际安装包核对[商店填写资料](docs/chrome-web-store-listing.md)与[宣传素材](chrome-web-store/README.md)，两者目前均以 0.3.0 为基准。

## 项目结构

```text
tabstation/
├── AGENTS.md             # 项目规则与文档索引的权威正文
├── CONTEXT.md            # 领域词汇表
├── ROADMAP.md            # 后续方向与待验证边界
├── scripts/              # 算法性能测量脚本
├── public/               # manifest.json、多语言文案与图标
├── src/
│   ├── background.ts     # MV3 service worker，管理页单例与地址栏搜索入口
│   ├── manager/          # 管理页 React 入口
│   ├── settings/         # 设置页 React 入口
│   ├── components/       # 管理页 UI 组件
│   ├── hooks/            # chrome.* 与 React state 的桥接
│   ├── lib/              # 领域逻辑、数据模型与纯函数
│   ├── i18n/             # 页面层多语言支持
│   ├── styles/           # 设计 token 与样式
│   └── test/             # chrome mock 与测试工具
└── docs/                 # 约定文档、设计规格与实施计划
```

分层约定：

- `src/lib/` 存放不依赖 React 的领域逻辑和数据模型。
- `src/hooks/` 将 `chrome.storage` 与 `chrome.tabs` 事件桥接为 React state。
- `src/components/` 存放管理页组件，并按组件配套测试；少数通用组件（如页脚）由设置页共用。
- `src/manager/` 与 `src/settings/` 是两个独立 UI 入口。

## 权限与隐私

扩展只申请以下权限：

| 权限 | 用途 |
| --- | --- |
| `tabs` | 读取和操作真实标签页与窗口 |
| `storage` | 在本机保存设置、稍后阅读和已保存窗口 |
| `favicon` | 网站未提供图标地址或图标加载失败时，通过 Chrome 的 `_favicon/` 接口获取图标 |

Tab Station 在本机处理标签页和搜索词，没有开发者后端、云同步或分析服务。[站点图标组件](src/components/Favicon.tsx)优先加载网站提供的图标 URL，可能向图标服务器发送图片请求。

## 相关文档

- [领域词汇表](CONTEXT.md)
- [项目开发约定与 Agent 指令](AGENTS.md)
- [产品命名规范](docs/naming.md)
- [本地调试手册](docs/local-debugging.md)
- [产品路线图](ROADMAP.md)
