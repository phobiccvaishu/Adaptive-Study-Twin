/**
 * The app's on-device database, as seen from the UI. Pages import `store`
 * and call the shared store methods (see shared/store.js); where the SQLite
 * file actually lives depends on the platform:
 *   desktop -> Electron main process, over the preload bridge
 *   Android -> in the WebView with Capacitor SQLite (Phase 4)
 */
import { STORE_METHODS } from '@shared/store.js';

const LEGACY_CHAT_KEY = 'studyTwin.chat.v1';

export function nativeStore(native) {
  const store = {};
  for (const method of STORE_METHODS) {
    if (method === 'init') continue;
    store[method] = async (...args) => {
      try {
        return await native.call(method, ...args);
      } catch (e) {
        // Strip Electron's "Error invoking remote method 'db:call': Error: " prefix.
        throw new Error(String(e?.message || e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, ''));
      }
    };
  }
  return store;
}

function unavailableStore() {
  const fail = async () => { throw new Error('Open the desktop or Android app to save your study data on this device.'); };
  return Object.fromEntries(STORE_METHODS.map((m) => [m, fail]));
}

export function pickStore(win = globalThis.window) {
  const native = win?.studyTwinNative?.db;
  return native ? nativeStore(native) : unavailableStore();
}

export const store = pickStore();
export const storeAvailable = Boolean(globalThis.window?.studyTwinNative?.db);

/** Moves Phase 1 chat history (localStorage) into the database, once. */
let migration = null;
export function migrateLegacyChats(win = globalThis.window, s = store) {
  migration ||= (async () => {
    let data;
    try { data = JSON.parse(win?.localStorage?.getItem(LEGACY_CHAT_KEY)); } catch { data = null; }
    if (!data?.sessions?.length) return { imported: 0 };
    const res = await s.importLegacyChats(data);
    win.localStorage.removeItem(LEGACY_CHAT_KEY);
    return res;
  })().catch((e) => {
    console.warn('[store] could not import old chats:', e.message);
    return { imported: 0 };
  });
  return migration;
}

/** Short user-facing text for an error from the store or the model. */
export function errorText(e) {
  return String(e?.message || e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
}
