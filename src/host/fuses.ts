import fs from 'node:fs/promises';
import type { FuseCheckResult } from '../types.js';

/** Electron Fuse 哨兵字符串（固定 32 字节 ASCII） */
export const ELECTRON_FUSE_SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';

/**
 * Fuse Wire 布局（相对哨兵起始位置）：
 * - [0, 32)  哨兵字符串
 * - [32]     Fuse 版本号
 * - [33]     Fuse 数量
 * - [34, 34 + count) 每个 Fuse 的状态字节（ASCII '0' / '1'）
 */
const SENTINEL_BYTES = Buffer.from(ELECTRON_FUSE_SENTINEL, 'ascii');
const FUSE_VERSION_OFFSET = SENTINEL_BYTES.length;
const FUSE_COUNT_OFFSET = FUSE_VERSION_OFFSET + 1;
const FUSE_VALUES_OFFSET = FUSE_COUNT_OFFSET + 1;

/**
 * EnableEmbeddedAsarIntegrityValidation 在 Electron 内置 Fuse 列表中的索引。
 * 顺序：RunAsNode, EnableCookieEncryption, EnableNodeOptionsEnvironmentVariable,
 * EnableNodeCliInspectArguments, EnableEmbeddedAsarIntegrityValidation, ...
 */
const ASAR_INTEGRITY_FUSE_INDEX = 4;

/** 状态字节为 ASCII '0' / '1'，减去 '0'（48）得到数值 0 / 1 */
const ASCII_ZERO = 48;

/**
 * 读取 Host App 可执行文件，解析 Electron Fuse 状态。
 *
 * 若可执行文件中不存在 Fuse 哨兵，则返回 found: false 且 asarIntegrityEnabled: false。
 * 读取文件失败时抛出带上下文的中文错误，由上层 CLI 决定如何提示。
 */
export async function checkElectronFuses(executablePath: string): Promise<FuseCheckResult> {
  let buffer: Buffer;
  try {
    buffer = await fs.readFile(executablePath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`无法读取可执行文件以检测 Electron Fuse：${executablePath}（${message}）`);
  }

  const sentinelIndex = buffer.indexOf(SENTINEL_BYTES);
  if (sentinelIndex === -1) {
    return { found: false, asarIntegrityEnabled: false };
  }

  const versionIndex = sentinelIndex + FUSE_VERSION_OFFSET;
  if (versionIndex >= buffer.length) {
    // 哨兵位于文件末尾，缺少版本与数量字节，视为结构不完整。
    return { found: true, asarIntegrityEnabled: false, rawValues: [] };
  }

  const fuseVersion = buffer[versionIndex];

  const countIndex = sentinelIndex + FUSE_COUNT_OFFSET;
  if (countIndex >= buffer.length) {
    return { found: true, fuseVersion, asarIntegrityEnabled: false, rawValues: [] };
  }

  const fuseCount = buffer[countIndex];
  const rawValues: number[] = [];
  const valuesStart = sentinelIndex + FUSE_VALUES_OFFSET;

  for (let index = 0; index < fuseCount; index += 1) {
    const byteIndex = valuesStart + index;
    if (byteIndex >= buffer.length) {
      break;
    }
    rawValues.push(buffer[byteIndex] - ASCII_ZERO);
  }

  return {
    found: true,
    fuseVersion,
    asarIntegrityEnabled: rawValues[ASAR_INTEGRITY_FUSE_INDEX] === 1,
    rawValues,
  };
}
