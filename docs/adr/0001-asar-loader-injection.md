# 采用轻量 app.asar Loader Patch + 外置主题目录机制

---
status: accepted
---

Antigravity 2.0 桌面端为 Electron 应用且未提供官方自定义 CSS 插件接口。我们决定在首次安装时备份原始 `app.asar`（形成 Backup Snapshot），仅向其中注入极薄的 Loader Patch，由 Loader 在运行时从外置的 User Config Directory 读取并热重载编译后的 CSS，而不是采用无文件修改的外部启动器（CDP/Launcher）或在每次切换主题时重新打包 `app.asar`。这样用户照常通过系统快捷方式启动 Host App 即可生效，且切换主题、调试样式时无需反复拆包与重打包。

## Considered Options

- **外部启动器 / CDP 运行时注入**：无需修改 `app.asar` 且不触碰文件签名，但强制改变用户的启动习惯，无法支持直接点击原应用图标生效。
- **每次切换主题重打包 `app.asar`**：实现直接，但切换主题必须重启应用、无法热重载，且高频写入安装目录增加损坏风险。

## Consequences

- Host App 自动更新覆盖 `app.asar` 后，Loader Patch 会失效，CLI 需要提供平滑的检测与重新应用（`apply` / `doctor`）体验。
- 若后续实测发现某版本 Host App 启用了不可绕过的 Electron ASAR Integrity Fuse，本决策需重新评估并可能被运行时注入方案替代。
