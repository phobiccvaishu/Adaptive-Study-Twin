/**
 * On-demand diagrams: only generated when the student taps "Draw diagram".
 * The model writes Mermaid; the app validates it with Mermaid's own parser
 * (passed in as `validate`) and asks the model to fix it if it doesn't parse.
 */

export function diagramMessages({ question, answer }) {
  return [
    {
      role: 'system',
      content: [
        'You turn explanations into simple Mermaid flowcharts for students.',
        'Rules:',
        '- Start with exactly: flowchart TD',
        '- 4 to 12 nodes. Node ids are short letters/numbers, e.g. A, B1.',
        '- Every label goes in double quotes inside square brackets: A["Sunlight"]',
        '- Arrows: A --> B, or with a label: A -->|"absorbed by"| B',
        '- No styling, no subgraphs, no comments, no explanation text.',
        'Reply with only the Mermaid code inside one ```mermaid code block.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `Student question: ${question}\n\nExplanation to draw:\n${String(answer).slice(0, 2500)}`,
    },
  ];
}

/** Pulls Mermaid code out of a model reply (code fence or bare). */
export function extractMermaid(text) {
  const raw = String(text || '');
  const fenced = /```(?:mermaid)?\s*\n?([\s\S]*?)```/i.exec(raw);
  let code = (fenced ? fenced[1] : raw).trim();
  const start = code.search(/^(flowchart|graph)\b/im);
  if (start > 0) code = code.slice(start);
  return code.trim();
}

/**
 * @param {object} llm shared LLM interface
 * @param {{question: string, answer: string}} input
 * @param {(code: string) => Promise<string>} validate returns cleaned code or throws with the parse error
 */
export async function generateDiagram(llm, input, validate, { attempts = 3, signal } = {}) {
  const base = diagramMessages(input);
  let messages = base;
  let lastError = 'no diagram produced';
  for (let i = 0; i < attempts; i++) {
    const reply = await llm.chat(messages, { signal, maxTokens: 500, temperature: 0.2 });
    if (signal?.aborted) throw new Error('Cancelled');
    const code = extractMermaid(reply);
    try {
      if (!/^(flowchart|graph)\b/i.test(code)) throw new Error('code must start with "flowchart TD"');
      return await validate(code);
    } catch (e) {
      lastError = String(e?.message || e).split('\n')[0].slice(0, 300);
      messages = [
        ...base,
        { role: 'assistant', content: reply.slice(0, 1500) },
        { role: 'user', content: `That Mermaid code does not parse: ${lastError}. Reply with corrected code only, following the rules.` },
      ];
    }
  }
  throw new Error(`Could not draw a valid diagram (${lastError})`);
}
