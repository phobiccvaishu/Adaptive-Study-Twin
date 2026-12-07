import { useState } from 'react';
import { Download, Pause, Trash2, ExternalLink, ImagePlus } from 'lucide-react';
import { USE_RESTRICTIONS } from '@shared/imageModels.js';
import { errorText } from '../data/store';

const gb = (b) => `${(b / 1024 ** 3).toFixed(1)} GB`;

/** Licence, use restrictions, size, and the resumable download of the picture model. */
const ImageModelCard = ({ model: m, onClose }) => {
  const { api, status, progress, setStatus } = m;
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState(null);
  if (!api || !status) return null;
  const info = status.model;
  const downloading = status.state === 'downloading' || (progress && !['done', 'error', 'paused'].includes(progress.phase) && status.state !== 'installed');
  const pct = progress?.totalBytes ? Math.floor((progress.receivedBytes / progress.totalBytes) * 100) : null;

  const start = async () => {
    setError(null);
    setStatus({ ...status, state: 'downloading' });
    try {
      setStatus(await api.download({ acceptLicence: agreed || status.licenceAccepted }));
    } catch (e) {
      setError(errorText(e));
      setStatus(await api.getStatus());
    }
  };
  const pause = async () => setStatus(await api.pause());
  const remove = async () => {
    if (!window.confirm('Remove the picture model from this computer? Pictures you already made stay saved.')) return;
    setStatus(await api.remove());
  };

  return (
    <div className="card space-y-3 p-4 text-[13px] text-ink" data-testid="image-model-card">
      <div className="flex items-center gap-2 text-sm font-medium">
        <ImagePlus size={16} className="text-accent" /> {info.name}
      </div>
      {status.state === 'unsupported' && <p className="error-text">{status.error}</p>}
      {status.state === 'installed' || status.state === 'generating' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-ok">Installed. Pictures are made on this computer, offline.</p>
          <button type="button" onClick={remove} className="btn-ghost btn-sm"><Trash2 size={14} /> Remove</button>
          {onClose && <button type="button" onClick={onClose} className="btn-ghost btn-sm ml-auto">Close</button>}
        </div>
      ) : status.state !== 'unsupported' && (
        <>
          <p className="text-muted">
            An optional download of {gb(info.sizeBytes)} that makes real-looking pictures on this computer, with no internet and no account.
            A picture takes about 2–4 minutes, depending on your computer. It needs {Math.round(info.minRamBytes / 1024 ** 3)} GB of RAM.
          </p>
          <div className="space-y-1.5 rounded-md border border-line bg-subtle p-3">
            <p className="font-medium">
              Licence: <a href={info.licenceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 text-accent underline underline-offset-2">{info.licence} <ExternalLink size={11} /></a>
              <span className="font-normal text-muted"> · engine {info.engineLicence}</span>
            </p>
            <p className="text-muted">By downloading you agree not to use the model or its pictures for:</p>
            <ul className="list-disc space-y-0.5 pl-5 text-muted marker:text-faint">
              {USE_RESTRICTIONS.map((r) => <li key={r}>{r}</li>)}
            </ul>
            <p className="text-faint">AI pictures can be wrong. Always check them against your notes.</p>
          </div>
          {!status.licenceAccepted && (
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} aria-label="I agree to the model licence" className="accent-[rgb(var(--accent))]" />
              I have read the licence and agree to these use restrictions.
            </label>
          )}
          {downloading ? (
            <div className="space-y-2">
              <div className="progress"><div style={{ width: `${pct ?? 0}%` }} /></div>
              <div className="flex items-center justify-between text-muted">
                <span>{progress?.phase === 'verifying' ? 'Checking file…' : `Downloading ${progress?.file || ''}… ${pct ?? 0}%`}</span>
                <button type="button" onClick={pause} className="btn-ghost btn-sm"><Pause size={13} /> Pause</button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button type="button" onClick={start} disabled={!agreed && !status.licenceAccepted} className="btn-primary btn-sm">
                <Download size={14} /> {status.state === 'paused' ? `Resume download (${gb(status.receivedBytes)} done)` : `Download ${gb(info.sizeBytes)}`}
              </button>
              {onClose && <button type="button" onClick={onClose} className="btn-ghost btn-sm">Not now</button>}
            </div>
          )}
          {(error || status.error) && <p className="error-text">{error || status.error}</p>}
        </>
      )}
    </div>
  );
};

export default ImageModelCard;
