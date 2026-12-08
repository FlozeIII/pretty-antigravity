/**
 * Pretty Antigravity 共享领域类型定义
 * 术语严格遵循 CONTEXT.md：Host App, Theme Pack, Design Token, Loader Patch, User Config Directory, Backup Snapshot, User Overrides
 */

export type ThemeAppearance = 'light' | 'dark';

export interface DesignTokens {
  /** 主画布背景 */
  bgCanvas: string;
  /** 侧边栏背景 */
  bgSidebar: string;
  /** 卡片 / 面板表面背景 */
  bgSurface: string;
  /** 悬浮 / 次级表面背景 */
  bgSurfaceHover: string;
  /** 输入框背景 */
  bgInput: string;
  /** 代码块背景 */
  bgCode: string;
  /** 主文字色 */
  textPrimary: string;
  /** 次文字色 */
  textSecondary: string;
  /** 弱化 / 提示文字色 */
  textMuted: string;
  /** 主强调色 */
  accent: string;
  /** 主强调色悬浮态 */
  accentHover: string;
  /** 强调色上的文字色 */
  accentForeground: string;
  /** 常规边框色 */
  border: string;
  /** 柔和分割线色 */
  borderSubtle: string;
  /** 成功态颜色 */
  statusSuccess: string;
  /** 警告态颜色 */
  statusWarning: string;
  /** 错误态颜色 */
  statusError: string;
  /** 基础圆角（如 "10px"） */
  radiusBase: string;
  /** 卡片圆角（如 "14px"） */
  radiusCard: string;
  /** 弹窗 / 面板阴影 */
  shadowPanel: string;
}

export interface ThemeManifest {
  id: string;
  name: string;
  author: string;
  version: string;
  description?: string;
  appearance: ThemeAppearance;
  tokens: DesignTokens;
}

export interface LoadedThemePack {
  manifest: ThemeManifest;
  /** Theme Pack 所在目录绝对路径 */
  dirPath: string;
  /** 可选 custom.css 内容 */
  customCss: string;
  /** 来源：内置或用户自定义 */
  source: 'builtin' | 'user';
}

export interface UserOverridesConfig {
  /** 正文字体族 */
  fontFamily?: string;
  /** 等宽代码字体族 */
  monoFontFamily?: string;
  /** 基础字号（px） */
  fontSize?: number;
  /** 正文行高 */
  lineHeight?: number;
  /** 圆角缩放倍率（如 0.8 ~ 1.5） */
  radiusScale?: number;
  /** 对话内容最大宽度（如 "840px"） */
  chatMaxWidth?: string;
}

export interface UserConfig {
  /** 主题模式：single 锁定单主题；auto 跟随系统明暗切换 */
  mode: 'single' | 'auto';
  /** single 模式下激活的 Theme Pack id */
  activeTheme: string;
  /** auto 模式下浅色绑定的 Theme Pack id */
  lightTheme?: string;
  /** auto 模式下深色绑定的 Theme Pack id */
  darkTheme?: string;
  /** 常用样式覆写项 */
  overrides: UserOverridesConfig;
}

export interface CompiledThemeState {
  mode: 'single' | 'auto';
  activeTheme: string;
  lightTheme?: string;
  darkTheme?: string;
  /** 单主题编译产物路径（相对于 User Config Directory） */
  activeCssFile: string;
  /** auto 模式下浅色产物路径（相对于 User Config Directory） */
  lightCssFile?: string;
  /** auto 模式下深色产物路径（相对于 User Config Directory） */
  darkCssFile?: string;
  updatedAt: string;
}

export interface HostAppLocation {
  /** Host App 安装根目录（如 D:\Antigravity） */
  appDir: string;
  /** resources 目录绝对路径 */
  resourcesDir: string;
  /** app.asar 绝对路径 */
  asarPath: string;
  /** 可执行文件绝对路径（用于 Fuse 检测） */
  executablePath: string;
  /** 探测来源 */
  detectedBy: 'flag' | 'process' | 'default-path';
}

export interface FuseCheckResult {
  found: boolean;
  fuseVersion?: number;
  asarIntegrityEnabled: boolean;
  rawValues?: number[];
}

export interface BackupRecord {
  id: string;
  originalSha256: string;
  patchedSha256?: string;
  loaderVersion?: string;
  backupFilePath: string;
  asarPath: string;
  createdAt: string;
}

export interface BackupManifest {
  version: 1;
  records: BackupRecord[];
}

export interface ApplyPatchResult {
  status: 'applied' | 'already-up-to-date' | 'upgraded' | 're-applied-after-host-update';
  loaderVersion: string;
  backupRecord: BackupRecord;
  patchedSha256: string;
}

export interface RestorePatchResult {
  status: 'restored';
  restoredFrom: BackupRecord;
  verifiedSha256: string;
}

export interface PatchInspection {
  isPatched: boolean;
  currentSha256: string;
  matchedBackup?: BackupRecord;
  hostUpdatedSincePatch: boolean;
  loaderVersion?: string;
}
