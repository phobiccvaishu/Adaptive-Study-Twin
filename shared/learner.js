/**
 * The part of Study Twin that learns HOW this student studies best.
 *
 * A per-student Bayesian multi-armed bandit, trained only from the student's
 * own behaviour on this device:
 *   - each teaching style is an arm with a Beta(alpha, beta) belief
 *   - beliefs exist overall and per subject; a subject with little data
 *     borrows strength from the overall belief
 *   - every answer is taught in a style picked by Thompson sampling, so the
 *     tutor mostly uses what works but keeps testing alternatives
 *   - signals: quiz scores (strongest), thumbs up/down, "I don't get it"
 *     follow-ups, explicit requests ("show me a diagram"), onboarding answers
 *   - old evidence decays slowly so the model follows changing habits
 *
 * State is a plain JSON object so any storage can persist it.
 */

export const STYLES = {
  visual: {
    label: 'Visual',
    instructions:
      'Teach VISUALLY. Describe the idea as a picture the student can see. Use a markdown table ' +
      'or a simple text layout to show structure, group related parts, and refer to shapes, flows ' +
      'and positions. Keep paragraphs short; let the layout carry the meaning.',
  },
  textual: {
    label: 'Reading / notes',
    instructions:
      'Teach with CLEAR WRITTEN NOTES. Start with a precise definition, then explain in organised ' +
      'sections with ## headers, **bold** key terms and bullet points. End with a 3-line summary ' +
      'the student could copy into notes.',
  },
  practical: {
    label: 'Worked examples',
    instructions:
      'Teach BY DOING. Give a one-paragraph idea, then a fully worked example solved step by step, ' +
      "then ONE short practice problem (put its answer on a final line starting with 'Answer:').",
  },
  analogy: {
    label: 'Stories & analogies',
    instructions:
      'Teach THROUGH ANALOGY. Open with an everyday analogy or short story that maps onto the ' +
      'concept, map each part of the analogy to the real idea, then say where the analogy breaks down.',
  },
  socratic: {
    label: 'Guided questions',
    instructions:
      'Teach SOCRATICALLY. Lead the student to the idea with 3-5 short guiding questions, each ' +
      'followed by a brief answer that builds on the last. Finish with one open question to think about.',
  },
  stepwise: {
    label: 'Step-by-step',
    instructions:
      'Teach STEP BY STEP. Break the idea into small numbered steps, starting from the simplest ' +
      'version. Each step is 1-3 sentences and adds exactly one new piece. Explain jargon before using it.',
  },
};
export const STYLE_NAMES = Object.keys(STYLES);

export const ONBOARDING_QUESTIONS = [
  {
    id: 'q1',
    question: 'You need to learn how a car engine works. What helps most?',
    options: [
      { text: 'A labelled diagram of the parts', style: 'visual' },
      { text: 'A clear written explanation', style: 'textual' },
      { text: 'Taking one apart (or a simulation)', style: 'practical' },
      { text: 'Comparing it to something I already know', style: 'analogy' },
    ],
  },
  {
    id: 'q2',
    question: 'When a topic feels hard, you prefer the teacher to...',
    options: [
      { text: 'Break it into small steps', style: 'stepwise' },
      { text: 'Ask me questions until I get it', style: 'socratic' },
      { text: 'Show me a worked example', style: 'practical' },
      { text: 'Draw it out', style: 'visual' },
    ],
  },
  {
    id: 'q3',
    question: 'Before an exam, you usually...',
    options: [
      { text: 'Re-read and rewrite my notes', style: 'textual' },
      { text: 'Solve past papers', style: 'practical' },
      { text: 'Make mind maps or charts', style: 'visual' },
      { text: 'Explain it to myself as a story', style: 'analogy' },
    ],
  },
  {
    id: 'q4',
    question: 'Which explanation would you rather read?',
    options: [
      { text: '1, 2, 3... one small idea at a time', style: 'stepwise' },
      { text: 'A short story that makes it click', style: 'analogy' },
      { text: 'A neat definition with key points', style: 'textual' },
      { text: 'A few questions that lead me to the answer', style: 'socratic' },
    ],
  },
  {
    id: 'q5',
    question: 'You remember things best when you...',
    options: [
      { text: 'See them', style: 'visual' },
      { text: 'Do them', style: 'practical' },
      { text: 'Work them out yourself', style: 'socratic' },
      { text: 'Read and write them', style: 'textual' },
    ],
  },
];

const SUBJECT_PRIOR_STRENGTH = 4;
const DECAY = 0.985;
const SIGNAL_WEIGHTS = { thumbs: 1, quiz: 2, confusion: 1, explicit: 1.5, onboarding: 1.5 };
const CONFIDENCE_EVIDENCE = 30;

const STYLE_CUES = {
  visual: [/\bdiagram/, /\bdraw\b/, /\bvisuali[sz]e/, /\bpicture\b/, /\bchart\b/, /\bflow ?chart/, /\btable\b/, /\bshow me\b/, /\bmind ?map/],
  practical: [/\bexample/, /\bpractice\b/, /\bexercise/, /\bproblem to (try|solve)/, /\bworked\b/, /\bhands[- ]on\b/, /\bsolve\b/],
  analogy: [/\banalog/, /\breal[- ]world\b/, /\breal life\b/, /\blike i'?m (five|5)\b/, /\beli5\b/, /\bmetaphor/, /\bstory\b/],
  socratic: [/\bquiz me\b/, /\bask me\b/, /\bguide me\b/, /\bhelp me figure/],
  stepwise: [/\bstep[- ]by[- ]step\b/, /\bsteps\b/, /\bbreak (it )?down\b/, /\bslowly\b/, /\bsimpl(e|er|y|ify)\b/, /\bfrom scratch\b/, /\bbasics\b/],
  textual: [/\bnotes\b/, /\bdefin(e|ition)/, /\bsummar/, /\bin detail\b/, /\bdetailed\b/],
};
const CONFUSION_CUES = [
  /\bdon'?t (get|understand)\b/, /\bdidn'?t (get|understand)\b/, /\bconfus/, /\bnot clear\b/,
  /\bstill (lost|unclear|don'?t)\b/, /\bmakes no sense\b/, /\blost me\b/, /\bwhat\?+$/, /\bhuh\b/,
  /\bexplain again\b/, /\bi'?m lost\b/,
];

export function detectStyleRequest(message) {
  if (!message) return null;
  const text = String(message).toLowerCase();
  let best = null;
  let bestHits = 0;
  for (const [style, patterns] of Object.entries(STYLE_CUES)) {
    const hits = patterns.filter((p) => p.test(text)).length;
    if (hits > bestHits) { best = style; bestHits = hits; }
  }
  return best;
}

export function detectConfusion(message) {
  if (!message) return false;
  const text = String(message).toLowerCase().trim();
  return CONFUSION_CUES.some((p) => p.test(text));
}

export function subjectKey(subject) {
  if (!subject) return null;
  const key = String(subject).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return key.slice(0, 48) || null;
}

const freshCounts = () => Object.fromEntries(STYLE_NAMES.map((s) => [s, [0, 0]]));

export function emptyLearnerState() {
  return { overall: freshCounts(), subjects: {}, onboarding: {}, interactions: 0, lastStyle: null, lastSubject: null };
}

/** Repairs/normalises state loaded from storage (unknown styles dropped). */
export function normaliseState(raw) {
  const s = emptyLearnerState();
  if (!raw || typeof raw !== 'object') return s;
  const copyCounts = (src, dst) => {
    for (const style of STYLE_NAMES) {
      const v = src?.[style];
      if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) dst[style] = [v[0], v[1]];
    }
  };
  copyCounts(raw.overall, s.overall);
  for (const [k, counts] of Object.entries(raw.subjects || {})) {
    s.subjects[k] = freshCounts();
    copyCounts(counts, s.subjects[k]);
  }
  for (const style of STYLE_NAMES) {
    if (Number.isFinite(raw.onboarding?.[style])) s.onboarding[style] = raw.onboarding[style];
  }
  s.interactions = Number.isFinite(raw.interactions) ? raw.interactions : 0;
  s.lastStyle = STYLE_NAMES.includes(raw.lastStyle) ? raw.lastStyle : null;
  s.lastSubject = typeof raw.lastSubject === 'string' ? raw.lastSubject : null;
  return s;
}

function overallPosterior(state) {
  const post = {};
  for (const s of STYLE_NAMES) {
    const [a, b] = state.overall[s];
    post[s] = [1 + a + (state.onboarding[s] || 0), 1 + b];
  }
  return post;
}

export function posterior(state, subject) {
  const overall = overallPosterior(state);
  const key = subjectKey(subject);
  if (!key || !state.subjects[key]) return overall;
  const post = {};
  for (const s of STYLE_NAMES) {
    const [oa, ob] = overall[s];
    const mean = oa / (oa + ob);
    const [a, b] = state.subjects[key][s];
    post[s] = [mean * SUBJECT_PRIOR_STRENGTH + a, (1 - mean) * SUBJECT_PRIOR_STRENGTH + b];
  }
  return post;
}

const means = (post) => Object.fromEntries(Object.entries(post).map(([s, [a, b]]) => [s, a / (a + b)]));
const argmax = (obj) => Object.entries(obj).reduce((best, cur) => (cur[1] > best[1] ? cur : best))[0];
const round4 = (x) => Math.round(x * 1e4) / 1e4;

function evidence(state) {
  return Object.values(state.overall).reduce((sum, [a, b]) => sum + a + b, 0) +
    Object.values(state.onboarding).reduce((sum, v) => sum + v, 0);
}

/** Records a reward in [0,1] for a style. Mutates and returns state. */
export function applySignal(state, { style, reward, signal = 'thumbs', subject = null }) {
  if (!STYLE_NAMES.includes(style)) throw new Error(`Unknown style: ${style}`);
  const r = Math.min(1, Math.max(0, Number(reward) || 0));
  const w = SIGNAL_WEIGHTS[signal] ?? 1;
  const update = (counts) => {
    for (const s of STYLE_NAMES) { counts[s][0] *= DECAY; counts[s][1] *= DECAY; }
    counts[style][0] += r * w;
    counts[style][1] += (1 - r) * w;
  };
  update(state.overall);
  const key = subjectKey(subject);
  if (key) update((state.subjects[key] ||= freshCounts()));
  return state;
}

// Beta sample via two Gamma samples (Marsaglia–Tsang), with an injectable RNG for tests.
function gamma(shape, rand) {
  if (shape < 1) return gamma(shape + 1, rand) * Math.pow(rand(), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x;
    let v;
    do {
      const u1 = rand() || 1e-12;
      const u2 = rand();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rand();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
export function sampleBeta(a, b, rand = Math.random) {
  const x = gamma(a, rand);
  const y = gamma(b, rand);
  return x / (x + y);
}

/**
 * Picks the style for the next answer. Mutates state (interaction count,
 * confusion/explicit-request learning) and returns the decision.
 */
export function recommend(state, { subject = null, message = null, rand = Math.random } = {}) {
  const requested = detectStyleRequest(message);
  const confused = detectConfusion(message);

  if (confused && state.lastStyle) {
    // The last explanation did not land: learn from it, then switch style.
    applySignal(state, { style: state.lastStyle, reward: 0.15, signal: 'confusion', subject: state.lastSubject });
  }
  let post = posterior(state, subject);
  const best = argmax(means(post));

  let style;
  let reason;
  if (requested) {
    applySignal(state, { style: requested, reward: 1, signal: 'explicit', subject });
    post = posterior(state, subject);
    style = requested;
    reason = 'explicit_request';
  } else {
    const samples = Object.fromEntries(Object.entries(post).map(([s, [a, b]]) => [s, sampleBeta(a, b, rand)]));
    if (confused && state.lastStyle) delete samples[state.lastStyle];
    style = argmax(samples);
    reason = confused ? 'switch_after_confusion' : style === best ? 'best_match' : 'exploring';
  }

  state.interactions += 1;
  state.lastStyle = style;
  state.lastSubject = subjectKey(subject);
  return { style, reason, confused, bestStyle: best, instructions: STYLES[style].instructions };
}

/** Sets the cold-start prior from onboarding answers (each answer names a style). */
export function applyOnboarding(state, answers) {
  state.onboarding = {};
  for (const style of answers || []) {
    if (STYLE_NAMES.includes(style)) {
      state.onboarding[style] = (state.onboarding[style] || 0) + SIGNAL_WEIGHTS.onboarding;
    }
  }
  return state;
}

/** Read-only summary for the UI. */
export function learnerProfile(state) {
  const overall = means(posterior(state));
  const ranking = [...STYLE_NAMES].sort((a, b) => overall[b] - overall[a]);
  const subjects = {};
  for (const key of Object.keys(state.subjects)) {
    const m = means(posterior(state, key));
    subjects[key] = { best: argmax(m), scores: Object.fromEntries(Object.entries(m).map(([s, v]) => [s, round4(v)])) };
  }
  const ev = evidence(state);
  return {
    primaryStyle: ranking[0],
    ranking,
    scores: Object.fromEntries(Object.entries(overall).map(([s, v]) => [s, round4(v)])),
    subjects,
    interactions: state.interactions,
    confidence: Math.round(Math.min(1, ev / CONFIDENCE_EVIDENCE) * 1000) / 1000,
    lastStyle: state.lastStyle,
  };
}
