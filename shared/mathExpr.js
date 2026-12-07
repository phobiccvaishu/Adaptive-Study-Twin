/**
 * Safe maths expressions for graphs, e.g. "sin(x) * x^2 + 3".
 * A small recursive-descent parser: no eval/Function, so it is safe with
 * model-written input and allowed by the app's strict Content Security Policy.
 */

const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp,
  ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, floor: Math.floor, ceil: Math.ceil,
  round: Math.round, sign: Math.sign,
};
const CONSTS = { pi: Math.PI, e: Math.E };
const MAX_LEN = 200;

function tokenize(src) {
  const tokens = [];
  const re = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-z_][a-z0-9_]*)|(\*\*|[-+*/^(),]))/giy;
  let m;
  let pos = 0;
  while (pos < src.length) {
    re.lastIndex = pos;
    m = re.exec(src);
    if (!m) {
      if (/^\s+$/.test(src.slice(pos))) break;
      throw new Error(`Unexpected "${src[pos]}" in expression`);
    }
    pos = re.lastIndex;
    if (m[1] !== undefined) tokens.push({ t: 'num', v: Number(m[1]) });
    else if (m[2] !== undefined) tokens.push({ t: 'id', v: m[2].toLowerCase() });
    else tokens.push({ t: 'op', v: m[3] === '**' ? '^' : m[3] });
  }
  return tokens;
}

/**
 * Parses an expression in one variable (default "x") into a function.
 * Supports + - * / ^, unary minus, implicit multiplication (2x, 3sin(x)), functions and pi/e.
 */
export function compileExpression(source, variable = 'x') {
  const src = String(source || '').trim().replace(/^y\s*=\s*/i, '').replace(/^f\(x\)\s*=\s*/i, '');
  if (!src) throw new Error('Empty expression');
  if (src.length > MAX_LEN) throw new Error('Expression too long');
  const tokens = tokenize(src);
  let i = 0;
  const peek = () => tokens[i];
  const eat = (v) => {
    const tok = tokens[i];
    if (!tok || tok.v !== v) throw new Error(`Expected "${v}"`);
    i++;
  };
  const startsPrimary = (tok) => tok && (tok.t === 'num' || tok.t === 'id' || tok.v === '(');

  // expr := term (('+'|'-') term)*
  function expr() {
    let node = term();
    while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = tokens[i++].v;
      const a = node; const b = term();
      node = op === '+' ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    return node;
  }
  // term := unary (('*'|'/') unary | implicit-multiplication)*
  function term() {
    let node = unary();
    for (;;) {
      const tok = peek();
      if (tok?.t === 'op' && (tok.v === '*' || tok.v === '/')) {
        i++;
        const a = node; const b = unary();
        node = tok.v === '*' ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
      } else if (startsPrimary(tok)) {
        const a = node; const b = power();
        node = (x) => a(x) * b(x);
      } else return node;
    }
  }
  function unary() {
    if (peek()?.v === '-') { i++; const a = unary(); return (x) => -a(x); }
    if (peek()?.v === '+') { i++; return unary(); }
    return power();
  }
  // power := primary ('^' unary)?   (right-associative)
  function power() {
    const base = primary();
    if (peek()?.v === '^') {
      i++;
      const exp = unary();
      return (x) => Math.pow(base(x), exp(x));
    }
    return base;
  }
  function primary() {
    const tok = tokens[i++];
    if (!tok) throw new Error('Expression ends too early');
    if (tok.t === 'num') return () => tok.v;
    if (tok.v === '(') { const e = expr(); eat(')'); return e; }
    if (tok.t === 'id') {
      if (tok.v === variable) return (x) => x;
      if (Object.hasOwn(CONSTS, tok.v)) return () => CONSTS[tok.v];
      if (Object.hasOwn(FUNCS, tok.v)) {
        const f = FUNCS[tok.v];
        eat('(');
        const arg = expr();
        eat(')');
        return (x) => f(arg(x));
      }
      throw new Error(`Unknown name "${tok.v}"`);
    }
    throw new Error(`Unexpected "${tok.v}"`);
  }

  const fn = expr();
  if (i < tokens.length) throw new Error(`Unexpected "${tokens[i].v}"`);
  return fn;
}

/** Samples y = f(x); points outside a sane range become gaps (null). */
export function sampleFunction(source, { xMin = -10, xMax = 10, samples = 200 } = {}) {
  const f = compileExpression(source);
  if (!(xMax > xMin)) throw new Error('xMax must be greater than xMin');
  const n = Math.min(Math.max(samples, 10), 1000);
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const x = xMin + ((xMax - xMin) * k) / n;
    const y = f(x);
    pts.push({ x: Math.round(x * 1e6) / 1e6, y: Number.isFinite(y) && Math.abs(y) < 1e9 ? y : null });
  }
  if (!pts.some((p) => p.y !== null)) throw new Error('The function has no values in this range');
  return pts;
}
