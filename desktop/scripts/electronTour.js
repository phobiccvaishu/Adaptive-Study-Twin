/**
 * Screenshots of every page of the REAL desktop app, in light and dark mode,
 * using whatever is already saved in the profile (chats, quizzes, pictures).
 *
 *   node scripts/electronTour.js <profileDir> [shotsDir]
 *
 * Also checks a few things on each page.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchApp, log, sleep } from './cdp.js';

const [profile, shots = profile] = process.argv.slice(2);
if (!profile) throw new Error('usage: electronTour.js <profileDir> [shotsDir]');
await fs.mkdir(shots, { recursive: true });

const db = (method, ...args) => `window.studyTwinNative.db.call(${JSON.stringify(method)}, ...${JSON.stringify(args)})`;
const results = {};
const app = await launchApp({ userDataDir: profile });

try {
  await app.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  await app.goto('/chat');
  await app.waitFor('tutor ready', `window.studyTwinNative.llm.getStatus().then(s => s.state === 'ready' && s)`, 120000);
  const sessions = await app.evaluate(db('listSessions'));
  const withVisuals = [];
  for (const s of sessions) {
    const msgs = await app.evaluate(db('getMessages', s._id));
    const n = msgs.reduce((k, m) => k + (m.visuals?.length || 0), 0);
    if (n) withVisuals.push({ id: s._id, title: s.title, n });
  }
  withVisuals.sort((a, b) => b.n - a.n);
  const chatId = withVisuals[0]?.id || sessions[0]?._id;
  log(`${sessions.length} chats; showing "${withVisuals[0]?.title || sessions[0]?.title}" (${withVisuals[0]?.n || 0} visuals)`);

  for (const scheme of ['light', 'dark']) {
    await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });

    await app.goto('/dashboard');
    await app.waitFor('progress page', `document.body.innerText.includes('Your progress') && !document.body.innerText.includes('Loading your progress')`, 20000);
    await sleep(800);
    await app.screenshot(path.join(shots, `tour-${scheme}-1-progress.png`));

    await app.goto(`/chat?session=${encodeURIComponent(chatId)}`);
    await app.waitFor('chat messages', `document.querySelectorAll('[data-testid=message]').length > 0`, 20000);
    await sleep(2500); // diagrams and saved pictures load after the text
    await app.evaluate(`document.querySelector('[data-testid=message][data-role=user]')?.scrollIntoView({ block: 'start' }); true`);
    await sleep(500);
    await app.screenshot(path.join(shots, `tour-${scheme}-2-chat-top.png`));
    await app.evaluate(`document.querySelector('[data-role=assistant] .answer')?.lastElementChild?.scrollIntoView({ block: 'center' }); true`);
    await sleep(500);
    await app.screenshot(path.join(shots, `tour-${scheme}-2b-chat-answer-end.png`));
    await app.evaluate(`(() => { const s = [...document.querySelectorAll('main *, div')].filter(e => e.scrollHeight > e.clientHeight + 40 && getComputedStyle(e).overflowY !== 'visible'); s.forEach(e => e.scrollTop = e.scrollHeight); return s.length; })()`);
    await sleep(1200);
    await app.screenshot(path.join(shots, `tour-${scheme}-3-chat-bottom.png`));
    if (scheme === 'light') {
      results.chat = await app.evaluate(`({
        messages: document.querySelectorAll('[data-testid=message]').length,
        visuals: ['graph','illustration','web-image','generated-image','diagram'].filter(t => document.querySelector('[data-testid=' + t + ']')),
        sidebarChats: document.querySelectorAll('nav li').length,
      })`);
    }

    await app.goto('/quiz');
    await app.waitFor('quiz setup', `document.body.innerText.includes('Quiz yourself')`, 20000);
    await sleep(500);
    await app.screenshot(path.join(shots, `tour-${scheme}-4-quiz.png`));

    await app.goto('/study-plan');
    await app.waitFor('study plan', `!document.body.innerText.includes("Putting today's plan together") && document.body.innerText.includes("Today's study plan")`, 400000);
    await sleep(500);
    await app.screenshot(path.join(shots, `tour-${scheme}-5-plan.png`));
    if (scheme === 'light') results.planTasks = await app.evaluate(`document.querySelectorAll('main ol li h3').length`);
  }

  // The tutor answer page should never fall back to unstyled defaults: check a few computed colours.
  results.styled = await app.evaluate(`(() => {
    const bg = getComputedStyle(document.body).backgroundColor;
    const btn = document.querySelector('.btn-primary, .btn-secondary');
    return { bodyBg: bg, button: btn ? getComputedStyle(btn).borderRadius : null };
  })()`);
  log('RESULTS', JSON.stringify(results));
  log('TOUR DONE');
} catch (e) {
  await app.screenshot(path.join(shots, 'tour-failure.png')).catch(() => {});
  log('TOUR FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await app.close();
}
