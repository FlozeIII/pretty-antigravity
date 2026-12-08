import fs from 'node:fs/promises';
import path from 'node:path';
import { discoverHostApp, isHostAppRunning } from '../host/discovery.js';
import { checkElectronFuses } from '../host/fuses.js';
import { inspectAsarPatch } from '../patcher/asar-patcher.js';
import { getLatestBackup, readBackupManifest, verifyBackupIntegrity } from '../patcher/backup.js';
import {
  readCompiledState,
  readUserConfig,
  resolveUserConfigDir,
} from '../store/config-store.js';
import type {
  CompiledThemeState,
  FuseCheckResult,
  HostAppLocation,
  PatchInspection,
  UserConfig,
} from '../types.js';

export interface DoctorCommandOptions {
  appDir?: string;
  userConfigDir?: string;
  skipProcessCheck?: boolean;
}

export interface DoctorReport {
  userConfigDir: string;
  host: HostAppLocation | null;
  hostRunning: boolean;
  fuses: FuseCheckResult | null;
  patch: PatchInspection | null;
  backupCount: number;
  latestBackupValid: boolean | null;
  config: UserConfig | null;
  compiledState: CompiledThemeState | null;
  activeCssExists: boolean;
  warnings: string[];
}

export async function runDoctorCommand(options: DoctorCommandOptions = {}): Promise<DoctorReport> {
  const userConfigDir = resolveUserConfigDir(options.userConfigDir);
  const warnings: string[] = [];

  const host = await discoverHostApp({ appDir: options.appDir });
  if (!host) {
    warnings.push('未探测到 Host App 安装目录，请通过 --app-dir 指定路径。');
  }

  const hostRunning = options.skipProcessCheck ? false : await isHostAppRunning();

  let fuses: FuseCheckResult | null = null;
  let patch: PatchInspection | null = null;
  if (host) {
    try {
      fuses = await checkElectronFuses(host.executablePath);
      if (fuses.found && fuses.asarIntegrityEnabled) {
        warnings.push('检测到 ASAR Integrity Fuse 已启用，无法安全修改 app.asar。');
      }
    } catch (err) {
      warnings.push(`Electron Fuses 检测失败：${err instanceof Error ? err.message : String(err)}`);
    }

    try {
      patch = await inspectAsarPatch(host.asarPath, userConfigDir);
      if (patch.hostUpdatedSincePatch) {
        warnings.push('Host App 似乎已自动更新覆盖 app.asar，请重新执行 `pretty-antigravity apply`。');
      }
    } catch (err) {
      warnings.push(`Patch 状态检测失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const manifest = await readBackupManifest(userConfigDir);
  const latestBackup = getLatestBackup(manifest, host?.asarPath);
  let latestBackupValid: boolean | null = null;
  if (latestBackup) {
    latestBackupValid = await verifyBackupIntegrity(latestBackup);
    if (!latestBackupValid) {
      warnings.push('最新 Backup Snapshot 校验失败（文件缺失或 SHA-256 不匹配）。');
    }
  }

  let config: UserConfig | null = null;
  try {
    config = await readUserConfig(userConfigDir);
  } catch (err) {
    warnings.push(`读取 config.json 失败：${err instanceof Error ? err.message : String(err)}`);
  }

  const compiledState = await readCompiledState(userConfigDir);
  let activeCssExists = false;
  if (compiledState) {
    try {
      await fs.access(path.join(userConfigDir, compiledState.activeCssFile));
      activeCssExists = true;
    } catch {
      warnings.push('编译产物 active.css 不存在，请执行 `pretty-antigravity use <theme>` 重新编译。');
    }
  }

  return {
    userConfigDir,
    host,
    hostRunning,
    fuses,
    patch,
    backupCount: manifest.records.length,
    latestBackupValid,
    config,
    compiledState,
    activeCssExists,
    warnings,
  };
}
