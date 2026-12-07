/**
 * On-demand graphs. The model writes a small chart spec (JSON); the app
 * validates it and computes the points itself (functions are sampled with the
 * safe parser in mathExpr.js), so a graph never shows made-up maths.
 */
import { sampleFunction, compileExpression } from './mathExpr.js';

export const GRAPH_KINDS = ['function', 'line', 'bar', 'scatter', 'pie', 'none'];

export const GRAPH_SCHEMA = {
  type: 'object',
  required: ['kind', 'title'],
  properties: {
    kind: { type: 'string', enum: GRAPH_KINDS },
    title: { type: 'string', minLength: 1, maxLength: 120 },
    xLabel: { type: 'string', maxLength: 60 },
    yLabel: { type: 'string', maxLength: 60 },
    xMin: { type: 'number' },
    xMax: { type: 'number' },
    functions: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        required: ['label', 'expression'],
        properties: { label: { type: 'string', maxLength: 60 }, expression: { type: 'string', minLength: 1, maxLength: 200 } },
      },
    },
    series: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        required: ['label', 'points'],
        properties: {
          label: { type: 'string', maxLength: 60 },
          points: {
            type: 'array',
            minItems: 1,
            maxItems: 60,
            items: {
              type: 'object',
              required: ['y'],
              properties: { x: { type: 'number' }, name: { type: 'string', maxLength: 40 }, y: { type: 'number' } },
            },
          },
        },
      },
    },
    reason: { type: 'string', maxLength: 200 },
  },
};

export function graphMessages({ question, answer }) {
  return [
    {
      role: 'system',
      content: [
        'You turn a tutor explanation into ONE helpful graph for a student, as JSON.',
        'Choose "kind":',
        '- "function": a mathematical relationship. Give "functions": [{"label","expression"}] using x, numbers, + - * / ^,',
        '  sin cos tan sqrt abs exp ln log, pi, e. Example: {"label":"y = x^2","expression":"x^2"}. Set a sensible xMin/xMax.',
        '- "line" or "scatter": numeric (x, y) data given in the explanation.',
        '- "bar" or "pie": values for named categories given in the explanation ("name" + "y").',
        '- "none": nothing in the explanation can honestly be graphed; give "reason".',
        'Never invent statistics. Only use numbers stated in the explanation or a known formula.',
        'Always give "title", and "xLabel"/"yLabel" with units when relevant. Reply with JSON only.',
      ].join('\n'),
    },
    { role: 'user', content: `Student question: ${question}\n\nExplanation:\n${String(answer).slice(0, 2500)}` },
  ];
}

/**
 * Validates a spec and turns it into rows for the chart.
 * @returns {{kind, title, xLabel, yLabel, keys: Array<{key, label}>, data: object[]}}
 */
export function buildChart(spec) {
  const kind = spec?.kind;
  if (!GRAPH_KINDS.includes(kind)) throw new Error('unknown graph kind');
  if (kind === 'none') throw new Error(spec.reason || 'nothing to graph in this answer');
  const base = { kind, title: spec.title || 'Graph', xLabel: spec.xLabel || '', yLabel: spec.yLabel || '' };

  if (kind === 'function') {
    const fns = (spec.functions || []).filter((f) => f?.expression);
    if (!fns.length) throw new Error('"functions" is empty');
    let xMin = Number.isFinite(spec.xMin) ? spec.xMin : -10;
    let xMax = Number.isFinite(spec.xMax) ? spec.xMax : 10;
    if (!(xMax > xMin)) [xMin, xMax] = [-10, 10];
    const keys = fns.map((f, i) => ({ key: `f${i}`, label: f.label || f.expression }));
    const sampled = fns.map((f) => {
      try {
        return sampleFunction(f.expression, { xMin, xMax, samples: 160 });
      } catch (e) {
        throw new Error(`expression "${f.expression}": ${e.message}`);
      }
    });
    const data = sampled[0].map((p, k) => {
      const row = { x: p.x };
      sampled.forEach((pts, i) => { row[`f${i}`] = pts[k].y; });
      return row;
    });
    return { ...base, kind: 'line', keys, data, smooth: true };
  }

  const series = (spec.series || []).filter((s) => s?.points?.length);
  if (!series.length) throw new Error('"series" is empty');
  for (const s of series) {
    if (s.points.some((p) => !Number.isFinite(p.y))) throw new Error(`series "${s.label}" has a non-number y`);
  }
  const keys = series.map((s, i) => ({ key: `s${i}`, label: s.label || `Series ${i + 1}` }));

  if (kind === 'pie') {
    const pts = series[0].points;
    if (pts.some((p) => p.y < 0)) throw new Error('pie values cannot be negative');
    return { ...base, keys: keys.slice(0, 1), data: pts.map((p, i) => ({ name: p.name || String(p.x ?? i + 1), value: p.y })) };
  }
  if (kind === 'bar') {
    const names = [...new Set(series.flatMap((s) => s.points.map((p, i) => p.name || String(p.x ?? i + 1))))];
    const data = names.map((name) => {
      const row = { name };
      series.forEach((s, i) => {
        const p = s.points.find((q, j) => (q.name || String(q.x ?? j + 1)) === name);
        row[`s${i}`] = p ? p.y : null;
      });
      return row;
    });
    return { ...base, keys, data };
  }
  // line / scatter need numeric x
  for (const s of series) {
    if (s.points.some((p) => !Number.isFinite(p.x))) throw new Error(`series "${s.label}" needs a number x for every point`);
  }
  const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);
  const data = xs.map((x) => {
    const row = { x };
    series.forEach((s, i) => { row[`s${i}`] = s.points.find((p) => p.x === x)?.y ?? null; });
    return row;
  });
  return { ...base, keys, data };
}

export async function generateGraph(llm, input, { attempts = 2, signal } = {}) {
  let messages = graphMessages(input);
  let lastError = '';
  for (let i = 0; i < attempts; i++) {
    const spec = await llm.generateJSON(messages, GRAPH_SCHEMA, { signal, retries: 1, maxTokens: 900, temperature: 0.2 });
    if (spec.kind === 'none') throw new Error(`Nothing to graph here: ${spec.reason || 'this answer has no numbers or formula to plot'}`);
    try {
      buildChart(spec);
      return spec;
    } catch (e) {
      lastError = e.message;
      messages = [
        ...graphMessages(input),
        { role: 'assistant', content: JSON.stringify(spec).slice(0, 1500) },
        { role: 'user', content: `That graph is not usable: ${lastError}. Reply with corrected JSON only.` },
      ];
    }
  }
  throw new Error(`Could not make a valid graph (${lastError})`);
}

export { compileExpression };
