/**
 * Builds one tutor turn: picks the teaching style for this student, adds their
 * weak topics, and retrieves note excerpts (with citations) when a document is
 * attached. Pages call this, then llm.chat(messages).
 */
import { tutorSystemPrompt } from './prompts.js';

export async function prepareTutorTurn(store, { question, subject = null, documentIds = [], history = [] }) {
  const [weak, decision, notes] = await Promise.all([
    store.weakTopics({ limit: 5 }),
    store.recommendStyle({ subject, message: question }),
    documentIds.length ? store.searchNotes(question, { documentIds, k: documentIds.length > 1 ? 5 : 4, maxChars: documentIds.length > 1 ? 4200 : 3600 }) : Promise.resolve({ text: '', sources: [] }),
  ]);
  const system = tutorSystemPrompt({ weakTopics: weak.map((t) => t.topic), style: decision.instructions, notes: notes.text });
  return {
    messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: question }],
    sources: notes.sources,
    style: decision.style,
    weakTopics: weak.map((t) => t.topic),
  };
}

/**
 * Sources to show under an answer: the excerpts the answer cited ([1], [2]…);
 * if it cited none, all retrieved excerpts are shown as related notes.
 */
export function sourcesForAnswer(answer, sources) {
  if (!sources?.length) return [];
  const cited = new Set([...String(answer).matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])));
  const used = sources.filter((s) => cited.has(s.n));
  return (used.length ? used : sources).map((s) => ({ ...s, cited: cited.has(s.n) }));
}
