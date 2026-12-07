/**
 * Notes retrieval: chunking + BM25 ranking, in plain JS so it behaves the same
 * on the laptop and the phone and needs no embedding model.
 */

const STOPWORDS = new Set((
  'a an and are as at be been being but by can could did do does doing for from had has have having he her ' +
  'here hers him his how i if in into is it its itself just me more most my no nor not of off on once only or ' +
  'other our ours out over own same she should so some such than that the their theirs them then there these ' +
  'they this those through to too under until up very was we were what when where which while who whom why ' +
  'will with would you your yours about above after again against all am any because before below between ' +
  'both during each few further also may might must shall us explain tell please define describe give'
).split(/\s+/));

/** Light suffix stripping so "cells"/"cell" and "dividing"/"divide" match. */
function stem(word) {
  if (word.length <= 3 || /\d/.test(word)) return word;
  if (/(ss|us|is)$/.test(word)) return word; // "class", "virus", "photosynthesis"
  for (const suffix of ['ations', 'ation', 'ings', 'ing', 'ies', 'ied', 'es', 'ed', 'ly', 's']) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
      const base = word.slice(0, -suffix.length);
      return suffix === 'ies' || suffix === 'ied' ? `${base}y` : base;
    }
  }
  return word;
}

export function tokenize(text) {
  const words = String(text || '').toLowerCase().normalize('NFKD').match(/[\p{L}\p{N}]+/gu) || [];
  const out = [];
  for (const w of words) {
    if (w.length < 2 && !/\d/.test(w)) continue;
    if (STOPWORDS.has(w)) continue;
    out.push(stem(w));
  }
  return out;
}

/**
 * Splits extracted pages into overlapping chunks that remember their page.
 * @param {Array<{page: number, text: string}>} pages
 * @returns {Array<{ord: number, page: number, text: string}>}
 */
export function chunkPages(pages, { targetChars = 900, overlapChars = 150 } = {}) {
  const chunks = [];
  let buf = '';
  let bufPage = null;
  const flush = () => {
    const text = buf.replace(/\s+/g, ' ').trim();
    if (text.length >= 20) chunks.push({ ord: chunks.length, page: bufPage, text });
    buf = '';
    bufPage = null;
  };
  for (const { page, text } of pages) {
    // Never mix pages in one chunk, so every citation names the right page.
    if (buf) flush();
    const sentences = String(text || '')
      .replace(/\r/g, '')
      .split(/(?<=[.!?])\s+|\n{2,}/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    for (let s of sentences) {
      // Very long "sentences" (tables, no punctuation) are split hard.
      while (s.length > targetChars * 1.5) {
        if (buf) flush();
        bufPage = page;
        buf = s.slice(0, targetChars);
        flush();
        s = s.slice(targetChars - overlapChars);
      }
      if (bufPage === null) bufPage = page;
      if (buf.length + s.length + 1 > targetChars && buf.length > 0) {
        const tail = buf.slice(-overlapChars);
        const cut = tail.indexOf(' ');
        flush();
        buf = cut >= 0 ? tail.slice(cut + 1) : '';
        bufPage = page;
      }
      buf += (buf ? ' ' : '') + s;
    }
  }
  if (buf) flush();
  return chunks;
}

/** Builds a BM25 index over chunks ({id, text, ...}). */
export function buildIndex(chunks) {
  const docFreq = new Map();
  const items = chunks.map((chunk) => {
    const tokens = tokenize(chunk.text);
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    for (const t of tf.keys()) docFreq.set(t, (docFreq.get(t) || 0) + 1);
    return { chunk, len: tokens.length, tf };
  });
  const avgLen = items.reduce((s, i) => s + i.len, 0) / Math.max(1, items.length);
  return { items, docFreq, avgLen, size: items.length };
}

/**
 * Ranks chunks for a query. Returns [{chunk, score, matched}] best first,
 * only chunks that share at least `minMatched` distinct query terms.
 */
export function searchIndex(index, query, { k = 4, k1 = 1.2, b = 0.75, minMatched = 1 } = {}) {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length || !index.size) return [];
  const idf = new Map(terms.map((t) => {
    const n = index.docFreq.get(t) || 0;
    return [t, Math.log(1 + (index.size - n + 0.5) / (n + 0.5))];
  }));
  const scored = [];
  for (const item of index.items) {
    let score = 0;
    let matched = 0;
    for (const t of terms) {
      const f = item.tf.get(t);
      if (!f) continue;
      matched++;
      score += idf.get(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * item.len / (index.avgLen || 1)));
    }
    if (matched >= minMatched) scored.push({ chunk: item.chunk, score, matched });
  }
  scored.sort((x, y) => y.score - x.score);
  return scored.slice(0, k);
}

/**
 * With several documents attached, keeps one document from taking every slot:
 * the best hit always goes first, then a strong hit (>= half the top score)
 * from a document not yet represented is preferred over another from the same one.
 */
export function diversify(hits, k) {
  if (hits.length <= 1) return hits.slice(0, k);
  const top = hits[0].score;
  const picked = [hits[0]];
  const seenDocs = new Set([hits[0].chunk.documentId]);
  const rest = hits.slice(1);
  while (picked.length < k && rest.length) {
    let i = rest.findIndex((h) => !seenDocs.has(h.chunk.documentId) && h.score >= top * 0.5);
    if (i < 0) i = 0;
    const [h] = rest.splice(i, 1);
    picked.push(h);
    seenDocs.add(h.chunk.documentId);
  }
  return picked;
}

/**
 * Turns search hits into a prompt block with numbered citations, plus the
 * source list the UI shows under the answer.
 */
export function notesContext(hits, { maxChars = 3600 } = {}) {
  const sources = [];
  const parts = [];
  let used = 0;
  for (const hit of hits) {
    const { chunk } = hit;
    const label = chunk.page ? `${chunk.documentName}, p. ${chunk.page}` : chunk.documentName;
    const room = maxChars - used;
    if (room < 200) break;
    const text = chunk.text.length > room ? `${chunk.text.slice(0, room - 1)}…` : chunk.text;
    const n = sources.length + 1;
    parts.push(`[${n}] (${label})\n${text}`);
    used += text.length;
    sources.push({
      n,
      documentId: chunk.documentId,
      documentName: chunk.documentName,
      page: chunk.page ?? null,
      chunkId: chunk.id,
      snippet: chunk.text.slice(0, 220),
      text: chunk.text.slice(0, 1500), // full passage, shown when the student opens the reference
    });
  }
  return { text: parts.join('\n\n'), sources };
}
