import { store, errorText } from './store';
import { extractFile } from './parseFile';

export const MAX_FILES_PER_UPLOAD = 10;

/**
 * Reads and stores several files one after another (keeps memory low on phones).
 * One bad file doesn't stop the others.
 * @returns {Promise<{added: object[], failed: Array<{name: string, error: string}>}>}
 */
export async function uploadFiles(fileList, { onProgress } = {}) {
  const files = [...fileList];
  const failed = files.slice(MAX_FILES_PER_UPLOAD).map((f) => ({ name: f.name, error: `only ${MAX_FILES_PER_UPLOAD} files at a time` }));
  const added = [];
  const batch = files.slice(0, MAX_FILES_PER_UPLOAD);
  for (let i = 0; i < batch.length; i++) {
    const file = batch[i];
    onProgress?.({ index: i, total: batch.length, name: file.name });
    try {
      added.push(await store.addDocument(await extractFile(file)));
    } catch (e) {
      failed.push({ name: file.name, error: errorText(e) });
    }
  }
  return { added, failed };
}

export function describeUpload({ added, failed }) {
  const lines = [];
  if (added.length) {
    const names = added.map((d) => `"${d.name}"${d.pageCount > 1 ? ` (${d.pageCount} pages)` : ''}`).join(', ');
    lines.push(`Added ${added.length === 1 ? 'your notes' : `${added.length} documents`}: ${names}. Ask anything about them and I'll answer from your notes, with references.`);
  }
  for (const f of failed) lines.push(`Could not read "${f.name}": ${f.error}`);
  return lines.join('\n');
}
