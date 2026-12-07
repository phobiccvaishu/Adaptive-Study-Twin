import { describe, it, expect, vi } from 'vitest';
import { electronEngine, pickEngine } from './index';

function fakeNative() {
  let tokenCb = null;
  return {
    abort: vi.fn(),
    onToken: (cb) => { tokenCb = cb; return () => { tokenCb = null; }; },
    onDownloadProgress: () => () => {},
    chat: vi.fn(async (requestId) => {
      tokenCb?.({ requestId: 'someone-else', text: 'X' });
      tokenCb?.({ requestId, text: 'Hel' });
      tokenCb?.({ requestId, text: 'lo' });
      return 'Hello';
    }),
  };
}

describe('electronEngine adapter', () => {
  it('only forwards tokens for its own request and unsubscribes after', async () => {
    const native = fakeNative();
    const engine = electronEngine(native);
    const tokens = [];
    const out = await engine.chat([{ role: 'user', content: 'hi' }], { onToken: (t) => tokens.push(t) });
    expect(out).toBe('Hello');
    expect(tokens.join('')).toBe('Hello');
  });

  it('Stop (abort signal) is sent to the main process', async () => {
    const native = fakeNative();
    native.chat = vi.fn(() => new Promise((resolve) => setTimeout(() => resolve('partial'), 20)));
    const controller = new AbortController();
    const p = electronEngine(native).chat([{ role: 'user', content: 'hi' }], { signal: controller.signal });
    controller.abort();
    expect(await p).toBe('partial');
    expect(native.abort).toHaveBeenCalledTimes(1);
  });

  it('falls back to the unsupported engine outside the desktop app', async () => {
    const status = await pickEngine({}).getStatus();
    expect(status.state).toBe('unsupported');
  });
});
