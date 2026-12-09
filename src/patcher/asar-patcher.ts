import {
  type AsarStreamType,
  createPackage,
  createPackageFromStreams,
  extractAll,
  extractFile,
  getRawHeader,
} from '@electron/asar';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  ApplyPatchResult,
  BackupManifest,
  BackupRecord,
  PatchInspection,
  RestorePatchResult,
} from '../types.js';
import {
  computeFileSha256,
  createBackupSnapshot,
  findBackupByOriginalHash,
  findBackupByPatchedHash,
  getLatestBackup,
  readBackupManifest,
  verifyBackupIntegrity,
  writeBackupManifest,
} from './backup.js';
import {
  generateLoaderSource,
  LOADER_FILE_NAME,
  LOADER_VERSION,
  MAIN_MARKER_END,
  MAIN_MARKER_START,
} from './loader-source.js';

/** Host App 主进程入口在 app.asar 内的相对路径 */
const MAIN_JS_ENTRY = 'dist/main.js';

function normalizeHash(hash: string): string {
  return hash.trim().toLowerCase();
}

function sameAsarPath(left: string, right: string): boolean {
  const leftResolved = path.resolve(left);
  const rightResolved = path.resolve(right);
  if (process.platform === 'win32') {
    return leftResolved.toLowerCase() === rightResolved.toLowerCase();
  }
  return leftResolved === rightResolved;
}

/** 读取 app.asar 内的 dist/main.js；缺失或损坏时返回 null。 */
function readPackagedMainJs(asarPath: string): string | null {
  try {
    return extractFile(asarPath, MAIN_JS_ENTRY).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * 追加到 dist/main.js 末尾的幂等补丁块。
 * 使用起止 marker 包裹 require，便于检测与清理。
 */
function buildPatchBlock(): string {
  return [
    '',
    MAIN_MARKER_START,
    'try {',
    "  require('./pretty-antigravity-loader.cjs');",
    '} catch (error) {',
    "  console.warn('[pretty-antigravity] Loader Patch 加载失败', error);",
    '}',
    MAIN_MARKER_END,
    '',
  ].join('\n');
}

interface UnpackedLayout {
  unpackedDirs: Set<string>;
  unpackedFiles: Set<string>;
}

/**
 * 扫描原始 app.asar header，提取所有 unpacked 目录与文件的 POSIX 相对路径集合，
 * 以便重打包时通过 createPackageFromStreams 逐条 1:1 保留原始 unpacked 布局
 * （彻底规避 minimatch 对绝对路径与大批量文件路径匹配失效的问题）。
 */
function collectUnpackedLayout(asarPath: string): UnpackedLayout {
  const { header } = getRawHeader(asarPath);
  const unpackedDirs = new Set<string>();
  const unpackedFiles = new Set<string>();

  function walk(node: Record<string, unknown>, relPath: string, insideUnpackedDir: boolean): void {
    const files = node.files as Record<string, Record<string, unknown>> | undefined;
    if (files) {
      const dirIsUnpacked = node.unpacked === true || insideUnpackedDir;
      if (dirIsUnpacked && relPath.length > 0) {
        unpackedDirs.add(relPath);
      }
      for (const [name, child] of Object.entries(files)) {
        const childPath = relPath ? `${relPath}/${name}` : name;
        walk(child, childPath, dirIsUnpacked);
      }
      return;
    }

    if (node.unpacked === true || insideUnpackedDir) {
      unpackedFiles.add(relPath);
    }
  }

  walk(header as unknown as Record<string, unknown>, '', false);
  return { unpackedDirs, unpackedFiles };
}

/**
 * 递归遍历解包目录，生成供 createPackageFromStreams 使用的有序条目列表，
 * 精准保留每个目录与文件的原始 unpacked 标志。
 */
async function collectAsarStreams(
  rootDir: string,
  layout: UnpackedLayout,
): Promise<AsarStreamType[]> {
  const streams: AsarStreamType[] = [];

  async function walk(currentDir: string, relDir: string): Promise<void> {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const absPath = path.join(currentDir, entry.name);
      const relPosix = relDir ? `${relDir}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        streams.push({
          type: 'directory',
          path: relPosix,
          unpacked: layout.unpackedDirs.has(relPosix),
        });
        await walk(absPath, relPosix);
      } else if (entry.isSymbolicLink()) {
        const stat = await fs.lstat(absPath);
        const symlink = await fs.readlink(absPath);
        streams.push({
          type: 'link',
          path: relPosix,
          symlink,
          unpacked: layout.unpackedFiles.has(relPosix),
          stat,
          streamGenerator: () => createReadStream(absPath),
        });
      } else if (entry.isFile()) {
        const stat = await fs.lstat(absPath);
        streams.push({
          type: 'file',
          path: relPosix,
          unpacked: layout.unpackedFiles.has(relPosix),
          stat,
          streamGenerator: () => createReadStream(absPath),
        });
      }
    }
  }

  await walk(rootDir, '');
  return streams;
}

/**
 * 解包源 asar，写入独立 Loader 模块，并在 dist/main.js 末尾追加 Loader Patch，
 * 最后保留原始 unpacked 布局重新打包为 outputAsarPath。
 */
async function buildPatchedAsar(
  sourceAsarPath: string,
  outputAsarPath: string,
  userConfigDir: string,
): Promise<void> {
  const originalUnpacked = collectUnpackedLayout(sourceAsarPath);
  const extractDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pretty-antigravity-'));
  const tempUnpackedDir = `${outputAsarPath}.unpacked`;
  try {
    extractAll(sourceAsarPath, extractDir);

    const distDir = path.join(extractDir, 'dist');
    await fs.mkdir(distDir, { recursive: true });

    const loaderPath = path.join(distDir, LOADER_FILE_NAME);
    await fs.writeFile(loaderPath, generateLoaderSource({ userConfigDir }), 'utf8');

    const mainJsPath = path.join(distDir, 'main.js');
    let mainSource: string;
    try {
      mainSource = await fs.readFile(mainJsPath, 'utf8');
    } catch {
      throw new Error(`app.asar 中缺少主进程入口 ${MAIN_JS_ENTRY}，无法注入 Loader Patch。`);
    }

    // 幂等：已存在 marker 时不重复追加。
    if (!mainSource.includes(MAIN_MARKER_START)) {
      await fs.appendFile(mainJsPath, buildPatchBlock(), 'utf8');
    }

    if (originalUnpacked.unpackedDirs.size > 0 || originalUnpacked.unpackedFiles.size > 0) {
      const streams = await collectAsarStreams(extractDir, originalUnpacked);
      await createPackageFromStreams(outputAsarPath, streams);
    } else {
      await createPackage(extractDir, outputAsarPath);
    }

    // 替换线上文件前做结构自检：验证 marker、Loader 模块与 unpacked 布局未丢失。
    const repackedMainJs = readPackagedMainJs(outputAsarPath);
    if (repackedMainJs === null || !repackedMainJs.includes(MAIN_MARKER_START)) {
      throw new Error('重新打包后的 app.asar 未包含 Loader Patch 标记，已中止替换。');
    }
    try {
      extractFile(outputAsarPath, `dist/${LOADER_FILE_NAME}`);
    } catch {
      throw new Error('重新打包后的 app.asar 中缺少 Loader 模块，已中止替换。');
    }
    if (originalUnpacked.unpackedFiles.size > 0) {
      const repackedUnpacked = collectUnpackedLayout(outputAsarPath);
      if (repackedUnpacked.unpackedFiles.size < originalUnpacked.unpackedFiles.size) {
        throw new Error(
          `重新打包后的 app.asar 丢失了原有的 unpacked 布局（原 ${originalUnpacked.unpackedFiles.size}，现 ${repackedUnpacked.unpackedFiles.size}），已中止替换。`,
        );
      }
    }
  } finally {
    await fs.rm(extractDir, { recursive: true, force: true }).catch(() => undefined);
    // 清理临时打包产生的 .tmp.unpacked（线上原始 app.asar.unpacked 保持原样不触碰）
    await fs.rm(tempUnpackedDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * 原子覆盖 targetPath：
 * - 优先使用 fs.rename（同盘符原子替换）；
 * - 仅在跨盘符（EXDEV）时回退 copyFile + 删除临时文件；
 * - 遇到 EPERM / EACCES / EBUSY（文件被占用）时绝不截断覆盖，直接抛错保护 app.asar。
 */
async function replaceFile(sourcePath: string, targetPath: string): Promise<void> {
  try {
    await fs.rename(sourcePath, targetPath);
    return;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EXDEV') {
      await fs.copyFile(sourcePath, targetPath);
      await fs.rm(sourcePath, { force: true });
      return;
    }
    if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
      throw new Error(
        `目标文件被占用或无写入权限（${code}）：${targetPath}。请确认 Antigravity 已完全退出后重试。`,
      );
    }
    throw error;
  }
}

/**
 * 从 sourceAsarPath 构建注入后的 asar，替换 targetAsarPath，并返回新文件的 SHA-256。
 */
async function patchAsarFromSource(
  sourceAsarPath: string,
  targetAsarPath: string,
  userConfigDir: string,
): Promise<string> {
  const tempAsarPath = path.join(
    path.dirname(targetAsarPath),
    `.${path.basename(targetAsarPath)}.pretty-antigravity.${process.pid}.${Date.now()}.tmp`,
  );

  try {
    await buildPatchedAsar(sourceAsarPath, tempAsarPath, userConfigDir);
    await replaceFile(tempAsarPath, targetAsarPath);
    return await computeFileSha256(targetAsarPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`写入 Loader Patch 到 app.asar 失败：${targetAsarPath}（${message}）`);
  } finally {
    await fs.rm(tempAsarPath, { force: true }).catch(() => undefined);
  }
}

/** 若 manifest 中已有同一原始 asar 的有效快照则复用，避免重复归档。 */
async function findReusableSnapshot(
  manifest: BackupManifest,
  sha256: string,
  asarPath: string,
): Promise<BackupRecord | undefined> {
  const targetHash = normalizeHash(sha256);
  const candidates = manifest.records.filter(
    (record) =>
      normalizeHash(record.originalSha256) === targetHash && sameAsarPath(record.asarPath, asarPath),
  );

  for (const record of candidates) {
    if (await verifyBackupIntegrity(record)) {
      return record;
    }
  }
  return undefined;
}

/** 将新的 patchedSha256 / loaderVersion 写回 manifest 中的对应记录。 */
async function persistPatchedRecord(
  userConfigDir: string,
  record: BackupRecord,
  patchedSha256: string,
): Promise<BackupRecord> {
  const manifest = await readBackupManifest(userConfigDir);
  let target = manifest.records.find((item) => item.id === record.id);

  if (!target) {
    target = { ...record };
    manifest.records.push(target);
  }

  target.patchedSha256 = patchedSha256;
  target.loaderVersion = LOADER_VERSION;
  await writeBackupManifest(userConfigDir, manifest);
  return target;
}

/** 基于 Backup Snapshot 中的原始干净 asar 重新注入当前版本 Loader。 */
async function reapplyFromBackup(
  asarPath: string,
  userConfigDir: string,
  record: BackupRecord,
): Promise<BackupRecord> {
  if (!(await verifyBackupIntegrity(record))) {
    throw new Error(
      `Backup Snapshot 校验失败，无法基于原始副本重新注入 Loader Patch：${record.backupFilePath}`,
    );
  }

  const patchedSha256 = await patchAsarFromSource(record.backupFilePath, asarPath, userConfigDir);
  return persistPatchedRecord(userConfigDir, record, patchedSha256);
}

/**
 * 诊断当前 app.asar 的 Patch 状态。
 */
export async function inspectAsarPatch(
  asarPath: string,
  userConfigDir: string,
): Promise<PatchInspection> {
  const resolvedAsarPath = path.resolve(asarPath);
  const currentSha256 = await computeFileSha256(resolvedAsarPath);
  const manifest = await readBackupManifest(userConfigDir);

  const matchedPatched = findBackupByPatchedHash(manifest, currentSha256);
  const matchedOriginal = findBackupByOriginalHash(manifest, currentSha256);
  const mainSource = readPackagedMainJs(resolvedAsarPath);
  const hasMarker = mainSource !== null && mainSource.includes(MAIN_MARKER_START);

  const hadAnyPatch = manifest.records.some(
    (record) =>
      typeof record.patchedSha256 === 'string' && record.patchedSha256.trim().length > 0,
  );

  return {
    isPatched: matchedPatched !== undefined || hasMarker,
    currentSha256,
    matchedBackup: matchedPatched ?? matchedOriginal,
    hostUpdatedSincePatch:
      hadAnyPatch && matchedPatched === undefined && matchedOriginal === undefined && !hasMarker,
    loaderVersion: matchedPatched?.loaderVersion,
  };
}

/**
 * 应用 Loader Patch（幂等、可升级、可感知 Host App 更新）。
 *
 * 状态约定：
 * - `already-up-to-date`：当前 app.asar 哈希命中已注入记录且 Loader 版本一致。
 * - `upgraded`：当前 app.asar 已注入旧版本 Loader，基于原始快照升级。
 * - `re-applied-after-host-update`：Host App 更新覆盖了 app.asar，重新归档并注入。
 * - `applied`：首次安装。
 */
export async function applyAsarPatch(options: {
  asarPath: string;
  userConfigDir: string;
}): Promise<ApplyPatchResult> {
  const asarPath = path.resolve(options.asarPath);
  const userConfigDir = path.resolve(options.userConfigDir);

  const currentSha256 = await computeFileSha256(asarPath);
  const manifest = await readBackupManifest(userConfigDir);

  // 1) 当前哈希命中某次注入后的哈希：幂等或升级。
  const matchedPatched = findBackupByPatchedHash(manifest, currentSha256);
  if (matchedPatched) {
    if (matchedPatched.loaderVersion === LOADER_VERSION) {
      return {
        status: 'already-up-to-date',
        loaderVersion: LOADER_VERSION,
        backupRecord: matchedPatched,
        patchedSha256: currentSha256,
      };
    }

    const upgradedRecord = await reapplyFromBackup(asarPath, userConfigDir, matchedPatched);
    return {
      status: 'upgraded',
      loaderVersion: LOADER_VERSION,
      backupRecord: upgradedRecord,
      patchedSha256: upgradedRecord.patchedSha256 ?? currentSha256,
    };
  }

  // 2) 哈希未知但 main.js 已含 marker（例如 manifest 丢失或被其他工具改动）：
  //    绝不把已注入的 asar 当作原始快照，基于同路径最新有效备份恢复后重新注入。
  const currentMainSource = readPackagedMainJs(asarPath);
  const currentHasMarker = currentMainSource !== null && currentMainSource.includes(MAIN_MARKER_START);
  if (currentHasMarker) {
    const fallbackRecord = getLatestBackup(manifest, asarPath);
    if (!fallbackRecord) {
      throw new Error(
        '检测到 app.asar 已包含 Loader Patch，但备份清单中没有该安装实例可用的 Backup Snapshot，无法安全重新注入。请先确认 User Config Directory 中的备份是否完整。',
      );
    }
    const recoveredRecord = await reapplyFromBackup(asarPath, userConfigDir, fallbackRecord);
    return {
      status: 'upgraded',
      loaderVersion: LOADER_VERSION,
      backupRecord: recoveredRecord,
      patchedSha256: recoveredRecord.patchedSha256 ?? currentSha256,
    };
  }

  // 3) 首次安装或 Host App 更新覆盖了 app.asar。
  const hadPreviousPatch = manifest.records.some(
    (record) =>
      typeof record.patchedSha256 === 'string' && record.patchedSha256.trim().length > 0,
  );

  let backupRecord = await findReusableSnapshot(manifest, currentSha256, asarPath);
  if (!backupRecord) {
    backupRecord = await createBackupSnapshot(asarPath, userConfigDir);
  }

  const patchedSha256 = await patchAsarFromSource(asarPath, asarPath, userConfigDir);
  const updatedRecord = await persistPatchedRecord(userConfigDir, backupRecord, patchedSha256);

  return {
    status: hadPreviousPatch ? 're-applied-after-host-update' : 'applied',
    loaderVersion: LOADER_VERSION,
    backupRecord: updatedRecord,
    patchedSha256,
  };
}

/**
 * 校验 Backup Snapshot 完整性并将原始 app.asar 覆盖写回目标路径。
 */
export async function restoreAsarPatch(options: {
  asarPath: string;
  userConfigDir: string;
}): Promise<RestorePatchResult> {
  const asarPath = path.resolve(options.asarPath);
  const userConfigDir = path.resolve(options.userConfigDir);

  const manifest = await readBackupManifest(userConfigDir);
  if (manifest.records.length === 0) {
    throw new Error('未找到任何 Backup Snapshot，无法还原 Host App。');
  }

  const record = getLatestBackup(manifest, asarPath);
  if (!record) {
    throw new Error(`未找到匹配当前安装实例（${asarPath}）的 Backup Snapshot，已拒绝跨实例还原。`);
  }

  if (!(await verifyBackupIntegrity(record))) {
    throw new Error(
      `Backup Snapshot 完整性校验失败，拒绝还原：${record.backupFilePath}（记录哈希 ${record.originalSha256}）`,
    );
  }

  const tempPath = path.join(
    path.dirname(asarPath),
    `.${path.basename(asarPath)}.restore.${process.pid}.${Date.now()}.tmp`,
  );

  try {
    await fs.copyFile(record.backupFilePath, tempPath);

    const tempSha256 = await computeFileSha256(tempPath);
    if (normalizeHash(tempSha256) !== normalizeHash(record.originalSha256)) {
      throw new Error('备份文件在还原过程中发生变化，已中止写入 app.asar。');
    }

    await replaceFile(tempPath, asarPath);
  } finally {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
  }

  const verifiedSha256 = await computeFileSha256(asarPath);
  if (normalizeHash(verifiedSha256) !== normalizeHash(record.originalSha256)) {
    throw new Error(`还原后 app.asar 哈希与 Backup Snapshot 记录不一致：${asarPath}`);
  }

  return {
    status: 'restored',
    restoredFrom: record,
    verifiedSha256,
  };
}
