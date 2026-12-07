/**
 * First-run flow in the REAL app with a REAL download:
 *   fresh profile -> setup card -> choose model -> Download -> progress bar moves
 *   -> app killed mid-download -> app reopened -> download resumes by itself
 *   -> SHA-256 verified -> tutor ready.
 *
 * Usage: node scripts/electronDownloadFlow.js <freshProfileDir> [modelId] [screenshotDir]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchApp, log, sleep } from './cdp.js';

const [profile, modelId = 'qwen3-0.6b-q8', shots = profile] = process.argv.slice(2);
if (!profile) throw new Error('profile dir required');
await fs.rm(profile, { recursive: true, force: true });

const status = `window.studyTwinNative.llm.getStatus()`;
const progressPct = `Number(document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') ?? -1)`;

let app = await launchApp({ userDataDir: profile });
try {
  await app.goto('/chat');
  const card = await app.waitFor('setup card', `document.body.innerText.includes('Set up your tutor') && document.body.innerText`, 20000);
  log('setup card shown; RAM/disk shown:', /RAM/.test(card) && /free/.test(card));
  await app.screenshot(path.join(shots, '1-setup.png'));

  // Choose the model, then click Download.
  await app.evaluate(`(() => {
    const radios = [...document.querySelectorAll('input[name=model]')];
    const label = radios.map(r => r.closest('label')).find(l => l.innerText.includes(${JSON.stringify(modelId.startsWith('qwen') ? 'Qwen3' : 'Gemma')}));
    label.querySelector('input').click();
    return true;
  })()`);
  await sleep(300);
  await app.evaluate(`[...document.querySelectorAll('button')].find(b => b.innerText.includes('Download tutor')).click(); true`);
  await app.waitFor('progress >= 10%', `${progressPct} >= 10`, 300000);
  log('progress bar at', await app.evaluate(progressPct), '%');
  await app.screenshot(path.join(shots, '2-downloading.png'));
  const before = await app.evaluate(`${status}.then(s => s.download.receivedBytes)`);

  log('killing the app mid-download…');
  await app.close();
  await sleep(1000);

  app = await launchApp({ userDataDir: profile });
  await app.goto('/chat');
  const resumed = await app.waitFor('auto-resume', `${status}.then(s => s.state === 'downloading' ? s : null)`, 20000);
  log(`reopened: state=${resumed.state}, had ${before} bytes before closing`);
  const firstAfter = await app.waitFor('progress after reopen', `${status}.then(s => s.download && s.download.receivedBytes > 0 ? s.download.receivedBytes : null)`, 20000);
  if (firstAfter < before * 0.9) throw new Error(`Restarted from zero (${firstAfter} < ${before})`);
  log('resumed from', firstAfter, 'bytes (not from zero)');

  const ready = await app.waitFor('ready', `${status}.then(s => s.state === 'ready' ? s : (s.state === 'error' ? Promise.reject(new Error(s.error)) : null))`, 900000);
  log('tutor ready:', ready.model.name);
  await app.waitFor('chat input enabled', `!document.querySelector('form input[type=text]').disabled`, 20000);
  await app.screenshot(path.join(shots, '3-ready.png'));
  log('DOWNLOAD FLOW PASSED');
  await app.close();
  process.exit(0);
} catch (e) {
  console.error('DOWNLOAD FLOW FAILED:', e.message);
  await app.screenshot(path.join(shots, 'failure.png')).catch(() => {});
  await app.close();
  process.exit(1);
}
