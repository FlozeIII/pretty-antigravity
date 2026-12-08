# Pretty Antigravity

面向 **Antigravity 2.0 桌面端（Electron）** 的开源主题引擎与 CLI 工具。通过一次性轻量主进程 Loader Patch + 外置用户配置目录，实现无感生效、零 CSP 限制实时热重载、明暗自动联动与字节级无损还原。

## 特性

- **无感注入与实时热重载**：首次 `apply` 时将原始 `app.asar` 完整备份至独立目录（绝不覆盖安装目录中既有的 `.bak` 文件），通过 Electron 主进程 `webContents.insertCSS` 注入样式，切换主题或修改 CSS 无需重启应用。
- **精准作用范围**：仅美化 Antigravity 主界面与内置 Artifact / Markdown 预览，严格排除内置浏览器打开的外部网页与第三方 MCP App。
- **首批内置 Theme Pack**：
  - `catppuccin-mocha`（深色）
  - `catppuccin-latte`（浅色）
  - `arc`（Arc 风格柔和渐变侧边栏、浮起圆角画框与局部通透层次，纯 CSS 跨平台稳定）
- **明暗自动联动**：支持单主题锁定，也支持 `use --light catppuccin-latte --dark catppuccin-mocha` 跟随系统明暗自动切换。
- **User Overrides**：在 `~/.pretty-antigravity/` 下通过 `config.json` 覆写字体、字号、行高、圆角密度与对话宽度，或通过 `user.css` 追加最高优先级自定义样式。
- **安全边界**：自动检测 Electron `EnableEmbeddedAsarIntegrityValidation` Fuse 与运行中进程，提供 `doctor` 一键诊断与 `restore` 校验 SHA-256 无损还原。

## 快速开始

```bash
# 安装依赖并构建
pnpm install
pnpm run build

# 查看可用 Theme Pack
node dist/cli.js list

# 备份原始 app.asar 并应用默认主题（如未自动找到目录，可传 --app-dir）
node dist/cli.js apply --app-dir "D:\Antigravity"

# 切换主题（支持实时热重载）
node dist/cli.js use arc
node dist/cli.js use catppuccin-mocha

# 开启浅色 / 深色自动联动
node dist/cli.js use --light catppuccin-latte --dark catppuccin-mocha

# 诊断当前状态
node dist/cli.js doctor --app-dir "D:\Antigravity"

# 无损还原原始 app.asar
node dist/cli.js restore --app-dir "D:\Antigravity"
```

## 文档

- 领域词汇表：[CONTEXT.md](./CONTEXT.md)
- MVP 规格说明书：[docs/spec.md](./docs/spec.md)
- 架构决策记录（ADR）：[docs/adr/](./docs/adr/)

## License

MIT
