import { useCallback, useEffect, useRef, useState } from 'react';
import { llm, onDownloadProgress } from './index';

const BUSY = new Set(['downloading', 'verifying', 'loading']);

/** Live status of the on-device tutor model, with download controls. */
export function useTutorStatus() {
  const [status, setStatus] = useState(null);
  const [progress, setProgress] = useState(null);
  const [actionError, setActionError] = useState(null);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const s = await llm.getStatus();
      if (mounted.current) setStatus(s);
      return s;
    } catch (e) {
      if (mounted.current) setStatus({ state: 'error', error: e.message });
      return null;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    queueMicrotask(refresh); // first status read, after the effect returns
    const off = onDownloadProgress((p) => {
      setProgress(p);
      if (p.phase === 'done' || p.phase === 'paused' || p.phase === 'error') refresh();
    });
    return () => { mounted.current = false; off(); };
  }, [refresh]);

  // Poll while something is in progress (also catches loads finishing).
  useEffect(() => {
    if (!status || !BUSY.has(status.state)) return undefined;
    const t = setInterval(refresh, 1500);
    return () => clearInterval(t);
  }, [status, refresh]);

  const run = useCallback(async (fn) => {
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      const msg = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      if (!/paused/i.test(msg)) setActionError(msg);
    } finally {
      refresh();
    }
  }, [refresh]);

  return {
    status,
    progress,
    actionError,
    refresh,
    download: (modelId) => {
      // Show the download as started immediately, before the first progress event.
      setStatus((s) => (s ? { ...s, state: 'downloading' } : s));
      return run(() => llm.downloadModel(setProgress, { modelId }));
    },
    pause: () => run(() => llm.pauseDownload()),
    remove: () => run(() => llm.deleteModel()),
  };
}
