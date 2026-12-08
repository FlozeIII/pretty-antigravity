/**
 * Pretty Antigravity 语义 Design Token → Host App 基础选择器映射层
 *
 * 所有规则仅消费 `--pa-*` 变量，将 Host App DOM/类名变更的影响收敛在此文件内。
 * 作用范围：Host App 主界面壳、侧边栏、对话画布、Markdown 排版、代码块、思考/工具折叠卡片、
 * 输入区域、滚动条及内置 Artifact 预览（外部网页与第三方 MCP App 由主进程 Loader 按 URL 排除）。
 */
export const BASE_MAPPING_CSS = `/* === Layer 1: Pretty Antigravity Base Selector Mapping === */

:root {
  --pa-font-sans: "Inter", "PingFang SC", "Microsoft YaHei UI", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --pa-font-mono: "JetBrains Mono", "Cascadia Code", "Fira Code", Consolas, monospace;
  --pa-font-size: 14px;
  --pa-line-height: 1.65;
  --pa-radius-scale: 1;
  --pa-chat-max-width: 860px;

  /* 同步常见宿主级 CSS 变量别名，最大化兼容 Antigravity 原生组件与 Tailwind 主题变量 */
  --background: var(--pa-bg-canvas);
  --foreground: var(--pa-text-primary);
  --card: var(--pa-bg-surface);
  --card-foreground: var(--pa-text-primary);
  --popover: var(--pa-bg-surface);
  --popover-foreground: var(--pa-text-primary);
  --primary: var(--pa-accent);
  --primary-foreground: var(--pa-accent-foreground);
  --secondary: var(--pa-bg-surface-hover);
  --secondary-foreground: var(--pa-text-primary);
  --muted: var(--pa-bg-surface);
  --muted-foreground: var(--pa-text-secondary);
  --accent: var(--pa-bg-surface-hover);
  --accent-foreground: var(--pa-text-primary);
  --border: var(--pa-border);
  --input: var(--pa-bg-input);
  --ring: var(--pa-accent);
}

/* 全局画布与基础排版 */
html,
body,
#root,
[data-app-shell],
main {
  background-color: var(--pa-bg-canvas) !important;
  color: var(--pa-text-primary) !important;
  font-family: var(--pa-font-sans) !important;
  font-size: var(--pa-font-size);
  line-height: var(--pa-line-height);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

/* 左侧栏与导航区域 */
aside,
nav,
[role="navigation"],
[data-sidebar],
[class*="sidebar" i] {
  background-color: var(--pa-bg-sidebar) !important;
  border-color: var(--pa-border-subtle) !important;
  color: var(--pa-text-primary);
}

/* 表面卡片、面板、弹窗与辅助区 */
[role="dialog"],
[role="menu"],
[role="listbox"],
[data-panel],
[data-card],
[class*="popover" i],
[class*="dropdown" i],
[class*="modal" i] {
  background-color: var(--pa-bg-surface) !important;
  border: 1px solid var(--pa-border) !important;
  border-radius: calc(var(--pa-radius-card) * var(--pa-radius-scale)) !important;
  box-shadow: var(--pa-shadow-panel) !important;
  color: var(--pa-text-primary) !important;
}

/* 输入框与多行文本域 */
textarea,
input[type="text"],
input[type="search"],
[contenteditable="true"],
[data-chat-input],
[class*="composer" i] {
  background-color: var(--pa-bg-input) !important;
  color: var(--pa-text-primary) !important;
  border-color: var(--pa-border) !important;
  border-radius: calc(var(--pa-radius-card) * var(--pa-radius-scale)) !important;
}

textarea:focus,
input[type="text"]:focus,
input[type="search"]:focus,
[contenteditable="true"]:focus {
  border-color: var(--pa-accent) !important;
  outline: none !important;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--pa-accent) 24%, transparent) !important;
}

textarea::placeholder,
input::placeholder {
  color: var(--pa-text-muted) !important;
}

/* 链接与强调元素 */
a {
  color: var(--pa-accent) !important;
  text-underline-offset: 3px;
}

a:hover {
  color: var(--pa-accent-hover) !important;
}

/* 对话画布与 Markdown 内容排版 */
article,
[data-message],
[class*="prose" i],
[class*="markdown" i] {
  max-width: var(--pa-chat-max-width);
  line-height: var(--pa-line-height);
  color: var(--pa-text-primary);
}

article h1,
article h2,
article h3,
[class*="markdown" i] h1,
[class*="markdown" i] h2,
[class*="markdown" i] h3 {
  color: var(--pa-text-primary);
  letter-spacing: -0.015em;
  margin-top: 1.35em;
  margin-bottom: 0.55em;
}

article p,
[class*="markdown" i] p {
  margin-bottom: 0.8em;
}

article blockquote,
[class*="markdown" i] blockquote {
  border-left: 3px solid var(--pa-accent) !important;
  background-color: var(--pa-bg-surface) !important;
  color: var(--pa-text-secondary) !important;
  padding: 0.6em 1em !important;
  border-radius: 0 calc(var(--pa-radius-base) * var(--pa-radius-scale)) calc(var(--pa-radius-base) * var(--pa-radius-scale)) 0 !important;
}

article table,
[class*="markdown" i] table {
  border-collapse: separate;
  border-spacing: 0;
  border: 1px solid var(--pa-border) !important;
  border-radius: calc(var(--pa-radius-base) * var(--pa-radius-scale)) !important;
  overflow: hidden;
}

article th,
[class*="markdown" i] th {
  background-color: var(--pa-bg-surface) !important;
  color: var(--pa-text-primary) !important;
  border-bottom: 1px solid var(--pa-border) !important;
}

article td,
[class*="markdown" i] td {
  border-bottom: 1px solid var(--pa-border-subtle) !important;
}

/* 行内代码与代码块 */
code,
pre,
kbd {
  font-family: var(--pa-font-mono) !important;
}

:not(pre) > code {
  background-color: var(--pa-bg-code) !important;
  color: var(--pa-accent) !important;
  border: 1px solid var(--pa-border-subtle);
  border-radius: calc(var(--pa-radius-base) * 0.55 * var(--pa-radius-scale));
  padding: 0.12em 0.42em;
  font-size: 0.9em;
}

pre {
  background-color: var(--pa-bg-code) !important;
  border: 1px solid var(--pa-border) !important;
  border-radius: calc(var(--pa-radius-card) * var(--pa-radius-scale)) !important;
  padding: 0.95rem 1.1rem !important;
  overflow-x: auto;
}

/* 思考过程与工具调用折叠卡片 */
details,
[data-tool-call],
[data-thinking],
[class*="thought" i],
[class*="tool-call" i] {
  background-color: var(--pa-bg-surface) !important;
  border: 1px solid var(--pa-border-subtle) !important;
  border-radius: calc(var(--pa-radius-base) * var(--pa-radius-scale)) !important;
  color: var(--pa-text-secondary);
}

details > summary {
  cursor: pointer;
  color: var(--pa-text-secondary);
  padding: 0.45rem 0.75rem;
}

details > summary:hover {
  background-color: var(--pa-bg-surface-hover);
  color: var(--pa-text-primary);
}

/* 分割线与轻量滚动条 */
hr {
  border-color: var(--pa-border-subtle) !important;
}

::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

::-webkit-scrollbar-track {
  background: transparent;
}

::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--pa-text-muted) 38%, transparent);
  border-radius: 999px;
}

::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--pa-text-muted) 62%, transparent);
}
`;
