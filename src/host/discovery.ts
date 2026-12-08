import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { HostAppLocation } from '../types.js';

/** 命令执行结果（不抛异常，调用方根据 code 判断） */
interface CommandResult {
  stdout: string;
  stderr: string;
  code: number;
}

/**
 * 执行外部命令并收敛为结果对象。
 * 超时、命令不存在、非零退出码均不会 reject，避免探测流程中断。
 */
function runCommand(command: string, args: string[], timeoutMs = 5000): Promise<CommandResult> {
  return new Promise((resolve) => {
    try {
      execFile(
        command,
        args,
        { windowsHide: true, timeout: timeoutMs, maxBuffer: 1024 * 1024 },
        (error, stdout, stderr) => {
          let code = 0;
          if (error) {
            const rawCode = (error as NodeJS.ErrnoException).code;
            code = typeof rawCode === 'number' ? rawCode : 1;
          }
          resolve({
            stdout: typeof stdout === 'string' ? stdout : String(stdout ?? ''),
            stderr: typeof stderr === 'string' ? stderr : String(stderr ?? ''),
            code,
          });
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      resolve({ stdout: '', stderr: message, code: 1 });
    }
  });
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile();
  } catch {
    return false;
  }
}

/**
 * 从任意位于 `.app` 内部的路径向上寻找 macOS App Bundle 根目录。
 */
function findMacAppBundleRoot(inputPath: string): string | null {
  let current = path.resolve(inputPath);
  if (path.extname(current).toLowerCase() === '.asar') {
    current = path.dirname(current);
  }
  for (let depth = 0; depth < 8; depth += 1) {
    if (current.toLowerCase().endsWith('.app')) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return null;
}

/**
 * 根据候选安装根目录解析 Host App 位置。
 * 必须存在 resources/app.asar（macOS 为 Contents/Resources/app.asar）才视为有效安装。
 */
async function probeAppLocation(
  appDirInput: string,
  platform: NodeJS.Platform,
  detectedBy: HostAppLocation['detectedBy'],
): Promise<HostAppLocation | null> {
  const resolvedInput = path.resolve(appDirInput);

  if (platform === 'darwin') {
    const appDir = findMacAppBundleRoot(resolvedInput) ?? resolvedInput;
    const resourcesDir = path.join(appDir, 'Contents', 'Resources');
    const asarPath = path.join(resourcesDir, 'app.asar');
    if (!(await isFile(asarPath))) {
      return null;
    }
    return {
      appDir,
      resourcesDir,
      asarPath,
      executablePath: path.join(appDir, 'Contents', 'MacOS', 'Antigravity'),
      detectedBy,
    };
  }

  let appDir = resolvedInput;
  if (path.extname(appDir).toLowerCase() === '.asar') {
    appDir = path.dirname(appDir);
  }
  // 兼容用户直接传入 resources 目录的情况。
  if (path.basename(appDir).toLowerCase() === 'resources') {
    const maybeAsar = path.join(appDir, 'app.asar');
    if (await isFile(maybeAsar)) {
      appDir = path.dirname(appDir);
    }
  }

  const resourcesDir = path.join(appDir, 'resources');
  const asarPath = path.join(resourcesDir, 'app.asar');
  if (!(await isFile(asarPath))) {
    return null;
  }

  return {
    appDir,
    resourcesDir,
    asarPath,
    executablePath: path.join(appDir, platform === 'win32' ? 'Antigravity.exe' : 'Antigravity'),
    detectedBy,
  };
}

/**
 * 从运行中进程的可执行文件路径反推安装目录。
 * 逐级向上探测，最多 5 层，避免误判到无关的父目录。
 */
async function probeFromExecutable(
  executablePath: string,
  platform: NodeJS.Platform,
  detectedBy: HostAppLocation['detectedBy'],
): Promise<HostAppLocation | null> {
  if (platform === 'darwin') {
    const bundleRoot = findMacAppBundleRoot(executablePath);
    if (bundleRoot) {
      const location = await probeAppLocation(bundleRoot, platform, detectedBy);
      if (location) {
        return location;
      }
    }
  }

  let current = path.dirname(path.resolve(executablePath));
  for (let depth = 0; depth < 5; depth += 1) {
    const location = await probeAppLocation(current, platform, detectedBy);
    if (location) {
      return location;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return null;
}

/**
 * 查询当前运行中的 Antigravity 进程可执行文件路径。
 * 探测失败、命令不可用或平台不支持时返回 null。
 */
async function findRunningProcessExecutable(platform: NodeJS.Platform): Promise<string | null> {
  if (platform === 'win32') {
    const powershell = await runCommand('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '$p = Get-Process -Name Antigravity -ErrorAction SilentlyContinue | Select-Object -First 1; if ($p) { $p.Path }',
    ]);
    const powershellPath = powershell.stdout
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/^"|"$/g, ''))
      .filter((line) => line.length > 0)
      .pop();
    if (powershell.code === 0 && powershellPath) {
      return powershellPath;
    }

    // 兼容部分环境禁用 PowerShell 的情况。
    const wmic = await runCommand('wmic', [
      'process',
      'where',
      "name='Antigravity.exe'",
      'get',
      'ExecutablePath',
      '/value',
    ]);
    const wmicLine = wmic.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => /^ExecutablePath=/i.test(line));
    if (wmicLine) {
      const value = wmicLine.slice(wmicLine.indexOf('=') + 1).trim();
      if (value.length > 0) {
        return value;
      }
    }
    return null;
  }

  const pgrep = await runCommand('pgrep', ['-x', 'Antigravity']);
  if (pgrep.code !== 0) {
    return null;
  }
  const pid = pgrep.stdout.trim().split(/\s+/)[0];
  if (!pid) {
    return null;
  }

  if (platform === 'linux') {
    try {
      return await fs.readlink(`/proc/${pid}/exe`);
    } catch {
      // 回退到 ps 输出。
    }
  }

  const ps = await runCommand('ps', ['-p', pid, '-o', 'comm=']);
  const comm = ps.stdout.trim().split(/\r?\n/)[0]?.trim();
  return comm && comm.length > 0 ? comm : null;
}

/** 平台默认安装目录候选（按优先级排序） */
function getDefaultAppDirCandidates(platform: NodeJS.Platform): string[] {
  if (platform === 'win32') {
    const candidates: string[] = [];
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData && localAppData.trim().length > 0) {
      candidates.push(path.join(localAppData, 'Programs', 'Antigravity'));
      candidates.push(path.join(localAppData, 'Antigravity'));
    }
    const programFiles = process.env.PROGRAMFILES;
    if (programFiles && programFiles.trim().length > 0) {
      candidates.push(path.join(programFiles, 'Antigravity'));
    }
    candidates.push('D:\\Antigravity');
    candidates.push('C:\\Antigravity');
    return candidates;
  }

  if (platform === 'darwin') {
    return ['/Applications/Antigravity.app'];
  }

  return ['/opt/Antigravity', '/usr/lib/antigravity'];
}

/**
 * 按优先级探测 Host App 安装位置：
 * 1. 显式 options.appDir（detectedBy: 'flag'）
 * 2. 当前运行中的 Antigravity 进程路径（detectedBy: 'process'）
 * 3. 平台默认安装目录（detectedBy: 'default-path'）
 *
 * 候选无效时继续尝试下一优先级，全部失败才返回 null。
 */
export async function discoverHostApp(options?: {
  appDir?: string;
  platform?: NodeJS.Platform;
}): Promise<HostAppLocation | null> {
  const platform = options?.platform ?? process.platform;

  const explicitAppDir = options?.appDir?.trim();
  if (explicitAppDir) {
    // 用户显式指定 --app-dir 时绝不静默回退到其他安装目录，避免误改其他实例。
    return probeAppLocation(explicitAppDir, platform, 'flag');
  }

  const runningExecutable = await findRunningProcessExecutable(platform);
  if (runningExecutable) {
    const location = await probeFromExecutable(runningExecutable, platform, 'process');
    if (location) {
      return location;
    }
  }

  for (const candidate of getDefaultAppDirCandidates(platform)) {
    const location = await probeAppLocation(candidate, platform, 'default-path');
    if (location) {
      return location;
    }
  }

  return null;
}

/**
 * 检测 Antigravity 进程是否正在运行。
 * 任何调用失败都安全返回 false。
 */
export async function isHostAppRunning(platform: NodeJS.Platform = process.platform): Promise<boolean> {
  try {
    if (platform === 'win32') {
      const result = await runCommand('tasklist', [
        '/FI',
        'IMAGENAME eq Antigravity.exe',
        '/NH',
      ]);
      return result.stdout.toLowerCase().includes('antigravity.exe');
    }

    const result = await runCommand('pgrep', ['-x', 'Antigravity']);
    return result.code === 0;
  } catch {
    return false;
  }
}

/** 轮询等待进程退出，退出返回 true，超时返回 false。 */
async function waitForProcessExit(platform: NodeJS.Platform, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await isHostAppRunning(platform))) {
      return true;
    }
    await delay(200);
  }
  return !(await isHostAppRunning(platform));
}

/**
 * 关闭运行中的 Host App（若存在），等待进程退出与文件句柄释放。
 * 若超时后进程仍在运行，抛出明确错误以阻止在文件锁定状态下写入 app.asar。
 */
export async function stopHostApp(location: HostAppLocation): Promise<void> {
  const platform = process.platform;
  const executableName = path.basename(location.executablePath) || 'Antigravity';

  try {
    if (platform === 'win32') {
      await runCommand('taskkill', ['/IM', executableName, '/F']);
    } else {
      const processName = path.parse(executableName).name;
      await runCommand('pkill', ['-x', processName]);
    }
  } catch {
    // 关闭命令异常交由下方退出检查兜底。
  }

  const exited = await waitForProcessExit(platform, 5000);
  if (!exited) {
    throw new Error('等待 Antigravity 进程退出超时，已中止写入 app.asar。请手动完全退出后重试。');
  }
  // 额外等待一小段时间，确保系统彻底释放 app.asar 文件句柄。
  await delay(300);
}

/**
 * 以 detached 方式启动 Host App。
 */
export async function launchHostApp(location: HostAppLocation): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    try {
      const child = spawn(location.executablePath, [], {
        detached: true,
        stdio: 'ignore',
        cwd: path.dirname(location.executablePath),
        windowsHide: false,
      });
      child.once('error', (error) => {
        reject(
          new Error(
            `无法启动 Host App：${location.executablePath}（${error instanceof Error ? error.message : String(error)}）`,
          ),
        );
      });
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    } catch (error) {
      reject(
        new Error(
          `无法启动 Host App：${location.executablePath}（${error instanceof Error ? error.message : String(error)}）`,
        ),
      );
    }
  });
}

/**
 * 关闭运行中的 Host App（若存在），短暂等待文件锁释放后 detached 启动。
 */
export async function restartHostApp(location: HostAppLocation): Promise<void> {
  await stopHostApp(location);
  await launchHostApp(location);
}
