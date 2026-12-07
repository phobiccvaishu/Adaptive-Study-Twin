/**
 * Owns the on-disk model files and the download lifecycle for the desktop app.
 * Electron-free so it can be unit tested with plain Node.
 */

import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MODELS, checkDevice } from '../../shared/models.js';
import { downloadFile, DownloadError, fileSize } from './downloader.js';

const FORMAT = 'gguf';

export class ModelManager {
  /**
   * @param {{modelsDir: string, fetchImpl?: typeof fetch, models?: object, deviceInfo?: () => Promise<object>}} o
   */
  constructor({ modelsDir, fetchImpl, models = MODELS, deviceInfo }) {
    this.modelsDir = modelsDir;
    this.statePath = path.join(modelsDir, 'state.json');
    this.fetchImpl = fetchImpl;
    this.models = models;
    this.deviceInfoImpl = deviceInfo;
    this.active = null; // { modelId, controller, promise, progress }
    this.listeners = new Set();
  }

  onProgress(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit(p) {
    for (const cb of this.listeners) cb(p);
  }

  async readState() {
    try {
      return JSON.parse(await fs.readFile(this.statePath, 'utf8'));
    } catch {
      return { selectedModelId: null, pausedByUser: false };
    }
  }

  async writeState(patch) {
    const next = { ...(await this.readState()), ...patch };
    await fs.mkdir(this.modelsDir, { recursive: true });
    await fs.writeFile(this.statePath, JSON.stringify(next, null, 2));
    return next;
  }

  modelPath(model) {
    return path.join(this.modelsDir, model.file);
  }

  async deviceInfo() {
    if (this.deviceInfoImpl) return this.deviceInfoImpl();
    await fs.mkdir(this.modelsDir, { recursive: true });
    const st = await fs.statfs(this.modelsDir);
    return {
      platform: process.platform,
      arch: process.arch,
      totalRamBytes: os.totalmem(),
      freeDiskBytes: Number(st.bavail) * Number(st.bsize),
    };
  }

  /** The model that is installed (fully verified on disk), if any. */
  async installedModel() {
    const { selectedModelId } = await this.readState();
    const candidates = selectedModelId ? [this.models[selectedModelId]] : Object.values(this.models);
    for (const m of candidates) {
      if (m && m.format === FORMAT && (await fileSize(this.modelPath(m))) === m.sizeBytes) return m;
    }
    return null;
  }

  async status() {
    const device = await this.deviceInfo();
    const check = checkDevice({ format: FORMAT, ...device });
    const state = await this.readState();
    const base = {
      device,
      options: check.options.map((o) => ({ model: publicModel(o.model), canRun: o.canRun, reasons: o.reasons })),
      recommendedModelId: check.recommended?.id ?? null,
    };

    if (this.active) {
      const m = this.models[this.active.modelId];
      return {
        ...base,
        state: this.active.progress?.phase === 'verifying' ? 'verifying' : 'downloading',
        model: publicModel(m),
        download: this.active.progress ?? { receivedBytes: await fileSize(`${this.modelPath(m)}.part`), totalBytes: m.sizeBytes },
      };
    }
    const installed = await this.installedModel();
    if (installed) return { ...base, state: 'installed', model: publicModel(installed) };

    const selected = state.selectedModelId && this.models[state.selectedModelId];
    if (selected) {
      const partial = await fileSize(`${this.modelPath(selected)}.part`);
      if (partial > 0) {
        return {
          ...base,
          state: 'paused',
          pausedByUser: Boolean(state.pausedByUser),
          model: publicModel(selected),
          download: { receivedBytes: partial, totalBytes: selected.sizeBytes },
          error: state.lastError ?? null,
        };
      }
    }
    if (!check.recommended) {
      return { ...base, state: 'unsupported', model: null, error: describeUnsupported(check.options) };
    }
    return { ...base, state: 'not-downloaded', model: null, error: state.lastError ?? null };
  }

  /** Starts or resumes a download. Resolves when verified; rejects on error or pause. */
  download(modelId) {
    // One download at a time, even if the user double-clicks.
    if (!this.pending) {
      this.pauseRequested = false;
      this.pending = this.startDownload(modelId).finally(() => { this.pending = null; });
    }
    return this.pending;
  }

  async startDownload(modelId) {
    const state = await this.readState();
    const device = await this.deviceInfo();
    const check = checkDevice({ format: FORMAT, ...device });
    const id = modelId || state.selectedModelId || check.recommended?.id;
    const model = this.models[id];
    if (!model || model.format !== FORMAT) throw new DownloadError('Unknown model', 'unknown_model');

    const option = check.options.find((o) => o.model.id === id);
    const partial = await fileSize(`${this.modelPath(model)}.part`);
    // A resumed download only needs the remaining space.
    const remaining = model.sizeBytes - partial;
    const diskOk = device.freeDiskBytes >= remaining + 256 * 1024 ** 2;
    const ramOk = !option || option.reasons.every((r) => !r.includes('RAM'));
    if (!ramOk || !diskOk) {
      throw new DownloadError(`This device can't run ${model.name}: ${option?.reasons.join('; ') || 'not enough free storage'}`, 'device');
    }

    // Switching models: remove other partial downloads so they don't eat disk.
    if (state.selectedModelId && state.selectedModelId !== id && this.models[state.selectedModelId]) {
      await fs.rm(`${this.modelPath(this.models[state.selectedModelId])}.part`, { force: true });
    }
    await this.writeState({ selectedModelId: id, pausedByUser: false, lastError: null });

    const controller = new AbortController();
    const active = { modelId: id, controller, progress: null };
    active.promise = downloadFile({
      url: model.url,
      dest: this.modelPath(model),
      sizeBytes: model.sizeBytes,
      sha256: model.sha256,
      signal: controller.signal,
      fetchImpl: this.fetchImpl,
      onProgress: (p) => {
        active.progress = p;
        this.emit({ modelId: id, ...p });
      },
    })
      .then(async () => {
        this.emit({ modelId: id, phase: 'done', receivedBytes: model.sizeBytes, totalBytes: model.sizeBytes });
        return publicModel(model);
      })
      .catch(async (e) => {
        if (e.code !== 'paused') await this.writeState({ lastError: e.message });
        this.emit({ modelId: id, phase: e.code === 'paused' ? 'paused' : 'error', error: e.message });
        throw e;
      })
      .finally(() => {
        if (this.active === active) this.active = null;
      });
    this.active = active;
    if (this.pauseRequested) controller.abort(); // pause() arrived while starting
    return active.promise;
  }

  async pause() {
    this.pauseRequested = true;
    if (this.pending && !this.active) await this.pending.catch(() => {});
    await this.writeState({ pausedByUser: true });
    if (this.active) {
      const p = this.active.promise.catch(() => {});
      this.active.controller.abort();
      await p;
    }
  }

  /** Resume an interrupted download on app start, unless the user paused it. */
  async resumeIfInterrupted() {
    const s = await this.status();
    if (s.state === 'paused' && !s.pausedByUser) {
      this.download(s.model.id).catch(() => {});
      return true;
    }
    return false;
  }

  async deleteModel() {
    await this.pause();
    for (const m of Object.values(this.models)) {
      if (m.format !== FORMAT) continue;
      await fs.rm(this.modelPath(m), { force: true });
      await fs.rm(`${this.modelPath(m)}.part`, { force: true });
    }
    await this.writeState({ selectedModelId: null, pausedByUser: false, lastError: null });
  }
}

export function publicModel(m) {
  if (!m) return null;
  const { id, name, family, licence, licenceUrl, sizeBytes, contextSize, quality, minRamBytes, url } = m;
  return { id, name, family, licence, licenceUrl, sizeBytes, contextSize, quality, minRamBytes, url };
}

function describeUnsupported(options) {
  const smallest = options[options.length - 1];
  return smallest
    ? `This device can't run the offline tutor: ${smallest.reasons.join('; ')}.`
    : 'No model is available for this device.';
}
