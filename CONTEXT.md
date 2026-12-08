# Pretty Antigravity

用于美化 Antigravity 2.0 桌面端界面的开源主题引擎与 CLI 工具，通过解耦注入层与主题定义，实现无感生效、实时热重载与无损还原。

## Language

**Host App**:
用户本机安装的 Antigravity 2.0 桌面端 Electron 应用，是本项目的唯一样式作用目标。
_Avoid_: IDE, CLI, Target, 客户端

**Theme Pack**:
一套自包含的主题定义，由声明元数据与语义变量的 `theme.json` 和可选的 `custom.css` 覆写样式组成。
_Avoid_: 皮肤, 预设文件, 样式表

**Design Token**:
由 Theme Pack 定义的语义化视觉变量（如画布背景、表面色、文字色、强调色、圆角、字体），由引擎映射到 Host App 界面元素上。
_Avoid_: 色值, 原始变量, CSS 规则

**Loader Patch**:
一次性注入到 Host App 的 `app.asar` 中的极薄引导脚本，负责从 User Config Directory 读取并热重载当前激活的编译后样式。
_Avoid_: 魔改, 全量重打包, Hook

**User Config Directory**:
位于 Host App 安装目录之外的用户级配置目录，用于存放当前激活的 Theme Pack、编译后的 CSS 与用户个人覆写配置，确保切换主题无需再次修改 `app.asar`。
_Avoid_: 安装目录, 缓存目录, 资源目录

**Backup Snapshot**:
在首次应用 Loader Patch 前保存的 Host App 原始 `app.asar` 完整副本，用于保证随时可无损还原。
_Avoid_: 回滚文件, 原始拷贝

**User Overrides**:
用户在 User Config Directory 中通过 `config.json` 常用项与 `user.css` 叠加在 Theme Pack 之上的个人样式微调层，无需修改主题包源码即可生效。
_Avoid_: 个人补丁, 二次魔改, 主题分叉
