import { test } from 'node:test';
import assert from 'node:assert/strict';
import { threadCount, gpuSetting, toChatHistory } from '../src/llamaEngine.js';

test('threadCount: half the logical cores, capped at 8, overridable', () => {
  assert.equal(threadCount({}, 16), 8); // hybrid laptop CPU: never all 16
  assert.equal(threadCount({}, 8), 4);
  assert.equal(threadCount({}, 2), 1);
  assert.equal(threadCount({}, 64), 8);
  assert.equal(threadCount({ STUDYTWIN_THREADS: '6' }, 16), 6);
  assert.equal(threadCount({ STUDYTWIN_THREADS: 'abc' }, 16), 8);
});

test('gpuSetting: auto by default, can force CPU', () => {
  assert.equal(gpuSetting({}), 'auto');
  assert.equal(gpuSetting({ STUDYTWIN_GPU: 'off' }), false);
  assert.equal(gpuSetting({ STUDYTWIN_GPU: 'vulkan' }), 'vulkan');
  assert.equal(gpuSetting({ STUDYTWIN_GPU: 'nonsense' }), 'auto');
});

test('toChatHistory maps roles and ends with an empty model turn', () => {
  const h = toChatHistory([
    { role: 'system', content: 'S1' },
    { role: 'user', content: 'U1' },
    { role: 'assistant', content: 'A1' },
    { role: 'system', content: 'S2' },
    { role: 'user', content: 'U2' },
  ]);
  assert.deepEqual(h, [
    { type: 'system', text: 'S1\n\nS2' },
    { type: 'user', text: 'U1' },
    { type: 'model', response: ['A1'] },
    { type: 'user', text: 'U2' },
    { type: 'model', response: [] },
  ]);
});
