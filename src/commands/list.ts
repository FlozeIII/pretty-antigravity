import { ensureUserConfigDir, readUserConfig, resolveUserConfigDir } from '../store/config-store.js';
import { listThemePacks } from '../themes/registry.js';
import type { LoadedThemePack, UserConfig } from '../types.js';

export interface ListCommandOptions {
  userConfigDir?: string;
  builtinThemesDir?: string;
}

export interface ListThemeItem {
  pack: LoadedThemePack;
  isActive: boolean;
  isLightBound: boolean;
  isDarkBound: boolean;
}

export interface ListCommandResult {
  config: UserConfig;
  themes: ListThemeItem[];
}

export async function runListCommand(options: ListCommandOptions = {}): Promise<ListCommandResult> {
  const userConfigDir = resolveUserConfigDir(options.userConfigDir);
  await ensureUserConfigDir(userConfigDir);

  const config = await readUserConfig(userConfigDir);
  const packs = await listThemePacks({
    userConfigDir,
    builtinThemesDir: options.builtinThemesDir,
  });

  const themes: ListThemeItem[] = packs.map((pack) => ({
    pack,
    isActive: config.mode === 'single' && config.activeTheme === pack.manifest.id,
    isLightBound: config.mode === 'auto' && config.lightTheme === pack.manifest.id,
    isDarkBound: config.mode === 'auto' && config.darkTheme === pack.manifest.id,
  }));

  return { config, themes };
}
