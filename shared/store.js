/**
 * On-device storage for everything the app remembers: chats, notes, quizzes,
 * topic mastery and the learning-style model. One implementation for both
 * apps; each platform supplies a tiny SQLite adapter:
 *
 *   adapter.exec(sql)                 -> Promise<void>   (multi-statement, no params)
 *   adapter.run(sql, params)          -> Promise<{changes, lastInsertRowid}>
 *   adapter.all(sql, params)          -> Promise<object[]>
 *   adapter.get(sql, params)          -> Promise<object|undefined>
 *
 * Desktop: node:sqlite in the Electron main process (desktop/src/sqliteAdapter.js).
 * Android (Phase 4): @capacitor-community/sqlite.
 *
 * All calls are serialised, so a multi-step write is never interleaved with
 * another one even on asynchronous adapters.
 */
import { buildIndex, chunkPages, diversify, notesContext, searchIndex } from './retrieval.js';
import { scoreQuiz } from './quiz.js';
import { pickWeakTopics, topicKey, updateMastery } from './adaptive.js';
import {
  applyOnboarding, applySignal, learnerProfile, normaliseState, ONBOARDING_QUESTIONS, recommend, STYLE_NAMES, STYLES,
} from './learner.js';

export const MIGRATIONS = [
  // v1
  `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    stopped INTEGER NOT NULL DEFAULT 0,
    style TEXT,
    sources TEXT,
    visual TEXT,
    feedback INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX messages_by_session ON messages(session_id, id);
  CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    mime TEXT,
    size_bytes INTEGER,
    page_count INTEGER,
    char_count INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    ord INTEGER NOT NULL,
    page INTEGER,
    text TEXT NOT NULL
  );
  CREATE INDEX chunks_by_document ON chunks(document_id, ord);
  CREATE TABLE quiz_attempts (
    id TEXT PRIMARY KEY,
    subject TEXT,
    topic TEXT NOT NULL,
    topic_key TEXT NOT NULL,
    difficulty TEXT,
    document_id TEXT,
    correct INTEGER NOT NULL,
    total INTEGER NOT NULL,
    percent INTEGER NOT NULL,
    style TEXT,
    time_spent_sec INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX quiz_attempts_by_time ON quiz_attempts(created_at);
  CREATE TABLE quiz_answers (
    attempt_id TEXT NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
    idx INTEGER NOT NULL,
    question TEXT NOT NULL,
    options TEXT NOT NULL,
    correct_index INTEGER NOT NULL,
    selected_index INTEGER,
    is_correct INTEGER NOT NULL,
    explanation TEXT,
    PRIMARY KEY (attempt_id, idx)
  );
  CREATE TABLE topic_stats (
    topic_key TEXT PRIMARY KEY,
    topic TEXT NOT NULL,
    subject TEXT,
    attempts INTEGER NOT NULL,
    mastery REAL NOT NULL,
    last_percent INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // v2: a chat can use several documents; quizzes can come from several documents.
  `
  CREATE TABLE session_documents (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (session_id, document_id)
  );
  INSERT INTO session_documents (session_id, document_id, added_at)
    SELECT id, document_id, updated_at FROM sessions WHERE document_id IS NOT NULL;
  UPDATE sessions SET document_id = NULL;
  ALTER TABLE quiz_attempts ADD COLUMN document_ids TEXT;
  UPDATE quiz_attempts SET document_ids = '["' || document_id || '"]' WHERE document_id IS NOT NULL;
  `,
  // v3: pictures saved from the web (Wikimedia Commons) with their reference, so they work offline.
  `
  CREATE TABLE images (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    title TEXT NOT NULL,
    author TEXT,
    license TEXT,
    license_url TEXT,
    source_url TEXT NOT NULL,
    mime TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  `,
];

export class StoreError extends Error {
  constructor(message, code = 'invalid') {
    super(message);
    this.code = code;
  }
}

const MAX_SESSION_DOCS = 20;
const MAX_VISUALS = 6;
const MAX_IMAGE_BASE64 = 2_000_000;
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const httpsUrl = (value, name, { optional = false } = {}) => {
  const v = str(value, name, 2000, { optional });
  if (v === null) return null;
  if (!/^https:\/\/[^\s"'<>]+$/i.test(v)) throw new StoreError(`${name} must be an https link`);
  return v;
};
const LIMITS = { title: 200, content: 200_000, docName: 255, docPages: 3000, docChars: 6_000_000, topic: 200, questions: 20 };
const KV_KEY = /^[a-zA-Z0-9_.:-]{1,80}$/;
const LEARNER_KEY = 'learner.state';

const newId = (prefix) =>
  `${prefix}_${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`}`;

function str(value, name, max, { optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    throw new StoreError(`${name} is required`);
  }
  if (typeof value !== 'string') throw new StoreError(`${name} must be text`);
  return value.slice(0, max);
}
const parseJSON = (text, fallback) => {
  if (!text) return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
};
const dayNumber = (ms) => {
  const d = new Date(ms);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
};

const rowToSession = (r, documents = []) => ({ _id: r.id, title: r.title, documents, createdAt: r.created_at, updatedAt: r.updated_at });
const idList = (value, name) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_SESSION_DOCS) throw new StoreError(`${name} must be a list of up to ${MAX_SESSION_DOCS} ids`);
  return [...new Set(value.map((d) => str(d, name, 100)))];
};
const rowToMessage = (r) => ({
  id: r.id,
  role: r.role,
  content: r.content,
  stopped: Boolean(r.stopped),
  style: r.style ?? null,
  sources: parseJSON(r.sources, null),
  ...visualsOf(r.visual),
  feedback: r.feedback ?? null,
  createdAt: r.created_at,
});
/** A message used to hold one visual; now it holds a list (diagram, graph, picture, web images). */
function visualsOf(json) {
  const parsed = parseJSON(json, null);
  const visuals = Array.isArray(parsed) ? parsed.filter(Boolean) : parsed ? [parsed] : [];
  return { visuals, visual: visuals[0] ?? null };
}
const rowToImage = (r) => ({
  id: r.id, provider: r.provider, title: r.title, author: r.author, license: r.license, licenseUrl: r.license_url,
  sourceUrl: r.source_url, mime: r.mime, width: r.width, height: r.height, dataUrl: `data:${r.mime};base64,${r.data}`, createdAt: r.created_at,
});
const rowToDocument = (r) => ({ id: r.id, name: r.name, mime: r.mime, sizeBytes: r.size_bytes, pageCount: r.page_count, charCount: r.char_count, chunkCount: r.chunk_count ?? undefined, createdAt: r.created_at });
const rowToTopic = (r) => ({ topicKey: r.topic_key, topic: r.topic, subject: r.subject, attempts: r.attempts, mastery: r.mastery, lastPercent: r.last_percent, updatedAt: r.updated_at });

export function createStore(db, { now = () => Date.now(), rand = Math.random } = {}) {
  let chain = Promise.resolve();
  const serial = (fn) => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };
  const indexCache = new Map();

  async function tx(fn) {
    await db.exec('BEGIN IMMEDIATE');
    try {
      const out = await fn();
      await db.exec('COMMIT');
      return out;
    } catch (e) {
      await db.exec('ROLLBACK').catch(() => {});
      throw e;
    }
  }

  async function loadLearner() {
    const row = await db.get('SELECT value FROM kv WHERE key = ?', [LEARNER_KEY]);
    return normaliseState(parseJSON(row?.value, null));
  }
  const saveLearner = (state) =>
    db.run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [LEARNER_KEY, JSON.stringify(state)]);

  async function sessionDocuments(sessionId) {
    const rows = await db.all(
      'SELECT d.id, d.name, d.page_count FROM session_documents sd JOIN documents d ON d.id = sd.document_id WHERE sd.session_id = ? ORDER BY sd.added_at, d.name',
      [sessionId],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, pageCount: r.page_count }));
  }

  async function touchSession(id) {
    await db.run('UPDATE sessions SET updated_at = ? WHERE id = ?', [now(), id]);
  }

  async function indexFor(documentIds) {
    const key = [...documentIds].sort().join('|');
    if (indexCache.has(key)) return indexCache.get(key);
    const placeholders = documentIds.map(() => '?').join(',');
    const rows = await db.all(
      `SELECT c.id, c.document_id, c.page, c.text, d.name AS document_name
         FROM chunks c JOIN documents d ON d.id = c.document_id
        WHERE c.document_id IN (${placeholders}) ORDER BY c.document_id, c.ord`,
      documentIds,
    );
    const index = buildIndex(rows.map((r) => ({ id: r.id, documentId: r.document_id, documentName: r.document_name, page: r.page, text: r.text })));
    indexCache.set(key, index);
    return index;
  }

  const api = {
    // ---------- setup ----------
    async init() {
      await db.exec('PRAGMA foreign_keys = ON');
      const row = await db.get('PRAGMA user_version');
      let version = Number(row?.user_version ?? 0);
      for (; version < MIGRATIONS.length; version++) {
        await tx(async () => {
          await db.exec(MIGRATIONS[version]);
          await db.exec(`PRAGMA user_version = ${version + 1}`);
        });
      }
      return { schemaVersion: version };
    },

    // ---------- chat ----------
    async listSessions() {
      const rows = await db.all('SELECT * FROM sessions ORDER BY updated_at DESC, created_at DESC');
      const links = await db.all(
        `SELECT sd.session_id, d.id, d.name, d.page_count FROM session_documents sd
           JOIN documents d ON d.id = sd.document_id ORDER BY sd.added_at, d.name`,
      );
      const bySession = new Map();
      for (const l of links) {
        if (!bySession.has(l.session_id)) bySession.set(l.session_id, []);
        bySession.get(l.session_id).push({ id: l.id, name: l.name, pageCount: l.page_count });
      }
      return rows.map((r) => rowToSession(r, bySession.get(r.id) || []));
    },

    async createSession(title = 'New Study Session') {
      const t = now();
      const s = { id: newId('s'), title: str(title, 'title', LIMITS.title) };
      await db.run('INSERT INTO sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)', [s.id, s.title, t, t]);
      return rowToSession({ ...s, created_at: t, updated_at: t });
    },

    async renameSession(id, title) {
      await db.run('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?', [str(title, 'title', LIMITS.title), now(), str(id, 'id', 100)]);
      return true;
    },

    async deleteSession(id) {
      await db.run('DELETE FROM sessions WHERE id = ?', [str(id, 'id', 100)]);
      return true;
    },

    /** Attaches documents to a chat (its answers then search all of them). Returns the chat's documents. */
    async addSessionDocuments(sessionId, documentIds) {
      const sid = str(sessionId, 'id', 100);
      const ids = idList(documentIds, 'documentIds');
      return tx(async () => {
        const count = (await db.get('SELECT COUNT(*) AS n FROM session_documents WHERE session_id = ?', [sid])).n;
        const t = now();
        let added = 0;
        for (const id of ids) {
          const res = await db.run(
            'INSERT OR IGNORE INTO session_documents (session_id, document_id, added_at) SELECT ?, id, ? FROM documents WHERE id = ?',
            [sid, t + added, id],
          );
          added += res.changes;
          if (count + added > MAX_SESSION_DOCS) throw new StoreError(`A chat can use up to ${MAX_SESSION_DOCS} documents`);
        }
        await touchSession(sid);
        return sessionDocuments(sid);
      });
    },

    async removeSessionDocument(sessionId, documentId) {
      const sid = str(sessionId, 'id', 100);
      await db.run('DELETE FROM session_documents WHERE session_id = ? AND document_id = ?', [sid, str(documentId, 'documentId', 100)]);
      return sessionDocuments(sid);
    },

    async getMessages(sessionId) {
      const rows = await db.all('SELECT * FROM messages WHERE session_id = ? ORDER BY id', [str(sessionId, 'id', 100)]);
      return rows.map(rowToMessage);
    },

    /** Appends messages and returns them with their ids. */
    async appendMessages(sessionId, messages) {
      const sid = str(sessionId, 'id', 100);
      if (!Array.isArray(messages) || messages.length === 0 || messages.length > 20) throw new StoreError('messages must be a short list');
      return tx(async () => {
        const out = [];
        for (const m of messages) {
          if (!['user', 'assistant'].includes(m?.role)) throw new StoreError('bad role');
          const t = now();
          const row = {
            session_id: sid,
            role: m.role,
            content: typeof m.content === 'string' ? m.content.slice(0, LIMITS.content) : '',
            stopped: m.stopped ? 1 : 0,
            style: STYLE_NAMES.includes(m.style) ? m.style : null,
            sources: Array.isArray(m.sources) && m.sources.length ? JSON.stringify(m.sources.slice(0, 10)) : null,
            visual: m.visual ? JSON.stringify(m.visual).slice(0, 50_000) : null,
            created_at: t,
          };
          const res = await db.run(
            'INSERT INTO messages (session_id, role, content, stopped, style, sources, visual, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [row.session_id, row.role, row.content, row.stopped, row.style, row.sources, row.visual, row.created_at],
          );
          out.push(rowToMessage({ id: Number(res.lastInsertRowid), ...row }));
        }
        await touchSession(sid);
        return out;
      });
    },

    async setMessageVisual(messageId, visual) {
      if (!Number.isInteger(messageId)) throw new StoreError('bad message id');
      const json = visual ? JSON.stringify(visual) : null;
      if (json && json.length > 50_000) throw new StoreError('diagram too large');
      await db.run('UPDATE messages SET visual = ? WHERE id = ?', [json, messageId]);
      return true;
    },

    /** Adds a visual (diagram, graph, picture, web images) under an answer; returns the message's visuals. */
    async addMessageVisual(messageId, visual) {
      if (!Number.isInteger(messageId)) throw new StoreError('bad message id');
      if (!visual || typeof visual !== 'object' || typeof visual.type !== 'string') throw new StoreError('bad visual');
      return tx(async () => {
        const row = await db.get('SELECT visual FROM messages WHERE id = ?', [messageId]);
        if (!row) throw new StoreError('message not found', 'not_found');
        const visuals = [...visualsOf(row.visual).visuals, visual].slice(-MAX_VISUALS);
        const json = JSON.stringify(visuals);
        if (json.length > 250_000) throw new StoreError('too many large pictures on this answer');
        await db.run('UPDATE messages SET visual = ? WHERE id = ?', [json, messageId]);
        return visuals;
      });
    },

    // ---------- saved web images ----------
    /** Saves downloaded pictures with their reference (title, author, licence, source). Returns their ids. */
    async saveImages(images) {
      if (!Array.isArray(images) || images.length === 0 || images.length > 12) throw new StoreError('images must be a short list');
      return tx(async () => {
        const ids = [];
        for (const img of images) {
          const mime = str(img?.mime, 'mime', 40);
          if (!IMAGE_MIMES.includes(mime)) throw new StoreError('unsupported picture type');
          const data = str(img.data, 'data', MAX_IMAGE_BASE64 + 1);
          if (data.length > MAX_IMAGE_BASE64 || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new StoreError('picture data is invalid or too large');
          const id = newId('img');
          await db.run(
            'INSERT INTO images (id, provider, title, author, license, license_url, source_url, mime, width, height, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
              id, str(img.provider, 'provider', 60), str(img.title, 'title', 300), str(img.author, 'author', 300, { optional: true }),
              str(img.license, 'license', 120, { optional: true }), httpsUrl(img.licenseUrl, 'licenseUrl', { optional: true }),
              httpsUrl(img.sourceUrl, 'sourceUrl'), mime, Number.isInteger(img.width) ? img.width : null,
              Number.isInteger(img.height) ? img.height : null, data, now(),
            ],
          );
          ids.push(id);
        }
        return ids;
      });
    },

    async getImages(ids) {
      const list = idList(ids, 'ids');
      if (!list.length) return [];
      const rows = await db.all(`SELECT * FROM images WHERE id IN (${list.map(() => '?').join(',')})`, list);
      const byId = new Map(rows.map((r) => [r.id, rowToImage(r)]));
      return list.map((id) => byId.get(id)).filter(Boolean);
    },

    /** Thumbs up (1) / down (-1) on an answer; teaches the learner about that answer's style. */
    async rateMessage(messageId, value) {
      if (!Number.isInteger(messageId) || ![1, -1, 0].includes(value)) throw new StoreError('bad rating');
      return tx(async () => {
        const msg = await db.get('SELECT m.style, m.feedback, s.title FROM messages m JOIN sessions s ON s.id = m.session_id WHERE m.id = ?', [messageId]);
        if (!msg) throw new StoreError('message not found', 'not_found');
        await db.run('UPDATE messages SET feedback = ? WHERE id = ?', [value || null, messageId]);
        if (msg.style && value && msg.feedback !== value) {
          const state = await loadLearner();
          applySignal(state, { style: msg.style, reward: value > 0 ? 1 : 0, signal: 'thumbs', subject: msg.title });
          await saveLearner(state);
        }
        return true;
      });
    },

    // ---------- notes ----------
    /**
     * Stores an extracted document and its chunks.
     * @param {{name: string, mime?: string, sizeBytes?: number, pages: Array<{page: number, text: string}>}} doc
     */
    async addDocument(doc) {
      const name = str(doc?.name, 'name', LIMITS.docName);
      if (!Array.isArray(doc.pages) || doc.pages.length === 0 || doc.pages.length > LIMITS.docPages) throw new StoreError('document has no pages');
      // page is null for formats without pages (DOCX, TXT): citations then name only the file.
      const pages = doc.pages.map((p) => ({ page: Number.isInteger(p.page) && p.page > 0 ? p.page : null, text: String(p.text || '') }));
      const charCount = pages.reduce((s, p) => s + p.text.length, 0);
      if (charCount > LIMITS.docChars) throw new StoreError('document is too large');
      const chunks = chunkPages(pages);
      if (!chunks.length) throw new StoreError('No readable text found in this file. Scanned PDFs (images of pages) are not supported yet.', 'no_text');
      const id = newId('d');
      const t = now();
      await tx(async () => {
        await db.run('INSERT INTO documents (id, name, mime, size_bytes, page_count, char_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
          id, name, str(doc.mime, 'mime', 100, { optional: true }), Number.isFinite(doc.sizeBytes) ? doc.sizeBytes : null, pages.length, charCount, t,
        ]);
        for (const c of chunks) {
          await db.run('INSERT INTO chunks (document_id, ord, page, text) VALUES (?, ?, ?, ?)', [id, c.ord, c.page, c.text]);
        }
      });
      indexCache.clear();
      return rowToDocument({ id, name, mime: doc.mime ?? null, size_bytes: doc.sizeBytes ?? null, page_count: pages.length, char_count: charCount, chunk_count: chunks.length, created_at: t });
    },

    async listDocuments() {
      const rows = await db.all(
        'SELECT d.*, (SELECT COUNT(*) FROM chunks c WHERE c.document_id = d.id) AS chunk_count FROM documents d ORDER BY d.created_at DESC',
      );
      return rows.map(rowToDocument);
    },

    async deleteDocument(id) {
      await db.run('DELETE FROM documents WHERE id = ?', [str(id, 'id', 100)]);
      indexCache.clear();
      return true;
    },

    /** BM25 search over the given documents; returns prompt text + citations. */
    async searchNotes(query, { documentIds, k = 4, maxChars = 3600 } = {}) {
      const q = str(query, 'query', 2000);
      if (!Array.isArray(documentIds) || documentIds.length === 0) return { text: '', sources: [] };
      const ids = idList(documentIds.slice(0, MAX_SESSION_DOCS), 'documentIds');
      const index = await indexFor(ids);
      const want = Math.min(Math.max(1, k), 10);
      const hits = ids.length > 1 ? diversify(searchIndex(index, q, { k: want * 3 }), want) : searchIndex(index, q, { k: want });
      return notesContext(hits, { maxChars: Math.min(maxChars, 8000) });
    },

    // ---------- quizzes & adaptivity ----------
    /**
     * Scores and saves a finished quiz, updates topic mastery and rewards the
     * teaching style the student was last taught with.
     */
    async saveQuizAttempt({ subject, topic, difficulty, documentIds, questions, answers, timeSpentSec }) {
      const docIds = idList(documentIds, 'documentIds');
      const topicText = str(topic, 'topic', LIMITS.topic);
      if (!Array.isArray(questions) || questions.length === 0 || questions.length > LIMITS.questions) throw new StoreError('bad questions');
      if (!Array.isArray(answers)) throw new StoreError('bad answers');
      for (const q of questions) {
        if (!Array.isArray(q?.options) || !Number.isInteger(q.correctAnswerIndex) || q.correctAnswerIndex < 0 || q.correctAnswerIndex >= q.options.length) {
          throw new StoreError('bad question');
        }
      }
      const score = scoreQuiz(questions, answers);
      const id = newId('q');
      const t = now();
      const key = topicKey(topicText);
      const subj = str(subject, 'subject', LIMITS.topic, { optional: true });

      return tx(async () => {
        const state = await loadLearner();
        const style = state.lastStyle;
        await db.run(
          `INSERT INTO quiz_attempts (id, subject, topic, topic_key, difficulty, document_ids, correct, total, percent, style, time_spent_sec, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, subj, topicText, key, str(difficulty, 'difficulty', 20, { optional: true }), docIds.length ? JSON.stringify(docIds) : null,
            score.correct, score.total, score.percent, style, Number.isFinite(timeSpentSec) ? Math.max(0, Math.round(timeSpentSec)) : null, t],
        );
        for (let i = 0; i < questions.length; i++) {
          const q = questions[i];
          await db.run(
            'INSERT INTO quiz_answers (attempt_id, idx, question, options, correct_index, selected_index, is_correct, explanation) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [id, i, String(q.question || '').slice(0, 2000), JSON.stringify(q.options.map((o) => String(o).slice(0, 500))), q.correctAnswerIndex,
              score.results[i].selectedIndex, score.results[i].isCorrect ? 1 : 0, String(q.explanation || '').slice(0, 2000)],
          );
        }
        const prev = await db.get('SELECT * FROM topic_stats WHERE topic_key = ?', [key]);
        const mastery = updateMastery(prev?.mastery, score.percent);
        await db.run(
          `INSERT INTO topic_stats (topic_key, topic, subject, attempts, mastery, last_percent, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)
           ON CONFLICT(topic_key) DO UPDATE SET topic = excluded.topic, subject = COALESCE(excluded.subject, topic_stats.subject),
             attempts = topic_stats.attempts + 1, mastery = excluded.mastery, last_percent = excluded.last_percent, updated_at = excluded.updated_at`,
          [key, topicText, subj, mastery, score.percent, t],
        );
        if (style) {
          applySignal(state, { style, reward: score.percent / 100, signal: 'quiz', subject: subj || topicText });
          await saveLearner(state);
        }
        return { id, ...score, mastery, style };
      });
    },

    async listQuizAttempts({ limit = 20 } = {}) {
      const rows = await db.all('SELECT * FROM quiz_attempts ORDER BY created_at DESC LIMIT ?', [Math.min(Math.max(1, limit), 200)]);
      return rows.map((r) => ({
        id: r.id, subject: r.subject, topic: r.topic, difficulty: r.difficulty, correct: r.correct, total: r.total,
        percent: r.percent, style: r.style, timeSpentSec: r.time_spent_sec, documentIds: parseJSON(r.document_ids, []), createdAt: r.created_at,
      }));
    },

    async getQuizAttempt(id) {
      const a = await db.get('SELECT * FROM quiz_attempts WHERE id = ?', [str(id, 'id', 100)]);
      if (!a) return null;
      const answers = await db.all('SELECT * FROM quiz_answers WHERE attempt_id = ? ORDER BY idx', [a.id]);
      return {
        id: a.id, topic: a.topic, subject: a.subject, correct: a.correct, total: a.total, percent: a.percent, createdAt: a.created_at,
        questions: answers.map((q) => ({
          question: q.question, options: parseJSON(q.options, []), correctAnswerIndex: q.correct_index,
          selectedIndex: q.selected_index, isCorrect: Boolean(q.is_correct), explanation: q.explanation,
        })),
      };
    },

    async topicStats() {
      return (await db.all('SELECT * FROM topic_stats ORDER BY updated_at DESC')).map(rowToTopic);
    },

    async weakTopics({ limit = 5 } = {}) {
      return pickWeakTopics(await api.topicStats(), { limit });
    },

    // ---------- learning style ----------
    async recommendStyle({ subject = null, message = null } = {}) {
      const state = await loadLearner();
      const decision = recommend(state, {
        subject: str(subject, 'subject', LIMITS.topic, { optional: true }),
        message: str(message, 'message', 4000, { optional: true }),
        rand,
      });
      await saveLearner(state);
      return decision;
    },

    async learnerProfile() {
      const profile = learnerProfile(await loadLearner());
      return { ...profile, labels: Object.fromEntries(STYLE_NAMES.map((s) => [s, STYLES[s].label])) };
    },

    async onboardingQuestions() {
      return ONBOARDING_QUESTIONS;
    },

    async submitOnboarding(answers) {
      if (!Array.isArray(answers) || answers.length > 20) throw new StoreError('bad answers');
      const state = await loadLearner();
      applyOnboarding(state, answers);
      await saveLearner(state);
      return api.learnerProfile();
    },

    // ---------- dashboard ----------
    async analytics() {
      const quiz = await db.get('SELECT COUNT(*) AS n, AVG(percent) AS avg, COALESCE(SUM(time_spent_sec), 0) AS secs FROM quiz_attempts');
      const bySubject = await db.all(
        "SELECT COALESCE(NULLIF(subject, ''), topic) AS name, COUNT(*) AS n, SUM(percent) AS total FROM quiz_attempts GROUP BY name ORDER BY MAX(created_at) DESC LIMIT 12",
      );
      const sessionsCount = (await db.get('SELECT COUNT(*) AS n FROM sessions')).n;
      // Chat time: span of each session's messages, capped at 1 hour per session.
      const chat = await db.get(
        'SELECT COALESCE(SUM(MIN(span, 3600000)), 0) AS ms FROM (SELECT MAX(created_at) - MIN(created_at) AS span FROM messages GROUP BY session_id)',
      );
      const days = await db.all(
        'SELECT created_at AS t FROM quiz_attempts UNION ALL SELECT created_at AS t FROM messages WHERE role = \'user\' ORDER BY t DESC LIMIT 5000',
      );
      const daySet = new Set(days.map((d) => dayNumber(d.t)));
      let streak = 0;
      let day = dayNumber(now());
      if (!daySet.has(day)) day -= 1; // today not studied yet: streak still counts up to yesterday
      while (daySet.has(day)) { streak++; day--; }
      const recent = await db.all('SELECT topic FROM quiz_attempts GROUP BY topic_key ORDER BY MAX(created_at) DESC LIMIT 8');
      const diagrams = await db.get('SELECT COUNT(*) AS n FROM messages WHERE visual IS NOT NULL');
      return {
        totalQuizzes: quiz.n,
        averageAccuracy: quiz.avg ?? 0,
        totalTimeSpent: Math.round((quiz.secs * 1000 + chat.ms) / 60000),
        subjectBreakdown: Object.fromEntries(bySubject.map((r) => [r.name, { count: r.n, totalAccuracy: r.total }])),
        sessionsCount,
        streak,
        recentTopics: recent.map((r) => r.topic),
        visualEngagementCount: diagrams.n,
      };
    },

    // ---------- settings ----------
    async getSetting(key) {
      const row = await db.get('SELECT value FROM kv WHERE key = ?', [checkKey(key)]);
      return parseJSON(row?.value, null);
    },

    async setSetting(key, value) {
      const json = JSON.stringify(value ?? null);
      if (json.length > 200_000) throw new StoreError('setting too large');
      await db.run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [checkKey(key), json]);
      return true;
    },

    /** One-time import of Phase 1 chat history (localStorage). */
    async importLegacyChats(data) {
      if (await api.getSetting('migrated.chat.v1')) return { imported: 0 };
      let imported = 0;
      await tx(async () => {
        for (const s of (Array.isArray(data?.sessions) ? data.sessions : []).slice(0, 1000)) {
          const id = newId('s');
          const created = Number.isFinite(s.createdAt) ? s.createdAt : now();
          await db.run('INSERT INTO sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)', [
            id, String(s.title || 'Study Session').slice(0, LIMITS.title), created, Number.isFinite(s.updatedAt) ? s.updatedAt : created,
          ]);
          for (const m of (data.messages?.[s._id] || []).slice(0, 5000)) {
            if (!['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string') continue;
            await db.run('INSERT INTO messages (session_id, role, content, stopped, created_at) VALUES (?, ?, ?, ?, ?)', [
              id, m.role, m.content.slice(0, LIMITS.content), m.stopped ? 1 : 0, Number.isFinite(m.createdAt) ? m.createdAt : created,
            ]);
          }
          imported++;
        }
        await db.run("INSERT INTO kv (key, value) VALUES ('migrated.chat.v1', 'true') ON CONFLICT(key) DO UPDATE SET value = 'true'");
      });
      return { imported };
    },

    /** Deletes everything the app has stored (chats, notes, quizzes, learning profile). */
    async deleteAllData() {
      await tx(async () => {
        for (const table of ['images', 'session_documents', 'messages', 'sessions', 'chunks', 'documents', 'quiz_answers', 'quiz_attempts', 'topic_stats', 'kv']) {
          await db.run(`DELETE FROM ${table}`);
        }
      });
      indexCache.clear();
      return true;
    },
  };

  function checkKey(key) {
    if (typeof key !== 'string' || !KV_KEY.test(key) || key === LEARNER_KEY) throw new StoreError('bad setting key');
    return key;
  }

  // Every public method runs serially.
  const store = {};
  for (const [name, fn] of Object.entries(api)) store[name] = (...args) => serial(() => fn(...args));
  // Internal calls between methods (e.g. weakTopics -> topicStats) use `api` directly to avoid deadlock.
  return store;
}

/** Names the renderer may call over IPC (desktop) — everything public. */
export const STORE_METHODS = [
  'init', 'listSessions', 'createSession', 'renameSession', 'deleteSession', 'addSessionDocuments', 'removeSessionDocument', 'getMessages',
  'appendMessages', 'setMessageVisual', 'addMessageVisual', 'saveImages', 'getImages', 'rateMessage', 'addDocument', 'listDocuments', 'deleteDocument', 'searchNotes',
  'saveQuizAttempt', 'listQuizAttempts', 'getQuizAttempt', 'topicStats', 'weakTopics', 'recommendStyle',
  'learnerProfile', 'onboardingQuestions', 'submitOnboarding', 'analytics', 'getSetting', 'setSetting',
  'importLegacyChats', 'deleteAllData',
];

