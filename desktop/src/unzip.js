/**
 * Small, dependency-free .zip extractor for the verified engine download
 * (stored and deflate entries). Refuses absolute paths, ".." and symlinks.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export function listZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== CENTRAL) throw new Error('corrupt zip directory');
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const mode = (buf.readUInt32LE(p + 38) >>> 16) & 0xffff;
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.push({ name, method, compressedSize, size, mode, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function safeTarget(root, name) {
  const clean = name.replace(/\\/g, '/');
  if (clean.startsWith('/') || /^[a-z]:/i.test(clean) || clean.split('/').includes('..')) throw new Error(`unsafe path in zip: ${name}`);
  const target = path.resolve(root, clean);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`unsafe path in zip: ${name}`);
  return target;
}

/** Extracts every entry of `zipPath` into `destDir`. Returns the extracted file paths. */
export async function extractZip(zipPath, destDir) {
  const buf = await fs.readFile(zipPath);
  const root = path.resolve(destDir);
  await fs.mkdir(root, { recursive: true });
  const out = [];
  for (const e of listZip(buf)) {
    const target = safeTarget(root, e.name);
    if (e.name.endsWith('/')) { await fs.mkdir(target, { recursive: true }); continue; }
    if ((e.mode & 0o170000) === 0o120000) throw new Error(`symlink in zip refused: ${e.name}`);
    if (buf.readUInt32LE(e.localOffset) !== LOCAL) throw new Error('corrupt zip entry');
    const start = e.localOffset + 30 + buf.readUInt16LE(e.localOffset + 26) + buf.readUInt16LE(e.localOffset + 28);
    const raw = buf.subarray(start, start + e.compressedSize);
    let data;
    if (e.method === 0) data = raw;
    else if (e.method === 8) data = inflateRawSync(raw);
    else throw new Error(`unsupported zip compression (${e.method}) for ${e.name}`);
    if (data.length !== e.size) throw new Error(`size mismatch for ${e.name}`);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data, { mode: e.mode & 0o777 ? (e.mode & 0o777) | 0o600 : 0o644 });
    out.push(target);
  }
  return out;
}
