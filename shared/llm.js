/**
 * The one LLM interface every feature uses:
 *
 *   getStatus()                              -> status object
 *   downloadModel(onProgress, {modelId})     -> resolves when downloaded + verified
 *   chat(messages, {onToken, signal})        -> full answer text (streams via onToken)
 *   generateJSON(messages, schema, opts)     -> parsed + validated value
 *
 * Platform engines (Electron/node-llama-cpp now, Android/LiteRT-LM later)
 * implement a small adapter; this wrapper adds context trimming, model quirks,
 * hidden-reasoning removal and JSON validation with retries, identically on
 * every platform.
 *
 * Engine adapter contract:
 *   getStatus(): Promise<Status>
 *   downloadModel(modelId, onProgress): Promise<void>
 *   pauseDownload(): Promise<void>
 *   deleteModel(): Promise<void>
 *   chat(messages, {onToken, signal, maxTokens, temperature, jsonSchema}): Promise<string>
 *
 * Status: { state: 'unsupported'|'not-downloaded'|'downloading'|'paused'|'verifying'|
 *                  'loading'|'ready'|'error',
 *           model, device, download: {receivedBytes, totalBytes}, error }
 */

import { trimMessages } from './context.js';
import { adaptForModel, stripThinking } from './prompts.js';
import { extractJSON, validateSchema } from './json.js';

export class LLMError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

export function createLLM(engine) {
  async function readyModel() {
    const status = await engine.getStatus();
    if (status.state !== 'ready' && status.state !== 'loading') {
      throw new LLMError('The tutor model is not downloaded yet.', 'not_ready');
    }
    return status.model;
  }

  async function chat(messages, { onToken, signal, maxTokens = 900, temperature = 0.7, jsonSchema } = {}) {
    const model = await readyModel();
    const prepared = adaptForModel(
      trimMessages(messages, { contextSize: model.contextSize, reserveForAnswer: maxTokens + 64 }),
      model.family,
    );

    let raw = '';
    let emitted = '';
    const handleToken = (chunk) => {
      raw += chunk;
      const visible = holdPartialTag(stripThinking(raw));
      if (visible.length > emitted.length && onToken) {
        onToken(visible.slice(emitted.length));
        emitted = visible;
      }
    };
    const full = await engine.chat(prepared, { onToken: handleToken, signal, maxTokens, temperature, jsonSchema });
    const finalText = stripThinking(full ?? raw).trim();
    if (onToken && finalText.length > emitted.length && finalText.startsWith(emitted)) {
      onToken(finalText.slice(emitted.length));
    }
    return finalText;
  }

  async function generateJSON(messages, schema, { retries = 2, signal, maxTokens = 1200, temperature = 0.4 } = {}) {
    let lastErrors = [];
    let attemptMessages = messages;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (signal?.aborted) throw new LLMError('Cancelled', 'aborted');
      const text = await chat(attemptMessages, { signal, maxTokens, temperature, jsonSchema: schema });
      try {
        const value = extractJSON(text);
        lastErrors = validateSchema(value, schema);
        if (lastErrors.length === 0) return value;
      } catch (e) {
        lastErrors = [e.message];
      }
      attemptMessages = [
        ...messages,
        { role: 'assistant', content: text.slice(0, 1500) },
        {
          role: 'user',
          content: `That was not valid. Problems: ${lastErrors.slice(0, 5).join('; ')}. ` +
            'Reply again with ONLY the corrected JSON, no other text.',
        },
      ];
    }
    throw new LLMError(`Model did not return valid JSON: ${lastErrors.slice(0, 3).join('; ')}`, 'invalid_json');
  }

  return {
    getStatus: () => engine.getStatus(),
    downloadModel: (onProgress, { modelId } = {}) => engine.downloadModel(modelId, onProgress),
    pauseDownload: () => engine.pauseDownload(),
    deleteModel: () => engine.deleteModel(),
    chat,
    generateJSON,
  };
}

// While streaming, don't show a half-written "<think" tag that may still be removed.
function holdPartialTag(text) {
  const tag = '<think>';
  for (let n = Math.min(tag.length - 1, text.length); n > 0; n--) {
    if (tag.startsWith(text.slice(-n).toLowerCase())) return text.slice(0, -n);
  }
  return text;
}

/** Engine used where no on-device model exists (e.g. plain browser dev build). */
export const unsupportedEngine = {
  async getStatus() {
    return { state: 'unsupported', model: null, error: 'Open the desktop or Android app to use the offline tutor.' };
  },
  async downloadModel() { throw new LLMError('Not supported in this build', 'unsupported'); },
  async pauseDownload() {},
  async deleteModel() {},
  async chat() { throw new LLMError('Not supported in this build', 'unsupported'); },
};
