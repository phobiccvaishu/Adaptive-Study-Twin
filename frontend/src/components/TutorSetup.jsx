import { useState } from 'react';
import { Download, Pause, Play, Trash2, AlertTriangle, CheckCircle2, Cpu, HardDrive } from 'lucide-react';
import { formatBytes } from '@shared/models.js';
import { connectionInfo } from '@shared/network.js';

const pct = (a, b) => (b ? Math.min(100, Math.floor((a / b) * 100)) : 0);

function eta(received, total, rate) {
  if (!rate || rate < 1) return '';
  const s = Math.max(0, (total - received) / rate);
  if (s < 60) return `${Math.ceil(s)}s left`;
  if (s < 3600) return `${Math.ceil(s / 60)} min left`;
  return `${(s / 3600).toFixed(1)} h left`;
}

/**
 * First-run "Download tutor" card plus model management (pause/resume/delete).
 * `tutor` comes from useTutorStatus().
 */
export default function TutorSetup({ tutor, compact = false }) {
  const { status, progress, actionError, download, pause, remove } = tutor;
  const [chosen, setChosen] = useState(null);
  const [confirmMetered, setConfirmMetered] = useState(false);

  if (!status) {
    return <div className="card card-pad text-sm text-muted">Checking the offline tutor…</div>;
  }

  const runnable = (status.options || []).filter((o) => o.canRun);
  const selectedId = chosen || status.model?.id || status.recommendedModelId;
  const selected = (status.options || []).find((o) => o.model.id === selectedId)?.model || status.model;
  const live = progress && (!status.model || progress.modelId === status.model.id) ? progress : null;
  const received = live?.receivedBytes ?? status.download?.receivedBytes ?? 0;
  const total = live?.totalBytes ?? status.download?.totalBytes ?? selected?.sizeBytes ?? 0;
  const net = connectionInfo();

  const startDownload = () => {
    if (net.metered && !confirmMetered) {
      setConfirmMetered(true);
      return;
    }
    setConfirmMetered(false);
    download(selectedId);
  };

  const error = actionError || status.error;

  if (status.state === 'ready') {
    if (compact) return null;
    return (
      <div className="card card-pad flex flex-wrap items-center justify-between gap-4 text-sm">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="text-ok" size={20} />
          <div>
            <p className="font-medium">{status.model.name} is installed</p>
            <p className="text-[13px] text-muted">
              Runs offline on this device · {formatBytes(status.model.sizeBytes)} · {status.model.licence}
              {status.engine?.gpu ? ` · GPU: ${status.engine.gpu}` : ' · CPU'}
            </p>
          </div>
        </div>
        <button type="button" onClick={() => { if (window.confirm('Delete the tutor model from this device? You can download it again later.')) remove(); }}
          className="btn-danger btn-sm">
          <Trash2 size={14} /> Delete model
        </button>
      </div>
    );
  }

  return (
    <div className="card mx-auto w-full max-w-xl space-y-5 p-6">
      <div>
        <h2 className="section-title text-xl">Set up your tutor</h2>
        <p className="mt-1 text-sm text-muted">
          One-time download. After that, chat works with no internet, no account and no per-message cost.
        </p>
      </div>

      {status.device && (
        <div className="flex flex-wrap gap-4 text-[13px] text-muted">
          <span className="flex items-center gap-1.5"><Cpu size={14} /> {formatBytes(status.device.totalRamBytes)} RAM</span>
          <span className="flex items-center gap-1.5"><HardDrive size={14} /> {formatBytes(status.device.freeDiskBytes)} free</span>
        </div>
      )}

      {status.state === 'unsupported' && (
        <div className="notice-danger flex gap-3">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" />
          <span>{status.error}</span>
        </div>
      )}

      {(status.state === 'not-downloaded' || status.state === 'error') && runnable.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="label">Choose a model</legend>
          {status.options.map(({ model, canRun, reasons }) => (
            <label key={model.id} className={`flex items-start gap-3 rounded-md border p-3 transition-colors ${selectedId === model.id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-subtle'} ${canRun ? 'cursor-pointer' : 'opacity-50'}`}>
              <input type="radio" name="model" className="mt-1 accent-[rgb(var(--accent))]" disabled={!canRun} checked={selectedId === model.id} onChange={() => setChosen(model.id)} />
              <span className="text-sm">
                <span className="font-medium">{model.name}</span>
                {model.id === status.recommendedModelId && <span className="tag ml-2 bg-accent-soft text-accent">Recommended</span>}
                <span className="mt-0.5 block text-[13px] text-muted">
                  {formatBytes(model.sizeBytes)} download · {model.licence} ·{' '}
                  <a href={model.licenceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">model card</a>
                </span>
                {!canRun && <span className="block text-[13px] text-danger">Can't run here: {reasons.join('; ')}</span>}
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {['downloading', 'verifying', 'paused'].includes(status.state) && (
        <div className="space-y-2">
          <div className="flex justify-between text-[13px] text-muted">
            <span>
              {status.state === 'verifying' || live?.phase === 'verifying'
                ? 'Verifying file (SHA-256)…'
                : status.state === 'paused' ? 'Paused' : `Downloading ${selected?.name}`}
            </span>
            <span>
              {formatBytes(received)} / {formatBytes(total)} · {pct(received, total)}%
              {live?.phase === 'downloading' && live.bytesPerSecond ? ` · ${formatBytes(live.bytesPerSecond)}/s · ${eta(received, total, live.bytesPerSecond)}` : ''}
            </span>
          </div>
          <div className="progress" role="progressbar" aria-valuenow={pct(received, total)} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${pct(received, total)}%` }} />
          </div>
        </div>
      )}

      {status.state === 'loading' && <p className="text-sm text-muted">Loading the model into memory…</p>}

      {confirmMetered && (
        <div className="notice-warn flex gap-3">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" />
          <span>You seem to be on mobile data. This download is {formatBytes(total - received)}. Continue anyway, or switch to Wi-Fi first.</span>
        </div>
      )}

      {error && status.state !== 'unsupported' && (
        <div className="notice-danger">{error}</div>
      )}

      <div className="flex flex-wrap gap-2">
        {(status.state === 'not-downloaded' || status.state === 'error') && runnable.length > 0 && (
          <button type="button" onClick={startDownload} className="btn-primary">
            <Download size={16} /> {confirmMetered ? 'Download on mobile data' : `Download tutor (${formatBytes(selected?.sizeBytes)})`}
          </button>
        )}
        {status.state === 'paused' && (
          <button type="button" onClick={startDownload} className="btn-primary">
            <Play size={16} /> {confirmMetered ? 'Resume on mobile data' : 'Resume download'}
          </button>
        )}
        {status.state === 'downloading' && (
          <button type="button" onClick={pause} className="btn-secondary">
            <Pause size={16} /> Pause
          </button>
        )}
        {['paused', 'error'].includes(status.state) && (status.download || status.model) && (
          <button type="button" onClick={remove} className="btn-danger">
            <Trash2 size={16} /> {status.state === 'paused' ? 'Cancel and delete' : 'Delete model'}
          </button>
        )}
      </div>
    </div>
  );
}
