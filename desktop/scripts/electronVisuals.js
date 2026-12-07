/**
 * Graphs, drawn pictures and real images in the REAL desktop app with the REAL model.
 *
 *   node scripts/electronVisuals.js online  <profileDir> [shotsDir]
 *     ask a question, "Find real images" on Wikimedia Commons, keep one -> it is
 *     saved with title/author/licence/source
 *   node scripts/electronVisuals.js offline <profileDir> [shotsDir]   (run with the network OFF)
 *     on the same answer: "Draw graph" and "Draw picture" work on the device, and the
 *     kept web picture still shows, with its reference, from the local database
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchApp, log, sleep } from './cdp.js';

const [mode, profile, shots = profile] = process.argv.slice(2);
if (!['online', 'offline'].includes(mode) || !profile) throw new Error('usage: electronVisuals.js online|offline <profileDir> [shotsDir]');
await fs.mkdir(shots, { recursive: true });

const db = (method, ...args) => `window.studyTwinNative.db.call(${JSON.stringify(method)}, ...${JSON.stringify(args)})`;
const lastAssistant = `[...document.querySelectorAll('[data-testid=message][data-role=assistant]')].at(-1)`;
const clickButton = (label) => `(() => { const b = [...${lastAssistant}.querySelectorAll('button')].find(b => b.innerText.includes(${JSON.stringify(label)})); if (!b) return false; b.click(); return true; })()`;
const errorIn = `${lastAssistant}.querySelector('.error-text')?.innerText`;
const results = {};
const SESSION_TITLE = 'Visuals check';

const app = await launchApp({ userDataDir: profile });
try {
  await app.goto('/chat');
  await app.waitFor('tutor ready', `window.studyTwinNative.llm.getStatus().then(s => s.state === 'ready' && s)`, 120000);

  if (mode === 'online') {
    await app.evaluate(`(() => { const b = document.querySelector('[aria-label="New chat"]'); if (b) { b.click(); return true; } document.querySelector('[aria-label="Show chats"]')?.click(); setTimeout(() => document.querySelector('[aria-label="New chat"]')?.click(), 300); return true; })()`);
    await app.waitFor('new chat open', `!!document.querySelector('[data-testid=empty-chat]') && !document.querySelector('form input[type=text]').disabled`, 20000);
    await sleep(500);
    await app.evaluate(`(() => {
      const input = document.querySelector('form input[type=text]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'How does the graph of y = x^2 look, and what is a plant cell made of?');
      input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(200);
    await app.evaluate(`document.querySelector('form').requestSubmit(); true`);
    await app.waitFor('question sent', `document.querySelectorAll('[data-testid=message][data-role=user]').length > 0`, 10000);
    await app.waitFor('answer', `!document.querySelector('button[aria-label="Stop generating"]') && Boolean(${lastAssistant}?.querySelector('[aria-label="This explanation helped"]'))`, 300000);
    const sessions = await app.evaluate(db('listSessions'));
    await app.evaluate(db('renameSession', sessions[0]._id, SESSION_TITLE));

    if (!(await app.evaluate(clickButton('Find real images')))) throw new Error('"Find real images" button missing');
    await app.waitFor('search box', `Boolean(document.querySelector('[data-testid=image-search] input[name=q]'))`, 5000);
    await app.evaluate(`(() => {
      const input = document.querySelector('[data-testid=image-search] input[name=q]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'plant cell diagram');
      input.closest('form').requestSubmit(); return true; })()`);
    const t = Date.now();
    const found = await app.waitFor('image results', `document.querySelectorAll('[data-testid=image-result]').length || ${errorIn}`, 60000);
    if (typeof found === 'string') throw new Error(`image search failed: ${found}`);
    const refs = await app.evaluate(`[...document.querySelectorAll('[data-testid=image-result] [data-testid=image-reference]')].map(e => e.innerText)`);
    log(`${found} results in ${((Date.now() - t) / 1000).toFixed(1)}s:\n  ${refs.join('\n  ')}`);
    results.searchResults = found;
    results.everyResultHasLicenceAndSource = await app.evaluate(`[...document.querySelectorAll('[data-testid=image-result]')].every(f =>
      f.querySelector('img')?.naturalWidth > 0 && f.querySelector('[data-testid=image-reference] a[href^="https://commons.wikimedia.org/"]'))`);
    await app.screenshot(path.join(shots, 'v1-image-search.png'));

    await app.evaluate(`[...document.querySelectorAll('[data-testid=image-result] button')][0].click(); true`);
    await app.waitFor('saved', `Boolean(${lastAssistant}.querySelector('[data-testid=web-image] img'))`, 10000);
    const msgs = await app.evaluate(db('getMessages', sessions[0]._id));
    const visual = msgs.at(-1).visuals.find((v) => v.type === 'webimage');
    const [img] = await app.evaluate(db('getImages', [visual.imageId]));
    log('saved in SQLite:', JSON.stringify({ title: img.title, author: img.author, license: img.license, licenseUrl: img.licenseUrl, sourceUrl: img.sourceUrl, bytes: Math.round(img.dataUrl.length * 0.75) }));
    results.savedWithReference = Boolean(img.title && img.license && img.sourceUrl.startsWith('https://commons.wikimedia.org/') && img.dataUrl.startsWith('data:image/'));
    await app.screenshot(path.join(shots, 'v2-image-kept.png'));
    if (!results.everyResultHasLicenceAndSource || !results.savedWithReference) throw new Error('image reference missing');

    // Optional picture model: accept the licence and download through the app (resumes what is already on disk).
    if (!(await app.evaluate(clickButton('Generate image')))) throw new Error('"Generate image" button missing');
    await app.waitFor('picture model card', `Boolean(document.querySelector('[data-testid=image-model-card]'))`, 10000);
    const card = await app.evaluate(`document.querySelector('[data-testid=image-model-card]').innerText`);
    results.licenceShown = /CreativeML OpenRAIL-M/.test(card) && /Medical advice/.test(card);
    await app.screenshot(path.join(shots, 'v2b-image-model-card.png'));
    await app.evaluate(`(() => { const c = document.querySelector('[data-testid=image-model-card] input[type=checkbox]'); if (c && !c.checked) c.click(); return true; })()`);
    const t2 = Date.now();
    await app.evaluate(`[...document.querySelectorAll('[data-testid=image-model-card] button')].find(b => /Download|Resume/.test(b.innerText)).click(); true`);
    const st = await app.waitFor('picture model installed', `window.studyTwinNative.image.getStatus().then(s => (s.state === 'installed' && s.state) || (s.error && s.state !== 'downloading' && 'error: ' + s.error))`, 1800000);
    log(`picture model: ${st} after ${((Date.now() - t2) / 1000).toFixed(0)}s`);
    results.imageModelInstalled = st === 'installed';
    if (!results.imageModelInstalled || !results.licenceShown) throw new Error('picture model setup failed');
  } else {
    const session = (await app.evaluate(db('listSessions'))).find((s) => s.title === SESSION_TITLE);
    if (!session) throw new Error('run the online step first');
    await app.evaluate(`[...document.querySelectorAll('aside *')].find(e => e.innerText === ${JSON.stringify(SESSION_TITLE)})?.click(); true`);
    await app.waitFor('kept picture', `${lastAssistant}?.querySelector('[data-testid=web-image] img')?.naturalWidth > 0`, 15000);
    const ref = await app.evaluate(`${lastAssistant}.querySelector('[data-testid=web-image] [data-testid=image-reference]').innerText`);
    log('offline, kept picture shown with reference:', ref);
    results.webImageOffline = /via Wikimedia Commons/.test(ref);
    results.findImagesDisabledOffline = await app.evaluate(`[...${lastAssistant}.querySelectorAll('button')].some(b => b.innerText.includes('Real images need internet') && b.disabled)`);

    let t = Date.now();
    await app.evaluate(clickButton('Draw graph'));
    const graph = await app.waitFor('graph', `(${lastAssistant}.querySelector('[data-testid=graph] .recharts-surface') && 'rendered') || ${errorIn}`, 300000);
    log(`graph after ${((Date.now() - t) / 1000).toFixed(1)}s: ${graph}`);
    if (graph === 'rendered') log('  ', await app.evaluate(`${lastAssistant}.querySelector('[data-testid=graph]').innerText.replace(/\\s+/g, ' ').slice(0, 200)`));
    results.graph = graph;
    await sleep(500);
    await app.screenshot(path.join(shots, 'v3-graph.png'));

    t = Date.now();
    await app.evaluate(`(() => { const e = ${lastAssistant}.querySelector('.error-text'); if (e) e.remove(); return true; })()`);
    await app.evaluate(clickButton('Draw picture'));
    const picture = await app.waitFor('picture', `(${lastAssistant}.querySelector('[data-testid=illustration] img')?.naturalWidth > 0 && 'rendered') || ${errorIn}`, 400000);
    log(`picture after ${((Date.now() - t) / 1000).toFixed(1)}s: ${picture}`);
    results.picture = picture;
    await sleep(500);
    await app.screenshot(path.join(shots, 'v4-picture.png'));

    // A realistic picture made on this device by Stable Diffusion 1.5 (network is off).
    t = Date.now();
    await app.evaluate(`(() => { ${lastAssistant}.querySelectorAll('.error-text').forEach(e => e.remove()); return true; })()`);
    await app.evaluate(clickButton('Generate image'));
    const promptReady = await app.waitFor('picture prompt', `document.querySelector('[data-testid=image-generate] input[name=prompt]')?.value || (document.querySelector('[data-testid=image-model-card]') && 'NOT INSTALLED')`, 300000);
    if (promptReady === 'NOT INSTALLED') throw new Error('picture model not installed');
    log(`tutor wrote the picture prompt in ${((Date.now() - t) / 1000).toFixed(1)}s: "${promptReady}"`);
    t = Date.now();

    await app.evaluate(`document.querySelector('[data-testid=image-generate] form').requestSubmit(); true`);
    const generated = await app.waitFor('generated picture', `(() => { const el = ${lastAssistant};
        if (el.querySelector('[data-testid=generated-image] img')?.naturalWidth > 0) return 'rendered';
        if (!el.querySelector('[data-testid=image-generate]') && el.querySelector('.error-text')) return 'error: ' + el.querySelector('.error-text').innerText;
        const f = el.querySelector('[data-testid=image-generate] form'); const e = el.querySelector('.error-text');
        return f && e ? 'error: ' + e.innerText : null; })()`, 1500000);
    log(`picture generated after ${((Date.now() - t) / 1000).toFixed(1)}s: ${generated}`);
    if (generated === 'rendered') {
      const info = await app.evaluate(`(() => { const img = ${lastAssistant}.querySelector('[data-testid=generated-image] img'); return { w: img.naturalWidth, h: img.naturalHeight, caption: ${lastAssistant}.querySelector('[data-testid=generated-reference]').innerText }; })()`);
      log('  ', JSON.stringify(info));
      results.generatedLabelled = /AI-generated on this device/.test(info.caption) && /OpenRAIL-M/.test(info.caption);
    }
    results.generated = generated;
    await sleep(500);
    await app.screenshot(path.join(shots, 'v5-generated.png'));

    const msgs = await app.evaluate(db('getMessages', session._id));
    results.savedVisualTypes = msgs.at(-1).visuals.map((v) => v.type);
    log('visuals saved on the answer:', JSON.stringify(results.savedVisualTypes));
    if (!results.webImageOffline || graph !== 'rendered' || picture !== 'rendered' || generated !== 'rendered') throw new Error('offline visuals incomplete');
  }
  log('RESULTS', JSON.stringify(results));
  log(`VISUALS ${mode.toUpperCase()} CHECK PASSED`);
  await app.close();
  process.exit(0);
} catch (e) {
  console.error(`VISUALS ${mode.toUpperCase()} CHECK FAILED:`, e.message);
  log('partial results', JSON.stringify(results));
  await app.screenshot(path.join(shots, `v-${mode}-failure.png`)).catch(() => {});
  await app.close();
  process.exit(1);
}
