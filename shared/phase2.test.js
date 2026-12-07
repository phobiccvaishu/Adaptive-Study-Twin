// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { openSqlite } from '../desktop/src/sqliteAdapter.js';
import { createStore, STORE_METHODS, MIGRATIONS } from './store.js';
import { chunkPages, buildIndex, searchIndex, tokenize, diversify } from './retrieval.js';
import { checkQuestions, generateQuiz, scoreQuiz, shuffleOptions, QUIZ_LENGTH } from './quiz.js';
import { updateMastery, pickWeakTopics } from './adaptive.js';
import {
  emptyLearnerState, recommend, applySignal, applyOnboarding, learnerProfile, detectConfusion, detectStyleRequest, sampleBeta,
} from './learner.js';
import { prepareTutorTurn, sourcesForAnswer } from './tutor.js';
import { extractMermaid, generateDiagram } from './diagram.js';
import { generateStudyPlan } from './studyPlan.js';

// Deterministic RNG for repeatable sampling.
function seeded(seed = 42) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const q = (text, correct = 0, opts = ['A1', 'B1', 'C1', 'D1']) => ({
  question: text, options: opts.map((o) => `${o} ${text.slice(0, 5)}`), correctAnswerIndex: correct, explanation: 'Because reasons.',
});
const fiveQuestions = () => [0, 1, 2, 3, 4].map((i) => q(`Question number ${i} about cells`, i % 4));

const BIOLOGY_PAGES = [
  { page: 1, text: 'Chapter 1. Introduction to biology. Biology is the study of living things and how they grow.' },
  { page: 2, text: 'Photosynthesis happens in the chloroplasts. Chlorophyll absorbs sunlight. Plants use carbon dioxide and water to make glucose and release oxygen.' },
  { page: 3, text: 'Mitosis is how a cell divides into two identical daughter cells. It has four phases: prophase, metaphase, anaphase and telophase.' },
];

let store;
let clock;
beforeEach(async () => {
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  store = createStore(openSqlite(':memory:'), { now: () => clock, rand: seeded() });
  await store.init();
});

describe('storage', () => {
  it('migrates once and is idempotent', async () => {
    expect(await store.init()).toEqual({ schemaVersion: MIGRATIONS.length });
  });

  it('stores sessions and messages, newest session first, and cascades deletes', async () => {
    const a = await store.createSession('Cells');
    clock += 1000;
    const b = await store.createSession('Atoms');
    clock += 1000;
    const saved = await store.appendMessages(a._id, [
      { role: 'user', content: 'What is a cell?' },
      { role: 'assistant', content: 'The unit of life.', style: 'visual', sources: [{ n: 1, documentName: 'x.pdf', page: 2 }] },
    ]);
    expect(saved.map((m) => m.id)).toHaveLength(2);
    expect((await store.listSessions()).map((s) => s.title)).toEqual(['Cells', 'Atoms']); // a was touched later
    const msgs = await store.getMessages(a._id);
    expect(msgs[1]).toMatchObject({ role: 'assistant', style: 'visual', sources: [{ n: 1, page: 2 }] });
    await store.deleteSession(a._id);
    expect(await store.getMessages(a._id)).toEqual([]);
    expect((await store.listSessions()).map((s) => s._id)).toEqual([b._id]);
  });

  it('rejects bad input instead of storing it', async () => {
    const s = await store.createSession('x');
    await expect(store.appendMessages(s._id, [{ role: 'system', content: 'x' }])).rejects.toThrow(/role/);
    await expect(store.setSetting('learner.state', {})).rejects.toThrow(/key/);
    await expect(store.saveQuizAttempt({ topic: 't', questions: [{ options: ['a'], correctAnswerIndex: 3 }], answers: [] })).rejects.toThrow();
  });

  it('exposes every public method over IPC and nothing else', () => {
    expect(Object.keys(store).sort()).toEqual([...STORE_METHODS].sort());
  });

  it('imports Phase 1 chats once', async () => {
    const legacy = { sessions: [{ _id: 'old1', title: 'Old chat', createdAt: 1, updatedAt: 2 }], messages: { old1: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] } };
    expect(await store.importLegacyChats(legacy)).toEqual({ imported: 1 });
    expect(await store.importLegacyChats(legacy)).toEqual({ imported: 0 });
    const [s] = await store.listSessions();
    expect((await store.getMessages(s._id)).map((m) => m.content)).toEqual(['hi', 'hello']);
  });

  it('deletes all data', async () => {
    await store.createSession('x');
    const d = await store.addDocument({ name: 'bio.pdf', pages: BIOLOGY_PAGES });
    await store.addSessionDocuments((await store.createSession('y'))._id, [d.id]);
    await store.deleteAllData();
    expect(await store.listSessions()).toEqual([]);
    expect(await store.listDocuments()).toEqual([]);
  });
});

describe('notes retrieval (BM25)', () => {
  it('tokenizes with stemming and without stopwords', () => {
    expect(tokenize('How do the cells divide?')).toEqual(['cell', 'divide']);
    expect(tokenize('Photosynthesis processes')).toEqual(['photosynthesis', 'process']);
  });

  it('chunks pages and keeps page numbers', () => {
    const long = 'Sentence about enzymes and proteins. '.repeat(60);
    const chunks = chunkPages([{ page: 1, text: 'Short intro sentence here.' }, { page: 2, text: long }]);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.text.length <= 1400)).toBe(true);
    expect(chunks.at(-1).page).toBe(2);
  });

  it('ranks the right chunk first', () => {
    const index = buildIndex(chunkPages(BIOLOGY_PAGES).map((c, i) => ({ ...c, id: i })));
    const [top] = searchIndex(index, 'What does chlorophyll absorb?');
    expect(top.chunk.page).toBe(2);
    expect(searchIndex(index, 'quantum chromodynamics')).toEqual([]);
  });

  it('answers from the uploaded document with page citations', async () => {
    const doc = await store.addDocument({ name: 'Biology notes.pdf', mime: 'application/pdf', pages: BIOLOGY_PAGES });
    expect(doc).toMatchObject({ name: 'Biology notes.pdf', pageCount: 3 });
    const res = await store.searchNotes('phases of mitosis', { documentIds: [doc.id] });
    expect(res.sources[0]).toMatchObject({ n: 1, documentName: 'Biology notes.pdf', page: 3 });
    expect(res.text).toContain('[1] (Biology notes.pdf, p. 3)');
    expect(res.text).toContain('prophase');
  });

  it('refuses files with no text', async () => {
    await expect(store.addDocument({ name: 'scan.pdf', pages: [{ page: 1, text: '   ' }] })).rejects.toThrow(/No readable text/);
  });

  it('forgets a deleted document', async () => {
    const doc = await store.addDocument({ name: 'b.pdf', pages: BIOLOGY_PAGES });
    expect((await store.searchNotes('mitosis', { documentIds: [doc.id] })).sources).toHaveLength(1);
    await store.deleteDocument(doc.id);
    expect((await store.searchNotes('mitosis', { documentIds: [doc.id] })).sources).toEqual([]);
  });
});

const CHEMISTRY_PAGES = [
  { page: 1, text: 'Atoms are made of protons, neutrons and electrons. The nucleus holds protons and neutrons.' },
  { page: 2, text: 'Osmosis in chemistry: solvent molecules pass through a membrane toward higher solute concentration.' },
];

describe('multiple documents per chat', () => {
  it('attaches several documents, ignores duplicates, and removes one', async () => {
    const s = await store.createSession('Revision');
    const bio = await store.addDocument({ name: 'Biology.pdf', pages: BIOLOGY_PAGES });
    clock += 1;
    const chem = await store.addDocument({ name: 'Chemistry.pdf', pages: CHEMISTRY_PAGES });
    expect((await store.addSessionDocuments(s._id, [bio.id])).map((d) => d.name)).toEqual(['Biology.pdf']);
    clock += 1;
    const both = await store.addSessionDocuments(s._id, [chem.id, bio.id, 'd_missing']);
    expect(both.map((d) => d.name)).toEqual(['Biology.pdf', 'Chemistry.pdf']);
    expect((await store.listSessions())[0].documents.map((d) => d.name)).toEqual(['Biology.pdf', 'Chemistry.pdf']);
    expect((await store.removeSessionDocument(s._id, bio.id)).map((d) => d.name)).toEqual(['Chemistry.pdf']);
    await store.deleteDocument(chem.id); // deleting a document detaches it everywhere
    expect((await store.listSessions())[0].documents).toEqual([]);
  });

  it('caps documents per chat', async () => {
    const s = await store.createSession('Big');
    const ids = [];
    for (let i = 0; i < 21; i++) ids.push((await store.addDocument({ name: `n${i}.txt`, pages: [{ page: null, text: `Note number ${i} about enzymes and proteins.` }] })).id);
    await expect(store.addSessionDocuments(s._id, ids)).rejects.toThrow(/up to 20/);
    await store.addSessionDocuments(s._id, ids.slice(0, 20));
    await expect(store.addSessionDocuments(s._id, [ids[20]])).rejects.toThrow(/up to 20 documents/);
  });

  it('searches across documents and references each one with its page', async () => {
    const bio = await store.addDocument({ name: 'Biology.pdf', pages: BIOLOGY_PAGES });
    const chem = await store.addDocument({ name: 'Chemistry.pdf', pages: CHEMISTRY_PAGES });
    const res = await store.searchNotes('osmosis membrane solute', { documentIds: [bio.id, chem.id] });
    expect(res.sources[0]).toMatchObject({ documentName: 'Chemistry.pdf', page: 2 });
    expect(res.sources[0].text).toContain('solvent molecules pass through a membrane'); // full passage for the reference viewer
    const both = await store.searchNotes('chlorophyll sunlight protons nucleus', { documentIds: [bio.id, chem.id] });
    expect(new Set(both.sources.map((x) => x.documentName))).toEqual(new Set(['Biology.pdf', 'Chemistry.pdf']));
  });

  it('diversify prefers a strong hit from another document', () => {
    const h = (doc, score) => ({ chunk: { documentId: doc }, score });
    const out = diversify([h('a', 10), h('a', 9), h('a', 8), h('b', 6), h('b', 2)], 3);
    expect(out.map((x) => `${x.chunk.documentId}${x.score}`)).toEqual(['a10', 'b6', 'a9']);
    expect(diversify([h('a', 10), h('a', 9), h('b', 1)], 2).map((x) => x.score)).toEqual([10, 9]); // weak hits don't jump the queue
  });

  it('quizzes remember which documents they came from', async () => {
    const bio = await store.addDocument({ name: 'Biology.pdf', pages: BIOLOGY_PAGES });
    const chem = await store.addDocument({ name: 'Chemistry.pdf', pages: CHEMISTRY_PAGES });
    const qs = fiveQuestions();
    await store.saveQuizAttempt({ topic: 'Osmosis', documentIds: [bio.id, chem.id], questions: qs, answers: [] });
    expect((await store.listQuizAttempts())[0].documentIds).toEqual([bio.id, chem.id]);
  });

  it('upgrades a v1 database: the single attached document is kept', async () => {
    const raw = openSqlite(':memory:');
    await raw.exec(MIGRATIONS[0]);
    await raw.exec('PRAGMA user_version = 1');
    await raw.run("INSERT INTO documents (id, name, created_at) VALUES ('d1', 'Old.pdf', 1)");
    await raw.run("INSERT INTO sessions (id, title, document_id, created_at, updated_at) VALUES ('s1', 'Old chat', 'd1', 1, 1)");
    await raw.run("INSERT INTO quiz_attempts (id, topic, topic_key, document_id, correct, total, percent, created_at) VALUES ('q1', 't', 't', 'd1', 1, 5, 20, 1)");
    const upgraded = createStore(raw);
    expect(await upgraded.init()).toEqual({ schemaVersion: MIGRATIONS.length });
    expect((await upgraded.listSessions())[0].documents).toEqual([{ id: 'd1', name: 'Old.pdf', pageCount: null }]);
    expect((await upgraded.listQuizAttempts())[0].documentIds).toEqual(['d1']);
  });
});

describe('quizzes', () => {
  it('scores by option index: 3 of 5 is 3/5 = 60%', () => {
    const qs = fiveQuestions();
    const answers = [qs[0].correctAnswerIndex, qs[1].correctAnswerIndex, qs[2].correctAnswerIndex, (qs[3].correctAnswerIndex + 1) % 4, null];
    expect(scoreQuiz(qs, answers)).toMatchObject({ correct: 3, total: 5, percent: 60 });
  });

  it('saves 3/5 as 60% and marks the topic weak; improving removes it', async () => {
    const qs = fiveQuestions();
    const three = qs.map((x, i) => (i < 3 ? x.correctAnswerIndex : (x.correctAnswerIndex + 1) % 4));
    const saved = await store.saveQuizAttempt({ subject: 'Biology', topic: 'Cell division', difficulty: 'medium', questions: qs, answers: three, timeSpentSec: 120 });
    expect(saved).toMatchObject({ correct: 3, total: 5, percent: 60 });
    const [attempt] = await store.listQuizAttempts();
    expect(attempt).toMatchObject({ topic: 'Cell division', correct: 3, total: 5, percent: 60 });
    const detail = await store.getQuizAttempt(attempt.id);
    expect(detail.questions.filter((x) => x.isCorrect)).toHaveLength(3);
    expect((await store.weakTopics()).map((t) => t.topic)).toEqual(['Cell division']);

    clock += 86_400_000;
    await store.saveQuizAttempt({ subject: 'Biology', topic: 'cell division', questions: qs, answers: qs.map((x) => x.correctAnswerIndex) });
    const [stat] = await store.topicStats();
    expect(stat).toMatchObject({ attempts: 2, lastPercent: 100 });
    expect(stat.mastery).toBeCloseTo(0.8);
    expect(await store.weakTopics()).toEqual([]);
  });

  it('dashboard analytics come from local data', async () => {
    const qs = fiveQuestions();
    await store.saveQuizAttempt({ subject: 'Biology', topic: 'Cells', questions: qs, answers: [0, 1, 2, 0, 1], timeSpentSec: 300 });
    const s = await store.createSession('Chat');
    await store.appendMessages(s._id, [{ role: 'user', content: 'hi' }]);
    clock += 10 * 60_000;
    await store.appendMessages(s._id, [{ role: 'assistant', content: 'hello' }]);
    const a = await store.analytics();
    expect(a).toMatchObject({ totalQuizzes: 1, averageAccuracy: 60, totalTimeSpent: 15, sessionsCount: 1, streak: 1, recentTopics: ['Cells'] });
    expect(a.subjectBreakdown.Biology).toEqual({ count: 1, totalAccuracy: 60 });
  });

  it('catches problems a schema cannot', () => {
    const qs = fiveQuestions();
    qs[1].options[2] = qs[1].options[0];
    qs[4].options[3] = 'All of the above';
    expect(checkQuestions(qs)).toEqual(['question 2 has duplicate options', 'question 5 uses "all/none of the above"']);
    expect(checkQuestions(qs.slice(0, 4))).toEqual([`expected exactly ${QUIZ_LENGTH} questions`]);
  });

  it('shuffling keeps the correct answer', () => {
    const original = q('Which organelle makes energy?', 2, ['Nucleus', 'Ribosome', 'Mitochondria', 'Golgi']);
    for (let i = 0; i < 20; i++) {
      const s = shuffleOptions(original, seeded(i));
      expect(s.options[s.correctAnswerIndex]).toBe(original.options[2]);
      expect([...s.options].sort()).toEqual([...original.options].sort());
    }
  });

  it('generateQuiz retries until the questions are usable', async () => {
    const bad = fiveQuestions();
    bad[0].options = ['same', 'same', 'x', 'y'];
    const replies = [{ questions: bad }, { questions: fiveQuestions() }];
    const prompts = [];
    const llm = { generateJSON: async (messages) => { prompts.push(messages); return replies.shift(); } };
    const quiz = await generateQuiz(llm, { subject: 'Bio', topic: 'Cells', notes: '[1] (bio.pdf, p. 3) Mitosis...' }, { rand: seeded() });
    expect(quiz).toHaveLength(5);
    expect(prompts).toHaveLength(2);
    expect(prompts[0][1].content).toContain('Mitosis'); // uploaded notes are used
    expect(prompts[1].at(-1).content).toContain('duplicate options');
  });
});

describe('adaptive learning', () => {
  it('mastery is a recency-weighted average', () => {
    expect(updateMastery(null, 60)).toBeCloseTo(0.6);
    expect(updateMastery(0.6, 100)).toBeCloseTo(0.8);
    expect(pickWeakTopics([{ topic: 'a', mastery: 0.5, attempts: 1 }, { topic: 'b', mastery: 0.9, attempts: 1 }]).map((t) => t.topic)).toEqual(['a']);
  });

  it('detects confusion and explicit style requests', () => {
    expect(detectConfusion("I still don't get it")).toBe(true);
    expect(detectConfusion('Thanks, that helps')).toBe(false);
    expect(detectStyleRequest('can you draw a diagram of this?')).toBe('visual');
    expect(detectStyleRequest('give me a worked example')).toBe('practical');
  });

  it('Beta sampling has the right mean', () => {
    const rand = seeded(7);
    let sum = 0;
    for (let i = 0; i < 4000; i++) sum += sampleBeta(8, 2, rand);
    expect(sum / 4000).toBeCloseTo(0.8, 1);
  });

  it('learns the style that gets the best quiz results', () => {
    const state = emptyLearnerState();
    const rand = seeded(3);
    for (let i = 0; i < 40; i++) {
      const { style } = recommend(state, { subject: 'Maths', rand });
      applySignal(state, { style, reward: style === 'practical' ? 0.9 : 0.3, signal: 'quiz', subject: 'Maths' });
    }
    const profile = learnerProfile(state);
    expect(profile.primaryStyle).toBe('practical');
    expect(profile.subjects.maths.best).toBe('practical');
    expect(profile.confidence).toBeGreaterThan(0.5);
  });

  it('onboarding gives a head start; confusion switches away from the last style', () => {
    const state = applyOnboarding(emptyLearnerState(), ['visual', 'visual', 'visual', 'practical', 'visual']);
    expect(learnerProfile(state).primaryStyle).toBe('visual');
    state.lastStyle = 'visual';
    const d = recommend(state, { message: "I don't understand", rand: seeded() });
    expect(d.reason).toBe('switch_after_confusion');
    expect(d.style).not.toBe('visual');
  });

  it('a quiz rewards the style the student was taught with', async () => {
    await store.submitOnboarding(['analogy', 'analogy', 'analogy', 'analogy', 'analogy']);
    const decision = await store.recommendStyle({ subject: 'Biology', message: 'explain with a real-world analogy' });
    expect(decision.style).toBe('analogy');
    const before = (await store.learnerProfile()).scores.analogy;
    const qs = fiveQuestions();
    const saved = await store.saveQuizAttempt({ subject: 'Biology', topic: 'Cells', questions: qs, answers: qs.map((x) => x.correctAnswerIndex) });
    expect(saved.style).toBe('analogy');
    expect((await store.learnerProfile()).scores.analogy).toBeGreaterThan(before);
  });

  it('thumbs up/down teach the learner once per change', async () => {
    const s = await store.createSession('Physics');
    const [m] = await store.appendMessages(s._id, [{ role: 'assistant', content: 'x', style: 'socratic' }]);
    const before = (await store.learnerProfile()).scores.socratic;
    await store.rateMessage(m.id, -1);
    await store.rateMessage(m.id, -1);
    const after = (await store.learnerProfile()).scores.socratic;
    expect(after).toBeLessThan(before);
    expect((await store.getMessages(s._id))[0].feedback).toBe(-1);
  });
});

describe('tutor turn', () => {
  it('puts weak topics, the learned style and cited notes into the prompt', async () => {
    const qs = fiveQuestions();
    await store.saveQuizAttempt({ subject: 'Biology', topic: 'Mitosis', questions: qs, answers: [null, null, null, null, 0] });
    const doc = await store.addDocument({ name: 'Biology notes.pdf', pages: BIOLOGY_PAGES });
    const turn = await prepareTutorTurn(store, {
      question: 'What are the phases of mitosis?',
      subject: 'Biology',
      documentIds: [doc.id],
      history: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }],
    });
    const system = turn.messages[0].content;
    expect(system).toContain('recently struggled with: Mitosis');
    expect(system).toContain('How to teach this student');
    expect(system).toContain('[1] (Biology notes.pdf, p. 3)');
    expect(turn.messages.at(-1)).toEqual({ role: 'user', content: 'What are the phases of mitosis?' });
    expect(turn.sources[0].page).toBe(3);

    expect(sourcesForAnswer('Mitosis has four phases [1].', turn.sources).map((s) => s.page)).toEqual([3]);
    expect(sourcesForAnswer('No citation here.', turn.sources).every((s) => !s.cited)).toBe(true);
  });
});

describe('diagrams and study plan', () => {
  it('extracts Mermaid and retries when it does not parse', async () => {
    expect(extractMermaid('Here:\n```mermaid\nflowchart TD\nA-->B\n```\nDone')).toBe('flowchart TD\nA-->B');
    const replies = ['```mermaid\nflowchart TD\nA[[broken\n```', '```mermaid\nflowchart TD\nA["Sun"] --> B["Leaf"]\n```'];
    const llm = { chat: async () => replies.shift() };
    const validate = async (code) => { if (code.includes('[[')) throw new Error('Parse error on line 2'); return code; };
    expect(await generateDiagram(llm, { question: 'q', answer: 'a' }, validate)).toContain('A["Sun"]');
  });

  it('study plan prompt puts weak topics first', async () => {
    let prompt;
    const llm = { generateJSON: async (m) => { prompt = m[1].content; return { tasks: [{ time: '25 min', subject: 'Bio', task: 'Review mitosis', reason: 'Lowest score' }] }; } };
    const tasks = await generateStudyPlan(llm, { weakTopics: [{ topic: 'Mitosis', lastPercent: 20 }], hoursPerDay: 2, styleLabel: 'Worked examples' });
    expect(tasks[0].task).toBe('Review mitosis');
    expect(prompt).toContain('Mitosis (20%)');
    expect(prompt).toContain('Worked examples');
  });
});
