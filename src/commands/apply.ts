import { discoverHostApp, isHostAppRunning, launchHostApp, stopHostApp } from '../host/discovery.js';
import { checkElectronFuses } from '../host/fuses.js';
import { applyAsarPatch } from '../patcher/asar-patcher.js';
import {
  ensureUserConfigDir,
  readUserConfig,
  resolveUserConfigDir,
  writeUserConfig,
} from '../store/config-store.js';
import { buildAndWriteCompiledThemes } from '../themes/compiler.js';
import { getThemePackById } from '../themes/registry.js';
import type { ApplyPatchResult, CompiledThemeState, HostAppLocation } from '../types.js';

export interface ApplyCommandOptions {
  appDir?: string;
  userConfigDir?: string;
  builtinThemesDir?: string;
  theme?: string;
  restart?: boolean;
  /** 测试注入用：跳过真实系统进程检测 */
  skipProcessCheck?: boolean;
}

export interface ApplyCommandResult {
  host: HostAppLocation;
  patch: ApplyPatchResult;
  compiled: CompiledThemeState;
  restarted: boolean;
}

export async function runApplyCommand(options: ApplyCommandOptions = {}): Promise<ApplyCommandResult> {
  const userConfigDir = resolveUserConfigDir(options.userConfigDir);
  await ensureUserConfigDir(userConfigDir);

  const host = await discoverHostApp({ appDir: options.appDir });
  if (!host) {
    throw new Error(
      '未自动发现 Antigravity 2.0 安装目录。请使用 --app-dir <path> 显式指定安装路径（例如 --app-dir "D:\\Antigravity"）。',
    );
  }

  // 安全前置校验：检查 Electron ASAR Integrity Fuse
  const fuseCheck = await checkElectronFuses(host.executablePath);
  if (fuseCheck.found && fuseCheck.asarIntegrityEnabled) {
    throw new Error(
      '检测到当前 Host App 启用了 Electron EnableEmbeddedAsarIntegrityValidation（ASAR 完整性校验）。为防止应用无法启动，已终止写入。',
    );
  }

  // 运行中进程保护：写入 app.asar 前必须先释放文件锁
  let stoppedForRestart = false;
  if (!options.skipProcessCheck) {
    const running = await isHostAppRunning();
    if (running) {
      if (!options.restart) {
        throw new Error(
          '检测到 Antigravity 正在运行，直接写入 app.asar 可能导致文件被占用或损坏。请先关闭 Antigravity 后重试，或传入 --restart 自动重启。',
        );
      }
      await stopHostApp(host);
      stoppedForRestart = true;
    }
  }

  // 读取并按需更新主题配置，编译输出 CSS 到 User Config Directory
  const config = await readUserConfig(userConfigDir);
  if (options.theme) {
    config.mode = 'single';
    config.activeTheme = options.theme;
    await writeUserConfig(userConfigDir, config);
  }

  const compiled = await buildAndWriteCompiledThemes({
    userConfigDir,
    config,
    resolveTheme: (id) =>
      getThemePackById(id, { userConfigDir, builtinThemesDir: options.builtinThemesDir }),
  });

  // 应用幂等 Loader Patch（内部自动创建并校验独立 Backup Snapshot）
  let patch: ApplyPatchResult;
  try {
    patch = await applyAsarPatch({
      asarPath: host.asarPath,
      userConfigDir,
    });
  } finally {
    if (stoppedForRestart) {
      await launchHostApp(host);
    }
  }

  return {
    host,
    patch,
    compiled,
    restarted: stoppedForRestart,
  };
}
