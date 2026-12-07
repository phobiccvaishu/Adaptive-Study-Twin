/**
 * Pinned model catalogue. Every file is pinned to a repository revision and a
 * SHA-256 hash, so a download can never silently change underneath the app.
 *
 * Verified 2026-12-07 against the Hugging Face API: all repos public (not
 * gated) and Apache-2.0 licensed.
 */

const hf = (repo, revision, file) => `https://huggingface.co/${repo}/resolve/${revision}/${file}`;

export const MODELS = {
  'gemma-4-e2b-q4': {
    id: 'gemma-4-e2b-q4',
    name: 'Gemma 4 E2B (4-bit)',
    family: 'gemma',
    format: 'gguf',
    licence: 'Apache-2.0',
    licenceUrl: 'https://huggingface.co/google/gemma-4-E2B-it-qat-q4_0-gguf',
    repo: 'google/gemma-4-E2B-it-qat-q4_0-gguf',
    revision: '675cff42a74c774d6cb76f76d8eacb49b48c9b93',
    file: 'gemma-4-E2B_q4_0-it.gguf',
    sizeBytes: 3349516256,
    sha256: 'fa401b55b07ee70a54c6dae3903c783a6e65064312529ea57175cb5f8dec6634',
    contextSize: 8192,
    // Total system RAM needed to run comfortably alongside the OS and the app.
    minRamBytes: 8 * 1024 ** 3,
    quality: 'best',
  },
  'qwen3-0.6b-q8': {
    id: 'qwen3-0.6b-q8',
    name: 'Qwen3 0.6B (small, for low-RAM devices)',
    family: 'qwen3',
    format: 'gguf',
    licence: 'Apache-2.0',
    licenceUrl: 'https://huggingface.co/Qwen/Qwen3-0.6B-GGUF',
    repo: 'Qwen/Qwen3-0.6B-GGUF',
    revision: '23749fefcc72300e3a2ad315e1317431b06b590a',
    file: 'Qwen3-0.6B-Q8_0.gguf',
    sizeBytes: 639446688,
    sha256: '9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031',
    contextSize: 4096,
    minRamBytes: 4 * 1024 ** 3,
    quality: 'basic',
  },
  // Android (LiteRT-LM) entries, used from Phase 4.
  'gemma-4-e2b-litertlm': {
    id: 'gemma-4-e2b-litertlm',
    name: 'Gemma 4 E2B',
    family: 'gemma',
    format: 'litertlm',
    licence: 'Apache-2.0',
    licenceUrl: 'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm',
    repo: 'litert-community/gemma-4-E2B-it-litert-lm',
    revision: '2e12bfd869b2962984f97a1f2a26807316d534cc',
    file: 'gemma-4-E2B-it.litertlm',
    sizeBytes: 2588147712,
    sha256: '181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c',
    contextSize: 4096,
    minRamBytes: 6 * 1024 ** 3,
    quality: 'best',
  },
  'qwen3-0.6b-litertlm': {
    id: 'qwen3-0.6b-litertlm',
    name: 'Qwen3 0.6B (small)',
    family: 'qwen3',
    format: 'litertlm',
    licence: 'Apache-2.0',
    licenceUrl: 'https://huggingface.co/litert-community/Qwen3-0.6B',
    repo: 'litert-community/Qwen3-0.6B',
    revision: '8d42ab5f1db14cad987fac57aeb17d070f9e180d',
    file: 'Qwen3-0.6B_dynamic_wi4b32_afp32.litertlm',
    sizeBytes: 343490560,
    sha256: 'bf1aba9ce8d963124407353c6aa4cbf72eba78db21ae133de983eac672ce83e0',
    contextSize: 4096,
    minRamBytes: 3 * 1024 ** 3,
    quality: 'basic',
  },
};

for (const m of Object.values(MODELS)) m.url = hf(m.repo, m.revision, m.file);

/** Models usable by an engine format, best first. */
export function modelsForFormat(format) {
  return Object.values(MODELS)
    .filter((m) => m.format === format)
    .sort((a, b) => b.sizeBytes - a.sizeBytes);
}

// Free disk needed beyond the model itself (temp files, database, OS headroom).
export const DISK_HEADROOM_BYTES = 1024 ** 3;

/**
 * Decide which model this device can run.
 * @param {{format: string, totalRamBytes: number, freeDiskBytes: number}} device
 * @returns {{recommended: object|null, options: Array<{model, canRun, reasons: string[]}>}}
 */
export function checkDevice({ format, totalRamBytes, freeDiskBytes }) {
  const options = modelsForFormat(format).map((model) => {
    const reasons = [];
    if (totalRamBytes < model.minRamBytes) {
      reasons.push(`needs ${formatBytes(model.minRamBytes)} RAM, this device has ${formatBytes(totalRamBytes)}`);
    }
    const diskNeeded = model.sizeBytes + DISK_HEADROOM_BYTES;
    if (freeDiskBytes < diskNeeded) {
      reasons.push(`needs ${formatBytes(diskNeeded)} free storage, ${formatBytes(freeDiskBytes)} available`);
    }
    return { model, canRun: reasons.length === 0, reasons };
  });
  const recommended = options.find((o) => o.canRun)?.model ?? null;
  return { recommended, options };
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '?';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i >= 3 ? 1 : 0)} ${units[i]}`;
}
