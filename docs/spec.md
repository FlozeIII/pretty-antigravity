# Pretty Antigravity MVP 规格说明书（Spec）

> **状态**：草稿（待关联 GitHub 远程仓库后可发布为 GitHub Issue 并标记 `ready-for-agent`）  
> **关联领域文档**：`CONTEXT.md`、`docs/adr/0001-asar-loader-injection.md`、`docs/adr/0002-hybrid-theme-pack-format.md`、`docs/adr/0003-main-process-insertcss-loader.md`

---

## Problem Statement

Antigravity 2.0 桌面端（Host App）作为高频使用的 AI 协作工作台，目前原生外观仅提供基础明暗模式与对话宽度选项，缺乏官方自定义主题与样式扩展机制。用户在长时间阅读长对话、代码块、思考过程折叠卡片与右侧 Artifact 预览时，面临以下痛点：

1. 视觉风格单一，无法定制配色体系、字体（尤其是中文正文字体与等宽代码字体）、圆角密度与视觉层次。
2. 缺乏安全、可复现的社区美化方案：手工修改 `app.asar` 既容易损坏安装包、覆盖已有备份，又在每次调样式或切换主题时被迫反复拆包、重打包与重启应用。
3. 当 Host App 自动更新覆盖安装包后，用户难以快速确认美化状态是否失效以及如何安全恢复或重新应用。

---

## Solution

构建 **Pretty Antigravity** —— 一套面向开发者社区的开源 CLI 工具与主题引擎（TypeScript + Node.js，Windows 优先 MVP），通过「一次性轻量 Loader Patch + 外置 User Config Directory + 语义化 Theme Pack」架构解决上述痛点：

1. **无感注入与实时热重载**：首次执行 `apply` 时将原始 `app.asar` 完整保存为独立的 Backup Snapshot，仅向 `app.asar` 的 Electron 主进程入口挂载极薄的 Loader Patch。Loader 在主进程利用 Electron 原生 `webContents.insertCSS` / `removeInsertedCSS` 注入样式，并监听 User Config Directory 中的编译产物变化，实现零 CSP 限制、免重启的实时热重载。
2. **精准作用范围**：仅对 Host App 主界面（左侧栏、对话画布、设置页、侧边辅助面板）及内置 Artifact / Markdown 预览生效，严格排除内置浏览器打开的外部网页与第三方 MCP App，绝不污染非宿主页面。
3. **语义化 Theme Pack 与双主题首发**：每套 Theme Pack 由 `theme.json`（元数据 + 语义化 Design Tokens）与可选的 `custom.css` 组成。MVP 首批内置 **Catppuccin**（`catppuccin-mocha` 深色、`catppuccin-latte` 浅色）与 **Arc**（纯 CSS 色相画框、柔和渐变侧边栏、饱满圆角卡片与局部通透层次）。
4. **明暗联动与 User Overrides**：默认支持单主题锁定，同时支持绑定 `lightTheme` / `darkTheme` 跟随系统或宿主明暗自动切换；允许用户在 User Config Directory 中通过 `config.json`（字体、字号、圆角、对话宽度等常用项）与 `user.css` 叠加个人微调，无需修改 Theme Pack 本身。
5. **可诊断、可无损还原的 CLI**：提供 `apply`、`use`、`list`、`restore`、`doctor` 五个克制且完备的子命令，自动发现非默认盘符安装路径，并绝不触碰安装目录内可能已存在的第三方 `.bak` 文件。

---

## User Stories

### 安装、路径发现与安全备份
1. 作为一名 Antigravity 2.0 用户，我希望运行 `apply` 时工具能自动发现我的 Host App 安装目录（包括非默认盘符与当前运行中的进程路径），这样我就不需要每次手动查找并输入路径。
2. 作为一名将 Host App 安装在自定义目录的用户，我希望可以通过 `--app-dir <path>` 显式指定安装路径，以便在自动探测不到或多版本共存时精确操作目标实例。
3. 作为一名注重系统安全的用户，我希望首次 `apply` 前工具自动将原始 `app.asar` 完整备份到 User Config Directory 下的独立备份区并记录 SHA-256 哈希，这样无论发生什么异常我都能 100% 无损还原。
4. 作为一名安装目录里可能已有 `app.asar.bak` 的用户，我希望工具绝不覆盖或删除安装目录中既有的 `.bak` 文件，以免破坏我原有的备份。
5. 作为一名正在使用 Host App 的用户，我希望在执行 `apply` 或 `restore` 时若检测到 Host App 进程正在运行，工具能明确拦截并提示先关闭应用（或在我显式传入 `--restart` 时协助重启），避免文件被占用导致 `app.asar` 写入损坏。
6. 作为一名重复运行 `apply` 的用户，我希望工具具备幂等性：如果当前 `app.asar` 已经注入过同版本 Loader Patch，不会重复插入代码或覆盖原始 Backup Snapshot；如果 Loader Patch 有新版本，能基于原始 Backup Snapshot 干净升级。
7. 作为一名遇到 Host App 自动更新的用户，我希望更新覆盖 `app.asar` 后再次运行 `apply` 时，工具能识别出这是一个全新的原始 `app.asar`、自动归档新的 Backup Snapshot 并重新应用 Loader Patch，同时保留我之前的 Theme Pack 选择与 User Overrides。
8. 作为一名决定卸载美化的用户，我希望运行 `restore` 后工具校验 Backup Snapshot 的 SHA-256 完整性并将其写回 `app.asar`，使 Host App 恢复到与安装前完全一致的字节状态。

### 主题切换、明暗联动与热重载
9. 作为一名用户，我希望通过 `list` 命令查看所有可用的内置 Theme Pack 以及 User Config Directory 中的自定义 Theme Pack，并看到它们的名称、明暗类型与当前激活状态。
10. 作为一名用户，我希望通过 `use <theme>` 一键切换到指定 Theme Pack（如 `catppuccin-mocha`、`catppuccin-latte`、`arc`），引擎自动重新编译输出样式并触发运行中 Host App 的实时热重载，无需重启应用。
11. 作为一名偏好自动日夜切换的用户，我希望可以在配置中分别绑定 `lightTheme` 与 `darkTheme`（例如浅色绑定 `catppuccin-latte`、深色绑定 `catppuccin-mocha`），当系统或宿主切换明暗模式时界面自动切换对应 Theme Pack。
12. 作为一名偏好固定深色或浅色的用户，我希望默认 `use <theme>` 即可锁定单一 Theme Pack，不受系统明暗切换干扰。
13. 作为一名正在微调样式的用户，我希望编辑 User Config Directory 中的 `config.json`、`user.css` 或本地自定义 Theme Pack 并触发重新编译后，Host App 窗口在 1 秒内无闪烁地刷新样式。

### 视觉皮肤与内容排版美化
14. 作为一名 Catppuccin 爱好者，我希望开箱即用高质量的 `catppuccin-mocha`（深色）与 `catppuccin-latte`（浅色）Theme Pack，严格遵循官方调色板语义并覆盖侧边栏、对话画布、输入框、按钮、滚动条与辅助面板。
15. 作为一名喜欢 Arc 浏览器视觉风格的用户，我希望开箱即用 `arc` Theme Pack，通过纯 CSS 实现柔和色相画框、细腻渐变侧边栏、清晰圆角卡片与局部通透层次，且在 Windows 上稳定呈现、不产生原生窗口透明的兼容性伪影。
16. 作为一名高频阅读长回答的用户，我希望对话气泡、Markdown 标题层级、列表间距、引用块、表格与代码块经过精心排版优化，阅读长文与 Diff 时眼睛更轻松。
17. 作为一名高频查看 Agent 执行过程的用户，我希望思考过程（thinking）与工具调用折叠卡片具有清晰的视觉层级与克制的信息密度，既不喧宾夺主又能快速扫视状态。
18. 作为一名会在 Host App 右侧查看 Artifact / Markdown 预览的用户，我希望内置文档预览也能统一应用当前 Theme Pack 的配色与排版，保持整体视觉连贯。
19. 作为一名会在 Host App 内置浏览器中打开外部网页或使用第三方 MCP App 的用户，我希望外部网页和第三方 MCP App 完全不受 Theme Pack 影响，不会出现文字看不清或样式错乱。

### User Overrides 与社区主题扩展
20. 作为一名中文用户，我希望在不修改任何 Theme Pack 文件的前提下，通过 `config.json` 直接覆写正文字体、等宽代码字体、基础字号、行高、圆角密度与对话区最大宽度。
21. 作为一名懂 CSS 的进阶用户，我希望在 User Config Directory 的 `user.css` 中追加任意自定义 CSS 规则，且这些规则在编译管道中拥有最高优先级，不会被切换主题覆盖。
22. 作为一名社区主题作者，我希望只需创建一个包含 `theme.json`（声明元数据与语义化 Design Tokens）的目录即可制作新主题，且在需要特色视觉效果时可以叠加可选的 `custom.css`。
23. 作为一名社区主题作者，我希望引擎在编译我的 Theme Pack 时对 `theme.json` 做 Schema 校验，如果缺少必填字段或 Token 格式非法，能给出清晰可读的错误提示而非静默失效。

### 诊断与故障排查
24. 作为一名遇到样式未生效的用户，我希望运行 `doctor` 命令能一键输出完整诊断报告：探测到的 Host App 路径、`EnableEmbeddedAsarIntegrityValidation` Fuse 状态、当前 `app.asar` 是否已注入 Loader Patch、是否因 Host App 更新导致 Patch 失效、Backup Snapshot 完整性、当前激活 Theme Pack 及编译产物状态。
25. 作为一名遇到异常的用户，我希望如果某未来版本 Host App 开启了 `EnableEmbeddedAsarIntegrityValidation`，`apply` 与 `doctor` 能在写入前主动检测并阻止破坏性操作，明确告知原因。

---

## Implementation Decisions

### 模块划分与职责边界
系统划分为 5 个高内聚、低耦合的模块，全部使用 TypeScript（ESM，Node.js 运行时）实现：

1. **Host Discovery & Guard 模块**
   - 负责跨路径策略定位 Host App 安装目录：显式 `--app-dir` > 运行中进程可执行文件路径 > 平台默认安装目录清单。
   - 负责解析目标二进制中的 Electron Fuses（检测 `EnableEmbeddedAsarIntegrityValidation`），若开启则拒绝写入并报错。
   - 负责检测 Host App 进程是否在运行，在写入 `app.asar` 前执行保护校验（或按 `--restart` 参数优雅重启）。

2. **Backup & Patcher 模块**
   - 基于 `@electron/asar` 操作 `app.asar`。
   - 维护独立存放在 User Config Directory 下的 Backup Snapshot 与元数据清单（记录原始 `app.asar` 的 SHA-256、归档时间、Patch 版本、已注入后的 `app.asar` SHA-256）。
   - **幂等与升级判定**：每次 `apply` 先计算当前 `app.asar` 哈希：若与上次已注入哈希一致且 Loader 版本相同则跳过写入；若与上次已注入哈希不同（说明 Host App 已更新或为首次安装），则先归档新的 Backup Snapshot，再从该干净副本注入 Loader Patch。
   - **注入策略（遵循 ADR-0003）**：在 `app.asar` 内写入独立的 Loader 模块文件，并在主进程入口文件末尾追加带起止标记（marker）的单行 `require`，确保可检测、可清理、极低冲突面。
   - `restore` 时校验对应 Backup Snapshot 的 SHA-256，校验通过后以原子替换策略恢复 `app.asar`。

3. **Main-Process Loader 模块（注入到 Host App 中运行）**
   - 必须零第三方依赖（仅使用 Electron 与 Node.js 内置模块），体积小、容错强：任何读取或监听异常均静默降级并记录轻量日志，绝不导致 Host App 启动崩溃。
   - 在 `app.on('web-contents-created')` 中捕获新创建的 `webContents`，依据 URL/协议与类型过滤规则仅选中 Host App 主界面窗口及内置 Artifact / Markdown 预览，严格跳过外部 `http(s)://` 浏览器页与第三方 MCP App。
   - 维护每个目标 `webContents` 当前注入样式的 `cssKey`，监听 User Config Directory 中的编译产物（以及明暗切换事件，结合 `nativeTheme.shouldUseDarkColors`），变更时调用 `removeInsertedCSS(prevKey)` + `insertCSS(nextCss, { cssOrigin: 'user' })` 完成瞬时热重载。

4. **Theme Engine & Compiler 模块（遵循 ADR-0002）**
   - 定义并校验 `theme.json` Schema：包含 `id`、`name`、`author`、`version`、`appearance`（`light` | `dark`）及语义化 `tokens`（画布/侧边栏/卡片/输入框表面色、主次文字色、边框色、强调色、状态色、代码块色板、基础圆角、阴影层次等）。
   - 维护「语义 Design Token → Host App DOM/CSS 选择器」的统一基础映射层，将 Host App 自身 DOM/类名变动收敛在此层内部（实现阶段将先只读采集本机 Host App 实际 DOM 与样式变量结构来填充精确选择器）。
   - **编译管道顺序**（自底向上层叠）：
     1. 引擎基础选择器映射层（消费 `--pa-*` CSS Variables）
     2. Theme Pack 的 `theme.json` 编译生成的 `:root` CSS Variables
     3. Theme Pack 可选的 `custom.css`
     4. User Overrides 中 `config.json` 常用覆写项（字体、字号、行高、圆角缩放、对话最大宽度）
     5. User Overrides 中 `user.css` 原样追加
   - **明暗联动编译**：单主题模式下直接输出单个编译产物；当用户配置了 `lightTheme` + `darkTheme` 自动联动时，同时输出浅色与深色两份编译产物（及一份轻量状态清单），供 Loader 根据 `nativeTheme` 实时切换。

5. **CLI & User Config Store 模块**
   - 管理 User Config Directory（默认 `~/.pretty-antigravity/`，支持环境变量覆盖以便测试隔离），内部包含 `config.json`、`user.css`、用户自定义 Theme Pack 目录、`backups/` 与编译产物输出区。
   - 提供 `apply`、`use`、`list`、`restore`、`doctor` 五个子命令，支持 `--app-dir`、`--light`、`--dark`、`--restart`、`--json`（用于 `doctor` 机器可读输出）等必要选项。
   - 首批内置 Theme Pack 随 npm 包发布：`catppuccin-mocha`、`catppuccin-latte`、`arc`（后续可扩展 `arc-light` 与其余 Catppuccin 风味）。

---

## Testing Decisions

### 测试原则（好测试的标准）
- 只测试**外部可观测行为与模块契约**（输入 → 输出、文件系统状态、错误提示、样式编译结果），不断言内部私有函数调用顺序或临时实现细节。
- 测试必须完全离线、可重复、不触碰用户真实安装的 `D:\Antigravity` 与真实 `~/.pretty-antigravity/`。

### 测试接缝（Testing Seams）
遵循「尽可能少且高层次的接缝」原则，全项目收口为 **2 个高层接缝**（所有测试均围绕这两处构建）：

1. **Seam 1：CLI / Core Command 集成接缝（核心主接缝）**
   - 使用临时目录构造**真实打包的最小化合成 `app.asar`**（通过 `@electron/asar` 生成含模拟 `dist/main.js` 的真实 asar 文件）以及模拟的 Electron 二进制头（可分别构造 `asarIntegrity = 0` 与 `asarIntegrity = 1` 两种 Fuse 状态），配合临时 User Config Directory，端到端驱动 `apply`、`use`、`list`、`restore`、`doctor` 五个命令。
   - 覆盖行为：首次备份与 SHA-256 校验、已有第三方 `app.asar.bak` 绝不被改动、重复 `apply` 幂等性、模拟 Host App 更新后重新归档备份并重注入、`restore` 字节级无损还原、ASAR Integrity Fuse 开启时安全拦截、明暗单双主题编译产物层级顺序（验证 `user.css` 与 `config.json` 覆写优先级高于 Theme Pack）、非法 `theme.json` 的 Schema 报错。

2. **Seam 2：Loader 单元/契约接缝**
   - 向 Main-Process Loader 注入轻量的 `electron` 替身（提供 `app` 事件、`nativeTheme` 状态、记录 `insertCSS` / `removeInsertedCSS` 调用的 `webContents` 假对象）与真实临时目录文件变更。
   - 覆盖行为：目标 URL 过滤（主界面与内置 Artifact 预览被注入，外部 `https://` 网页与第三方 MCP App 被跳过）、`active.css` 文件更新时先移除旧 `cssKey` 再注入新 CSS（防样式堆积泄漏）、`nativeTheme` 切换明暗时自动切换对应编译产物、配置文件损坏或缺失时优雅降级不抛未捕获异常。

### 人工视觉验收（不属于自动化单测）
- 真实 Host App 上的视觉观感（Catppuccin Mocha / Latte、Arc 画框与圆角、Markdown/代码块/折叠卡片排版、外部浏览器不受污染）在实装本机 `D:\Antigravity` 后通过实机截图与人工目视验收。

### 现有测试先例
- 当前仓库为空白初始化状态，无既有测试代码；测试框架随 TypeScript 项目一并引入（推荐 Vitest）。

---

## Out of Scope

以下内容明确不在本次 MVP 规格范围内：

1. **不支持 Antigravity IDE 与 Antigravity CLI (`agy`)**：本项目仅面向 Antigravity 2.0 桌面 App。
2. **不提供应用内 GUI 主题切换器或独立桌面配置 App**：MVP 仅提供纯 CLI + 热重载；不向 Host App 注入任何按钮、浮窗或设置页 DOM。
3. **不修改 Electron 原生窗口透明参数（Windows Mica / Acrylic / macOS Vibrancy）**：Arc 风格坚持纯 CSS 视觉层次，不修改主进程 `BrowserWindow` 构造选项。
4. **不做在线主题商店或远程主题下载器**：MVP 仅支持随包内置的 Theme Pack 及用户手动放入 User Config Directory 的本地 Theme Pack。
5. **不修改 Host App 交互逻辑与布局骨架**：不做侧边栏隐藏/重排、快捷键改绑或功能增强插件。
6. **不绕过或破解 Electron ASAR Integrity Fuse**：若未来官方开启签名/完整性锁定，仅做安全检测与提示，不做二进制破解（届时按 ADR-0001 评估切换运行时注入方案）。

---

## Further Notes

1. **DOM 与样式选择器实测前置任务**：由于 `app.asar` 中不包含静态 CSS，在编写「基础选择器映射层」与首批 3 套 Theme Pack 前，需先对运行中的 Host App 进行一次只读样式结构采集（摸清其使用的 CSS 变量、Tailwind 类名、深浅色切换类名/属性以及主界面/Artifact/浏览器的 URL 特征），确保映射层精准且尽量依托稳定语义属性而非易碎的哈希类名。
2. **Git 仓库与 GitHub Issue 同步**：当前工作区尚未执行 `git init` 及关联 GitHub 远程仓库，因此本规格说明书先落盘为仓库内文档；后续初始化仓库并关联 GitHub remote 后，可直接将本文件发布为 GitHub Issue 并打上 `ready-for-agent` 标签，配合 `/to-tickets` 拆分可执行子任务。
