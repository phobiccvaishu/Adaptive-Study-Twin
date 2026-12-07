/**
 * Resumable, verified model downloader.
 *
 * - Downloads to `<file>.part`; progress survives app restarts.
 * - Resumes with an HTTP Range request from the bytes already on disk.
 *   If the server ignores the range (200 instead of 206), it restarts cleanly.
 * - Verifies size and SHA-256 before atomically renaming to the final name.
 *   A failed hash deletes the partial file so the next attempt starts fresh.
 * - pause() aborts the request but keeps the partial file.
 */

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';

export class DownloadError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

export async function fileSize(path) {
  try {
    return (await fs.stat(path)).size;
  } catch {
    return 0;
  }
}

export async function sha256File(path, onProgress) {
  const hash = createHash('sha256');
  const total = await fileSize(path);
  let done = 0;
  await pipeline(
    createReadStream(path, { highWaterMark: 4 * 1024 * 1024 }),
    new Transform({
      transform(chunk, _enc, cb) {
        hash.update(chunk);
        done += chunk.length;
        onProgress?.(done, total);
        cb();
      },
    }),
  );
  return hash.digest('hex');
}

/**
 * @param {object} o
 * @param {string} o.url
 * @param {string} o.dest        final file path
 * @param {number} o.sizeBytes   expected size
 * @param {string} o.sha256      expected lowercase hex digest
 * @param {(p: {phase: 'downloading'|'verifying', receivedBytes: number, totalBytes: number, bytesPerSecond: number}) => void} [o.onProgress]
 * @param {AbortSignal} [o.signal]  abort = pause (partial file is kept)
 * @param {typeof fetch} [o.fetchImpl]
 */
export async function downloadFile({ url, dest, sizeBytes, sha256, onProgress, signal, fetchImpl = fetch }) {
  const part = `${dest}.part`;
  let start = await fileSize(part);
  if (start > sizeBytes) {
    await fs.rm(part, { force: true });
    start = 0;
  }

  if (start < sizeBytes) {
    const headers = start > 0 ? { Range: `bytes=${start}-` } : {};
    let res;
    try {
      res = await fetchImpl(url, { headers, signal, redirect: 'follow' });
    } catch (e) {
      if (signal?.aborted) throw new DownloadError('Download paused', 'paused');
      throw new DownloadError(`Network error: ${e.message}`, 'network');
    }

    if (res.status === 416 && start > 0) {
      // Range not satisfiable: we probably already have everything; verify below.
    } else if (!res.ok) {
      throw new DownloadError(`Server returned HTTP ${res.status}`, 'http');
    } else {
      const resumed = res.status === 206;
      if (start > 0 && !resumed) start = 0; // server ignored Range: restart from zero
      let received = start;
      let windowStart = Date.now();
      let windowBytes = 0;
      let rate = 0;

      const counter = new Transform({
        transform(chunk, _enc, cb) {
          received += chunk.length;
          windowBytes += chunk.length;
          const now = Date.now();
          if (now - windowStart >= 500) {
            rate = (windowBytes * 1000) / (now - windowStart);
            windowStart = now;
            windowBytes = 0;
          }
          onProgress?.({ phase: 'downloading', receivedBytes: received, totalBytes: sizeBytes, bytesPerSecond: rate });
          cb(null, chunk);
        },
      });

      try {
        await pipeline(
          Readable.fromWeb(res.body),
          counter,
          createWriteStream(part, { flags: resumed ? 'a' : 'w' }),
          { signal },
        );
      } catch (e) {
        if (signal?.aborted) throw new DownloadError('Download paused', 'paused');
        throw new DownloadError(`Download interrupted: ${e.message}`, 'network');
      }
    }
  }

  const have = await fileSize(part);
  if (have !== sizeBytes) {
    if (have > sizeBytes) await fs.rm(part, { force: true });
    throw new DownloadError(`Incomplete download (${have} of ${sizeBytes} bytes)`, 'incomplete');
  }

  const digest = await sha256File(part, (done, total) =>
    onProgress?.({ phase: 'verifying', receivedBytes: done, totalBytes: total, bytesPerSecond: 0 }),
  );
  if (signal?.aborted) throw new DownloadError('Download paused', 'paused');
  if (digest !== sha256.toLowerCase()) {
    await fs.rm(part, { force: true });
    throw new DownloadError('Downloaded file failed the SHA-256 check and was deleted. Please try again.', 'checksum');
  }
  await fs.rename(part, dest);
  return dest;
}
