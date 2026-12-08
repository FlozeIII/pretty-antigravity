/**
 * 生成注入到 Host App `app.asar` 中的 Main-Process Loader 源码。
 *
 * 约束：
 * - 生成的 CommonJS 模块零第三方依赖，仅使用 Node.js 内置 `fs` / `path` 与 `electron`。
 * - 所有文件读取、JSON 解析、watch、insertCSS / removeInsertedCSS 均包裹 try/catch，
 *   任何异常都只记录轻量日志，绝不导致 Host App 启动崩溃。
 * - 导出 initPrettyAntigravityLoader(electronApi, configDir)，便于 Seam 2 契约测试注入假 electron。
 */

export const LOADER_VERSION = '0.1.0';
export const LOADER_FILE_NAME = 'pretty-antigravity-loader.cjs';
export const MAIN_MARKER_START = '/* pretty-antigravity:start */';
export const MAIN_MARKER_END = '/* pretty-antigravity:end */';

/** 文件变更防抖窗口（毫秒） */
const WATCH_DEBOUNCE_MS = 80;

/**
 * 生成 Loader 模块源码。
 *
 * @param options.userConfigDir 编译产物所在 User Config Directory 的绝对路径，
 *                              将被嵌入为 Loader 的默认配置目录。
 */
export function generateLoaderSource(options: { userConfigDir: string }): string {
  return `'use strict';

/*
 * Pretty Antigravity Main-Process Loader (Loader Patch 运行时模块)
 * 零第三方依赖：只使用 fs / path 与 Electron 主进程 API。
 * 所有异常均静默降级，仅输出轻量 warn 日志。
 */

var fs = require('fs');
var path = require('path');

var LOADER_VERSION = ${JSON.stringify(LOADER_VERSION)};
var DEFAULT_CONFIG_DIR = ${JSON.stringify(options.userConfigDir)};
var WATCH_DEBOUNCE_MS = ${WATCH_DEBOUNCE_MS};
var LOG_PREFIX = '[pretty-antigravity] ';
var activeRuntime = null;

function logWarn(message, error) {
  try {
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      var detail = '';
      if (error) {
        if (typeof error === 'string') {
          detail = ': ' + error;
        } else if (error.message) {
          detail = ': ' + error.message;
        }
      }
      console.warn(LOG_PREFIX + message + detail);
    }
  } catch (ignored) {
    // 日志失败同样不允许影响 Host App。
  }
}

function isLocalHostUrl(url) {
  try {
    var parsed = new URL(url);
    var host = (parsed.hostname || '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch (error) {
    return false;
  }
}

/**
 * 仅命中 Host App 主界面与内置 Artifact / Markdown 预览。
 * 严格排除外部网页、内置浏览器流、第三方 MCP App、DevTools 与扩展页。
 */
function shouldStyleUrl(url) {
  if (typeof url !== 'string') {
    return false;
  }
  var value = url.trim();
  if (value.length === 0) {
    return false;
  }
  var lower = value.toLowerCase();

  if (lower.indexOf('about:') === 0) {
    return false;
  }
  if (lower.indexOf('devtools://') === 0) {
    return false;
  }
  if (lower.indexOf('chrome-extension://') === 0) {
    return false;
  }
  if (lower.indexOf('agy-browser-stream://') === 0) {
    return false;
  }
  if (lower.indexOf('mcp-app:') === 0 || lower.indexOf('mcp://') === 0) {
    return false;
  }

  if (lower.indexOf('file://') === 0) {
    return true;
  }
  if (lower.indexOf('app://') === 0) {
    return true;
  }
  if (lower.indexOf('antigravity://') === 0) {
    return true;
  }
  if (lower.indexOf('plugin://') === 0) {
    return true;
  }

  if (lower.indexOf('http://') === 0 || lower.indexOf('https://') === 0) {
    return isLocalHostUrl(lower);
  }

  return false;
}

function isContentsAlive(contents) {
  if (!contents) {
    return false;
  }
  try {
    if (typeof contents.isDestroyed === 'function' && contents.isDestroyed()) {
      return false;
    }
  } catch (error) {
    return false;
  }
  return true;
}

function readJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    return null;
  }
}

function resolveConfigFile(configDir, fileName) {
  try {
    if (typeof fileName !== 'string' || fileName.trim().length === 0) {
      return null;
    }
    return path.isAbsolute(fileName) ? fileName : path.resolve(configDir, fileName);
  } catch (error) {
    return null;
  }
}

/**
 * 读取当前应生效的编译后 CSS：
 * - mode === 'auto' 时依据 nativeTheme.shouldUseDarkColors 选择 darkCssFile / lightCssFile，
 *   缺失时回退 activeCssFile。
 * - 其他情况读取 activeCssFile。
 * 任何读取或解析异常返回 null，由调用方静默跳过。
 */
function readActiveCss(electronApi, configDir) {
  try {
    var state = readJsonFile(path.join(configDir, 'state.json'));
    if (!state || typeof state !== 'object') {
      return null;
    }

    var fileName = state.activeCssFile;
    if (state.mode === 'auto') {
      var useDark = false;
      try {
        useDark = !!(electronApi.nativeTheme && electronApi.nativeTheme.shouldUseDarkColors);
      } catch (themeError) {
        useDark = false;
      }
      fileName = useDark
        ? (state.darkCssFile || state.activeCssFile)
        : (state.lightCssFile || state.activeCssFile);
    }

    var cssPath = resolveConfigFile(configDir, fileName);
    if (!cssPath) {
      return null;
    }
    return fs.readFileSync(cssPath, 'utf8');
  } catch (error) {
    logWarn('读取编译样式失败', error);
    return null;
  }
}

function removeInsertedKey(contents, key) {
  if (!key) {
    return Promise.resolve();
  }
  try {
    return Promise.resolve(contents.removeInsertedCSS(key)).then(
      function () {
        return undefined;
      },
      function () {
        return undefined;
      }
    );
  } catch (error) {
    return Promise.resolve();
  }
}

function getEntry(tracked, contents) {
  var entry = tracked.get(contents);
  if (!entry) {
    entry = {
      cssKey: null,
      generation: 0,
      queue: Promise.resolve(),
      handlers: []
    };
    tracked.set(contents, entry);
  }
  return entry;
}

/**
 * 对单个 webContents 应用 CSS：严格串行化，重新注入前先移除旧 cssKey，
 * 并通过 generation 丢弃已被更新请求取代的中间结果，防止样式堆积泄漏。
 */
function applyCssToContents(tracked, contents, css) {
  if (!isContentsAlive(contents)) {
    tracked.delete(contents);
    return;
  }

  var entry = getEntry(tracked, contents);
  entry.generation += 1;
  var generation = entry.generation;

  entry.queue = entry.queue
    .then(function () {
      if (!tracked.has(contents) || !isContentsAlive(contents) || generation !== entry.generation) {
        return undefined;
      }

      var previousKey = entry.cssKey;
      entry.cssKey = null;

      return removeInsertedKey(contents, previousKey).then(function () {
        if (!tracked.has(contents) || !isContentsAlive(contents) || generation !== entry.generation) {
          return undefined;
        }

        var result;
        try {
          result = contents.insertCSS(css, { cssOrigin: 'user' });
        } catch (error) {
          logWarn('注入样式失败', error);
          return undefined;
        }

        return Promise.resolve(result).then(
          function (cssKey) {
            if (!tracked.has(contents) || !isContentsAlive(contents) || generation !== entry.generation) {
              return removeInsertedKey(contents, cssKey);
            }
            entry.cssKey = cssKey;
            return undefined;
          },
          function (error) {
            logWarn('注入样式失败', error);
            return undefined;
          }
        );
      });
    })
    .catch(function (error) {
      logWarn('注入样式流程异常', error);
    });
}

/** 清理单个 webContents 已注入的样式，但保留跟踪条目以便后续导航回主界面。 */
function clearContentsStyles(tracked, contents) {
  var entry = tracked.get(contents);
  if (!entry) {
    return;
  }
  entry.generation += 1;
  var previousKey = entry.cssKey;
  entry.cssKey = null;
  removeInsertedKey(contents, previousKey);
}

function detachContentsListeners(contents, entry) {
  try {
    if (!contents || typeof contents.removeListener !== 'function' || !entry || !entry.handlers) {
      return;
    }
    for (var index = 0; index < entry.handlers.length; index += 1) {
      try {
        contents.removeListener(entry.handlers[index].event, entry.handlers[index].listener);
      } catch (error) {
        logWarn('解绑 webContents 监听失败', error);
      }
    }
    entry.handlers = [];
  } catch (error) {
    logWarn('解绑 webContents 监听失败', error);
  }
}

function applyToContents(runtimeState, contents, fallbackUrl) {
  try {
    if (!isContentsAlive(contents)) {
      runtimeState.tracked.delete(contents);
      return;
    }

    var url = '';
    try {
      if (typeof contents.getURL === 'function') {
        url = contents.getURL();
      }
    } catch (urlError) {
      url = '';
    }
    if ((typeof url !== 'string' || url.length === 0) && typeof fallbackUrl === 'string') {
      url = fallbackUrl;
    }

    if (!shouldStyleUrl(url)) {
      clearContentsStyles(runtimeState.tracked, contents);
      return;
    }

    var css = readActiveCss(runtimeState.electronApi, runtimeState.configDir);
    if (css === null) {
      return;
    }

    applyCssToContents(runtimeState.tracked, contents, css);
  } catch (error) {
    logWarn('处理 webContents 样式失败', error);
  }
}

function createRuntime(electronApi, configDir) {
  var runtimeState = {
    electronApi: electronApi,
    configDir: configDir,
    tracked: new Map()
  };

  var disposed = false;
  var watcher = null;
  var debounceTimer = null;
  var appListener = null;
  var themeListener = null;

  function refreshAll() {
    if (disposed) {
      return;
    }
    try {
      var contentsList = [];
      runtimeState.tracked.forEach(function (_entry, contents) {
        contentsList.push(contents);
      });
      for (var index = 0; index < contentsList.length; index += 1) {
        applyToContents(runtimeState, contentsList[index], null);
      }
    } catch (error) {
      logWarn('热重载刷新失败', error);
    }
  }

  function handleContentsCreated(_event, contents) {
    if (disposed) {
      return;
    }
    try {
      if (!contents || typeof contents.on !== 'function') {
        return;
      }

      var entry = getEntry(runtimeState.tracked, contents);
      var onFinishLoad = function () {
        applyToContents(runtimeState, contents, null);
      };
      var onNavigate = function (_navigationEvent, url) {
        applyToContents(runtimeState, contents, url);
      };
      var onNavigateInPage = function (_navigationEvent, url) {
        applyToContents(runtimeState, contents, url);
      };
      var onDestroyed = function () {
        try {
          var current = runtimeState.tracked.get(contents);
          if (current) {
            current.generation += 1;
            current.cssKey = null;
            runtimeState.tracked.delete(contents);
          }
          detachContentsListeners(contents, entry);
        } catch (error) {
          logWarn('清理已销毁 webContents 失败', error);
        }
      };

      entry.handlers = [
        { event: 'did-finish-load', listener: onFinishLoad },
        { event: 'did-navigate', listener: onNavigate },
        { event: 'did-navigate-in-page', listener: onNavigateInPage },
        { event: 'destroyed', listener: onDestroyed }
      ];

      contents.on('did-finish-load', onFinishLoad);
      contents.on('did-navigate', onNavigate);
      contents.on('did-navigate-in-page', onNavigateInPage);
      contents.on('destroyed', onDestroyed);

      applyToContents(runtimeState, contents, null);
    } catch (error) {
      logWarn('注册 webContents 监听失败', error);
    }
  }

  function handleThemeUpdated() {
    if (disposed) {
      return;
    }
    refreshAll();
  }

  function handleFsEvent() {
    if (disposed) {
      return;
    }
    if (debounceTimer !== null) {
      try {
        clearTimeout(debounceTimer);
      } catch (error) {
        // 忽略清理定时器异常。
      }
    }
    debounceTimer = setTimeout(function () {
      debounceTimer = null;
      refreshAll();
    }, WATCH_DEBOUNCE_MS);
    try {
      if (debounceTimer && typeof debounceTimer.unref === 'function') {
        debounceTimer.unref();
      }
    } catch (error) {
      // unref 不可用时忽略即可。
    }
  }

  function setupWatcher() {
    try {
      watcher = fs.watch(configDir, { recursive: true }, handleFsEvent);
    } catch (recursiveError) {
      try {
        watcher = fs.watch(configDir, handleFsEvent);
      } catch (watchError) {
        logWarn('监听 User Config Directory 失败', watchError);
        watcher = null;
      }
    }

    if (watcher && typeof watcher.on === 'function') {
      try {
        watcher.on('error', function (error) {
          logWarn('文件监听异常', error);
        });
      } catch (error) {
        logWarn('注册文件监听异常处理器失败', error);
      }
    }
  }

  try {
    appListener = handleContentsCreated;
    electronApi.app.on('web-contents-created', appListener);
  } catch (error) {
    logWarn('注册 web-contents-created 监听失败', error);
    appListener = null;
  }

  try {
    if (electronApi.nativeTheme && typeof electronApi.nativeTheme.on === 'function') {
      themeListener = handleThemeUpdated;
      electronApi.nativeTheme.on('updated', themeListener);
    }
  } catch (error) {
    logWarn('注册 nativeTheme 监听失败', error);
    themeListener = null;
  }

  setupWatcher();

  return {
    version: LOADER_VERSION,
    shouldStyleUrl: shouldStyleUrl,
    refresh: refreshAll,
    dispose: function () {
      if (disposed) {
        return;
      }
      disposed = true;

      if (debounceTimer !== null) {
        try {
          clearTimeout(debounceTimer);
        } catch (error) {
          // 忽略。
        }
        debounceTimer = null;
      }

      if (watcher) {
        try {
          watcher.close();
        } catch (error) {
          logWarn('关闭文件监听失败', error);
        }
        watcher = null;
      }

      if (themeListener && electronApi.nativeTheme && typeof electronApi.nativeTheme.removeListener === 'function') {
        try {
          electronApi.nativeTheme.removeListener('updated', themeListener);
        } catch (error) {
          logWarn('解绑 nativeTheme 监听失败', error);
        }
      }

      if (appListener && electronApi.app && typeof electronApi.app.removeListener === 'function') {
        try {
          electronApi.app.removeListener('web-contents-created', appListener);
        } catch (error) {
          logWarn('解绑 web-contents-created 监听失败', error);
        }
      }
      themeListener = null;
      appListener = null;

      runtimeState.tracked.forEach(function (entry, contents) {
        try {
          entry.generation += 1;
          detachContentsListeners(contents, entry);
          if (entry.cssKey) {
            removeInsertedKey(contents, entry.cssKey);
          }
        } catch (error) {
          logWarn('清理 webContents 样式失败', error);
        }
        entry.cssKey = null;
      });
      runtimeState.tracked.clear();
    }
  };
}

function initPrettyAntigravityLoader(electronApi, configDir) {
  if (activeRuntime && typeof activeRuntime.dispose === 'function') {
    try {
      activeRuntime.dispose();
    } catch (error) {
      logWarn('释放旧 Loader 实例失败', error);
    }
    activeRuntime = null;
  }

  var resolvedConfigDir = DEFAULT_CONFIG_DIR;
  try {
    if (typeof configDir === 'string' && configDir.trim().length > 0) {
      resolvedConfigDir = path.resolve(configDir);
    } else {
      resolvedConfigDir = path.resolve(DEFAULT_CONFIG_DIR);
    }
  } catch (error) {
    logWarn('解析 User Config Directory 失败', error);
    resolvedConfigDir = DEFAULT_CONFIG_DIR;
  }

  if (!electronApi || !electronApi.app || typeof electronApi.app.on !== 'function') {
    logWarn('未检测到可用的 Electron app 对象，Loader 未启动');
    return {
      shouldStyleUrl: shouldStyleUrl,
      refresh: function () {},
      dispose: function () {}
    };
  }

  activeRuntime = createRuntime(electronApi, resolvedConfigDir);
  return activeRuntime;
}

exports.LOADER_VERSION = LOADER_VERSION;
exports.LOADER_FILE_NAME = ${JSON.stringify(LOADER_FILE_NAME)};
exports.DEFAULT_CONFIG_DIR = DEFAULT_CONFIG_DIR;
exports.shouldStyleUrl = shouldStyleUrl;
exports.initPrettyAntigravityLoader = initPrettyAntigravityLoader;

// 仅在真实 Electron 主进程环境且未被外部以测试模式显式禁用时自启动。
try {
  var isRealElectron =
    typeof process !== 'undefined' && !!process.versions && !!process.versions.electron;
  var autoStartDisabled = false;
  try {
    autoStartDisabled = !!(process.env && process.env.PRETTY_ANTIGRAVITY_DISABLE_LOADER);
  } catch (envError) {
    autoStartDisabled = false;
  }

  if (isRealElectron && !autoStartDisabled) {
    var electronApi = require('electron');
    initPrettyAntigravityLoader(electronApi, DEFAULT_CONFIG_DIR);
  }
} catch (autoStartError) {
  logWarn('Loader 自启动失败', autoStartError);
}
`;
}
