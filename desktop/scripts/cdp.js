/** Minimal helpers to launch the desktop app and drive it over the DevTools protocol. */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

export async function launchApp({ userDataDir, port = 9333 } = {}) {
  // STUDYTWIN_APP_BINARY=<packaged executable> drives an installed build instead of the source tree.
  const binary = process.env.STUDYTWIN_APP_BINARY;
  const args = [...(binary ? [] : [appDir]), `--remote-debugging-port=${port}`];
  if (userDataDir) args.push(`--user-data-dir=${userDataDir}`);
  const child = spawn(binary || require('electron'), args, { stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', () => {});

  let target;
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(500);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page' && t.url.startsWith('app://'));
    } catch { /* not up yet */ }
  }
  if (!target) { child.kill(); throw new Error('Electron window did not appear'); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let nextId = 1;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.result ?? msg);
      pending.delete(msg.id);
    }
  };
  const send = (method, params = {}) => {
    const id = nextId++;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve) => pending.set(id, resolve));
  };
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
    return r.result.value;
  };
  const waitFor = async (desc, expr, timeoutMs) => {
    const start = Date.now();
    for (;;) {
      const v = await evaluate(expr).catch(() => null);
      if (v) return v;
      if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for: ${desc}`);
      await sleep(500);
    }
  };
  const screenshot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(file, Buffer.from(r.data, 'base64'));
  };
  const goto = (route) => evaluate(`history.pushState({}, '', ${JSON.stringify(route)}); dispatchEvent(new PopStateEvent('popstate')); true`);
  const close = async () => {
    try { ws.close(); } catch { /* ignore */ }
    child.kill('SIGKILL'); // simulate the app being closed abruptly
    await new Promise((r) => child.once('exit', r));
  };
  // The DevTools target can appear before the app page has loaded; wait for it.
  await waitFor('app page loaded', `location.href.startsWith('app://') && document.readyState === 'complete' && Boolean(document.querySelector('#root > *'))`, 30000);
  return { send, evaluate, waitFor, screenshot, goto, close, child };
}
