/**
 * Keeps a conversation inside the model's context window.
 *
 * Token counts are estimated (about 3.5 characters per token for English,
 * rounded up so the estimate errs on the safe side). The system prompt and
 * the latest user message are always kept; older turns are dropped first,
 * and an over-long single message is truncated from the middle.
 */

export function estimateTokens(text) {
  return Math.ceil(String(text || '').length / 3.2) + 4;
}

export function trimMessages(messages, { contextSize, reserveForAnswer = 1024 }) {
  const budget = Math.max(256, contextSize - reserveForAnswer);
  const system = messages.filter((m) => m.role === 'system');
  const rest = messages.filter((m) => m.role !== 'system');
  if (rest.length === 0) return [...system];

  const last = rest[rest.length - 1];
  let used = system.reduce((n, m) => n + estimateTokens(m.content), 0);

  // The system prompt itself may be huge (e.g. retrieved notes): cap it at 60%.
  const systemCap = Math.floor(budget * 0.6);
  const trimmedSystem = system.map((m) => {
    const t = estimateTokens(m.content);
    if (t <= systemCap) return m;
    return { ...m, content: truncateMiddle(m.content, systemCap) };
  });
  used = trimmedSystem.reduce((n, m) => n + estimateTokens(m.content), 0);

  const lastMsg = estimateTokens(last.content) > budget - used
    ? { ...last, content: truncateMiddle(last.content, Math.max(64, budget - used)) }
    : last;
  used += estimateTokens(lastMsg.content);

  const kept = [];
  for (let i = rest.length - 2; i >= 0; i--) {
    const t = estimateTokens(rest[i].content);
    if (used + t > budget) break;
    kept.unshift(rest[i]);
    used += t;
  }
  // Conversations should resume on a user turn after the system prompt.
  while (kept.length && kept[0].role !== 'user') kept.shift();
  return [...trimmedSystem, ...kept, lastMsg];
}

function truncateMiddle(text, maxTokens) {
  const maxChars = Math.max(32, Math.floor(maxTokens * 3.2) - 40);
  if (text.length <= maxChars) return text;
  const head = Math.floor(maxChars * 0.6);
  const tail = maxChars - head;
  return `${text.slice(0, head)}\n…[shortened to fit]…\n${text.slice(text.length - tail)}`;
}
