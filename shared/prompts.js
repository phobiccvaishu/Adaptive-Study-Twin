/**
 * Prompt builders shared by both apps. Features build messages here and then
 * call the LLM interface; nothing calls a model library directly.
 */

export function tutorSystemPrompt({ weakTopics = [], style = null, notes = '' } = {}) {
  const lines = [
    'You are Study Twin, a patient academic tutor for students preparing for exams.',
    'Explain clearly in 120-300 words using markdown: ## headings, **bold** key terms, short bullet lists.',
    'Include one concrete example or analogy.',
    'If you are not sure about a fact, say so instead of guessing.',
    'End with: **Next Step:** one follow-up topic suggestion.',
    'Never output JSON or diagram code in normal answers.',
  ];
  if (style) lines.push(`How to teach this student (learned from how they study best): ${style}`);
  const topics = weakTopics.filter(Boolean).slice(0, 5);
  if (topics.length) {
    lines.push(
      `This student has recently struggled with: ${topics.join(', ')}. ` +
        'When the question touches these, slow down, check the basics, and connect back to them.',
    );
  }
  if (notes) {
    lines.push(
      "Numbered excerpts from the student's own notes are below. Base your answer on them and cite the " +
        'excerpt number in square brackets, like [1], after each fact you take from them. If the excerpts do not ' +
        "cover the question, say \"Your notes don't cover this\" and then answer from general knowledge.",
      '--- NOTES ---',
      notes,
      '--- END NOTES ---',
    );
  }
  return lines.join('\n');
}

/** Model-family specific tweaks (e.g. Qwen3 "thinking" is slow on small devices). */
export function adaptForModel(messages, family) {
  if (family !== 'qwen3') return messages;
  return messages.map((m, i) =>
    m.role === 'system' && i === 0 ? { ...m, content: `${m.content}\n/no_think` } : m,
  );
}

/** Removes hidden reasoning blocks some models emit. */
export function stripThinking(text) {
  return String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trimStart();
}
