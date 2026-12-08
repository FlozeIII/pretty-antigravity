import {
  ensureUserConfigDir,
  readUserConfig,
  resolveUserConfigDir,
  writeUserConfig,
} from '../store/config-store.js';
import { buildAndWriteCompiledThemes } from '../themes/compiler.js';
import { getThemePackById } from '../themes/registry.js';
import type { CompiledThemeState, UserConfig } from '../types.js';

export interface UseCommandOptions {
  theme?: string;
  light?: string;
  dark?: string;
  userConfigDir?: string;
  builtinThemesDir?: string;
}

export interface UseCommandResult {
  config: UserConfig;
  compiled: CompiledThemeState;
}

/**
 * 切换激活 Theme Pack（单主题锁定或 light/dark 自动明暗联动），
 * 重新编译写入 User Config Directory 触发运行中 Host App 的实时热重载。
 */
export async function runUseCommand(options: UseCommandOptions): Promise<UseCommandResult> {
  const userConfigDir = resolveUserConfigDir(options.userConfigDir);
  await ensureUserConfigDir(userConfigDir);

  const config = await readUserConfig(userConfigDir);
  const resolveTheme = (id: string) =>
    getThemePackById(id, { userConfigDir, builtinThemesDir: options.builtinThemesDir });

  if (options.light || options.dark) {
    const lightId = options.light ?? config.lightTheme ?? config.activeTheme;
    const darkId = options.dark ?? config.darkTheme ?? config.activeTheme;

    // 校验两个主题均存在且 Schema 合法
    await resolveTheme(lightId);
    await resolveTheme(darkId);

    config.mode = 'auto';
    config.lightTheme = lightId;
    config.darkTheme = darkId;
    config.activeTheme = darkId;
  } else if (options.theme) {
    await resolveTheme(options.theme);
    config.mode = 'single';
    config.activeTheme = options.theme;
  } else {
    throw new Error(
      '请指定要切换的 Theme Pack ID（例如 `use catppuccin-mocha`），或传入 `--light <id> --dark <id>` 开启明暗自动联动。',
    );
  }

  await writeUserConfig(userConfigDir, config);

  const compiled = await buildAndWriteCompiledThemes({
    userConfigDir,
    config,
    resolveTheme,
  });

  return { config, compiled };
}
