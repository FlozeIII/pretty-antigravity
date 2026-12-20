import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createPackage,
  createPackageFromStreams,
  createPackageWithOptions,
  getRawHeader,
} from '@electron/asar';
import { createReadStream } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { runApplyCommand } from '../src/commands/apply.js';
import { runDoctorCommand } from '../src/commands/doctor.js';
import { runListCommand } from '../src/commands/list.js';
import { runRestoreCommand } from '../src/commands/restore.js';
import { runUseCommand } from '../src/commands/use.js';
import { computeFileSha256 } from '../src/patcher/backup.js';
import { getConfigFilePath, getUserCssFilePath, getUserThemesDir } from '../src/store/config-store.js';

const ELECTRON_FUSE_SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';

interface SyntheticHostFixture {
  rootDir: string;
  appDir: string;
  resourcesDir: string;
  asarPath: string;
  executablePath: string;
  userConfigDir: string;
  existingThirdPartyBakPath: string;
}

const tempRoots: string[] = [];

async function buildSyntheticAsar(targetAsarPath: string, mainContent: string): Promise<void> {
  const stageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pa-asar-stage-'));
  try {
    await fs.mkdir(path.join(stageDir, 'dist'), { recursive: true });
    await fs.writeFile(
      path.join(stageDir, 'package.json'),
      JSON.stringify({ name: 'antigravity', version: '2.38.0', main: 'dist/main.js' }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(stageDir, 'dist', 'main.js'), mainContent, 'utf8');
    await createPackage(stageDir, targetAsarPath);
  } finally {
    await fs.rm(stageDir, { recursive: true, force: true });
  }
}

async function createSyntheticHostFixture(options?: {
  asarIntegrityEnabled?: boolean;
}): Promise<SyntheticHostFixture> {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pa-fixture-'));
  tempRoots.push(rootDir);

  const appDir = path.join(rootDir, 'Antigravity');
  const resourcesDir = path.join(appDir, 'resources');
  const asarPath = path.join(resourcesDir, 'app.asar');
  const executablePath = path.join(appDir, 'Antigravity.exe');
  const userConfigDir = path.join(rootDir, 'user-config');
  const existingThirdPartyBakPath = path.join(resourcesDir, 'app.asar.bak');

  await fs.mkdir(resourcesDir, { recursive: true });
  await buildSyntheticAsar(asarPath, 'console.log("synthetic-antigravity-main-v1");\n');

  // 模拟安装目录中已存在的第三方 app.asar.bak（必须绝不被触碰或覆盖）
  await fs.writeFile(existingThirdPartyBakPath, 'THIRD_PARTY_BAK_DO_NOT_TOUCH', 'utf8');

  // 构造带 Electron Fuse 哨兵的模拟可执行文件
  const fuseFlag = options?.asarIntegrityEnabled ? '1' : '0';
  const fusePayload = Buffer.concat([
    Buffer.from('MZ-FAKE-ELECTRON-BIN-'),
    Buffer.from(ELECTRON_FUSE_SENTINEL, 'ascii'),
    Buffer.from([1, 9]), // version=1, count=9
    Buffer.from(`1011${fuseFlag}0011`, 'ascii'), // index 4 = EnableEmbeddedAsarIntegrityValidation
  ]);
  await fs.writeFile(executablePath, fusePayload);

  return {
    rootDir,
    appDir,
    resourcesDir,
    asarPath,
    executablePath,
    userConfigDir,
    existingThirdPartyBakPath,
  };
}

afterEach(async () => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('Seam 1: CLI / Core Command 端到端集成测试', () => {
  it('支持 apply → 幂等重复 apply → 模拟 Host App 更新重注入 → 无损 restore，且绝不触碰已有 app.asar.bak', async () => {
    const fx = await createSyntheticHostFixture({ asarIntegrityEnabled: false });
    const originalSha = await computeFileSha256(fx.asarPath);

    // 1. 首次 apply
    const first = await runApplyCommand({
      appDir: fx.appDir,
      userConfigDir: fx.userConfigDir,
      skipProcessCheck: true,
    });
    expect(first.patch.status).toBe('applied');
    expect(first.patch.backupRecord.originalSha256).toBe(originalSha);
    expect(first.patch.patchedSha256).not.toBe(originalSha);

    // 确认第三方 app.asar.bak 完好无损
    const bakContent = await fs.readFile(fx.existingThirdPartyBakPath, 'utf8');
    expect(bakContent).toBe('THIRD_PARTY_BAK_DO_NOT_TOUCH');

    // 2. 幂等重复 apply
    const second = await runApplyCommand({
      appDir: fx.appDir,
      userConfigDir: fx.userConfigDir,
      skipProcessCheck: true,
    });
    expect(second.patch.status).toBe('already-up-to-date');

    // 3. doctor 检查应报告已注入、备份有效、无警告
    const doc1 = await runDoctorCommand({
      appDir: fx.appDir,
      userConfigDir: fx.userConfigDir,
      skipProcessCheck: true,
    });
    expect(doc1.patch?.isPatched).toBe(true);
    expect(doc1.latestBackupValid).toBe(true);
    expect(doc1.activeCssExists).toBe(true);
    expect(doc1.warnings).toHaveLength(0);

    // 4. 模拟 Host App 自动更新覆盖 app.asar
    await buildSyntheticAsar(fx.asarPath, 'console.log("synthetic-antigravity-main-v2-updated");\n');
    const updatedOriginalSha = await computeFileSha256(fx.asarPath);
    expect(updatedOriginalSha).not.toBe(originalSha);

    const docAfterUpdate = await runDoctorCommand({
      appDir: fx.appDir,
      userConfigDir: fx.userConfigDir,
      skipProcessCheck: true,
    });
    expect(docAfterUpdate.patch?.hostUpdatedSincePatch).toBe(true);

    const reApplied = await runApplyCommand({
      appDir: fx.appDir,
      userConfigDir: fx.userConfigDir,
      skipProcessCheck: true,
    });
    expect(reApplied.patch.status).toBe('re-applied-after-host-update');
    expect(reApplied.patch.backupRecord.originalSha256).toBe(updatedOriginalSha);

    // 5. restore 无损还原到最新版本原始字节
    const restored = await runRestoreCommand({
      appDir: fx.appDir,
      userConfigDir: fx.userConfigDir,
      skipProcessCheck: true,
    });
    expect(restored.restore.status).toBe('restored');
    expect(restored.restore.verifiedSha256).toBe(updatedOriginalSha);
    expect(await computeFileSha256(fx.asarPath)).toBe(updatedOriginalSha);
  });

  it('当检测到 ASAR Integrity Fuse 启用时，apply 拒绝写入并保持原始 app.asar 不变', async () => {
    const fx = await createSyntheticHostFixture({ asarIntegrityEnabled: true });
    const originalSha = await computeFileSha256(fx.asarPath);

    await expect(
      runApplyCommand({
        appDir: fx.appDir,
        userConfigDir: fx.userConfigDir,
        skipProcessCheck: true,
      }),
    ).rejects.toThrow(/EnableEmbeddedAsarIntegrityValidation/);

    expect(await computeFileSha256(fx.asarPath)).toBe(originalSha);
  });

  it('支持 list、单主题切换、明暗双主题联动编译，以及 5 层编译管道覆写优先级', async () => {
    const fx = await createSyntheticHostFixture();

    // 列出内置 3 套 Theme Pack
    const listed = await runListCommand({ userConfigDir: fx.userConfigDir });
    const ids = listed.themes.map((t) => t.pack.manifest.id);
    expect(ids).toEqual(expect.arrayContaining(['arc', 'catppuccin-latte', 'catppuccin-mocha']));

    // 写入 config.json 覆写项与 user.css
    await fs.writeFile(
      getConfigFilePath(fx.userConfigDir),
      JSON.stringify(
        {
          mode: 'single',
          activeTheme: 'arc',
          overrides: {
            fontFamily: '"LXGW WenKai", sans-serif',
            fontSize: 15,
            chatMaxWidth: '920px',
          },
        },
        null,
        2,
      ),
      'utf8',
    );
    await fs.writeFile(
      getUserCssFilePath(fx.userConfigDir),
      'body { --pa-user-override-marker: 1; }\n',
      'utf8',
    );

    // 切换到 arc 并验证 5 层顺序
    const usedSingle = await runUseCommand({
      theme: 'arc',
      userConfigDir: fx.userConfigDir,
    });
    expect(usedSingle.compiled.mode).toBe('single');
    const activeCss = await fs.readFile(path.join(fx.userConfigDir, 'active.css'), 'utf8');

    const idxLayer1 = activeCss.indexOf('Layer 1: Pretty Antigravity Base Selector Mapping');
    const idxLayer2 = activeCss.indexOf('Layer 2: Theme Pack Tokens (arc@');
    const idxLayer3 = activeCss.indexOf('Layer 3: Theme Pack custom.css (arc)');
    const idxLayer4 = activeCss.indexOf('Layer 4: User Overrides (config.json)');
    const idxLayer5 = activeCss.indexOf('Layer 5: User Overrides (user.css)');

    expect(idxLayer1).toBeGreaterThan(-1);
    expect(idxLayer2).toBeGreaterThan(idxLayer1);
    expect(idxLayer3).toBeGreaterThan(idxLayer2);
    expect(idxLayer4).toBeGreaterThan(idxLayer3);
    expect(idxLayer5).toBeGreaterThan(idxLayer4);
    expect(activeCss).toContain('--pa-font-sans: "LXGW WenKai", sans-serif;');
    expect(activeCss).toContain('--pa-user-override-marker: 1;');

    // 切换到明暗自动联动（light=catppuccin-latte, dark=catppuccin-mocha）
    const usedAuto = await runUseCommand({
      light: 'catppuccin-latte',
      dark: 'catppuccin-mocha',
      userConfigDir: fx.userConfigDir,
    });
    expect(usedAuto.compiled.mode).toBe('auto');
    expect(usedAuto.compiled.lightCssFile).toBe('active-light.css');
    expect(usedAuto.compiled.darkCssFile).toBe('active-dark.css');

    const lightCss = await fs.readFile(path.join(fx.userConfigDir, 'active-light.css'), 'utf8');
    const darkCss = await fs.readFile(path.join(fx.userConfigDir, 'active-dark.css'), 'utf8');
    expect(lightCss).toContain('color-scheme: light;');
    expect(darkCss).toContain('color-scheme: dark;');
  });

  it('当用户目录中存在非法 theme.json 时，返回清晰可读的 Schema 校验错误', async () => {
    const fx = await createSyntheticHostFixture();
    const brokenThemeDir = path.join(getUserThemesDir(fx.userConfigDir), 'broken-theme');
    await fs.mkdir(brokenThemeDir, { recursive: true });
    await fs.writeFile(
      path.join(brokenThemeDir, 'theme.json'),
      JSON.stringify({ id: 'INVALID ID', name: '', appearance: 'neon', tokens: {} }),
      'utf8',
    );

    await expect(runListCommand({ userConfigDir: fx.userConfigDir })).rejects.toThrow(
      /Theme Pack 校验失败/,
    );
  });

  it('显式传入无效的 --app-dir 时直接报错，绝不静默回退到本机其他安装目录', async () => {
    const fx = await createSyntheticHostFixture();
    const invalidDir = path.join(fx.rootDir, 'definitely-not-installed');

    await expect(
      runApplyCommand({
        appDir: invalidDir,
        userConfigDir: fx.userConfigDir,
        skipProcessCheck: true,
      }),
    ).rejects.toThrow(/未自动发现 Antigravity 2\.0 安装目录/);
  });

  it('重打包严格保留原有 app.asar.unpacked 布局，且不跨安装实例误还原', async () => {
    const fx = await createSyntheticHostFixture();

    // 构造一个带 unpacked 原生模块的真实 app.asar + app.asar.unpacked
    const stageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pa-unpacked-stage-'));
    try {
      await fs.mkdir(path.join(stageDir, 'dist'), { recursive: true });
      await fs.mkdir(path.join(stageDir, 'node_modules', 'native-addon'), { recursive: true });
      await fs.writeFile(
        path.join(stageDir, 'package.json'),
        JSON.stringify({ name: 'antigravity', version: '2.38.0', main: 'dist/main.js' }),
        'utf8',
      );
      await fs.writeFile(path.join(stageDir, 'dist', 'main.js'), 'console.log("main");\n', 'utf8');
      await fs.writeFile(
        path.join(stageDir, 'node_modules', 'native-addon', 'binding.node'),
        'FAKE_NATIVE_BINARY',
        'utf8',
      );
      await createPackageWithOptions(stageDir, fx.asarPath, {
        unpackDir: 'node_modules/native-addon',
      });
    } finally {
      await fs.rm(stageDir, { recursive: true, force: true });
    }

    const res = await runApplyCommand({
      appDir: fx.appDir,
      userConfigDir: fx.userConfigDir,
      skipProcessCheck: true,
    });
    expect(res.patch.status).toBe('applied');

    // 验证重打包后的 header 中 native-addon 依然标记为 unpacked: true
    const header = getRawHeader(fx.asarPath).header as {
      files: Record<string, { files?: Record<string, { unpacked?: boolean }> }>;
    };
    expect(header.files.node_modules?.files?.['native-addon']?.unpacked).toBe(true);

    // 验证另一套安装实例无对应记录时，restore 严格拒绝跨实例还原
    const fxOther = await createSyntheticHostFixture();
    await expect(
      runRestoreCommand({
        appDir: fxOther.appDir,
        userConfigDir: fx.userConfigDir,
        skipProcessCheck: true,
      }),
    ).rejects.toThrow(/拒绝跨实例还原/);
  });

  it('精确保留「仅文件级 unpacked: true、父目录未设 unpacked」的深层 unpacked 布局', async () => {
    const fx = await createSyntheticHostFixture();
    const stageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pa-file-unpacked-'));
    try {
      await fs.mkdir(path.join(stageDir, 'dist'), { recursive: true });
      await fs.mkdir(path.join(stageDir, 'node_modules', 'chrome-devtools-mcp', 'build'), {
        recursive: true,
      });
      const pkgPath = path.join(stageDir, 'package.json');
      const mainPath = path.join(stageDir, 'dist', 'main.js');
      const unpackedFilePath = path.join(
        stageDir,
        'node_modules',
        'chrome-devtools-mcp',
        'build',
        'index.js',
      );
      await fs.writeFile(
        pkgPath,
        JSON.stringify({ name: 'antigravity', version: '2.39.0', main: 'dist/main.js' }),
        'utf8',
      );
      await fs.writeFile(mainPath, 'console.log("main-v2.39");\n', 'utf8');
      await fs.writeFile(unpackedFilePath, 'module.exports = {};\n', 'utf8');

      await createPackageFromStreams(fx.asarPath, [
        { type: 'directory', path: 'dist', unpacked: false },
        { type: 'directory', path: 'node_modules', unpacked: false },
        { type: 'directory', path: 'node_modules/chrome-devtools-mcp', unpacked: false },
        { type: 'directory', path: 'node_modules/chrome-devtools-mcp/build', unpacked: false },
        {
          type: 'file',
          path: 'package.json',
          unpacked: false,
          stat: await fs.lstat(pkgPath),
          streamGenerator: () => createReadStream(pkgPath),
        },
        {
          type: 'file',
          path: 'dist/main.js',
          unpacked: false,
          stat: await fs.lstat(mainPath),
          streamGenerator: () => createReadStream(mainPath),
        },
        {
          type: 'file',
          path: 'node_modules/chrome-devtools-mcp/build/index.js',
          unpacked: true,
          stat: await fs.lstat(unpackedFilePath),
          streamGenerator: () => createReadStream(unpackedFilePath),
        },
      ]);
    } finally {
      await fs.rm(stageDir, { recursive: true, force: true });
    }

    const res = await runApplyCommand({
      appDir: fx.appDir,
      userConfigDir: fx.userConfigDir,
      skipProcessCheck: true,
    });
    expect(res.patch.status).toBe('applied');

    const header = getRawHeader(fx.asarPath).header as {
      files: Record<string, any>;
    };
    expect(
      header.files.node_modules.files['chrome-devtools-mcp'].files.build.files['index.js'].unpacked,
    ).toBe(true);
  });

  it('font-only 模式仅输出字体覆写与 user.css，绝不覆盖官方 /theme 配色变量', async () => {
    const fx = await createSyntheticHostFixture();
    await runListCommand({ userConfigDir: fx.userConfigDir });

    await fs.writeFile(
      getConfigFilePath(fx.userConfigDir),
      JSON.stringify(
        {
          mode: 'single',
          activeTheme: 'font-only',
          overrides: {
            monoFontFamily: '"Maple Mono NF CN", monospace',
          },
        },
        null,
        2,
      ),
      'utf8',
    );
    await fs.writeFile(
      getUserCssFilePath(fx.userConfigDir),
      'code { font-feature-settings: "calt" 1; }\n',
      'utf8',
    );

    const used = await runUseCommand({
      theme: 'font-only',
      userConfigDir: fx.userConfigDir,
    });
    expect(used.compiled.activeTheme).toBe('font-only');

    const activeCss = await fs.readFile(path.join(fx.userConfigDir, 'active.css'), 'utf8');
    expect(activeCss).toContain('--pa-font-mono: "Maple Mono NF CN", monospace;');
    expect(activeCss).toContain('font-feature-settings: "calt" 1;');
    expect(activeCss).not.toContain('--pa-bg-canvas');
    expect(activeCss).not.toContain('background-color');
  });
});
