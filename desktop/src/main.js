/**
 * Electron main process: window, security policy, and the LLM IPC surface.
 * The renderer never touches Node or the model library; it only sees the
 * narrow API exposed by preload.cjs.
 */

import { app, BrowserWindow, ipcMain, nativeTheme, net, protocol, session, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ModelManager } from './modelManager.js';
import { LlamaEngine } from './llamaEngine.js';
import { MODELS } from '../../shared/models.js';
import { createStore, STORE_METHODS } from '../../shared/store.js';
import { openSqlite } from './sqliteAdapter.js';
import { searchImages } from './webImages.js';
import { ImageModelManager } from './imageModel.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// The Vite dev server is only ever trusted when running from source, never in an installed app.
const DEV_URL = (!app.isPackaged && process.env.STUDYTWIN_DEV_URL) || null;
const APP_ORIGIN = 'app://bundle';
const FRONTEND_DIST = app.isPackaged
  ? path.join(process.resourcesPath, 'frontend')
  : path.resolve(__dirname, '..', '..', 'frontend', 'dist');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const manager = new ModelManager({ modelsDir: path.join(app.getPath('userData'), 'models') });
const engine = new LlamaEngine();
const images = new ImageModelManager({ dir: path.join(app.getPath('userData'), 'image-model') });
const activeImages = new Map(); // requestId -> AbortController
let engineError = null;
const activeChats = new Map(); // requestId -> AbortController
let mainWindow = null;
let storeReady = null; // Promise<store>, opened on app ready
const STORE_METHOD_SET = new Set(STORE_METHODS.filter((m) => m !== 'init'));

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // Tailwind/Framer inline styles
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

function isTrustedSender(event) {
  const url = event.senderFrame?.url || '';
  return url.startsWith(`${APP_ORIGIN}/`) || (DEV_URL && url.startsWith(DEV_URL));
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted sender');
    return fn(event, ...args);
  });
}

async function ensureEngineLoaded(model) {
  if (engine.isLoaded() && engine.loadedPath === manager.modelPath(model)) return;
  engineError = null;
  try {
    await engine.load(manager.modelPath(model), { contextSize: model.contextSize, family: model.family });
  } catch (e) {
    engineError = friendlyLoadError(e);
    throw new Error(engineError);
  }
}

function friendlyLoadError(e) {
  const msg = String(e?.message || e);
  if (/Application Control policy/i.test(msg)) {
    return 'Windows Smart App Control blocked the tutor engine. A signed build of the app is needed on this PC.';
  }
  if (/memory|alloc/i.test(msg)) return `Not enough memory to load the model: ${msg}`;
  return msg;
}

async function fullStatus() {
  const s = await manager.status();
  if (s.state !== 'installed') return s;
  const model = MODELS[s.model.id];
  if (engine.isLoaded() && engine.loadedPath === manager.modelPath(model)) {
    return { ...s, state: 'ready', engine: engine.gpuInfo() };
  }
  if (engineError) return { ...s, state: 'error', error: engineError };
  ensureEngineLoaded(model).catch(() => {});
  return { ...s, state: 'loading' };
}

function validMessages(messages) {
  return Array.isArray(messages) && messages.length > 0 && messages.length <= 200 &&
    messages.every((m) => m && ['system', 'user', 'assistant'].includes(m.role) &&
      typeof m.content === 'string' && m.content.length <= 200_000);
}

function registerIpc() {
  handle('llm:status', () => fullStatus());

  handle('llm:download', async (_e, modelId) => {
    if (modelId !== undefined && modelId !== null && typeof modelId !== 'string') throw new Error('Bad model id');
    const model = await manager.download(modelId || undefined);
    await ensureEngineLoaded(MODELS[model.id]).catch(() => {});
    return fullStatus();
  });

  handle('llm:pause', async () => {
    await manager.pause();
    return fullStatus();
  });

  handle('llm:delete', async () => {
    for (const c of activeChats.values()) c.abort();
    await engine.unload();
    engineError = null;
    await manager.deleteModel();
    return fullStatus();
  });

  handle('llm:chat', async (event, requestId, messages, opts = {}) => {
    if (typeof requestId !== 'string' || requestId.length > 100) throw new Error('Bad request id');
    if (!validMessages(messages)) throw new Error('Bad messages');
    const status = await manager.status();
    if (status.state !== 'installed') throw new Error('The tutor model is not downloaded yet.');
    await ensureEngineLoaded(MODELS[status.model.id]);

    const controller = new AbortController();
    activeChats.set(requestId, controller);
    try {
      return await engine.generate(messages, {
        signal: controller.signal,
        maxTokens: Math.min(Number(opts.maxTokens) || 900, 4096),
        temperature: Math.min(Math.max(Number(opts.temperature ?? 0.7), 0), 2),
        jsonSchema: opts.jsonSchema && typeof opts.jsonSchema === 'object' ? opts.jsonSchema : undefined,
        onToken: (text) => {
          if (!event.sender.isDestroyed()) event.sender.send('llm:token', { requestId, text });
        },
      });
    } finally {
      activeChats.delete(requestId);
    }
  });

  handle('llm:abort', (_e, requestId) => {
    activeChats.get(requestId)?.abort();
    return true;
  });

  // On-device database. The renderer may call only the store's public methods;
  // every method validates its own arguments and uses parameterised SQL.
  handle('db:call', async (_e, method, args) => {
    if (typeof method !== 'string' || !STORE_METHOD_SET.has(method)) throw new Error('Unknown store method');
    if (!Array.isArray(args) || args.length > 4) throw new Error('Bad arguments');
    const store = await storeReady;
    return store[method](...args);
  });

  // Opt-in "Find real images": the only feature that uses the internet besides the model download.
  handle('web:searchImages', async (_e, query, opts = {}) => {
    if (typeof query !== 'string' || !query.trim() || query.length > 200) throw new Error('Bad search');
    const limit = Math.min(Math.max(Number(opts?.limit) || 4, 1), 8);
    return searchImages(query, { limit, fetchImpl: (url, init) => net.fetch(url, init) });
  });

  // Optional on-device picture model (Stable Diffusion 1.5 via stable-diffusion.cpp).
  handle('image:status', () => images.status());
  handle('image:download', async (_e, opts = {}) => {
    await images.download({ acceptLicence: opts?.acceptLicence === true });
    return images.status();
  });
  handle('image:pause', async () => { await images.pause(); return images.status(); });
  handle('image:delete', async () => { await images.remove(); return images.status(); });
  handle('image:generate', async (event, requestId, opts = {}) => {
    if (typeof requestId !== 'string' || requestId.length > 100) throw new Error('Bad request id');
    if (typeof opts?.prompt !== 'string' || opts.prompt.length > 400) throw new Error('Bad prompt');
    const controller = new AbortController();
    activeImages.set(requestId, controller);
    try {
      return await images.generate(
        { prompt: opts.prompt, seed: Number.isInteger(opts.seed) ? opts.seed : -1 },
        {
          signal: controller.signal,
          onProgress: (p) => { if (!event.sender.isDestroyed()) event.sender.send('image:generate-progress', { requestId, ...p }); },
        },
      );
    } finally {
      activeImages.delete(requestId);
    }
  });
  handle('image:cancel', (_e, requestId) => { activeImages.get(requestId)?.abort(); return true; });
  images.onProgress((p) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('image:download-progress', p);
  });

  manager.onProgress((p) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('llm:download-progress', p);
  });
}

function serveFrontend() {
  protocol.handle('app', async (request) => {
    const { pathname } = new URL(request.url);
    const rel = decodeURIComponent(pathname).replace(/^\/+/, '');
    let filePath = path.normalize(path.join(FRONTEND_DIST, rel));
    if (!filePath.startsWith(FRONTEND_DIST)) return new Response('Forbidden', { status: 403 });
    // Single-page app: unknown paths (client-side routes) get index.html.
    if (!path.extname(filePath)) filePath = path.join(FRONTEND_DIST, 'index.html');
    const res = await net.fetch(pathToFileURL(filePath).toString());
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', CSP);
    return new Response(res.body, { status: res.status, headers });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#181918' : '#faf9f6', // matches --bg in index.css
    title: 'Study Twin',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = url.startsWith(`${APP_ORIGIN}/`) || (DEV_URL && url.startsWith(DEV_URL));
    if (!allowed) event.preventDefault();
  });

  mainWindow.loadURL(DEV_URL || `${APP_ORIGIN}/`);
}

// One copy at a time: two would share the same database and model downloads.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(start);
}

async function start() {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  storeReady = (async () => {
    const store = createStore(openSqlite(path.join(app.getPath('userData'), 'studytwin.db')));
    await store.init();
    return store;
  })();
  storeReady.catch((e) => console.error('[db] failed to open:', e));
  serveFrontend();
  registerIpc();
  createWindow();

  // Resume a download that was interrupted (crash, power loss, app closed).
  await manager.resumeIfInterrupted();
  images.status().then((s) => { if (s.state === 'paused' && !s.pausedByUser && s.licenceAccepted) images.download().catch(() => {}); }).catch(() => {});
  fullStatus().catch(() => {}); // warm-load an installed model
}

app.on('window-all-closed', async () => {
  for (const c of activeChats.values()) c.abort();
  for (const c of activeImages.values()) c.abort();
  await engine.unload();
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
