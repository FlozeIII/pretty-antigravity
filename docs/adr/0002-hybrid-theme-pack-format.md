# 采用 theme.json 语义 Token + 可选 custom.css 的混合 Theme Pack 格式

---
status: accepted
---

为了同时满足社区主题的低门槛创作（如 Catppuccin 多风味色板）和风格化主题的深度视觉表达（如 Arc 的渐变画框与圆角层次），每个 Theme Pack 采用目录结构：由 `theme.json` 声明元数据与语义化 Design Tokens，引擎统一编译映射至 Host App 样式，并允许叠加可选的 `custom.css` 实现特色视觉细节。

## Considered Options

- **纯 CSS 文件**：表达力不受限，但纯配色主题也会充斥大量重复选择器，且一旦 Host App DOM 结构变更，所有社区主题都要各自适配。
- **纯 JSON Token**：维护最简单、最抗更新，但无法表达渐变边框、特殊阴影层次等强风格化效果（如 Arc）。

## Consequences

- 引擎层必须维护一套稳定的「语义 Design Token → Host App DOM/CSS 选择器」映射层，将 Host App 版本变更的影响收敛在引擎内部。
- `custom.css` 仅作为增强层，文档需明确提示其对 Host App DOM 结构的依赖风险。
