// Preload (sandboxed, CommonJS). Exposes a narrow, typed bridge to the renderer.
// No Node APIs, file paths or the model library are reachable from the page.
const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  const listener = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('studyTwinNative', {
  platform: 'desktop',
  llm: {
    getStatus: () => ipcRenderer.invoke('llm:status'),
    downloadModel: (modelId) => ipcRenderer.invoke('llm:download', modelId ?? null),
    pauseDownload: () => ipcRenderer.invoke('llm:pause'),
    deleteModel: () => ipcRenderer.invoke('llm:delete'),
    chat: (requestId, messages, opts) => ipcRenderer.invoke('llm:chat', requestId, messages, opts),
    abort: (requestId) => ipcRenderer.invoke('llm:abort', requestId),
    onToken: (cb) => subscribe('llm:token', cb),
    onDownloadProgress: (cb) => subscribe('llm:download-progress', cb),
  },
  // On-device database (SQLite in the main process). Only the store's public methods are callable.
  db: {
    call: (method, ...args) => ipcRenderer.invoke('db:call', method, args),
  },
  // Opt-in Wikimedia Commons search (needs internet). Returns pictures with their reference.
  web: {
    searchImages: (query, opts) => ipcRenderer.invoke('web:searchImages', query, opts ?? {}),
  },
  // Optional on-device picture model (Stable Diffusion 1.5). Works offline once downloaded.
  image: {
    getStatus: () => ipcRenderer.invoke('image:status'),
    download: (opts) => ipcRenderer.invoke('image:download', opts ?? {}),
    pause: () => ipcRenderer.invoke('image:pause'),
    remove: () => ipcRenderer.invoke('image:delete'),
    generate: (requestId, opts) => ipcRenderer.invoke('image:generate', requestId, opts),
    cancel: (requestId) => ipcRenderer.invoke('image:cancel', requestId),
    onProgress: (cb) => subscribe('image:generate-progress', cb),
    onDownloadProgress: (cb) => subscribe('image:download-progress', cb),
  },
});
