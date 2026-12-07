/**
 * Parsing for the small Markdown used in tutor answers (see components/Markdown.jsx).
 * Pure functions only: nothing here builds HTML.
 */

// Inline marks: $$maths$$, $maths$, **bold**, __bold__, `code`, *italic*, _italic_, [n] citations.
// A "$" followed by a number and a space ("$5 and $10") is money, not maths.
export const INLINE = /(\$\$[^$\n]+?\$\$|\$(?![\s\d.,]*\s)(?!\s)[^$\n]+?(?<!\s)\$|\*\*[^*\n]+?\*\*|__[^_\n]+?__|`[^`\n]+`|\*(?!\s)[^*\n]+?\*|(?<![\w])_(?!\s)[^_\n]+?_(?![\w])|\[\d{1,2}\])/g;

const HR = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const LIST = /^(\s*)([-*•]|\d{1,3}[.)])\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEP = /^\s*\|(\s*:?-{2,}:?\s*\|)+\s*$/;
const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

// Enough LaTeX for school maths, shown as plain text: x^2, x^{n+1}, a_1, \times, \frac{a}{b} ...
const SYMBOLS = {
  times: '×', cdot: '·', div: '÷', pm: '±', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', pi: 'π', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', Delta: 'Δ', delta: 'δ',
  lambda: 'λ', mu: 'μ', sigma: 'σ', omega: 'ω', infty: '∞', to: '→', rightarrow: '→', sqrt: '√',
  circ: '°', degree: '°', left: '', right: '',
};

/** Splits maths into text, superscript and subscript parts. */
export function mathParts(src) {
  const text = String(src)
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}/g, '$1')
    .replace(/\\([A-Za-z]+)/g, (m, name) => SYMBOLS[name] ?? m)
    .replace(/\\[,;! ]/g, ' ');
  const parts = [];
  const re = /([\^_])(?:\{([^{}]*)\}|([A-Za-z0-9+\-−]))/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) parts.push({ t: text.slice(last, m.index) });
    parts.push({ [m[1] === '^' ? 'sup' : 'sub']: m[2] ?? m[3] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ t: text.slice(last) });
  return parts;
}

/** Splits answer text into blocks: headings, paragraphs, lists, quotes, code, dividers. */
export function parseBlocks(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^\s*```/.test(line)) {
      const body = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push({ type: 'code', text: body.join('\n') });
      continue;
    }
    if (HR.test(line)) { blocks.push({ type: 'hr' }); i++; continue; }
    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && TABLE_ROW.test(lines[i])) rows.push(cells(lines[i++]));
      blocks.push({ type: 'table', head, rows: rows.map((r) => head.map((_, c) => r[c] ?? '')) });
      continue;
    }
    const h = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    if (h) { blocks.push({ type: h[1].length <= 2 ? 'h3' : 'h4', text: h[2].replace(/\s*#+\s*$/, '') }); i++; continue; }
    if (LIST.test(line)) {
      const ordered = /\d/.test(LIST.exec(line)[2]);
      const items = [];
      while (i < lines.length && LIST.test(lines[i]) && !HR.test(lines[i]) && /\d/.test(LIST.exec(lines[i])[2]) === ordered) {
        const parts = [LIST.exec(lines[i])[3]];
        i++;
        // continuation lines indented under the item
        while (i < lines.length && lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && !LIST.test(lines[i])) parts.push(lines[i++].trim());
        items.push(parts);
      }
      blocks.push({ type: ordered ? 'ol' : 'ul', items });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
      blocks.push({ type: 'quote', lines: body });
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,6}\s|>)/.test(lines[i]) && !HR.test(lines[i]) && !LIST.test(lines[i])
      && !(TABLE_ROW.test(lines[i]) && TABLE_SEP.test(lines[i + 1] || ''))) {
      para.push(lines[i++].trim());
    }
    blocks.push({ type: 'p', lines: para });
  }
  return blocks;
}
