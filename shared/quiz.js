/**
 * Quiz generation and scoring, shared by both apps.
 *
 * One representation everywhere: each question has `options` (4 strings) and
 * `correctAnswerIndex` (0-3); the student's answers are option INDICES. There
 * is no `correctAnswer` text field to drift out of sync.
 */
import { LLMError } from './llm.js';

export const QUIZ_LENGTH = 5;

export const QUIZ_SCHEMA = {
  type: 'object',
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      minItems: QUIZ_LENGTH,
      maxItems: QUIZ_LENGTH,
      items: {
        type: 'object',
        required: ['question', 'options', 'correctAnswerIndex', 'explanation'],
        properties: {
          question: { type: 'string', minLength: 8 },
          options: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'string', minLength: 1 } },
          correctAnswerIndex: { type: 'integer', minimum: 0, maximum: 3 },
          explanation: { type: 'string', minLength: 8 },
        },
      },
    },
  },
};

const DIFFICULTY_HINT = {
  easy: 'Easy: test definitions and basic recall.',
  medium: 'Medium: test understanding and simple application.',
  hard: 'Hard: test application, comparison and multi-step reasoning.',
};

export function quizMessages({ subject, topic, difficulty = 'medium', notes = '', weakTopics = [] }) {
  const lines = [
    `Write a ${QUIZ_LENGTH}-question multiple-choice quiz for a student.`,
    `Subject: ${subject || 'General'}. Topic: ${topic}.`,
    DIFFICULTY_HINT[difficulty] || DIFFICULTY_HINT.medium,
    'Each question has exactly 4 different options and exactly one correct option.',
    'correctAnswerIndex is the 0-based position of the correct option in "options".',
    'The explanation says briefly why the correct option is right.',
    'Do not write "All of the above" or "None of the above".',
  ];
  if (weakTopics.length) lines.push(`The student has struggled with: ${weakTopics.slice(0, 3).join(', ')}. Include basics where relevant.`);
  if (notes) {
    lines.push('Base every question ONLY on these excerpts from the student\'s own notes:', notes);
  }
  lines.push('Reply with JSON only: {"questions":[{"question":"...","options":["...","...","...","..."],"correctAnswerIndex":0,"explanation":"..."}]}');
  return [
    { role: 'system', content: 'You are an exam question writer. You reply with valid JSON only.' },
    { role: 'user', content: lines.join('\n') },
  ];
}

/** Checks things a JSON schema can't express. Returns a list of problems. */
export function checkQuestions(questions) {
  const problems = [];
  if (!Array.isArray(questions) || questions.length !== QUIZ_LENGTH) {
    return [`expected exactly ${QUIZ_LENGTH} questions`];
  }
  const seen = new Set();
  questions.forEach((q, i) => {
    const opts = (q.options || []).map((o) => String(o).trim().toLowerCase());
    if (new Set(opts).size !== opts.length) problems.push(`question ${i + 1} has duplicate options`);
    if (opts.some((o) => /^(all|none) of the above$/.test(o))) problems.push(`question ${i + 1} uses "all/none of the above"`);
    const key = String(q.question).trim().toLowerCase();
    if (seen.has(key)) problems.push(`question ${i + 1} is a repeat`);
    seen.add(key);
  });
  return problems;
}

/** Shuffles options (small models like to put the answer first) and keeps the index right. */
export function shuffleOptions(q, rand = Math.random) {
  const order = q.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { ...q, options: order.map((i) => q.options[i]), correctAnswerIndex: order.indexOf(q.correctAnswerIndex) };
}

function clean(q) {
  return {
    question: String(q.question).trim(),
    options: q.options.map((o) => String(o).trim()),
    correctAnswerIndex: q.correctAnswerIndex,
    explanation: String(q.explanation).trim(),
  };
}

/**
 * Generates a validated 5-question quiz with the shared LLM interface.
 * Retries (with the problems spelled out) when the model's output is unusable.
 */
export async function generateQuiz(llm, opts, { attempts = 3, signal, rand = Math.random } = {}) {
  let messages = quizMessages(opts);
  let lastProblems = [];
  for (let attempt = 0; attempt < attempts; attempt++) {
    let value;
    try {
      value = await llm.generateJSON(messages, QUIZ_SCHEMA, { retries: 1, signal, maxTokens: 1800, temperature: 0.5 });
    } catch (e) {
      if (e.code === 'aborted' || signal?.aborted) throw e;
      lastProblems = [e.message];
      continue;
    }
    const questions = value.questions.map(clean);
    lastProblems = checkQuestions(questions);
    if (!lastProblems.length) return questions.map((q) => shuffleOptions(q, rand));
    messages = [
      ...quizMessages(opts),
      { role: 'assistant', content: JSON.stringify(value).slice(0, 2000) },
      { role: 'user', content: `Fix these problems and reply with the full corrected JSON only: ${lastProblems.join('; ')}` },
    ];
  }
  throw new LLMError(`Could not create a valid quiz: ${lastProblems.slice(0, 2).join('; ')}`, 'invalid_quiz');
}

/**
 * @param {Array<{correctAnswerIndex: number}>} questions
 * @param {Array<number|null|undefined>} answers selected option index per question
 */
export function scoreQuiz(questions, answers) {
  const total = questions.length;
  let correct = 0;
  const results = questions.map((q, i) => {
    const selected = Number.isInteger(answers[i]) ? answers[i] : null;
    const isCorrect = selected !== null && selected === q.correctAnswerIndex;
    if (isCorrect) correct++;
    return { selectedIndex: selected, isCorrect };
  });
  const percent = total ? Math.round((correct / total) * 100) : 0;
  return { correct, total, percent, results };
}
