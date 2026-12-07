/**
 * Optional on-device image generation: Stable Diffusion 1.5 run by
 * stable-diffusion.cpp's `sd-cli` (DPM++ 2M Karras, 12 steps).
 * Every file is pinned to a release/revision and a SHA-256 hash.
 *
 * Verified 2026-12-07:
 *  - engine: github.com/leejet/stable-diffusion.cpp release master-1203-da1c031
 *    (MIT), digests from the GitHub release API; flags from `sd-cli -h` of that build.
 *  - model: second-state/stable-diffusion-v1-5-GGUF (CreativeML OpenRAIL-M, not gated).
 * Tested in WSL (16 threads): 12 steps at 512x512 took about 146 s and 2 GB RAM.
 * The LCM-LoRA was tried and dropped: applied at runtime on the Q8_0 weights it
 * gave broken pictures, and merging it ("immediately") crashed this build.
 * The OpenRAIL-M licence requires that users are told about, and agree to, its
 * use restrictions (paragraph 5 / Attachment A) and get a copy of the licence.
 */

const SD_RELEASE = 'master-1203-da1c031';
const gh = (asset) => `https://github.com/leejet/stable-diffusion.cpp/releases/download/${SD_RELEASE}/${asset}`;
const hf = (repo, revision, file) => `https://huggingface.co/${repo}/resolve/${revision}/${file}`;

export const SD_ENGINES = {
  'win32-x64': {
    asset: 'sd-master-da1c031-bin-win-cpu-x64.zip',
    sizeBytes: 20493419,
    sha256: '7f19e922fc5d0648b80db506397c6652e36d4eb1bef9564dc43fa270799d0827',
    binary: 'sd-cli.exe',
  },
  'linux-x64': {
    asset: 'sd-master-da1c031-bin-Linux-Ubuntu-26.04-x86_64.zip',
    sizeBytes: 37666644,
    sha256: '461476e73a9b70b7d127456826d642e85b93f4cea97cc2bd27e43803245c2325',
    binary: 'sd-cli',
  },
  'darwin-arm64': {
    asset: 'sd-master-da1c031-bin-Darwin-macOS-26.7.2-arm64.zip',
    sizeBytes: 48012805,
    sha256: '994f41af5a98e65dd6229b866ee16a12e11e38e3e5c31cf8deed858b823a9a5d',
    binary: 'sd-cli',
  },
};
for (const e of Object.values(SD_ENGINES)) e.url = gh(e.asset);

export const IMAGE_MODEL = {
  id: 'sd15-lcm',
  name: 'Stable Diffusion 1.5 (on-device pictures)',
  licence: 'CreativeML OpenRAIL-M',
  licenceUrl: 'https://huggingface.co/spaces/CompVis/stable-diffusion-license',
  engineLicence: 'MIT (stable-diffusion.cpp)',
  engineRelease: SD_RELEASE,
  minRamBytes: 8 * 1024 ** 3,
  files: {
    model: {
      file: 'stable-diffusion-v1-5-pruned-emaonly-Q8_0.gguf',
      url: hf('second-state/stable-diffusion-v1-5-GGUF', '031b5f5df991f511b3f5fa8fed6d99048ababb69', 'stable-diffusion-v1-5-pruned-emaonly-Q8_0.gguf'),
      sizeBytes: 1763578176,
      sha256: 'd0555243938c62faeefb4ac93f6c7a053ad373a4290c5256bce229aeb193bf94',
    },
  },
};

/** The use restrictions (OpenRAIL-M Attachment A), shown before download. */
export const USE_RESTRICTIONS = [
  'Anything illegal, or harming or exploiting minors',
  'False information meant to harm others, or harassing, defaming or disparaging people',
  "Personal information that could harm someone, or discrimination against people or groups",
  'Medical advice or interpreting medical results',
  'Fully automated decisions that affect someone’s legal rights; law enforcement, justice, immigration or asylum uses',
  'Exploiting vulnerabilities of a group because of age, social, physical or mental characteristics',
];

export function engineFor(platform, arch) {
  return SD_ENGINES[`${platform}-${arch}`] || null;
}

export function imagePackSize(engine) {
  return (engine?.sizeBytes || 0) + IMAGE_MODEL.files.model.sizeBytes;
}

// A school app: refuse clearly unsuitable prompts and steer the model away from them.
const BLOCKED = /\b(nude|nudity|naked|nsfw|porn\w*|sex\w*|erotic\w*|hentai|lingerie|gore|gory|beheading|torture|suicide|self[- ]?harm)\b/i;
export const NEGATIVE_PROMPT = 'nsfw, nude, naked, gore, blood, violence, text, letters, watermark, signature, blurry, lowres, deformed, extra limbs, ugly';

export function cleanImagePrompt(text) {
  const p = String(text || '')
    .replace(/<[^>]*>/g, ' ') // no LoRA tags or markup from the model or the student
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  if (p.length < 3) throw new Error('Describe the picture in a few words');
  if (BLOCKED.test(p)) throw new Error('That picture is not suitable for a study app');
  return p;
}

/** Command-line arguments for one 512×512 picture (flags from `sd-cli -h`, release above). */
export function sdArgs({ prompt, seed = -1, steps = 12, width = 512, height = 512 }, { modelPath, outPath, threads }) {
  const p = cleanImagePrompt(prompt);
  const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(Math.max(Math.round(v), lo), hi) : d);
  const size = (v) => Math.round(clamp(v, 256, 768, 512) / 64) * 64;
  const args = [
    '-m', modelPath,
    '-p', `${p}, highly detailed, sharp focus`,
    '-n', NEGATIVE_PROMPT,
    '--sampling-method', 'dpm++2m',
    '--scheduler', 'karras',
    '--steps', String(clamp(steps, 6, 25, 12)),
    '--cfg-scale', '7',
    '-W', String(size(width)),
    '-H', String(size(height)),
    '-s', String(Number.isInteger(seed) ? seed : -1),
    '-o', outPath,
  ];
  if (Number.isInteger(threads) && threads > 0) args.push('-t', String(threads));
  return args;
}

/** Reads sd-cli's step counter ("|====>   | 3/6 - 4.21s/it") from its log output. */
export function parseSdProgress(text) {
  const matches = [...String(text).matchAll(/\|\s*(\d+)\s*\/\s*(\d+)\s*-\s*([\d.]+)\s*(s\/it|it\/s)/g)];
  if (!matches.length) return null;
  const [, step, total, rate, unit] = matches.at(-1);
  const secPerStep = unit === 's/it' ? Number(rate) : 1 / Number(rate);
  return { step: Number(step), total: Number(total), secondsPerStep: secPerStep };
}

/** The tutor model turns a question + answer into a short picture description. */
export function imagePromptMessages({ question, answer }) {
  return [
    {
      role: 'system',
      content: 'You write short prompts for an image generator that makes pictures for school students. ' +
        'Describe ONE concrete, realistic scene or object that helps understand the topic, in 8 to 25 words: ' +
        'what is shown, its parts, colours, view (e.g. "cross-section", "close-up", "labelled diagram style"). ' +
        'No text or letters in the image, no people unless needed, nothing unsuitable for children. Reply with the prompt only.',
    },
    { role: 'user', content: `Question: ${question}\n\nExplanation:\n${String(answer).slice(0, 1500)}` },
  ];
}

export async function writeImagePrompt(llm, input, { signal } = {}) {
  const reply = await llm.chat(imagePromptMessages(input), { signal, maxTokens: 80, temperature: 0.4 });
  const line = String(reply).split('\n').find((l) => l.trim()) || '';
  return cleanImagePrompt(line.replace(/^\s*["'*]*\s*(prompt\s*:)?\s*["'*]*/i, '').replace(/["'*\s]+$/, ''));
}
