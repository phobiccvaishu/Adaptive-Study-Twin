/**
 * node-llama-cpp engine for the desktop app (runs in the Electron main process).
 *
 * Holds one loaded model and one context sequence, and generates replies for a
 * stateless message list: each call passes the whole (already trimmed)
 * conversation, and LlamaChat reuses whatever prefix is still in the KV cache.
 */

import os from 'node:os';
import { getLlama, LlamaChat, Gemma4ChatWrapper, QwenChatWrapper } from 'node-llama-cpp';

export class LlamaEngine {
  constructor() {
    this.llama = null;
    this.model = null;
    this.context = null;
    this.chat = null;
    this.loadedPath = null;
    this.loading = null;
    this.queue = Promise.resolve(); // one generation at a time
  }

  isLoaded() {
    return Boolean(this.chat);
  }

  async load(modelPath, { contextSize, family }) {
    if (this.loadedPath === modelPath && this.chat) return;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      await this.unload();
      this.llama ??= await getLlama({ gpu: gpuSetting() });
      this.model = await this.llama.loadModel({ modelPath });
      this.context = await this.model.createContext({ contextSize: { max: contextSize }, threads: threadCount() });
      this.chat = new LlamaChat({ contextSequence: this.context.getSequence(), chatWrapper: chatWrapperFor(family) });
      this.loadedPath = modelPath;
    })().finally(() => { this.loading = null; });
    return this.loading;
  }

  async unload() {
    const items = [this.chat, this.context, this.model];
    this.chat = this.context = this.model = null;
    this.loadedPath = null;
    for (const item of items) {
      try { await item?.dispose?.(); } catch { /* already disposed */ }
    }
  }

  gpuInfo() {
    return this.llama ? { gpu: this.llama.gpu || 'cpu' } : null;
  }

  /**
   * @param {Array<{role: 'system'|'user'|'assistant', content: string}>} messages
   * @param {{onToken?: (t: string) => void, signal?: AbortSignal, maxTokens?: number,
   *          temperature?: number, jsonSchema?: object}} opts
   * @returns {Promise<string>} the answer (partial if aborted)
   */
  generate(messages, opts = {}) {
    const run = this.queue.then(() => this.#generate(messages, opts));
    this.queue = run.catch(() => {});
    return run;
  }

  async #generate(messages, { onToken, signal, maxTokens = 900, temperature = 0.7, jsonSchema }) {
    if (!this.chat) throw new Error('Model is not loaded');
    if (signal?.aborted) return '';
    const history = toChatHistory(messages);
    let grammar;
    if (jsonSchema) {
      try {
        grammar = await this.llama.createGrammarForJsonSchema(jsonSchema);
      } catch {
        grammar = undefined; // unsupported schema feature: rely on validate-and-retry
      }
    }
    let partial = '';
    try {
      const res = await this.chat.generateResponse(history, {
        onTextChunk: (t) => { partial += t; onToken?.(t); },
        signal,
        stopOnAbortSignal: true,
        maxTokens,
        temperature,
        grammar,
        budgets: { thoughtTokens: 0 }, // no hidden "thinking": too slow on laptops
      });
      return res.response;
    } catch (e) {
      // Stop pressed while the prompt was still being evaluated: node-llama-cpp
      // throws instead of returning. Treat it like any other Stop.
      if (signal?.aborted) return partial;
      throw e;
    }
  }
}

/**
 * Reasoning ("thinking") is switched off: on a laptop it multiplies answer time,
 * and when cut short the model tends to write its plan into the visible answer
 * (seen with Gemma 4, whose wrapper enables reasoning by default).
 * Returns undefined to let node-llama-cpp auto-detect other families.
 */
export function chatWrapperFor(family) {
  if (family === 'gemma') return new Gemma4ChatWrapper({ reasoning: false });
  if (family === 'qwen3') return new QwenChatWrapper({ thoughts: 'discourage' });
  return undefined;
}

/**
 * GPU backend: 'auto' by default. STUDYTWIN_GPU=off forces CPU (useful where the only
 * Vulkan device is a software renderer, e.g. some VMs and WSL).
 */
export function gpuSetting(env = process.env) {
  const v = (env.STUDYTWIN_GPU || 'auto').toLowerCase();
  if (v === 'off' || v === 'cpu' || v === 'false') return false;
  if (['cuda', 'vulkan', 'metal'].includes(v)) return v;
  return 'auto';
}

/**
 * Generation threads. Using every logical core is very slow on hybrid CPUs
 * (performance + efficiency cores, e.g. Intel Core Ultra): measured on a
 * Core Ultra 7 255H, 16 threads produced no output within 2 minutes while
 * 8 threads gave ~57 tokens/s. Half the logical cores, capped at 8, is a safe
 * default; STUDYTWIN_THREADS overrides it.
 */
export function threadCount(env = process.env, logical = os.availableParallelism?.() ?? os.cpus().length) {
  const forced = Number(env.STUDYTWIN_THREADS);
  if (Number.isInteger(forced) && forced > 0) return forced;
  return Math.max(1, Math.min(8, Math.floor(logical / 2)));
}

export function toChatHistory(messages) {
  const history = [];
  const systemText = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  if (systemText) history.push({ type: 'system', text: systemText });
  for (const m of messages) {
    if (m.role === 'user') history.push({ type: 'user', text: m.content });
    else if (m.role === 'assistant') history.push({ type: 'model', response: [m.content] });
  }
  // generateResponse continues from a model turn: add an empty one to answer into.
  history.push({ type: 'model', response: [] });
  return history;
}
