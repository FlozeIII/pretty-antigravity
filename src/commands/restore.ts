import { discoverHostApp, isHostAppRunning, launchHostApp, stopHostApp } from '../host/discovery.js';
import { restoreAsarPatch } from '../patcher/asar-patcher.js';
import { resolveUserConfigDir } from '../store/config-store.js';
import type { HostAppLocation, RestorePatchResult } from '../types.js';

export interface RestoreCommandOptions {
  appDir?: string;
  userConfigDir?: string;
  restart?: boolean;
  /** 测试注入用：跳过真实系统进程检测 */
  skipProcessCheck?: boolean;
}

export interface RestoreCommandResult {
  host: HostAppLocation;
  restore: RestorePatchResult;
  restarted: boolean;
}

export async function runRestoreCommand(
  options: RestoreCommandOptions = {},
): Promise<RestoreCommandResult> {
  const userConfigDir = resolveUserConfigDir(options.userConfigDir);
  const host = await discoverHostApp({ appDir: options.appDir });
  if (!host) {
    throw new Error(
      '未自动发现 Antigravity 2.0 安装目录。请使用 --app-dir <path> 显式指定安装路径。',
    );
  }

  let stoppedForRestart = false;
  if (!options.skipProcessCheck) {
    const running = await isHostAppRunning();
    if (running) {
      if (!options.restart) {
        throw new Error(
          '检测到 Antigravity 正在运行，直接还原 app.asar 可能导致文件被占用。请先关闭 Antigravity 后重试，或传入 --restart 自动重启。',
        );
      }
      await stopHostApp(host);
      stoppedForRestart = true;
    }
  }

  let restore: RestorePatchResult;
  try {
    restore = await restoreAsarPatch({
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
    restore,
    restarted: stoppedForRestart,
  };
}
