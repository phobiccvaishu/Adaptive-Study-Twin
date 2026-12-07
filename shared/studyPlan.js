/** Daily study plan built on the device from weak topics and recent study. */

export const STUDY_PLAN_SCHEMA = {
  type: 'object',
  required: ['tasks'],
  properties: {
    tasks: {
      type: 'array',
      minItems: 3,
      maxItems: 6,
      items: {
        type: 'object',
        required: ['time', 'subject', 'task', 'reason'],
        properties: {
          time: { type: 'string', minLength: 2 },
          subject: { type: 'string', minLength: 1 },
          task: { type: 'string', minLength: 5 },
          reason: { type: 'string', minLength: 5 },
        },
      },
    },
  },
};

export function studyPlanMessages({ weakTopics = [], recentTopics = [], hoursPerDay = 2, styleLabel = null, course = '' }) {
  const lines = [
    `Make today's study plan for a student who studies about ${hoursPerDay} hour(s) per day.`,
    'Give 3 to 6 tasks. "time" is a duration such as "25 min". The durations should add up to roughly the daily hours.',
    'Each task is one concrete action (review, practice questions, explain aloud, quiz). "reason" is one short sentence.',
  ];
  if (course) lines.push(`Course: ${course}.`);
  if (weakTopics.length) {
    lines.push(`Weak topics (put these first, lowest score first): ${weakTopics.map((t) => `${t.topic} (${t.lastPercent}%)`).join(', ')}.`);
  }
  if (recentTopics.length) lines.push(`Recently studied: ${recentTopics.slice(0, 6).join(', ')}.`);
  if (!weakTopics.length && !recentTopics.length) lines.push('No study history yet: plan a gentle start with general revision habits.');
  if (styleLabel) lines.push(`This student learns best with: ${styleLabel}. Shape the tasks to suit that.`);
  lines.push('Reply with JSON only: {"tasks":[{"time":"25 min","subject":"...","task":"...","reason":"..."}]}');
  return [
    { role: 'system', content: 'You are a study coach. You reply with valid JSON only.' },
    { role: 'user', content: lines.join('\n') },
  ];
}

export function generateStudyPlan(llm, input, { signal } = {}) {
  return llm
    .generateJSON(studyPlanMessages(input), STUDY_PLAN_SCHEMA, { signal, maxTokens: 900, temperature: 0.5 })
    .then((v) => v.tasks);
}
