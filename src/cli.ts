#!/usr/bin/env node
import { Command } from 'commander';
import { runApplyCommand } from './commands/apply.js';
import { runDoctorCommand } from './commands/doctor.js';
import { runListCommand } from './commands/list.js';
import { runRestoreCommand } from './commands/restore.js';
import { runUseCommand } from './commands/use.js';

const program = new Command();

program
  .name('pretty-antigravity')
  .description('面向 Antigravity 2.0 桌面端的开源主题引擎与 CLI 工具')
  .version('0.1.0');

program
  .command('apply')
  .description('备份原始 app.asar，注入轻量主进程 Loader Patch 并编译当前主题')
  .option('--app-dir <path>', '手动指定 Antigravity 2.0 安装目录')
  .option('--theme <id>', '同时切换到指定 Theme Pack')
  .option('--restart', '若检测到 Host App 正在运行，尝试自动重启以应用补丁', false)
  .action(async (opts: { appDir?: string; theme?: string; restart?: boolean }) => {
    const result = await runApplyCommand({
      appDir: opts.appDir,
      theme: opts.theme,
      restart: opts.restart,
    });
    console.log(`[apply] 状态：${result.patch.status} (Loader v${result.patch.loaderVersion})`);
    console.log(`[apply] Host App：${result.host.appDir} (${result.host.detectedBy})`);
    console.log(`[apply] 当前主题：${result.compiled.activeTheme} (模式：${result.compiled.mode})`);
    console.log(`[apply] Backup Snapshot：${result.patch.backupRecord.backupFilePath}`);
    if (result.restarted) {
      console.log('[apply] 已自动重启 Host App。');
    }
  });

program
  .command('use [theme]')
  .description('切换 Theme Pack 并触发运行中 Host App 实时热重载')
  .option('--light <id>', '开启明暗联动时绑定的浅色 Theme Pack')
  .option('--dark <id>', '开启明暗联动时绑定的深色 Theme Pack')
  .action(async (theme: string | undefined, opts: { light?: string; dark?: string }) => {
    const result = await runUseCommand({
      theme,
      light: opts.light,
      dark: opts.dark,
    });
    if (result.config.mode === 'auto') {
      console.log(
        `[use] 已开启明暗自动联动：浅色=${result.config.lightTheme}，深色=${result.config.darkTheme}`,
      );
    } else {
      console.log(`[use] 已切换并编译 Theme Pack：${result.config.activeTheme}`);
    }
    console.log('[use] 若已运行 apply，正在运行的 Host App 将自动热重载样式。');
  });

program
  .command('list')
  .description('列出所有内置与用户自定义 Theme Pack')
  .action(async () => {
    const result = await runListCommand();
    console.log(`当前模式：${result.config.mode}\n`);
    for (const item of result.themes) {
      const tags: string[] = [item.pack.manifest.appearance, item.pack.source];
      if (item.isActive) tags.push('ACTIVE');
      if (item.isLightBound) tags.push('LIGHT');
      if (item.isDarkBound) tags.push('DARK');
      console.log(
        `- ${item.pack.manifest.id} (${item.pack.manifest.name}) [${tags.join(' | ')}]`,
      );
      if (item.pack.manifest.description) {
        console.log(`  ${item.pack.manifest.description}`);
      }
    }
  });

program
  .command('restore')
  .description('从 Backup Snapshot 校验 SHA-256 并无损还原原始 app.asar')
  .option('--app-dir <path>', '手动指定 Antigravity 2.0 安装目录')
  .option('--restart', '若检测到 Host App 正在运行，尝试自动重启', false)
  .action(async (opts: { appDir?: string; restart?: boolean }) => {
    const result = await runRestoreCommand({
      appDir: opts.appDir,
      restart: opts.restart,
    });
    console.log(`[restore] 已无损还原：${result.host.asarPath}`);
    console.log(`[restore] SHA-256 校验通过：${result.restore.verifiedSha256}`);
  });

program
  .command('doctor')
  .description('诊断 Host App 路径、Fuse 状态、Patch 状态、备份完整性与编译产物')
  .option('--app-dir <path>', '手动指定 Antigravity 2.0 安装目录')
  .option('--json', '以 JSON 格式输出诊断报告', false)
  .action(async (opts: { appDir?: string; json?: boolean }) => {
    const report = await runDoctorCommand({ appDir: opts.appDir });
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log('=== Pretty Antigravity Doctor ===');
    console.log(`User Config Dir : ${report.userConfigDir}`);
    console.log(`Host App        : ${report.host ? `${report.host.appDir} (${report.host.detectedBy})` : '未找到'}`);
    console.log(`Host Running    : ${report.hostRunning ? '是' : '否'}`);
    console.log(
      `ASAR Integrity  : ${
        report.fuses
          ? report.fuses.found
            ? report.fuses.asarIntegrityEnabled
              ? '已启用（拦截）'
              : '未启用（可安全注入）'
            : '未检测到 Fuse 哨兵'
          : '未知'
      }`,
    );
    console.log(
      `Patch 状态      : ${
        report.patch
          ? report.patch.isPatched
            ? `已注入 (Loader v${report.patch.loaderVersion ?? 'unknown'})`
            : report.patch.hostUpdatedSincePatch
              ? 'Host App 已更新，需重新 apply'
              : '未注入'
          : '未知'
      }`,
    );
    console.log(
      `Backup Snapshot : ${report.backupCount} 份 (最新校验: ${
        report.latestBackupValid === null ? '无' : report.latestBackupValid ? '通过' : '失败'
      })`,
    );
    console.log(
      `当前主题        : ${
        report.config
          ? report.config.mode === 'auto'
            ? `auto (light=${report.config.lightTheme}, dark=${report.config.darkTheme})`
            : `single (${report.config.activeTheme})`
          : '未知'
      }`,
    );
    console.log(`active.css      : ${report.activeCssExists ? '存在' : '缺失'}`);
    if (report.warnings.length > 0) {
      console.log('\n[警告]');
      for (const w of report.warnings) {
        console.log(`- ${w}`);
      }
    }
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[pretty-antigravity] 错误：${message}`);
  process.exitCode = 1;
});
