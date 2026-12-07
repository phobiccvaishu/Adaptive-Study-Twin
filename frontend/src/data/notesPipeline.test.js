// @vitest-environment node
/**
 * The whole notes path with real libraries (no mocks except the model reply):
 * real PDF bytes -> pdf.js text per page -> SQLite store -> BM25 -> tutor prompt
 * -> answer citing [n] -> source shown with the right page.
 */
import { describe, it, expect } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pdfPages } from './parseFile.js';
import { nativeStore, migrateLegacyChats } from './store.js';
import { openSqlite } from '../../../desktop/src/sqliteAdapter.js';
import { createStore, STORE_METHODS } from '@shared/store.js';
import { prepareTutorTurn, sourcesForAnswer } from '@shared/tutor.js';
import { createLLM } from '@shared/llm.js';
import { makePdf, LECTURE } from '@shared/testing/pdfFixture.js';


describe('notes from a real PDF', () => {
  it('pdf.js extracts text per page', async () => {
    const pages = await pdfPages(pdfjs, makePdf(LECTURE));
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3]);
    expect(pages[2].text).toContain('semi-permeable membrane');
  });

  it('a question about the PDF is answered from it and shows the source page', async () => {
    const store = createStore(openSqlite(':memory:'));
    await store.init();
    const pages = await pdfPages(pdfjs, makePdf(LECTURE));
    const doc = await store.addDocument({ name: 'Lecture 4.pdf', mime: 'application/pdf', pages });

    const turn = await prepareTutorTurn(store, { question: 'What is osmosis?', subject: 'Biology', documentIds: [doc.id] });
    expect(turn.sources[0]).toMatchObject({ documentName: 'Lecture 4.pdf', page: 3 });

    let seenPrompt = '';
    const llm = createLLM({
      getStatus: async () => ({ state: 'ready', model: { contextSize: 4096, family: 'gemma' } }),
      chat: async (messages, { onToken }) => {
        seenPrompt = messages[0].content;
        const reply = 'Osmosis is water moving across a semi-permeable membrane [1].';
        onToken?.(reply);
        return reply;
      },
    });
    const answer = await llm.chat(turn.messages);
    expect(seenPrompt).toContain('[1] (Lecture 4.pdf, p. 3)');
    expect(seenPrompt).toContain('semi-permeable membrane');
    const shown = sourcesForAnswer(answer, turn.sources);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ documentName: 'Lecture 4.pdf', page: 3, cited: true });
  });
});

describe('renderer store client', () => {
  it('forwards every method over the bridge and cleans Electron error prefixes', async () => {
    const calls = [];
    const native = {
      call: async (method, ...args) => {
        calls.push([method, args]);
        if (method === 'deleteDocument') throw new Error("Error invoking remote method 'db:call': StoreError: id is required");
        return 'ok';
      },
    };
    const s = nativeStore(native);
    expect(Object.keys(s).sort()).toEqual(STORE_METHODS.filter((m) => m !== 'init').sort());
    expect(await s.searchNotes('q', { documentIds: ['d1'] })).toBe('ok');
    expect(calls[0]).toEqual(['searchNotes', ['q', { documentIds: ['d1'] }]]);
    await expect(s.deleteDocument()).rejects.toThrow(/^id is required$/);
  });

  it('migrates Phase 1 localStorage chats once and clears them', async () => {
    const storage = new Map([['studyTwin.chat.v1', JSON.stringify({ sessions: [{ _id: 'a', title: 'Old' }], messages: { a: [] } })]]);
    const win = { localStorage: { getItem: (k) => storage.get(k) ?? null, removeItem: (k) => storage.delete(k) } };
    const received = [];
    const res = await migrateLegacyChats(win, { importLegacyChats: async (d) => { received.push(d); return { imported: 1 }; } });
    expect(res).toEqual({ imported: 1 });
    expect(received[0].sessions[0].title).toBe('Old');
    expect(storage.has('studyTwin.chat.v1')).toBe(false);
  });
});
