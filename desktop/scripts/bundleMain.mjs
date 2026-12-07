/**
 * Bundles the Electron main process for packaging.
 *
 * src/main.js imports ../../shared/*.js, which lives outside desktop/ and so
 * would be missing from the packaged app. esbuild inlines it into one file,
 * dist-electron/main.js. node-llama-cpp stays external: it must load from
 * node_modules with its prebuilt binaries in their original layout
 * (https://node-llama-cpp.withcat.ai/guide/electron).
 */
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist-electron');

await fs.rm(out, { recursive: true, force: true });
await build({
  entryPoints: [path.join(root, 'src', 'main.js')],
  outfile: path.join(out, 'main.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['electron', 'node-llama-cpp'],
  // Bundled CommonJS helpers may call require(); give ESM output a real one.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  legalComments: 'linked',
  logLevel: 'info',
});
await fs.copyFile(path.join(root, 'src', 'preload.cjs'), path.join(out, 'preload.cjs'));
console.log('main process bundled to', path.relative(root, out));
