# 通过主进程 webContents.insertCSS 实现样式注入与热重载

---
status: accepted
---

实测 Antigravity 2.0 的 `app.asar` 中不包含静态 `.html` 或 `.css` 资源，仅打包了 Electron 主进程（`dist/main.js`）与 preload 脚本。我们决定将 Loader Patch 作为独立模块挂载到 `dist/main.js` 末尾，在主进程监听 `web-contents-created`，过滤目标窗口（主界面与内置 Artifact 预览，排除内置浏览器外部网页与第三方 MCP App）后调用 Electron 原生 `webContents.insertCSS` / `removeInsertedCSS`，配合 `fs.watch` 监听 User Config Directory 中的编译产物实现热重载。

## Considered Options

- **修改静态 HTML / CSS 文件**：不可行，`app.asar` 中不存在静态前端页面资源。
- **在 `preload.js` 中向 DOM 注入 `<style>` 标签**：容易受前端页面 CSP（Content-Security-Policy）策略拦截，且多窗口同步与外部网页过滤逻辑更分散。

## Consequences

- `webContents.insertCSS(..., { cssOrigin: 'user' })` 完全绕过渲染进程 CSP 限制，且样式与 Host App 前端框架生命周期解耦。
- 主进程需要维护一套精确的 `webContents` 过滤规则，确保只对 Host App 自身界面及内置预览生效，不污染内置浏览器与第三方内容。
- 对 `dist/main.js` 的改动极小（仅一行 `require`），可显著降低 Host App 版本升级时的 Patch 冲突概率。
