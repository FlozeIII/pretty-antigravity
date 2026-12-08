import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LoadedThemePack } from '../types.js';
import { getUserThemesDir } from '../store/config-store.js';
import { ThemeValidationError, validateThemeManifest } from './schema.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * 解析随包发布的内置 themes/ 目录路径（同时兼容 ts 源码与编译后的 dist/）。
 */
export function resolveBuiltinThemesDir(): string {
  return path.resolve(__dirname, '..', '..', 'themes');
}

async function loadThemePackFromDir(
  dirPath: string,
  source: 'builtin' | 'user',
): Promise<LoadedThemePack> {
  const manifestPath = path.join(dirPath, 'theme.json');
  let rawText: string;
  try {
    rawText = await fs.readFile(manifestPath, 'utf8');
  } catch {
    throw new ThemeValidationError(dirPath, ['目录中缺少必需的 theme.json 文件']);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ThemeValidationError(manifestPath, [`theme.json 不是合法的 JSON：${msg}`]);
  }

  const manifest = validateThemeManifest(parsed, manifestPath);

  let customCss = '';
  try {
    customCss = await fs.readFile(path.join(dirPath, 'custom.css'), 'utf8');
  } catch {
    // custom.css 为可选文件
  }

  return {
    manifest,
    dirPath,
    customCss,
    source,
  };
}

async function scanThemeDir(
  rootDir: string,
  source: 'builtin' | 'user',
): Promise<LoadedThemePack[]> {
  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const packs: LoadedThemePack[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const packDir = path.join(rootDir, entry.name);
    packs.push(await loadThemePackFromDir(packDir, source));
  }
  return packs;
}

/**
 * 列出所有可用 Theme Pack（内置 + User Config Directory 中用户自定义）。
 * 若用户目录中存在与内置同 id 的 Theme Pack，用户版本优先覆写内置版本。
 */
export async function listThemePacks(options: {
  userConfigDir: string;
  builtinThemesDir?: string;
}): Promise<LoadedThemePack[]> {
  const builtinDir = options.builtinThemesDir ?? resolveBuiltinThemesDir();
  const userDir = getUserThemesDir(options.userConfigDir);

  const byId = new Map<string, LoadedThemePack>();

  for (const pack of await scanThemeDir(builtinDir, 'builtin')) {
    byId.set(pack.manifest.id, pack);
  }
  for (const pack of await scanThemeDir(userDir, 'user')) {
    byId.set(pack.manifest.id, pack);
  }

  return Array.from(byId.values()).sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
}

export async function getThemePackById(
  themeId: string,
  options: { userConfigDir: string; builtinThemesDir?: string },
): Promise<LoadedThemePack> {
  const packs = await listThemePacks(options);
  const found = packs.find((p) => p.manifest.id === themeId);
  if (!found) {
    const available = packs.map((p) => p.manifest.id).join(', ') || '(无)';
    throw new Error(`未找到 Theme Pack "${themeId}"。当前可用主题：${available}`);
  }
  return found;
}
