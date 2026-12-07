import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { deflateRawSync, crc32 } from 'node:zlib';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extractZip, listZip } from '../src/unzip.js';
import { ImageModelManager, friendlyEngineError } from '../src/imageModel.js';

/** Minimal zip writer for tests (deflate or stored entries). */
function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data, store = false, mode = 0o100644 } of entries) {
    const raw = Buffer.from(data);
    const body = store ? raw : deflateRawSync(raw);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(crc32(raw), 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0x031e, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(crc32(raw), 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE((mode << 16) >>> 0, 38); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, body);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const sha = (b) => createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'imgmodel-'));

test('unzip extracts stored and deflated files and refuses unsafe paths', async () => {
  const dir = await tmp();
  const zip = path.join(dir, 'e.zip');
  await fs.writeFile(zip, makeZip([
    { name: 'sd-cli', data: 'BINARY'.repeat(100), mode: 0o100755 },
    { name: 'lib/libggml.so', data: 'lib', store: true },
  ]));
  assert.deepEqual(listZip(await fs.readFile(zip)).map((e) => e.name), ['sd-cli', 'lib/libggml.so']);
  await extractZip(zip, path.join(dir, 'out'));
  assert.equal(await fs.readFile(path.join(dir, 'out', 'sd-cli'), 'utf8'), 'BINARY'.repeat(100));
  assert.equal(await fs.readFile(path.join(dir, 'out', 'lib', 'libggml.so'), 'utf8'), 'lib');

  for (const bad of ['../evil.txt', '/etc/evil', 'a/../../evil', 'C:/evil']) {
    await fs.writeFile(zip, makeZip([{ name: bad, data: 'x' }]));
    await assert.rejects(extractZip(zip, path.join(dir, 'out2')), /unsafe path/, bad);
  }
  await fs.writeFile(zip, makeZip([{ name: 'link', data: '/etc/passwd', mode: 0o120777 }]));
  await assert.rejects(extractZip(zip, path.join(dir, 'out3')), /symlink/);
  await fs.rm(dir, { recursive: true, force: true });
});

async function serve(files) {
  const server = createServer((req, res) => {
    const body = files[req.url];
    if (!body) { res.writeHead(404).end(); return; }
    const m = /bytes=(\d+)-/.exec(req.headers.range || '');
    const start = m ? Number(m[1]) : 0;
    res.writeHead(m ? 206 : 200, { 'content-length': body.length - start });
    res.end(body.subarray(start));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('download needs the licence, verifies every file, unpacks the engine and is then installed', async () => {
  const dir = await tmp();
  const zipBody = makeZip([{ name: 'sd-cli', data: '#!/bin/sh\necho hi\n', mode: 0o100755 }]);
  const model = Buffer.alloc(5000, 7);
  const { server, base } = await serve({ '/engine.zip': zipBody, '/model.gguf': model });
  const mgr = new ImageModelManager({
    dir, platform: 'linux', deviceInfo: async () => ({ totalRamBytes: 16 * 1024 ** 3, freeDiskBytes: 100 * 1024 ** 3 }),
    engine: { asset: 'engine.zip', url: `${base}/engine.zip`, sizeBytes: zipBody.length, sha256: sha(zipBody), binary: 'sd-cli' },
    files: {
      model: { file: 'model.gguf', url: `${base}/model.gguf`, sizeBytes: model.length, sha256: sha(model) },
    },
  });
  try {
    assert.equal((await mgr.status()).state, 'none');
    await assert.rejects(mgr.download(), /accept the model licence/);
    const events = [];
    mgr.onProgress((p) => events.push(p));
    const status = await mgr.download({ acceptLicence: true });
    assert.equal(status.state, 'installed');
    assert.equal(status.licenceAccepted, true);
    assert.ok(events.some((e) => e.file === 'model'));
    assert.equal(events.at(-1).phase, 'done');
    assert.equal(events.at(-1).receivedBytes, zipBody.length + model.length);
    assert.equal(await fs.readFile(path.join(dir, 'engine', 'sd-cli'), 'utf8'), '#!/bin/sh\necho hi\n');
    await assert.rejects(fs.stat(path.join(dir, 'engine.zip'))); // zip removed after unpacking
  } finally {
    server.close();
  }

  // A tampered model file fails the SHA-256 check and is not installed.
  const dir2 = await tmp();
  const { server: s2, base: b2 } = await serve({ '/engine.zip': zipBody, '/model.gguf': Buffer.alloc(5000, 9) });
  const bad = new ImageModelManager({
    dir: dir2, platform: 'linux', deviceInfo: async () => ({ totalRamBytes: 16 * 1024 ** 3, freeDiskBytes: 100 * 1024 ** 3 }),
    engine: { asset: 'engine.zip', url: `${b2}/engine.zip`, sizeBytes: zipBody.length, sha256: sha(zipBody), binary: 'sd-cli' },
    files: {
      model: { file: 'model.gguf', url: `${b2}/model.gguf`, sizeBytes: model.length, sha256: sha(model) },
    },
  });
  try {
    await assert.rejects(bad.download({ acceptLicence: true }), /SHA-256/);
    assert.notEqual((await bad.status()).state, 'installed');
  } finally {
    s2.close();
  }
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rm(dir2, { recursive: true, force: true });
});

function fakeInstalled(dir) {
  return Promise.all([
    fs.mkdir(path.join(dir, 'engine'), { recursive: true }).then(() => fs.writeFile(path.join(dir, 'engine', 'sd-cli'), 'bin')),
    fs.writeFile(path.join(dir, 'model.gguf'), 'model'),
  ]);
}

function fakeSpawn({ code = 0, lines = [], writeImage = true }) {
  const calls = [];
  const spawn = (bin, args, opts) => {
    calls.push({ bin, args, opts });
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => { child.killed = true; setImmediate(() => child.emit('close', null)); };
    (async () => {
      for (const l of lines) { child.stderr.write(l); await new Promise((r) => setImmediate(r)); }
      if (writeImage && code === 0) await fs.writeFile(args[args.indexOf('-o') + 1], Buffer.alloc(2000, 0xff));
      if (!child.killed) child.emit('close', code);
    })();
    return child;
  };
  return { spawn, calls };
}

const smallFiles = { model: { file: 'model.gguf', sizeBytes: 5 } };
const engine = { asset: 'e.zip', sizeBytes: 3, binary: 'sd-cli' };

test('generate runs sd-cli with safe arguments, reports steps and returns the picture', async () => {
  const dir = await tmp();
  await fakeInstalled(dir);
  const { spawn, calls } = fakeSpawn({ lines: ['loading model\n', '  |#####   | 445/686 -   3.49GB/s\r', '  |=====>     | 2/12 -  12.31s/it - ETA 01:04\r', '  |==========| 12/12 -  11.85s/it\n'] });
  const mgr = new ImageModelManager({ dir, platform: 'linux', spawnImpl: spawn, engine, files: smallFiles });
  const progress = [];
  const out = await mgr.generate({ prompt: 'a plant cell <lora:evil:5> cross-section' }, { onProgress: (p) => progress.push(p) });
  assert.equal(out.mime, 'image/jpeg');
  assert.equal(Buffer.from(out.data, 'base64').length, 2000);
  assert.equal(out.steps, 12);
  assert.deepEqual(progress.at(-1), { step: 12, total: 12, secondsPerStep: 11.85 });
  assert.ok(progress.every((p) => p.total === 12), 'model-loading bars are not counted as steps');
  const { bin, args, opts } = calls[0];
  assert.equal(bin, path.join(dir, 'engine', 'sd-cli'));
  assert.ok(!args.join(' ').includes('evil'), 'model/student text cannot add LoRA tags');
  assert.equal(args[args.indexOf('--sampling-method') + 1], 'dpm++2m');
  assert.ok(opts.env.LD_LIBRARY_PATH.startsWith(path.join(dir, 'engine')));
  assert.equal(opts.shell, undefined); // never through a shell
  assert.deepEqual(await fs.readdir(path.join(dir, 'tmp')), []); // output file cleaned up
  await assert.rejects(mgr.generate({ prompt: 'nude person' }), /not suitable/);
  await fs.rm(dir, { recursive: true, force: true });
});

test('generate explains engine failures and can be cancelled', async () => {
  const dir = await tmp();
  await fakeInstalled(dir);
  const failing = new ImageModelManager({
    dir, platform: 'linux', engine, files: smallFiles,
    spawnImpl: fakeSpawn({ code: 127, lines: ['./sd-cli: error while loading shared libraries: libgomp.so.1: cannot open shared object file\n'] }).spawn,
  });
  await assert.rejects(failing.generate({ prompt: 'a volcano erupting' }), /libgomp1/);

  const slow = fakeSpawn({ lines: Array.from({ length: 50 }, (_, i) => `| ${i}/50 - 1.0s/it\r`), writeImage: false });
  const mgr = new ImageModelManager({ dir, platform: 'linux', engine, files: smallFiles, spawnImpl: slow.spawn });
  const controller = new AbortController();
  const run = mgr.generate({ prompt: 'a volcano erupting' }, { signal: controller.signal });
  setImmediate(() => controller.abort());
  await assert.rejects(run, /Cancelled/);
  assert.equal(mgr.running, null);

  assert.match(friendlyEngineError('std::bad_alloc', 1), /memory/);
  await fs.rm(dir, { recursive: true, force: true });
});
