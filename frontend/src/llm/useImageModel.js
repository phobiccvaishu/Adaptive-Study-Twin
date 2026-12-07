import { useEffect, useState } from 'react';

const native = () => (typeof window !== 'undefined' ? window.studyTwinNative?.image : null);

/** Status of the optional picture model; null when this build has none (browser, Android for now). */
export function useImageModel() {
  const api = native();
  const [status, setStatus] = useState(null);
  const [progress, setProgress] = useState(null);
  useEffect(() => {
    if (!api) return undefined;
    let alive = true;
    api.getStatus().then((s) => alive && setStatus(s)).catch(() => {});
    const off = api.onDownloadProgress((p) => {
      if (!alive) return;
      setProgress(p);
      if (['done', 'error', 'paused'].includes(p.phase)) api.getStatus().then((s) => alive && setStatus(s)).catch(() => {});
    });
    return () => { alive = false; off(); };
  }, [api]);
  const refresh = () => api?.getStatus().then((s) => { setStatus(s); return s; });
  return { available: Boolean(api), api, status, progress, refresh, setStatus };
}

