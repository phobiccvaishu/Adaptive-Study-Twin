/**
 * End-to-end check against a REAL model download (no mocks):
 *   1. downloads the pinned model, deliberately interrupts it, and resumes
 *   2. verifies SHA-256 (done by the downloader)
 *   3. loads it with node-llama-cpp and streams a tutor answer
 *   4. checks Stop (abort) returns quickly with a partial answer
 *   5. checks generateJSON returns a schema-valid quiz question
 *
 * Usage: node scripts/realModelCheck.js <modelId> <modelsDir>
 *   modelId: qwen3-0.6b-q8 | gemma-4-e2b-q4
 */

import { ModelManager } from '../src/modelManager.js';
import { LlamaEngine } from '../src/llamaEngine.js';
import { MODELS } from '../../shared/models.js';
import { createLLM } from '../../shared/llm.js';
import { tutorSystemPrompt } from '../../shared/prompts.js';

const [modelId = 'qwen3-0.6b-q8', modelsDir = './.models-check'] = process.argv.slice(2);
const model = MODELS[modelId];
if (!model) throw new Error(`Unknown model ${modelId}`);
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

const mm = new ModelManager({ modelsDir });
let status = await mm.status();
log('device:', JSON.stringify(status.device), 'recommended:', status.recommendedModelId, 'state:', status.state);

if (status.state !== 'installed') {
  // 1) Start, interrupt at ~15%, then resume with a fresh manager (like reopening the app).
  if (status.state !== 'paused') {
    const p = mm.download(modelId);
    await new Promise((resolve) => {
      const off = mm.onProgress((e) => {
        if (e.receivedBytes > model.sizeBytes * 0.15) { off(); resolve(); }
      });
    });
    await mm.pause();
    await p.catch((e) => log('interrupted as planned:', e.code));
  }
  const reopened = new ModelManager({ modelsDir });
  const st = await reopened.status();
  log(`after interruption: state=${st.state} received=${st.download?.receivedBytes} of ${model.sizeBytes}`);
  let lastLog = 0;
  reopened.onProgress((e) => {
    if (Date.now() - lastLog > 10000 || e.phase === 'verifying' && lastLog >= 0) {
      lastLog = e.phase === 'verifying' ? -1 : Date.now();
      log(`${e.phase} ${(100 * e.receivedBytes / e.totalBytes).toFixed(1)}%`);
    }
  });
  await reopened.download(modelId);
  status = await reopened.status();
  log('download finished, state:', status.state);
}

// 3) Load and stream
const engine = new LlamaEngine();
let t = Date.now();
await engine.load(mm.modelPath(model), { contextSize: model.contextSize, family: model.family });
log(`loaded in ${((Date.now() - t) / 1000).toFixed(1)}s, gpu=${JSON.stringify(engine.gpuInfo())}`);

const llm = createLLM({
  getStatus: async () => ({ state: 'ready', model }),
  chat: (messages, opts) => engine.generate(messages, opts),
});

t = Date.now();
let firstTokenMs = null;
let tokens = 0;
const answer = await llm.chat(
  [
    { role: 'system', content: tutorSystemPrompt({ weakTopics: ['photosynthesis'] }) },
    { role: 'user', content: 'Explain photosynthesis simply.' },
  ],
  { maxTokens: 300, onToken: () => { tokens++; firstTokenMs ??= Date.now() - t; } },
);
const secs = (Date.now() - t) / 1000;
log(`streamed ${tokens} chunks, first token after ${firstTokenMs}ms, total ${secs.toFixed(1)}s`);
console.log('---- answer ----\n' + answer + '\n----------------');
if (!answer || tokens < 5) throw new Error('No streamed answer');
if (/\*\*Plan:?\*\*|Self-Correction|Drafting structure|I need to explain/i.test(answer)) {
  throw new Error('Model reasoning leaked into the visible answer');
}
if (!/Next Step/i.test(answer)) log('warning: answer did not follow the "Next Step" format');

// 4) Stop
const controller = new AbortController();
t = Date.now();
let stopChunks = 0;
const partial = await llm.chat([{ role: 'user', content: 'Write a long essay about the history of mathematics.' }], {
  maxTokens: 800,
  signal: controller.signal,
  onToken: () => { if (++stopChunks === 10) controller.abort(); },
});
log(`stop: returned after ${Date.now() - t}ms with ${partial.length} chars (partial answer kept)`);
if (partial.length > 1500) throw new Error('Stop did not stop generation');

// 5) JSON
const schema = {
  type: 'object',
  required: ['question', 'options', 'correctAnswerIndex', 'explanation'],
  properties: {
    question: { type: 'string', minLength: 5 },
    options: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'string' } },
    correctAnswerIndex: { type: 'integer', minimum: 0, maximum: 3 },
    explanation: { type: 'string', minLength: 5 },
  },
};
t = Date.now();
const q = await llm.generateJSON(
  [
    { role: 'system', content: 'You write multiple-choice quiz questions. Reply with JSON only.' },
    { role: 'user', content: 'One question about the water cycle, with 4 options.' },
  ],
  schema,
);
log(`generateJSON ok in ${((Date.now() - t) / 1000).toFixed(1)}s:`, JSON.stringify(q));

await engine.unload();
log('ALL CHECKS PASSED for', modelId);
process.exit(0);
