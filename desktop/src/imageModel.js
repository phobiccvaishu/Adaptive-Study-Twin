/**
 * Optional on-device image generator (Stable Diffusion 1.5, run by
 * stable-diffusion.cpp's sd-cli as a separate process). Electron-free so it can
 * be unit tested with plain Node. Downloads reuse the resumable, SHA-256
 * verified downloader; nothing runs until every file has passed its check.
 */
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn as nodeSpawn } from 'node:child_process';
import { downloadFile, DownloadError, fileSize } from './downloader.js';
import { extractZip } from './unzip.js';
import { IMAGE_MODEL, engineFor, imagePackSize, sdArgs, parseSdProgress } from '../../shared/imageModels.js';

const exists = async (p) => (await fileSize(p)) > 0;
const GENERATE_TIMEOUT_MS = 20 * 60 * 1000;

export class ImageModelManager {
  constructor({ dir, fetchImpl, spawnImpl = nodeSpawn, platform = process.platform, arch = process.arch, deviceInfo, engine, files } = {}) {
    this.dir = dir;
    this.statePath = path.join(dir, 'state.json');
    this.fetchImpl = fetchImpl;
    this.spawn = spawnImpl;
    this.engine = engine === undefined ? engineFor(platform, arch) : engine;
    this.files = files || IMAGE_MODEL.files;
    this.platform = platform;
    this.deviceInfoImpl = deviceInfo;
    this.active = null; // { controller, progress, promise }
    this.running = null; // current generation
    this.listeners = new Set();
  }

  onProgress(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  emit(p) { for (const cb of this.listeners) cb(p); }

  get engineDir() { return path.join(this.dir, 'engine'); }
  get binaryPath() { return path.join(this.engineDir, this.engine?.binary || 'sd-cli'); }
  filePath() { return path.join(this.dir, this.files.model.file); }

  async readState() {
    try { return JSON.parse(await fs.readFile(this.statePath, 'utf8')); } catch { return { licenceAccepted: false, pausedByUser: false }; }
  }
  async writeState(patch) {
    const next = { ...(await this.readState()), ...patch };
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.statePath, JSON.stringify(next, null, 2));
    return next;
  }

  async deviceInfo() {
    if (this.deviceInfoImpl) return this.deviceInfoImpl();
    await fs.mkdir(this.dir, { recursive: true });
    const st = await fs.statfs(this.dir);
    return { totalRamBytes: os.totalmem(), freeDiskBytes: st.bavail * st.bsize };
  }

  async installed() {
    return Boolean(this.engine) && (await exists(this.binaryPath)) && (await exists(this.filePath()));
  }

  /** Bytes already on disk (finished files + partial downloads). */
  async bytesOnDisk() {
    let n = (await exists(this.binaryPath)) ? this.engine.sizeBytes : await fileSize(path.join(this.dir, `${this.engine.asset}.part`));
    const p = this.filePath();
    n += (await exists(p)) ? this.files.model.sizeBytes : await fileSize(`${p}.part`);
    return n;
  }

  info() {
    const { id, name, licence, licenceUrl, engineLicence, engineRelease, minRamBytes } = IMAGE_MODEL;
    return { id, name, licence, licenceUrl, engineLicence, engineRelease, minRamBytes, sizeBytes: this.packSize() };
  }

  packSize() {
    return this.files === IMAGE_MODEL.files ? imagePackSize(this.engine) : (this.engine?.sizeBytes || 0) + this.files.model.sizeBytes;
  }

  async status() {
    const base = { model: this.info() };
    if (!this.engine) return { ...base, state: 'unsupported', error: 'Picture generation is not available for this computer type yet.' };
    const st = await this.readState();
    const shared = { ...base, licenceAccepted: Boolean(st.licenceAccepted) };
    if (this.active) return { ...shared, state: 'downloading', progress: this.active.progress };
    if (await this.installed()) return { ...shared, state: this.running ? 'generating' : 'installed' };
    const have = await this.bytesOnDisk();
    if (have > 0) return { ...shared, state: 'paused', pausedByUser: Boolean(st.pausedByUser), receivedBytes: have, error: st.lastError || null };
    return { ...shared, state: 'none', error: st.lastError || null };
  }

  /** Downloads the engine and the model (resumable). The licence must be accepted first. */
  download({ acceptLicence = false } = {}) {
    if (!this.pending) this.pending = this.startDownload(acceptLicence).finally(() => { this.pending = null; });
    return this.pending;
  }

  async startDownload(acceptLicence) {
    if (!this.engine) throw new DownloadError('Picture generation is not available for this computer type yet.', 'unsupported');
    let st = await this.readState();
    if (!st.licenceAccepted && !acceptLicence) throw new DownloadError('Please read and accept the model licence first.', 'licence');
    st = await this.writeState({ licenceAccepted: true, pausedByUser: false, lastError: null });

    const device = await this.deviceInfo();
    if (device.totalRamBytes < IMAGE_MODEL.minRamBytes) {
      throw new DownloadError(`Picture generation needs at least ${Math.round(IMAGE_MODEL.minRamBytes / 1024 ** 3)} GB of RAM.`, 'device');
    }
    const total = this.packSize();
    const remaining = total - (await this.bytesOnDisk());
    if (device.freeDiskBytes < remaining + 512 * 1024 ** 2) throw new DownloadError('Not enough free storage for the picture model.', 'device');

    const controller = new AbortController();
    const active = { controller, progress: null };
    this.active = active;
    if (this.pauseRequested) controller.abort();
    const jobs = [
      { key: 'engine', url: this.engine.url, dest: path.join(this.dir, this.engine.asset), sizeBytes: this.engine.sizeBytes, sha256: this.engine.sha256, done: () => exists(this.binaryPath) },
      { key: 'model', ...this.files.model, dest: this.filePath(), done: () => exists(this.filePath()) },
    ];
    active.promise = (async () => {
      let before = 0;
      for (const job of jobs) {
        if (!(await job.done())) {
          await fs.mkdir(path.dirname(job.dest), { recursive: true });
          await downloadFile({
            url: job.url, dest: job.dest, sizeBytes: job.sizeBytes, sha256: job.sha256, signal: controller.signal, fetchImpl: this.fetchImpl,
            onProgress: (p) => {
              active.progress = { ...p, file: job.key, receivedBytes: before + p.receivedBytes, totalBytes: total };
              this.emit(active.progress);
            },
          });
          if (job.key === 'engine') {
            // Verified zip -> engine folder; then make the binary runnable and drop the zip.
            await fs.rm(this.engineDir, { recursive: true, force: true });
            await extractZip(job.dest, this.engineDir);
            if (!(await exists(this.binaryPath))) throw new DownloadError(`The engine download has no ${this.engine.binary}.`, 'engine');
            if (this.platform !== 'win32') await fs.chmod(this.binaryPath, 0o755);
            await fs.rm(job.dest, { force: true });
          }
        }
        before += job.sizeBytes;
      }
      this.emit({ phase: 'done', receivedBytes: total, totalBytes: total });
    })()
      .catch(async (e) => {
        if (e.code !== 'paused') await this.writeState({ lastError: e.message });
        this.emit({ phase: e.code === 'paused' ? 'paused' : 'error', error: e.message });
        throw e;
      })
      .finally(() => { if (this.active === active) this.active = null; this.pauseRequested = false; });
    return active.promise.then(() => this.status());
  }

  async pause() {
    this.pauseRequested = true;
    await this.writeState({ pausedByUser: true });
    if (this.active) {
      const p = this.active.promise.catch(() => {});
      this.active.controller.abort();
      await p;
    }
    this.pauseRequested = false;
  }

  async remove() {
    await this.pause();
    this.running?.kill();
    await fs.rm(this.dir, { recursive: true, force: true });
  }

  /**
   * Makes one picture. Resolves { mime, data (base64), seconds, steps }.
   * onProgress({ step, total, secondsPerStep }); abort via signal.
   */
  async generate({ prompt, seed, steps = 12 } = {}, { onProgress, signal } = {}) {
    if (!(await this.installed())) throw new Error('The picture model is not downloaded yet.');
    if (this.running) throw new Error('A picture is already being made. Please wait for it to finish.');
    const tmpDir = path.join(this.dir, 'tmp');
    await fs.mkdir(tmpDir, { recursive: true });
    const outPath = path.join(tmpDir, `out-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`);
    const threads = Math.max(1, (os.availableParallelism?.() || os.cpus().length) - 1);
    const args = sdArgs({ prompt, seed, steps }, { modelPath: this.filePath(), outPath, threads });
    const env = { ...process.env };
    if (this.platform === 'linux') env.LD_LIBRARY_PATH = [this.engineDir, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
    if (this.platform === 'darwin') env.DYLD_LIBRARY_PATH = [this.engineDir, env.DYLD_LIBRARY_PATH].filter(Boolean).join(':');

    const started = Date.now();
    let log = '';
    const child = this.spawn(this.binaryPath, args, { cwd: this.engineDir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.running = child;
    const kill = () => { try { child.kill(); } catch { /* already gone */ } };
    const timer = setTimeout(kill, GENERATE_TIMEOUT_MS);
    signal?.addEventListener('abort', kill, { once: true });
    const onData = (chunk) => {
      log = (log + chunk.toString()).slice(-20_000);
      const p = parseSdProgress(log.slice(-400));
      if (p) onProgress?.(p);
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    try {
      const code = await new Promise((resolve, reject) => {
        child.on('error', reject);
        child.on('close', (c) => resolve(c));
      });
      if (signal?.aborted) throw new Error('Cancelled');
      if (code !== 0) throw new Error(friendlyEngineError(log, code));
      const data = await fs.readFile(outPath);
      if (data.length < 100) throw new Error('The picture model produced no image.');
      const last = parseSdProgress(log);
      return { mime: 'image/jpeg', data: data.toString('base64'), seconds: Math.round((Date.now() - started) / 1000), steps: last?.total ?? steps };
    } catch (e) {
      if (e.code === 'ENOENT') throw new Error('The picture engine is missing. Remove and download the picture model again.');
      if (e.code === 'EACCES' || e.code === 'EPERM') throw new Error('This computer blocked the picture engine from running.');
      throw e;
    } finally {
      clearTimeout(timer);
      this.running = null;
      await fs.rm(outPath, { force: true });
    }
  }
}

export function friendlyEngineError(log, code) {
  const text = String(log);
  if (/libgomp/.test(text)) return 'The picture engine needs the system library libgomp1 (install it with your package manager).';
  if (/error while loading shared libraries: (\S+)/.test(text)) return `The picture engine is missing a system library: ${RegExp.$1}`;
  if (/Application Control|blocked by your administrator/i.test(text)) return 'Windows blocked the picture engine (Smart App Control). A signed build of the app is needed on this PC.';
  if (/alloc|out of memory|bad_alloc/i.test(text)) return 'Not enough memory to make a picture. Close other apps and try again.';
  const lastError = text.split('\n').reverse().find((l) => /error/i.test(l));
  return `The picture engine stopped (code ${code})${lastError ? `: ${lastError.trim().slice(0, 200)}` : ''}`;
}
