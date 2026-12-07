/**
 * Drives the real desktop app through the Chrome DevTools Protocol:
 * launches Electron, opens the chat page, asks a question, checks that the
 * answer streams in, then checks the Stop button. Also checks the security
 * settings (no Node in the page, only the narrow bridge).
 *
 * Usage: node scripts/electronSmoke.js   (model must already be installed)
 * Env:   STUDYTWIN_USER_DATA=<dir> to point at a profile with a model.
 */

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 9333;
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const args = [appDir, `--remote-debugging-port=${PORT}`];
if (process.env.STUDYTWIN_USER_DATA) args.push(`--user-data-dir=${process.env.STUDYTWIN_USER_DATA}`);
const child = spawn(electronPath, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env } });
child.stderr.on('data', (d) => { const s = String(d); if (/error/i.test(s) && !/dbus|GPU|viz|gles|vaapi/i.test(s)) process.stderr.write(s); });

let ws;
let nextId = 1;
const pending = new Map();
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
  return r.result.value;
}
async function waitFor(desc, expr, timeoutMs) {
  const start = Date.now();
  for (;;) {
    const v = await evaluate(expr).catch(() => null);
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for: ${desc}`);
    await sleep(500);
  }
}

try {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      target = list.find((t) => t.type === 'page' && t.url.startsWith('app://'));
    } catch { /* not up yet */ }
  }
  if (!target) throw new Error('Electron window did not appear');
  log('window loaded:', target.url);

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id).resolve(msg.result ?? msg);
      pending.delete(msg.id);
    }
  };

  // Security: page must not see Node; only the bridge.
  const sec = await evaluate(`({ require: typeof require, process: typeof process, bridge: Object.keys(window.studyTwinNative?.llm || {}).sort().join(',') })`);
  log('security:', JSON.stringify(sec));
  if (sec.require !== 'undefined' || sec.process !== 'undefined') throw new Error('Node is exposed to the page!');

  const status = await waitFor('model ready', `window.studyTwinNative.llm.getStatus().then(s => s.state === 'ready' ? s : (s.state === 'error' ? Promise.reject(new Error(s.error)) : null))`, 180000);
  log('status:', status.state, status.model.name);

  await evaluate(`history.pushState({}, '', '/chat'); dispatchEvent(new PopStateEvent('popstate')); true`);
  await waitFor('chat input enabled', `(() => { const i = document.querySelector('form input[type=text]'); return i && !i.disabled; })()`, 30000);
  log('chat page ready');

  const ask = async (text) => evaluate(`(() => {
    const input = document.querySelector('form input[type=text]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(text)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    setTimeout(() => input.form.requestSubmit(), 50);
    return true;
  })()`);

  const lastAnswer = `(() => { const b = [...document.querySelectorAll('[data-testid=message][data-role=assistant] .answer')]; return b.length ? b[b.length-1].textContent : ''; })()`;
  const stopVisible = `!!document.querySelector('button[aria-label="Stop generating"]')`;

  let t = Date.now();
  await ask('What is a prime number? Answer briefly.');
  await waitFor('Stop button while streaming', stopVisible, 30000);
  const samples = [];
  for (;;) {
    samples.push((await evaluate(lastAnswer)).length);
    if (!(await evaluate(stopVisible))) break;
    await sleep(400);
    if (Date.now() - t > 300000) throw new Error('answer took too long');
  }
  const answer = await evaluate(lastAnswer);
  const growing = new Set(samples.filter((n) => n > 0)).size;
  log(`answer finished in ${((Date.now() - t) / 1000).toFixed(1)}s; saw ${growing} distinct partial lengths while streaming`);
  console.log('---- answer in UI ----\n' + answer.slice(0, 600) + '\n----------------------');
  if (answer.length < 20 || growing < 3) throw new Error('Answer did not stream into the UI');

  // Stop
  await ask('Write a very long, detailed essay about the history of algebra.');
  await waitFor('streaming started', `${stopVisible} && ${lastAnswer}.length > 40`, 60000);
  t = Date.now();
  await evaluate(`document.querySelector('button[aria-label="Stop generating"]').click(); true`);
  await waitFor('Stop button gone', `!${stopVisible}`, 15000);
  const stopMs = Date.now() - t;
  const stoppedLen = (await evaluate(lastAnswer)).length;
  await sleep(1500);
  const afterLen = (await evaluate(lastAnswer)).length;
  log(`Stop: generation ended ${stopMs}ms after click; partial answer ${stoppedLen} chars, still ${afterLen} 1.5s later`);
  if (afterLen !== stoppedLen) throw new Error('Text kept growing after Stop');

  // Saved on device
  const saved = await evaluate(`JSON.parse(localStorage.getItem('studyTwin.chat.v1')).sessions.length`);
  log('chat sessions saved on device:', saved);

  log('ELECTRON SMOKE TEST PASSED');
  child.kill();
  process.exit(0);
} catch (e) {
  console.error('SMOKE TEST FAILED:', e.message);
  child.kill();
  process.exit(1);
}
