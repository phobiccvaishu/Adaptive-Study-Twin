/**
 * The app-wide LLM instance. Features import `llm` from here and never talk to
 * a model library or the native bridge directly.
 */
import { createLLM, unsupportedEngine } from '@shared/llm.js';

let seq = 0;
const newRequestId = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Adapter for the Electron preload bridge (desktop app). */
export function electronEngine(native) {
  return {
    getStatus: () => native.getStatus(),
    pauseDownload: () => native.pauseDownload(),
    deleteModel: () => native.deleteModel(),
    async downloadModel(modelId, onProgress) {
      const off = onProgress ? native.onDownloadProgress(onProgress) : null;
      try {
        return await native.downloadModel(modelId);
      } finally {
        off?.();
      }
    },
    async chat(messages, { onToken, signal, maxTokens, temperature, jsonSchema } = {}) {
      const requestId = newRequestId();
      const off = native.onToken((e) => {
        if (e.requestId === requestId) onToken?.(e.text);
      });
      const onAbort = () => native.abort(requestId);
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        return await native.chat(requestId, messages, { maxTokens, temperature, jsonSchema });
      } finally {
        off();
        signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}

export function pickEngine(win = globalThis.window) {
  const native = win?.studyTwinNative?.llm;
  if (native) return electronEngine(native);
  // Android (Capacitor) engine is added in Phase 4.
  return unsupportedEngine;
}

export const llm = createLLM(pickEngine());

/** Subscribe to download progress events wherever they come from. */
export function onDownloadProgress(cb, win = globalThis.window) {
  return win?.studyTwinNative?.llm?.onDownloadProgress?.(cb) ?? (() => {});
}
