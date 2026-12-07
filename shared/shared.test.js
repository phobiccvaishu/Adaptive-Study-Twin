import { describe, it, expect } from 'vitest';
import { extractJSON, validateSchema } from './json.js';
import { trimMessages, estimateTokens } from './context.js';
import { createLLM } from './llm.js';
import { checkDevice, MODELS } from './models.js';
import { tutorSystemPrompt, stripThinking } from './prompts.js';

const GB = 1024 ** 3;

describe('extractJSON', () => {
  it('ignores text after the JSON (old bug)', () => {
    expect(extractJSON('{"a":1}\nHope this helps! {not json}')).toEqual({ a: 1 });
  });
  it('handles prose before, code fences, and brackets inside strings', () => {
    expect(extractJSON('Sure!\n```json\n[{"q":"what is {x}?"}]\n```')).toEqual([{ q: 'what is {x}?' }]);
  });
  it('skips hidden reasoning blocks', () => {
    expect(extractJSON('<think>maybe {"wrong":1}</think>{"right":2}')).toEqual({ right: 2 });
  });
  it('throws when there is no JSON', () => {
    expect(() => extractJSON('no json here')).toThrow();
  });
});

describe('validateSchema', () => {
  const schema = {
    type: 'object',
    required: ['question', 'options', 'correctAnswerIndex'],
    properties: {
      question: { type: 'string', minLength: 5 },
      options: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'string' } },
      correctAnswerIndex: { type: 'integer', minimum: 0, maximum: 3 },
    },
  };
  it('accepts valid data', () => {
    expect(validateSchema({ question: 'What is 2+2?', options: ['1', '2', '3', '4'], correctAnswerIndex: 3 }, schema)).toEqual([]);
  });
  it('reports wrong types, ranges and missing fields', () => {
    const errs = validateSchema({ question: 'Hi', options: ['a'], correctAnswerIndex: 7 }, schema);
    expect(errs.join(' ')).toMatch(/too short/);
    expect(errs.join(' ')).toMatch(/at least 4/);
    expect(errs.join(' ')).toMatch(/above 3/);
    expect(validateSchema({}, schema)).toHaveLength(3);
  });
});

describe('trimMessages', () => {
  const sys = { role: 'system', content: 'You are a tutor.' };
  it('keeps everything when it fits', () => {
    const msgs = [sys, { role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }, { role: 'user', content: 'q' }];
    expect(trimMessages(msgs, { contextSize: 4096 })).toEqual(msgs);
  });
  it('drops oldest turns first, always keeps system + latest question, fits the budget', () => {
    const long = 'x'.repeat(4000);
    const msgs = [sys];
    for (let i = 0; i < 20; i++) msgs.push({ role: 'user', content: `${i} ${long}` }, { role: 'assistant', content: long });
    msgs.push({ role: 'user', content: 'latest question' });
    const out = trimMessages(msgs, { contextSize: 4096, reserveForAnswer: 1024 });
    expect(out[0]).toEqual(sys);
    expect(out.at(-1).content).toBe('latest question');
    expect(out[1].role).toBe('user');
    const total = out.reduce((n, m) => n + estimateTokens(m.content), 0);
    expect(total).toBeLessThanOrEqual(4096 - 1024);
    expect(out.length).toBeLessThan(msgs.length);
  });
  it('shortens a single huge message instead of failing', () => {
    const out = trimMessages([sys, { role: 'user', content: 'y'.repeat(100000) }], { contextSize: 2048, reserveForAnswer: 512 });
    expect(out.at(-1).content).toMatch(/shortened to fit/);
    expect(out.reduce((n, m) => n + estimateTokens(m.content), 0)).toBeLessThanOrEqual(2048 - 512);
  });
});

function fakeEngine(replies, model = { contextSize: 4096, family: 'gemma' }) {
  const calls = [];
  return {
    calls,
    async getStatus() { return { state: 'ready', model }; },
    async chat(messages, { onToken, signal } = {}) {
      calls.push(messages);
      const text = replies.shift() ?? '';
      for (const ch of text.match(/.{1,3}/gs) || []) {
        if (signal?.aborted) return text.slice(0, 3);
        onToken?.(ch);
      }
      return text;
    },
  };
}

describe('createLLM', () => {
  it('streams tokens and hides thinking blocks', async () => {
    const llm = createLLM(fakeEngine(['<think>secret</think>Photosynthesis makes sugar.']));
    let streamed = '';
    const out = await llm.chat([{ role: 'user', content: 'q' }], { onToken: (t) => { streamed += t; } });
    expect(out).toBe('Photosynthesis makes sugar.');
    expect(streamed).toBe('Photosynthesis makes sugar.');
  });

  it('refuses to chat before the model is ready', async () => {
    const llm = createLLM({ async getStatus() { return { state: 'not-downloaded' }; } });
    await expect(llm.chat([{ role: 'user', content: 'q' }])).rejects.toThrow(/not downloaded/);
  });

  it('generateJSON retries invalid output and returns validated data', async () => {
    const engine = fakeEngine(['Here you go: {"n": "five"} thanks', '{"n": 5} trailing words']);
    const llm = createLLM(engine);
    const value = await llm.generateJSON([{ role: 'user', content: 'give n' }], {
      type: 'object', required: ['n'], properties: { n: { type: 'integer' } },
    });
    expect(value).toEqual({ n: 5 });
    expect(engine.calls).toHaveLength(2);
    expect(engine.calls[1].at(-1).content).toMatch(/not valid/);
  });

  it('generateJSON gives up with a clear error after retries', async () => {
    const llm = createLLM(fakeEngine(['nope', 'still nope', 'never']));
    await expect(llm.generateJSON([{ role: 'user', content: 'x' }], { type: 'object' }, { retries: 2 }))
      .rejects.toThrow(/valid JSON/);
  });

  it('adds /no_think for Qwen3 models', async () => {
    const engine = fakeEngine(['ok'], { contextSize: 4096, family: 'qwen3' });
    await createLLM(engine).chat([{ role: 'system', content: 'sys' }, { role: 'user', content: 'q' }]);
    expect(engine.calls[0][0].content).toMatch(/\/no_think$/);
  });
});

describe('checkDevice', () => {
  it('recommends Gemma on a 16 GB laptop', () => {
    expect(checkDevice({ format: 'gguf', totalRamBytes: 16 * GB, freeDiskBytes: 50 * GB }).recommended.id).toBe('gemma-4-e2b-q4');
  });
  it('falls back to the small model on a 6 GB laptop', () => {
    expect(checkDevice({ format: 'gguf', totalRamBytes: 6 * GB, freeDiskBytes: 50 * GB }).recommended.id).toBe('qwen3-0.6b-q8');
  });
  it('falls back when disk is short, and says clearly when nothing fits', () => {
    expect(checkDevice({ format: 'gguf', totalRamBytes: 16 * GB, freeDiskBytes: 3 * GB }).recommended.id).toBe('qwen3-0.6b-q8');
    const none = checkDevice({ format: 'gguf', totalRamBytes: 2 * GB, freeDiskBytes: 50 * GB });
    expect(none.recommended).toBeNull();
    expect(none.options.every((o) => o.reasons.some((r) => /RAM/.test(r)))).toBe(true);
  });
  it('every model is pinned to a revision with a SHA-256', () => {
    for (const m of Object.values(MODELS)) {
      expect(m.url).toContain(`/resolve/${m.revision}/`);
      expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(m.licence).toBe('Apache-2.0');
    }
  });
});

describe('prompts', () => {
  it('puts weak topics into the tutor prompt (old bug)', () => {
    expect(tutorSystemPrompt({ weakTopics: ['Recursion', 'Big-O'] })).toMatch(/Recursion, Big-O/);
  });
  it('strips an unfinished think block while streaming', () => {
    expect(stripThinking('<think>still going')).toBe('');
  });
});
