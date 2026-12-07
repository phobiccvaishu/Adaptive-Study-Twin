import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { downloadFile, fileSize } from '../src/downloader.js';
import { ModelManager } from '../src/modelManager.js';

const DATA = randomBytes(3 * 1024 * 1024 + 123);
const SHA = createHash('sha256').update(DATA).digest('hex');
let server;
let base;
const seen = [];
let honourRange = true;
let dropAfterBytes = 0; // simulate a connection dropping mid-download

before(async () => {
  server = http.createServer((req, res) => {
    seen.push(req.headers.range || null);
    const m = honourRange && /bytes=(\d+)-/.exec(req.headers.range || '');
    const start = m ? Number(m[1]) : 0;
    const body = DATA.subarray(start);
    res.writeHead(m ? 206 : 200, { 'Content-Length': body.length });
    if (dropAfterBytes) {
      res.write(body.subarray(0, dropAfterBytes));
      setTimeout(() => res.destroy(), 20);
    } else {
      // Send in pieces so pause tests can interrupt mid-stream.
      let off = 0;
      const pump = () => {
        if (off >= body.length) return res.end();
        res.write(body.subarray(off, off + 256 * 1024));
        off += 256 * 1024;
        setTimeout(pump, 5);
      };
      pump();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/model.gguf`;
});
after(() => server.close());

async function tmp() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'st-dl-'));
}

test('interrupted download resumes with a Range request and verifies', async () => {
  const dir = await tmp();
  const dest = path.join(dir, 'm.gguf');
  honourRange = true;
  dropAfterBytes = 1024 * 1024;
  await assert.rejects(downloadFile({ url: base, dest, sizeBytes: DATA.length, sha256: SHA }), /interrupted|Incomplete/);
  const partial = await fileSize(`${dest}.part`);
  assert.ok(partial > 0 && partial < DATA.length, `partial=${partial}`);

  dropAfterBytes = 0;
  seen.length = 0;
  await downloadFile({ url: base, dest, sizeBytes: DATA.length, sha256: SHA });
  assert.equal(seen[0], `bytes=${partial}-`);
  assert.deepEqual(await fs.readFile(dest), DATA);
  assert.equal(await fileSize(`${dest}.part`), 0);
});

test('server ignoring Range restarts from zero instead of corrupting the file', async () => {
  const dir = await tmp();
  const dest = path.join(dir, 'm.gguf');
  await fs.writeFile(`${dest}.part`, DATA.subarray(0, 5000));
  honourRange = false;
  await downloadFile({ url: base, dest, sizeBytes: DATA.length, sha256: SHA });
  honourRange = true;
  assert.deepEqual(await fs.readFile(dest), DATA);
});

test('wrong SHA-256 deletes the file and reports a checksum error', async () => {
  const dir = await tmp();
  const dest = path.join(dir, 'm.gguf');
  await assert.rejects(
    downloadFile({ url: base, dest, sizeBytes: DATA.length, sha256: '0'.repeat(64) }),
    (e) => e.code === 'checksum',
  );
  assert.equal(await fileSize(dest), 0);
  assert.equal(await fileSize(`${dest}.part`), 0);
});

test('ModelManager: pause keeps progress, status says paused, resume completes', async () => {
  const dir = await tmp();
  const models = {
    tiny: { id: 'tiny', name: 'Tiny', family: 'gemma', format: 'gguf', file: 'tiny.gguf', url: base,
      sizeBytes: DATA.length, sha256: SHA, contextSize: 2048, minRamBytes: 1, quality: 'basic' },
  };
  const deviceInfo = async () => ({ totalRamBytes: 16 * 1024 ** 3, freeDiskBytes: 100 * 1024 ** 3 });
  const mm = new ModelManager({ modelsDir: dir, models, deviceInfo });

  assert.equal((await mm.status()).state, 'not-downloaded');
  const p = mm.download('tiny');
  await new Promise((r) => {
    const off = mm.onProgress((e) => { if (e.receivedBytes > 512 * 1024) { off(); r(); } });
  });
  await mm.pause();
  await assert.rejects(p, (e) => e.code === 'paused');

  // Simulates reopening the app: a new manager reads state from disk.
  const reopened = new ModelManager({ modelsDir: dir, models, deviceInfo });
  const st = await reopened.status();
  assert.equal(st.state, 'paused');
  assert.ok(st.download.receivedBytes > 0);
  assert.equal(await reopened.resumeIfInterrupted(), false, 'user-paused downloads wait for the user');

  await reopened.download('tiny');
  assert.equal((await reopened.status()).state, 'installed');

  await reopened.deleteModel();
  assert.equal((await reopened.status()).state, 'not-downloaded');
});

test('ModelManager: download interrupted by a crash auto-resumes on next launch', async () => {
  const dir = await tmp();
  const models = {
    tiny: { id: 'tiny', name: 'Tiny', family: 'gemma', format: 'gguf', file: 'tiny.gguf', url: base,
      sizeBytes: DATA.length, sha256: SHA, contextSize: 2048, minRamBytes: 1, quality: 'basic' },
  };
  const deviceInfo = async () => ({ totalRamBytes: 16 * 1024 ** 3, freeDiskBytes: 100 * 1024 ** 3 });
  // State as left by a killed app: model selected, partial file, not paused by the user.
  await fs.writeFile(path.join(dir, 'state.json'), JSON.stringify({ selectedModelId: 'tiny', pausedByUser: false }));
  await fs.writeFile(path.join(dir, 'tiny.gguf.part'), DATA.subarray(0, 100000));

  const mm = new ModelManager({ modelsDir: dir, models, deviceInfo });
  seen.length = 0;
  assert.equal(await mm.resumeIfInterrupted(), true);
  await mm.pending;
  assert.equal(seen[0], 'bytes=100000-');
  assert.equal((await mm.status()).state, 'installed');
});

test('ModelManager refuses devices without enough RAM', async () => {
  const dir = await tmp();
  const mm = new ModelManager({
    modelsDir: dir,
    deviceInfo: async () => ({ totalRamBytes: 2 * 1024 ** 3, freeDiskBytes: 100 * 1024 ** 3 }),
  });
  const st = await mm.status();
  assert.equal(st.state, 'unsupported');
  assert.match(st.error, /RAM/);
  await assert.rejects(mm.download('qwen3-0.6b-q8'), (e) => e.code === 'device');
});
