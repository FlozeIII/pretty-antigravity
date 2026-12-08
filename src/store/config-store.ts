import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CompiledThemeState, UserConfig } from '../types.js';

export const DEFAULT_ACTIVE_THEME = 'catppuccin-mocha';

export const DEFAULT_USER_CONFIG: UserConfig = {
  mode: 'single',
  activeTheme: DEFAULT_ACTIVE_THEME,
  overrides: {},
};

/**
 * 解析 User Config Directory 路径。
 * 优先级：显式入参 > 环境变量 PRETTY_ANTIGRAVITY_HOME > ~/.pretty-antigravity
 */
export function resolveUserConfigDir(explicitDir?: string): string {
  if (explicitDir && explicitDir.trim().length > 0) {
    return path.resolve(explicitDir);
  }
  const envDir = process.env.PRETTY_ANTIGRAVITY_HOME;
  if (envDir && envDir.trim().length > 0) {
    return path.resolve(envDir);
  }
  return path.join(os.homedir(), '.pretty-antigravity');
}

export function getConfigFilePath(userConfigDir: string): string {
  return path.join(userConfigDir, 'config.json');
}

export function getUserCssFilePath(userConfigDir: string): string {
  return path.join(userConfigDir, 'user.css');
}

export function getUserThemesDir(userConfigDir: string): string {
  return path.join(userConfigDir, 'themes');
}

export function getStateFilePath(userConfigDir: string): string {
  return path.join(userConfigDir, 'state.json');
}

/**
 * 初始化 User Config Directory 结构（幂等，不覆盖已有用户配置）。
 */
export async function ensureUserConfigDir(userConfigDir: string): Promise<void> {
  await fs.mkdir(userConfigDir, { recursive: true });
  await fs.mkdir(getUserThemesDir(userConfigDir), { recursive: true });
  await fs.mkdir(path.join(userConfigDir, 'backups'), { recursive: true });

  const configPath = getConfigFilePath(userConfigDir);
  try {
    await fs.access(configPath);
  } catch {
    await fs.writeFile(configPath, `${JSON.stringify(DEFAULT_USER_CONFIG, null, 2)}\n`, 'utf8');
  }

  const userCssPath = getUserCssFilePath(userConfigDir);
  try {
    await fs.access(userCssPath);
  } catch {
    const template = [
      '/* Pretty Antigravity User Overrides (user.css) */',
      '/* 此处追加的 CSS 规则拥有最高优先级，切换 Theme Pack 时不会被覆盖 */',
      '',
    ].join('\n');
    await fs.writeFile(userCssPath, template, 'utf8');
  }
}

export async function readUserConfig(userConfigDir: string): Promise<UserConfig> {
  await ensureUserConfigDir(userConfigDir);
  const configPath = getConfigFilePath(userConfigDir);
  const raw = await fs.readFile(configPath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<UserConfig>;

  return {
    mode: parsed.mode === 'auto' ? 'auto' : 'single',
    activeTheme:
      typeof parsed.activeTheme === 'string' && parsed.activeTheme.trim().length > 0
        ? parsed.activeTheme.trim()
        : DEFAULT_ACTIVE_THEME,
    lightTheme: typeof parsed.lightTheme === 'string' ? parsed.lightTheme.trim() : undefined,
    darkTheme: typeof parsed.darkTheme === 'string' ? parsed.darkTheme.trim() : undefined,
    overrides: parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
  };
}

export async function writeUserConfig(userConfigDir: string, config: UserConfig): Promise<void> {
  await ensureUserConfigDir(userConfigDir);
  const configPath = getConfigFilePath(userConfigDir);
  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
}

export async function readUserCss(userConfigDir: string): Promise<string> {
  const userCssPath = getUserCssFilePath(userConfigDir);
  try {
    return await fs.readFile(userCssPath, 'utf8');
  } catch {
    return '';
  }
}

export async function readCompiledState(
  userConfigDir: string,
): Promise<CompiledThemeState | null> {
  const statePath = getStateFilePath(userConfigDir);
  try {
    const raw = await fs.readFile(statePath, 'utf8');
    return JSON.parse(raw) as CompiledThemeState;
  } catch {
    return null;
  }
}

export async function writeCompiledState(
  userConfigDir: string,
  state: CompiledThemeState,
): Promise<void> {
  await fs.mkdir(userConfigDir, { recursive: true });
  const statePath = getStateFilePath(userConfigDir);
  await fs.writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}
