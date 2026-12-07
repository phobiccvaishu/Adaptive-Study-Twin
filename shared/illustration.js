/**
 * Drawn illustrations: the tutor model writes a labelled SVG picture
 * (a cell, a circuit, lab apparatus). It works offline on every device and
 * labels stay readable. The SVG is cleaned with a strict allowlist and shown
 * as an <img>, where browsers never run scripts.
 */

const ALLOWED_ELEMENTS = new Set([
  'svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan',
  'title', 'desc', 'defs', 'marker', 'lineargradient', 'radialgradient', 'stop',
]);
const ALLOWED_ATTRS = new Set([
  'viewbox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points',
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity',
  'fill-opacity', 'stroke-opacity', 'transform', 'font-size', 'font-family', 'font-weight', 'font-style',
  'text-anchor', 'dominant-baseline', 'id', 'offset', 'stop-color', 'stop-opacity', 'markerwidth',
  'markerheight', 'refx', 'refy', 'orient', 'marker-end', 'marker-start', 'marker-mid', 'gradientunits',
  'fx', 'fy', 'dx', 'dy', 'xmlns', 'preserveaspectratio', 'fill-rule', 'clip-rule',
]);
const MAX_SVG_CHARS = 60_000;
const MAX_ELEMENTS = 600;

export function illustrationMessages({ question, answer, subject }) {
  return [
    {
      role: 'system',
      content: [
        'You draw simple, accurate, labelled textbook illustrations as SVG code for students.',
        'Rules:',
        '- Start with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420"> and end with </svg>.',
        '- First draw a light background: <rect width="640" height="420" fill="#f8fafc"/>.',
        '- Use only rect, circle, ellipse, line, polyline, polygon, path, text, g, defs, marker.',
        '- Label every important part with <text> (font-size 14 to 18, fill "#0f172a"), with a line pointing to the part.',
        '- Use soft colours. Keep it simple: 10 to 40 shapes.',
        '- No <style>, no CSS, no <image>, no <script>, no links, no explanation text outside the SVG.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `Draw an illustration that helps a student understand this.${subject ? ` Subject: ${subject}.` : ''}\nQuestion: ${question}\n\nExplanation:\n${String(answer).slice(0, 2000)}`,
    },
  ];
}

export function extractSvg(text) {
  const raw = String(text || '');
  const start = raw.search(/<svg[\s>]/i);
  const end = raw.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new Error('no <svg>…</svg> found');
  return raw.slice(start, end + 6);
}

function safeValue(value) {
  const v = String(value).trim().toLowerCase();
  if (/javascript:|data:|expression\(|@import|<|>/.test(v)) return false;
  // url(...) is only allowed for in-document references like url(#arrow)
  const urls = v.match(/url\(([^)]*)\)/g) || [];
  return urls.every((u) => /^url\(\s*['"]?#[\w-]+['"]?\s*\)$/.test(u));
}

/**
 * Cleans an SVG string with an allowlist. Needs a DOMParser/XMLSerializer
 * (the browser's, or jsdom's in tests).
 * @returns {{svg: string, shapes: number, labels: number}}
 */
export function sanitizeSvg(source, { DOMParser, XMLSerializer }) {
  const text = String(source || '');
  if (text.length > MAX_SVG_CHARS) throw new Error('drawing is too large');
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) {
    const err = doc.getElementsByTagName('parsererror')[0]?.textContent?.split('\n')[0];
    throw new Error(`the SVG is not valid XML${err ? ` (${err.slice(0, 120)})` : ''}`);
  }
  let count = 0;
  let shapes = 0;
  let labels = 0;
  const walk = (el) => {
    for (const child of [...el.childNodes]) {
      if (child.nodeType === 8 || child.nodeType === 7) { child.remove(); continue; } // comments, processing instructions
      if (child.nodeType !== 1) continue;
      const name = child.nodeName.toLowerCase().replace(/^svg:/, '');
      if (!ALLOWED_ELEMENTS.has(name)) { child.remove(); continue; }
      if (++count > MAX_ELEMENTS) throw new Error('drawing has too many parts');
      if (['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path'].includes(name)) shapes++;
      if (name === 'text' && child.textContent.trim()) labels++;
      for (const attr of [...child.attributes]) {
        const an = attr.name.toLowerCase();
        if (!ALLOWED_ATTRS.has(an) || an.startsWith('on') || !safeValue(attr.value)) child.removeAttribute(attr.name);
      }
      walk(child);
    }
  };
  for (const attr of [...root.attributes]) {
    const an = attr.name.toLowerCase();
    if (!ALLOWED_ATTRS.has(an) || !safeValue(attr.value)) root.removeAttribute(attr.name);
  }
  walk(root);
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  if (!root.getAttribute('viewBox') && !root.getAttribute('viewbox')) root.setAttribute('viewBox', '0 0 640 420');
  if (shapes < 3) throw new Error('the drawing needs more shapes (at least 3)');
  if (labels < 1) throw new Error('the drawing needs <text> labels');
  return { svg: new XMLSerializer().serializeToString(root), shapes, labels };
}

export async function generateIllustration(llm, input, dom, { attempts = 3, signal } = {}) {
  const base = illustrationMessages(input);
  let messages = base;
  let lastError = '';
  for (let i = 0; i < attempts; i++) {
    const reply = await llm.chat(messages, { signal, maxTokens: 2200, temperature: 0.4 });
    if (signal?.aborted) throw new Error('Cancelled');
    try {
      const { svg } = sanitizeSvg(extractSvg(reply), dom);
      return { svg };
    } catch (e) {
      lastError = e.message;
      messages = [
        ...base,
        { role: 'assistant', content: reply.slice(0, 2500) },
        { role: 'user', content: `That drawing is not usable: ${lastError}. Reply with the complete corrected SVG only.` },
      ];
    }
  }
  throw new Error(`Could not draw a picture (${lastError})`);
}

/** data: URL for showing a cleaned SVG in an <img>. */
export function svgDataUrl(svg) {
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:image/svg+xml;base64,${btoa(bin)}`;
}
