/**
 * Checks an INSTALLED build (AppImage, unpacked dir, installed .exe/.app):
 *
 *   STUDYTWIN_APP_BINARY=<path to executable> node scripts/electronPackagedCheck.js <profileDir>
 *
 * - the app ignores STUDYTWIN_DEV_URL (an installed app must only load its own bundle)
 * - the tutor answers a real question with the model already in <profileDir>
 * - a second launch with the same profile exits instead of opening a second copy
 */
import { spawn } from 'node:child_process';
import { launchApp, log, sleep } from './cdp.js';

const [profile] = process.argv.slice(2);
const binary = process.env.STUDYTWIN_APP_BINARY;
if (!profile || !binary) throw new Error('usage: STUDYTWIN_APP_BINARY=<exe> electronPackagedCheck.js <profileDir>');

process.env.STUDYTWIN_DEV_URL = 'http://127.0.0.1:9/'; // must be ignored by a packaged app
const results = {};
const app = await launchApp({ userDataDir: profile });
try {
  results.loadsOwnBundle = (await app.evaluate('location.href')).startsWith('app://bundle/');
  await app.goto('/chat');
  await app.waitFor('tutor ready', `window.studyTwinNative.llm.getStatus().then(s => s.state === 'ready' && s)`, 180000);

  await app.evaluate(`(() => { const b = document.querySelector('[aria-label="New chat"]'); if (b) { b.click(); return true; } document.querySelector('[aria-label="Show chats"]')?.click(); setTimeout(() => document.querySelector('[aria-label="New chat"]')?.click(), 300); return true; })()`);
  await app.waitFor('new chat', `!!document.querySelector('[data-testid=empty-chat]') && !document.querySelector('form input[type=text]').disabled`, 20000);
  await app.evaluate(`(() => {
    const input = document.querySelector('form input[type=text]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'In two sentences, what is photosynthesis?');
    input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(200);
  const t = Date.now();
  await app.evaluate(`document.querySelector('form').requestSubmit(); true`);
  const answer = await app.waitFor('answer', `(() => {
    if (document.querySelector('button[aria-label="Stop generating"]')) return null;
    const a = [...document.querySelectorAll('[data-testid=message][data-role=assistant] .answer')].at(-1);
    return a && a.innerText.trim().length > 20 ? a.innerText.trim() : null; })()`, 300000);
  results.answerSeconds = Math.round((Date.now() - t) / 1000);
  results.answered = /photosynth|light|plant|glucose|energy/i.test(answer);
  log(`answer in ${results.answerSeconds}s: ${answer.slice(0, 200).replace(/\s+/g, ' ')}`);

  // Second copy: should hand focus to the first window and exit by itself.
  const second = spawn(binary, [`--user-data-dir=${profile}`], { stdio: 'ignore' });
  const code = await Promise.race([
    new Promise((r) => second.once('exit', (c) => r(c))),
    sleep(15000).then(() => 'still running'),
  ]);
  if (code === 'still running') second.kill('SIGKILL');
  results.secondInstanceExited = code !== 'still running';
  results.firstStillAlive = (await app.evaluate('1 + 1')) === 2;

  log('RESULTS', JSON.stringify(results));
  const ok = results.loadsOwnBundle && results.answered && results.secondInstanceExited && results.firstStillAlive;
  log(ok ? 'PACKAGED CHECK PASSED' : 'PACKAGED CHECK FAILED');
  if (!ok) process.exitCode = 1;
} catch (e) {
  log('PACKAGED CHECK FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await app.close();
}
