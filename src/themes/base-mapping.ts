/**
 * Pretty Antigravity 语义 Design Token → Host App 基础选择器映射层
 *
 * 设计原则：
 * 1. 严禁使用 `[class*="bg-..."]` / `[class*="border-..."]` 等子串通配，避免误伤
 *    Tailwind 的 `hover:bg-*` / `focus:border-*` 类导致普通透明按钮常亮凸起。
 * 2. 优先通过 `:root` CSS 变量与语义标签（html/body/main/aside/article/pre/code/details/textarea）
 *    实现克制、自然的整体换肤与阅读排版增强。
 */
export const BASE_MAPPING_CSS = `/* === Layer 1: Pretty Antigravity Base Selector Mapping === */

:root {
  --pa-font-sans: "Inter", "PingFang SC", "Microsoft YaHei UI", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --pa-font-mono: "JetBrains Mono", "Cascadia Code", "Fira Code", Consolas, monospace;
  --pa-font-size: 14px;
  --pa-line-height: 1.65;
  --pa-radius-scale: 1;
  --pa-chat-max-width: 860px;

  /* 同步常见宿主级等宽字体变量（支持穿透 Shadow DOM） */
  --font-mono: var(--pa-font-mono) !important;
  --font-code: var(--pa-font-mono) !important;
  --font-family-mono: var(--pa-font-mono) !important;
  --editor-font-family: var(--pa-font-mono) !important;
  --sw-mono: var(--pa-font-mono) !important;

  /* 同步常见宿主级 CSS 变量别名 */
  --background: var(--pa-bg-canvas);
  --foreground: var(--pa-text-primary);
  --surface: var(--pa-bg-surface);
  --surface-hover: var(--pa-bg-surface-hover);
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
  --sidebar: var(--pa-bg-sidebar);
  --sidebar-background: var(--pa-bg-sidebar);
  --sidebar-foreground: var(--pa-text-primary);
  --sidebar-border: var(--pa-border-subtle);
  --sidebar-accent: var(--pa-bg-surface-hover);
  --sidebar-accent-foreground: var(--pa-text-primary);
}

/* 1. 全局画布与基础排版 */
html,
body,
#root,
#app,
[data-app-shell],
main {
  background-color: var(--pa-bg-canvas) !important;
  color: var(--pa-text-primary);
  font-family: var(--pa-font-sans) !important;
  font-size: var(--pa-font-size);
  line-height: var(--pa-line-height);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

/* 2. 侧边栏与顶栏：保持通透，绝不给内部按钮强加常亮底色或硬框 */
aside,
[data-sidebar] {
  background-color: var(--pa-bg-sidebar) !important;
  border-color: var(--pa-border-subtle) !important;
}

header,
[role="banner"] {
  background-color: var(--pa-bg-sidebar) !important;
  border-bottom-color: var(--pa-border-subtle) !important;
}

/* 3. 仅对真正的模态弹窗施加卡片阴影（不触碰 role="menu" / role="listbox" 以免误伤侧边栏与菜单） */
[role="dialog"] {
  background-color: var(--pa-bg-surface) !important;
  border: 1px solid var(--pa-border) !important;
  border-radius: calc(var(--pa-radius-card) * var(--pa-radius-scale)) !important;
  box-shadow: var(--pa-shadow-panel) !important;
  color: var(--pa-text-primary);
}

/* 4. 输入框与多行文本域：不强制覆盖 textarea 文字色，避免破坏双层代码编辑器的 transparent 叠层 */
textarea {
  background-color: transparent !important;
  caret-color: var(--pa-accent);
  border: none !important;
  box-shadow: none !important;
  outline: none !important;
}

input[type="text"],
input[type="search"] {
  background-color: var(--pa-bg-input) !important;
  color: var(--pa-text-primary) !important;
  border-color: var(--pa-border) !important;
  border-radius: calc(var(--pa-radius-base) * var(--pa-radius-scale)) !important;
}

input[type="text"]:focus,
input[type="search"]:focus {
  border-color: var(--pa-accent) !important;
  outline: none !important;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--pa-accent) 22%, transparent) !important;
}

textarea::placeholder,
input::placeholder {
  color: var(--pa-text-muted) !important;
}

/* 5. 链接与强调元素 */
a {
  color: var(--pa-accent);
  text-underline-offset: 3px;
}

a:hover {
  color: var(--pa-accent-hover);
}

/* 6. 对话画布与 Markdown 内容排版 */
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

/* 7. 行内代码与代码块（穿透内部语法高亮 span 与 Tailwind font-mono，确保等宽字体 100% 生效） */
code,
code *,
pre,
pre *,
kbd,
[class*="font-mono"],
[class*="font-mono"] *,
.monaco-editor .view-lines,
.monaco-editor .view-lines * {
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

article pre,
[data-message] pre,
[class*="prose" i] pre,
[class*="markdown" i] pre {
  background-color: transparent !important;
  border: none !important;
  border-radius: 0 !important;
  overflow-x: auto;
}

/* 8. 思考过程与工具调用折叠卡片 */
details,
[data-tool-call],
[data-thinking] {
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

/* 9. 分割线与轻量滚动条 */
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
