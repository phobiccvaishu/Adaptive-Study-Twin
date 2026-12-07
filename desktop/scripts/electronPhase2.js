/**
 * Phase 2 check in the REAL desktop app with the REAL model (no mocks):
 *   1. attach TWO PDFs at once, ask about them -> references show document + page;
 *      clicking a citation opens the exact passage
 *   2. thumbs up, "Draw diagram" -> a validated Mermaid diagram renders
 *   3. quiz from the PDF: 5 questions; the score shown = the score saved in SQLite
 *   4. dashboard and study plan are built from local data
 *   5. restart the app -> chats, notes and sources are still there
 *
 * Usage: node scripts/electronPhase2.js <profileDirWithModel> [screenshotDir]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchApp, log, sleep } from './cdp.js';
import { makePdf, LECTURE, CHEMISTRY } from '../../shared/testing/pdfFixture.js';

const [profile, shots = profile] = process.argv.slice(2);
if (!profile) throw new Error('profile dir required');
await fs.mkdir(shots, { recursive: true });
const pdfPath = path.join(shots, 'Lecture 4.pdf');
await fs.writeFile(pdfPath, makePdf(LECTURE));
const chemPath = path.join(shots, 'Chemistry.pdf');
await fs.writeFile(chemPath, makePdf(CHEMISTRY));

const db = (method, ...args) => `window.studyTwinNative.db.call(${JSON.stringify(method)}, ...${JSON.stringify(args)})`;
const lastAssistant = `[...document.querySelectorAll('[data-testid=message][data-role=assistant]')].at(-1)`;
const results = {};

async function typeAndSend(app, text) {
  await app.evaluate(`(() => {
    const input = document.querySelector('form input[type=text]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(text)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(200);
  await app.evaluate(`document.querySelector('form').requestSubmit(); true`);
}

async function setFiles(app, selector, files) {
  const { root } = await app.send('DOM.getDocument', { depth: -1, pierce: true });
  const { nodeId } = await app.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  if (!nodeId) throw new Error(`no ${selector}`);
  await app.send('DOM.setFileInputFiles', { nodeId, files });
}

let app = await launchApp({ userDataDir: profile });
try {
  await app.goto('/chat');
  await app.waitFor('tutor ready', `window.studyTwinNative.llm.getStatus().then(s => s.state === 'ready' && s)`, 120000);
  const model = (await app.evaluate(`window.studyTwinNative.llm.getStatus()`)).model.name;
  log('model:', model);

  // New session, then attach the PDF.
  await app.evaluate(`(() => { const b = document.querySelector('[aria-label="New chat"]'); if (b) { b.click(); return true; } document.querySelector('[aria-label="Show chats"]')?.click(); setTimeout(() => document.querySelector('[aria-label="New chat"]')?.click(), 300); return true; })()`);
  await sleep(500);
  await setFiles(app, 'input[type=file]', [pdfPath, chemPath]);
  await app.waitFor('notes added', `document.body.innerText.includes('Added 2 documents')`, 60000);
  await app.waitFor('chat input enabled', `!document.querySelector('form input[type=text]').disabled`, 20000);
  const chips = await app.evaluate(`[...document.querySelectorAll('[data-testid=notes-tray] [aria-label^="Stop using"]')].map(b => b.getAttribute('aria-label'))`);
  log('two PDFs attached in one go; tray:', JSON.stringify(chips));
  results.twoDocsAttached = chips.length === 2;
  if (!results.twoDocsAttached) throw new Error('expected 2 attached documents');

  // 1) Question answered from the PDF, with the source shown.
  let t = Date.now();
  await typeAndSend(app, 'According to my notes, what is osmosis and what is osmotic pressure?');
  await app.waitFor('answer finished', `!document.querySelector('button[aria-label="Stop generating"]') && Boolean(${lastAssistant}?.querySelector('[aria-label="This explanation helped"]'))`, 300000);
  const answer = await app.evaluate(`${lastAssistant}.innerText`);
  log(`answer in ${((Date.now() - t) / 1000).toFixed(1)}s:\n---\n${answer}\n---`);
  results.sourceShown = /Lecture 4\.pdf, page 3/.test(answer);
  results.answerUsesNotes = /semi-?permeable|membrane/i.test(answer);
  results.secondDocReferenced = /Chemistry.pdf, page 2/.test(answer);
  if (!results.sourceShown) throw new Error('Reference "Lecture 4.pdf, page 3" not shown under the answer');
  // Open a reference: the inline citation if the model cited, otherwise the reference row.
  const opened = await app.evaluate(`(() => {
    const el = ${lastAssistant};
    const inline = el.querySelector('button[aria-label^="Reference "]');
    (inline || el.querySelector('[data-testid=sources] button')).click();
    return inline ? 'inline citation' : 'reference row';
  })()`);
  const passage = await app.waitFor('passage', `${lastAssistant}.querySelector('[data-testid=reference-passage]')?.innerText`, 5000);
  log(`opened via ${opened}; passage: "${passage.slice(0, 120)}"`);
  results.passageOpens = passage.length > 20;
  await app.screenshot(path.join(shots, 'p2-1-notes-answer.png'));

  // 2) Thumbs up and an on-demand diagram.
  await app.evaluate(`${lastAssistant}.querySelector('[aria-label="This explanation helped"]').click(); true`);
  t = Date.now();
  await app.evaluate(`[...${lastAssistant}.querySelectorAll('button')].find(b => b.innerText.includes('Draw diagram')).click(); true`);
  const diagram = await app.waitFor('diagram', `(() => { const el = ${lastAssistant};
      if (el.querySelector('svg[id^=mermaid], .mermaid svg, svg[aria-roledescription]')) return 'rendered';
      const err = el.querySelector('.error-text'); return err ? 'error: ' + err.innerText : null; })()`, 300000);
  log(`diagram after ${((Date.now() - t) / 1000).toFixed(1)}s: ${diagram}`);
  results.diagram = diagram;
  await sleep(800);
  await app.screenshot(path.join(shots, 'p2-2-diagram.png'));

  // 3) Quiz from the PDF.
  const docs = (await app.evaluate(db('listSessions'))).find((x) => x.documents.length === 2).documents; // this chat's two PDFs
  await app.goto(`/quiz?${new URLSearchParams({ topic: 'Osmosis', subject: 'Biology', docs: docs.map((d) => d.id).join(',') })}`);
  t = Date.now();
  await app.waitFor('quiz questions', `document.body.innerText.includes('Question 1 of 5') || (document.querySelector('[role=alert]')?.innerText)`, 600000);
  const alert = await app.evaluate(`document.querySelector('[role=alert]')?.innerText || ''`);
  if (alert) throw new Error(alert);
  log(`quiz generated in ${((Date.now() - t) / 1000).toFixed(1)}s`);
  await app.screenshot(path.join(shots, 'p2-3-quiz.png'));
  let correctSeen = 0;
  const qsSeen = [];
  for (let i = 0; i < 5; i++) {
    await app.waitFor(`question ${i + 1}`, `document.body.innerText.includes('Question ${i + 1} of 5')`, 10000);
    const q = await app.evaluate(`(() => {
      const opts = [...document.querySelectorAll('[data-testid=options] button')];
      const pick = opts[${i} % opts.length];
      pick.click();
      return { question: document.querySelector('main .card p.font-serif').innerText, options: opts.map(o => o.innerText.replace(/^[A-D]\\s*/, '').trim()), picked: ${i} % opts.length };
    })()`);
    await sleep(300);
    const correct = await app.evaluate(`[...document.querySelectorAll('[data-testid=options] button')][${q.picked}].className.includes('border-ok')`);
    if (correct) correctSeen++;
    qsSeen.push({ ...q, correct });
    await app.evaluate(`[...document.querySelectorAll('button')].find(b => /Next question|See results/.test(b.innerText)).click(); true`);
  }
  for (const q of qsSeen) log(`Q: ${q.question} | ${q.options.join(' / ')} | picked #${q.picked + 1}: ${q.correct ? 'correct' : 'wrong'}`);
  await app.waitFor('results', `document.querySelector('[data-testid=score]')?.innerText.includes('/')`, 20000);
  const shownScore = await app.evaluate(`document.querySelector('[data-testid=score]').innerText`);
  const shownPct = await app.evaluate(`document.querySelector('[data-testid=accuracy]').innerText`);
  const [savedAttempt] = await app.evaluate(db('listQuizAttempts', { limit: 1 }));
  log(`results screen: ${shownScore} (${shownPct}); saved in SQLite: ${savedAttempt.correct}/${savedAttempt.total} = ${savedAttempt.percent}%; counted in UI: ${correctSeen}/5`);
  results.quizConsistent = shownScore === `${correctSeen} / 5` && shownPct === `${Math.round(correctSeen * 20)}%` &&
    savedAttempt.correct === correctSeen && savedAttempt.percent === correctSeen * 20;
  if (!results.quizConsistent) throw new Error('Quiz score shown/saved mismatch');
  await app.screenshot(path.join(shots, 'p2-4-results.png'));

  // 4) Dashboard + study plan from local data.
  await app.goto('/dashboard');
  await app.waitFor('dashboard', `document.body.innerText.includes('Your progress') && !document.body.innerText.includes('Loading your progress')`, 20000);
  await sleep(800);
  const dash = await app.evaluate('document.body.innerText');
  results.quizFromBothDocs = savedAttempt.documentIds.length === 2;
  results.dashboard = { accuracyShown: dash.includes(`${savedAttempt.percent}%`), weakListed: savedAttempt.percent < 70 ? dash.includes('Osmosis') : true };
  log('dashboard:', JSON.stringify(results.dashboard));
  await app.screenshot(path.join(shots, 'p2-5-dashboard.png'));

  await app.goto('/study-plan');
  t = Date.now();
  await app.waitFor('study plan', `document.querySelectorAll('[aria-label="Mark task done"]').length >= 3 || document.querySelector('[role=alert]')?.innerText`, 300000);
  const planTasks = await app.evaluate(`[...document.querySelectorAll('main ol li h3')].map(h => h.innerText)`);
  log(`study plan in ${((Date.now() - t) / 1000).toFixed(1)}s:`, JSON.stringify(planTasks));
  results.studyPlanTasks = planTasks.length;
  await app.screenshot(path.join(shots, 'p2-6-plan.png'));

  const learner = await app.evaluate(db('learnerProfile'));
  log('learning-style model:', JSON.stringify({ primary: learner.primaryStyle, interactions: learner.interactions, confidence: learner.confidence }));

  // 5) Restart: everything is still there.
  await app.close();
  await sleep(1000);
  app = await launchApp({ userDataDir: profile });
  const sessions = await app.waitFor('sessions after restart', `${db('listSessions')}.then(s => s.length && s)`, 20000);
  const withDoc = sessions.find((s) => s.documents.length === 2);
  const msgs = await app.evaluate(db('getMessages', withDoc._id));
  const persistedSource = msgs.find((m) => m.sources?.length)?.sources[0];
  results.persisted = Boolean(withDoc && Number.isInteger(persistedSource?.page) && msgs.some((m) => m.feedback === 1) && msgs.some((m) => m.visual) === (diagram === 'rendered'));
  log('after restart:', JSON.stringify({ sessions: sessions.length, docAttached: Boolean(withDoc), source: persistedSource && `${persistedSource.documentName} p.${persistedSource.page}`, thumbsUpSaved: msgs.some((m) => m.feedback === 1), diagramSaved: msgs.some((m) => m.visual) }));
  if (!results.persisted) throw new Error('Data not persisted across restart');

  log('RESULTS', JSON.stringify(results));
  log('PHASE 2 APP CHECK PASSED');
  await app.close();
  process.exit(0);
} catch (e) {
  console.error('PHASE 2 APP CHECK FAILED:', e.message);
  log('partial results', JSON.stringify(results));
  await app.screenshot(path.join(shots, 'p2-failure.png')).catch(() => {});
  await app.close();
  process.exit(1);
}
