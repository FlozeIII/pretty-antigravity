import type { DesignTokens, ThemeManifest } from '../types.js';

export const REQUIRED_TOKEN_KEYS: ReadonlyArray<keyof DesignTokens> = [
  'bgCanvas',
  'bgSidebar',
  'bgSurface',
  'bgSurfaceHover',
  'bgInput',
  'bgCode',
  'textPrimary',
  'textSecondary',
  'textMuted',
  'accent',
  'accentHover',
  'accentForeground',
  'border',
  'borderSubtle',
  'statusSuccess',
  'statusWarning',
  'statusError',
  'radiusBase',
  'radiusCard',
  'shadowPanel',
];

export class ThemeValidationError extends Error {
  readonly issues: string[];

  constructor(themeIdOrPath: string, issues: string[]) {
    super(`Theme Pack 校验失败（${themeIdOrPath}）：\n- ${issues.join('\n- ')}`);
    this.name = 'ThemeValidationError';
    this.issues = issues;
  }
}

const THEME_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * 校验 theme.json 结构并返回类型安全的 ThemeManifest。
 * 校验失败时抛出带有逐条可读说明的 ThemeValidationError。
 */
export function validateThemeManifest(raw: unknown, sourceLabel: string): ThemeManifest {
  const issues: string[] = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ThemeValidationError(sourceLabel, ['theme.json 根节点必须是一个 JSON 对象']);
  }

  const obj = raw as Record<string, unknown>;

  if (typeof obj.id !== 'string' || !THEME_ID_PATTERN.test(obj.id.trim())) {
    issues.push('字段 "id" 必填，且仅允许小写字母、数字与连字符（例如 "catppuccin-mocha"）');
  }
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    issues.push('字段 "name" 必填且必须为非空字符串');
  }
  if (typeof obj.author !== 'string' || obj.author.trim().length === 0) {
    issues.push('字段 "author" 必填且必须为非空字符串');
  }
  if (typeof obj.version !== 'string' || obj.version.trim().length === 0) {
    issues.push('字段 "version" 必填且必须为非空字符串');
  }
  if (obj.appearance !== 'light' && obj.appearance !== 'dark') {
    issues.push('字段 "appearance" 必填，且只能是 "light" 或 "dark"');
  }
  if (obj.description !== undefined && typeof obj.description !== 'string') {
    issues.push('可选字段 "description" 必须为字符串');
  }

  if (!obj.tokens || typeof obj.tokens !== 'object' || Array.isArray(obj.tokens)) {
    issues.push('字段 "tokens" 必填且必须为包含语义 Design Token 的对象');
  } else {
    const tokens = obj.tokens as Record<string, unknown>;
    for (const key of REQUIRED_TOKEN_KEYS) {
      const value = tokens[key];
      if (typeof value !== 'string' || value.trim().length === 0) {
        issues.push(`缺少必填 Design Token: "tokens.${key}"（需为非空 CSS 值字符串）`);
      } else if (/[{};<>\r\n]|\/\*|\*\//.test(value)) {
        issues.push(`Design Token "tokens.${key}" 包含非法字符（不允许分号、花括号、注释符或换行）`);
      }
    }
  }

  if (issues.length > 0) {
    throw new ThemeValidationError(sourceLabel, issues);
  }

  const tokens = obj.tokens as Record<keyof DesignTokens, string>;
  const normalizedTokens = {} as DesignTokens;
  for (const key of REQUIRED_TOKEN_KEYS) {
    normalizedTokens[key] = tokens[key].trim();
  }

  return {
    id: (obj.id as string).trim(),
    name: (obj.name as string).trim(),
    author: (obj.author as string).trim(),
    version: (obj.version as string).trim(),
    description: typeof obj.description === 'string' ? obj.description.trim() : undefined,
    appearance: obj.appearance as 'light' | 'dark',
    tokens: normalizedTokens,
  };
}
