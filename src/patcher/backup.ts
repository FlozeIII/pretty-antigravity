import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BackupManifest, BackupRecord } from '../types.js';

const BACKUPS_DIR_NAME = 'backups';
const MANIFEST_FILE_NAME = 'manifest.json';

/** 备份哈希前缀长度（用于生成可读的备份文件名） */
const HASH_PREFIX_LENGTH = 12;

function getBackupsDir(userConfigDir: string): string {
  return path.join(path.resolve(userConfigDir), BACKUPS_DIR_NAME);
}

function getManifestPath(userConfigDir: string): string {
  return path.join(getBackupsDir(userConfigDir), MANIFEST_FILE_NAME);
}

function normalizeHash(hash: string): string {
  return hash.trim().toLowerCase();
}

function normalizePathForCompare(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSamePath(left: string, right: string): boolean {
  return normalizePathForCompare(left) === normalizePathForCompare(right);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** 对从磁盘读出的未知结构做宽松校验，丢弃损坏记录但不影响其他备份。 */
function isBackupRecord(value: unknown): value is BackupRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    isNonEmptyString(record.id) &&
    isNonEmptyString(record.originalSha256) &&
    isNonEmptyString(record.backupFilePath) &&
    isNonEmptyString(record.asarPath) &&
    isNonEmptyString(record.createdAt) &&
    (record.patchedSha256 === undefined || isNonEmptyString(record.patchedSha256)) &&
    (record.loaderVersion === undefined || isNonEmptyString(record.loaderVersion))
  );
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function createEmptyManifest(): BackupManifest {
  return { version: 1, records: [] };
}

/**
 * 流式计算文件 SHA-256，避免一次性将大型 app.asar 读入内存。
 */
export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('error', (error) => reject(error));
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * 读取 BackupManifest。
 * 文件缺失、JSON 损坏或结构非法时返回空清单，避免阻断只读诊断流程。
 */
export async function readBackupManifest(userConfigDir: string): Promise<BackupManifest> {
  const manifestPath = getManifestPath(userConfigDir);
  try {
    const raw = await fs.readFile(manifestPath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createEmptyManifest();
    }
    const recordsRaw = (parsed as { records?: unknown }).records;
    if (!Array.isArray(recordsRaw)) {
      return createEmptyManifest();
    }
    const records = recordsRaw.filter(isBackupRecord);
    return { version: 1, records };
  } catch {
    return createEmptyManifest();
  }
}

/**
 * 原子写入 BackupManifest（先写临时文件再 rename，防止写入中断导致清单损坏）。
 */
export async function writeBackupManifest(
  userConfigDir: string,
  manifest: BackupManifest,
): Promise<void> {
  const backupsDir = getBackupsDir(userConfigDir);
  await fs.mkdir(backupsDir, { recursive: true });
  const manifestPath = getManifestPath(userConfigDir);
  const tempPath = path.join(backupsDir, `.${MANIFEST_FILE_NAME}.${process.pid}.${Date.now()}.tmp`);
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    await fs.rename(tempPath, manifestPath);
  } finally {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
  }
}

/**
 * 将原始 app.asar 完整复制到 User Config Directory 的独立备份区，并登记到 manifest。
 *
 * 备份文件命名为 `<timestamp>-<sha256 前 12 位>.asar`，绝不触碰安装目录中任何
 * 既有的 `app.asar.bak`。
 */
export async function createBackupSnapshot(
  asarPath: string,
  userConfigDir: string,
): Promise<BackupRecord> {
  const resolvedAsarPath = path.resolve(asarPath);
  const originalSha256 = await computeFileSha256(resolvedAsarPath);

  const backupsDir = getBackupsDir(userConfigDir);
  await fs.mkdir(backupsDir, { recursive: true });

  // 时间戳仅保留数字，既便于排序，也避免不同文件系统对特殊字符的兼容问题。
  const timestamp = new Date().toISOString().replace(/\D/g, '');
  const baseName = `${timestamp}-${originalSha256.slice(0, HASH_PREFIX_LENGTH)}`;

  let backupFilePath = path.join(backupsDir, `${baseName}.asar`);
  let suffix = 1;
  while (await pathExists(backupFilePath)) {
    backupFilePath = path.join(backupsDir, `${baseName}-${suffix}.asar`);
    suffix += 1;
  }

  await fs.copyFile(resolvedAsarPath, backupFilePath);

  // 复制完成后再校验一次，避免 Host App 在复制过程中写入导致快照不一致。
  const copiedSha256 = await computeFileSha256(backupFilePath);
  if (normalizeHash(copiedSha256) !== normalizeHash(originalSha256)) {
    await fs.rm(backupFilePath, { force: true }).catch(() => undefined);
    throw new Error(
      `Backup Snapshot 校验失败：备份文件哈希与源 app.asar 不一致（${resolvedAsarPath}）。请关闭 Host App 后重试。`,
    );
  }

  const record: BackupRecord = {
    id: path.basename(backupFilePath, path.extname(backupFilePath)),
    originalSha256,
    backupFilePath,
    asarPath: resolvedAsarPath,
    createdAt: new Date().toISOString(),
  };

  const manifest = await readBackupManifest(userConfigDir);
  manifest.records.push(record);
  await writeBackupManifest(userConfigDir, manifest);

  return record;
}

/** 按原始 app.asar 的 SHA-256 查找 Backup Snapshot。 */
export function findBackupByOriginalHash(
  manifest: BackupManifest,
  sha256: string,
): BackupRecord | undefined {
  const target = normalizeHash(sha256);
  return manifest.records.find((record) => normalizeHash(record.originalSha256) === target);
}

/** 按注入 Loader Patch 后的 SHA-256 查找 Backup Snapshot。 */
export function findBackupByPatchedHash(
  manifest: BackupManifest,
  sha256: string,
): BackupRecord | undefined {
  const target = normalizeHash(sha256);
  return manifest.records.find(
    (record) =>
      typeof record.patchedSha256 === 'string' && normalizeHash(record.patchedSha256) === target,
  );
}

function createdAtTime(record: BackupRecord): number {
  const parsed = Date.parse(record.createdAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * 获取最新的一条 Backup Snapshot。
 * 传入 asarPath 时仅在该安装实例的记录中挑选。
 */
export function getLatestBackup(
  manifest: BackupManifest,
  asarPath?: string,
): BackupRecord | undefined {
  const candidates = asarPath
    ? manifest.records.filter((record) => isSamePath(record.asarPath, asarPath))
    : manifest.records;

  if (candidates.length === 0) {
    return undefined;
  }

  return candidates.reduce((latest, current) =>
    createdAtTime(current) >= createdAtTime(latest) ? current : latest,
  );
}

/**
 * 校验 Backup Snapshot：文件存在且 SHA-256 与记录的 originalSha256 一致。
 */
export async function verifyBackupIntegrity(record: BackupRecord): Promise<boolean> {
  try {
    const stat = await fs.stat(record.backupFilePath);
    if (!stat.isFile()) {
      return false;
    }
    const actualSha256 = await computeFileSha256(record.backupFilePath);
    return normalizeHash(actualSha256) === normalizeHash(record.originalSha256);
  } catch {
    return false;
  }
}
