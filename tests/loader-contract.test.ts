import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateLoaderSource } from '../src/patcher/loader-source.js';

const require = createRequire(import.meta.url);
const tempDirs: string[] = [];

class FakeWebContents extends EventEmitter {
  private currentUrl: string;
  private nextKeyId = 1;
  readonly inserted: Array<{ key: string; css: string; options?: unknown }> = [];
  readonly removedKeys: string[] = [];
  private destroyedFlag = false;

  constructor(initialUrl: string) {
    super();
    this.currentUrl = initialUrl;
  }

  getURL(): string {
    return this.currentUrl;
  }

  isDestroyed(): boolean {
    return this.destroyedFlag;
  }

  setURL(url: string): void {
    this.currentUrl = url;
  }

  async insertCSS(css: string, options?: unknown): Promise<string> {
    const key = `css-key-${this.nextKeyId++}`;
    this.inserted.push({ key, css, options });
    return key;
  }

  async removeInsertedCSS(key: string): Promise<void> {
    this.removedKeys.push(key);
  }

  destroy(): void {
    this.destroyedFlag = true;
    this.emit('destroyed');
  }
}

class FakeElectronApp extends EventEmitter {}

class FakeNativeTheme extends EventEmitter {
  shouldUseDarkColors = true;
}

async function loadGeneratedLoaderModule(configDir: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pa-loader-test-'));
  tempDirs.push(dir);
  const loaderPath = path.join(dir, 'loader.cjs');
  await fs.writeFile(loaderPath, generateLoaderSource({ userConfigDir: configDir }), 'utf8');
  return require(loaderPath) as {
    shouldStyleUrl: (url: string) => boolean;
    initPrettyAntigravityLoader: (
      electronApi: { app: FakeElectronApp; nativeTheme: FakeNativeTheme },
      userConfigDir: string,
    ) => { dispose: () => void; reloadAll?: () => Promise<void> };
  };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('Seam 2: Main-Process Loader 契约测试', () => {
  it('URL 过滤：仅美化 Host App 主界面与内置预览，严格排除外部网页与第三方 MCP App', async () => {
    const configDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pa-loader-cfg-'));
    tempDirs.push(configDir);
    const mod = await loadGeneratedLoaderModule(configDir);

    // 应被美化
    expect(mod.shouldStyleUrl('file:///D:/Antigravity/app/index.html')).toBe(true);
    expect(mod.shouldStyleUrl('http://localhost:5173/chat')).toBe(true);
    expect(mod.shouldStyleUrl('http://127.0.0.1:41234/artifact')).toBe(true);
    expect(mod.shouldStyleUrl('app://antigravity/index.html')).toBe(true);

    // 应被排除
    expect(mod.shouldStyleUrl('https://github.com/FlozeIII/pretty-antigravity')).toBe(false);
    expect(mod.shouldStyleUrl('http://example.com/page')).toBe(false);
    expect(mod.shouldStyleUrl('http://evil.com\\@localhost/')).toBe(false);
    expect(mod.shouldStyleUrl('agy-browser-stream://tab-1')).toBe(false);
    expect(mod.shouldStyleUrl('mcp-app://third-party-widget/index.html')).toBe(false);
    expect(mod.shouldStyleUrl('devtools://devtools/bundled/inspector.html')).toBe(false);
    expect(mod.shouldStyleUrl('about:blank')).toBe(false);
  });

  it('热重载与明暗切换：更新 CSS 或切换 nativeTheme 时先 removeInsertedCSS 再 insertCSS，防样式堆积', async () => {
    const configDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pa-loader-hot-'));
    tempDirs.push(configDir);

    await fs.writeFile(
      path.join(configDir, 'state.json'),
      JSON.stringify({
        mode: 'auto',
        activeTheme: 'catppuccin-mocha',
        lightTheme: 'catppuccin-latte',
        darkTheme: 'catppuccin-mocha',
        activeCssFile: 'active.css',
        lightCssFile: 'active-light.css',
        darkCssFile: 'active-dark.css',
        updatedAt: new Date().toISOString(),
      }),
      'utf8',
    );
    await fs.writeFile(path.join(configDir, 'active.css'), '/* active */', 'utf8');
    await fs.writeFile(path.join(configDir, 'active-dark.css'), 'body { color: #cdd6f4; }', 'utf8');
    await fs.writeFile(path.join(configDir, 'active-light.css'), 'body { color: #4c4f69; }', 'utf8');

    const mod = await loadGeneratedLoaderModule(configDir);
    const app = new FakeElectronApp();
    const nativeTheme = new FakeNativeTheme();
    nativeTheme.shouldUseDarkColors = true;

    const handle = mod.initPrettyAntigravityLoader({ app, nativeTheme }, configDir);
    try {
      const mainWc = new FakeWebContents('http://127.0.0.1:43210/chat');
      const externalWc = new FakeWebContents('https://google.com');

      app.emit('web-contents-created', {}, mainWc);
      app.emit('web-contents-created', {}, externalWc);

      mainWc.emit('did-finish-load');
      externalWc.emit('did-finish-load');
      await new Promise((r) => setTimeout(r, 40));

      // 主窗口注入深色主题，外部网页不被注入
      expect(mainWc.inserted).toHaveLength(1);
      expect(mainWc.inserted[0].css).toContain('#cdd6f4');
      expect(externalWc.inserted).toHaveLength(0);

      // 切换系统为浅色模式 → 应先 remove 旧 key，再注入浅色 CSS
      nativeTheme.shouldUseDarkColors = false;
      nativeTheme.emit('updated');
      await new Promise((r) => setTimeout(r, 40));

      expect(mainWc.removedKeys).toContain(mainWc.inserted[0].key);
      expect(mainWc.inserted).toHaveLength(2);
      expect(mainWc.inserted[1].css).toContain('#4c4f69');

      // 文件内容变更触发 fs.watch 热重载
      await fs.writeFile(
        path.join(configDir, 'active-light.css'),
        'body { color: #111111; }',
        'utf8',
      );
      await new Promise((r) => setTimeout(r, 250));

      expect(mainWc.inserted.length).toBeGreaterThanOrEqual(3);
      expect(mainWc.inserted.at(-1)?.css).toContain('#111111');
      expect(mainWc.removedKeys).toContain(mainWc.inserted[1].key);
    } finally {
      handle.dispose();
    }
  });

  it('异常容错：当 state.json 损坏或目录缺失时静默降级，绝不抛未捕获异常', async () => {
    const configDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pa-loader-broken-'));
    tempDirs.push(configDir);
    await fs.writeFile(path.join(configDir, 'state.json'), '{NOT_VALID_JSON', 'utf8');

    const mod = await loadGeneratedLoaderModule(configDir);
    const app = new FakeElectronApp();
    const nativeTheme = new FakeNativeTheme();

    const handle = mod.initPrettyAntigravityLoader({ app, nativeTheme }, configDir);
    try {
      const wc = new FakeWebContents('http://localhost:3000/');
      app.emit('web-contents-created', {}, wc);
      wc.emit('did-finish-load');
      await new Promise((r) => setTimeout(r, 40));

      // 未崩溃，且未错误注入空/损坏样式
      expect(wc.inserted).toHaveLength(0);
    } finally {
      handle.dispose();
    }
  });
});
