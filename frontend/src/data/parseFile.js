/**
 * Extracts text from a student's notes on the device (no upload anywhere).
 * PDF -> pdf.js (page numbers kept for citations), DOCX -> mammoth, TXT/MD as is.
 * The libraries are loaded only when a file is opened.
 */

export const ACCEPTED_FILES = '.pdf,.docx,.txt,.md';
const MAX_BYTES = 50 * 1024 * 1024;

export class ParseError extends Error {}

/** Text of every page from a pdf.js library instance (injectable for tests). */
export async function pdfPages(pdfjs, data) {
  const task = pdfjs.getDocument({ data, useSystemFonts: true });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if (typeof item.str !== 'string') continue;
        text += item.str + (item.hasEOL ? '\n' : ' ');
      }
      pages.push({ page: n, text: text.replace(/[ \t]+\n/g, '\n').trim() });
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy(); // pdf.js 6: the loading task owns the worker/document
  }
}

let pdfjsPromise = null;
async function loadPdfjs() {
  pdfjsPromise ||= Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  });
  return pdfjsPromise;
}

/**
 * @param {File} file
 * @returns {Promise<{name: string, mime: string, sizeBytes: number, pages: Array<{page: number|null, text: string}>}>}
 */
export async function extractFile(file) {
  if (file.size > MAX_BYTES) throw new ParseError('This file is larger than 50 MB.');
  const name = file.name || 'notes';
  const ext = name.toLowerCase().split('.').pop();
  const meta = { name, mime: file.type || ext, sizeBytes: file.size };

  if (ext === 'pdf') {
    const pages = await pdfPages(await loadPdfjs(), new Uint8Array(await file.arrayBuffer()));
    return { ...meta, pages };
  }
  if (ext === 'docx') {
    const mammoth = await import('mammoth');
    const { value } = await (mammoth.default ?? mammoth).extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { ...meta, pages: [{ page: null, text: value }] };
  }
  if (ext === 'txt' || ext === 'md') {
    return { ...meta, pages: [{ page: null, text: await file.text() }] };
  }
  throw new ParseError('Please choose a PDF, Word (.docx) or text file.');
}
