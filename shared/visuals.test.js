// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { JSDOM } from 'jsdom';
import { openSqlite } from '../desktop/src/sqliteAdapter.js';
import { createStore, STORE_METHODS, MIGRATIONS } from './store.js';
import { compileExpression, sampleFunction } from './mathExpr.js';
import { buildChart, generateGraph } from './graph.js';
import { sanitizeSvg, extractSvg, generateIllustration, svgDataUrl } from './illustration.js';
import { searchUrl, parseCommonsResponse, stripHtml, isAllowedUrl, attributionText } from './webImages.js';
import { searchImages } from '../desktop/src/webImages.js';

const { window } = new JSDOM('');
const dom = { DOMParser: window.DOMParser, XMLSerializer: window.XMLSerializer };

describe('safe maths expressions', () => {
  it('evaluates with precedence, powers, implicit multiplication and functions', () => {
    expect(compileExpression('2 + 3 * x')(4)).toBe(14);
    expect(compileExpression('2^3^2')(0)).toBe(512); // right-associative
    expect(compileExpression('-x^2')(3)).toBe(-9);
    expect(compileExpression('2x')(5)).toBe(10);
    expect(compileExpression('3sin(x)')(Math.PI / 2)).toBeCloseTo(3);
    expect(compileExpression('y = x**2 + 1')(2)).toBe(5);
    expect(compileExpression('sqrt(abs(x)) + ln(e) + log(100) + pi')(4)).toBeCloseTo(2 + 1 + 2 + Math.PI);
    expect(compileExpression('(x+1)(x-1)')(3)).toBe(8);
  });

  it('rejects anything that is not maths (no code execution)', () => {
    for (const bad of ['alert(1)', 'constructor', 'x; process.exit()', 'window.x', '`x`', 'x[0]', 'sin x)', '', 'a'.repeat(300)]) {
      expect(() => compileExpression(bad), bad).toThrow();
    }
  });

  it('samples a function and leaves gaps where it is undefined', () => {
    const pts = sampleFunction('1/x', { xMin: -1, xMax: 1, samples: 10 });
    expect(pts).toHaveLength(11);
    expect(pts[5]).toEqual({ x: 0, y: null });
    expect(pts[0].y).toBe(-1);
    expect(() => sampleFunction('sqrt(x)', { xMin: -5, xMax: -1 })).toThrow(/no values/);
  });
});

describe('graphs', () => {
  it('turns a function spec into plotted rows computed on the device', () => {
    const chart = buildChart({ kind: 'function', title: 'Parabola', functions: [{ label: 'y = x^2', expression: 'x^2' }, { label: 'y = 2x', expression: '2x' }], xMin: -2, xMax: 2 });
    expect(chart.kind).toBe('line');
    expect(chart.keys.map((k) => k.label)).toEqual(['y = x^2', 'y = 2x']);
    expect(chart.data[0]).toEqual({ x: -2, f0: 4, f1: -4 });
    expect(chart.data.at(-1)).toEqual({ x: 2, f0: 4, f1: 4 });
  });

  it('builds bar, pie and line charts from stated data and rejects bad specs', () => {
    const bar = buildChart({ kind: 'bar', title: 'Planets', series: [{ label: 'Moons', points: [{ name: 'Earth', y: 1 }, { name: 'Mars', y: 2 }] }] });
    expect(bar.data).toEqual([{ name: 'Earth', s0: 1 }, { name: 'Mars', s0: 2 }]);
    const pie = buildChart({ kind: 'pie', title: 'Air', series: [{ label: 'Air', points: [{ name: 'N2', y: 78 }, { name: 'O2', y: 21 }] }] });
    expect(pie.data).toEqual([{ name: 'N2', value: 78 }, { name: 'O2', value: 21 }]);
    const line = buildChart({ kind: 'line', title: 'Speed', series: [{ label: 'v', points: [{ x: 2, y: 4 }, { x: 0, y: 0 }] }] });
    expect(line.data.map((r) => r.x)).toEqual([0, 2]);
    expect(() => buildChart({ kind: 'line', title: 'x', series: [{ label: 'v', points: [{ y: 1 }] }] })).toThrow(/number x/);
    expect(() => buildChart({ kind: 'pie', title: 'x', series: [{ label: 'v', points: [{ name: 'a', y: -1 }] }] })).toThrow(/negative/);
    expect(() => buildChart({ kind: 'function', title: 'x', functions: [{ label: 'bad', expression: 'eval(1)' }] })).toThrow(/eval/);
    expect(() => buildChart({ kind: 'none', title: 'x', reason: 'no numbers' })).toThrow(/no numbers/);
  });

  it('asks the model again when its first graph is unusable', async () => {
    const replies = [
      { kind: 'function', title: 'Bad', functions: [{ label: 'f', expression: 'hello(x)' }] },
      { kind: 'function', title: 'Good', functions: [{ label: 'f', expression: 'x^2' }] },
    ];
    const seen = [];
    const llm = { generateJSON: async (messages) => { seen.push(messages); return replies.shift(); } };
    const spec = await generateGraph(llm, { question: 'q', answer: 'y = x squared' });
    expect(spec.title).toBe('Good');
    expect(seen[1].at(-1).content).toMatch(/Unknown name "hello"/);
    await expect(generateGraph({ generateJSON: async () => ({ kind: 'none', title: 'n', reason: 'only words' }) }, { question: 'q', answer: 'a' }))
      .rejects.toThrow(/Nothing to graph here: only words/);
  });
});

const GOOD_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420">
  <rect width="640" height="420" fill="#f8fafc"/>
  <ellipse cx="320" cy="210" rx="200" ry="120" fill="#bbf7d0" stroke="#166534"/>
  <circle cx="320" cy="210" r="40" fill="#c4b5fd"/>
  <text x="380" y="120" font-size="16" fill="#0f172a">Nucleus</text>
</svg>`;

describe('drawn illustrations (SVG sanitiser)', () => {
  it('keeps a clean labelled drawing', () => {
    const out = sanitizeSvg(extractSvg(`Here you go:\n${GOOD_SVG}\nDone.`), dom);
    expect(out.shapes).toBe(3);
    expect(out.labels).toBe(1);
    expect(out.svg).toContain('Nucleus');
    expect(svgDataUrl(out.svg)).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it('removes scripts, event handlers, external links, styles and foreign content', () => {
    const evil = GOOD_SVG.replace('</svg>', `
      <script>alert(1)</script>
      <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject>
      <image href="https://evil.example/x.png"/>
      <a href="javascript:alert(1)"><text>click</text></a>
      <style>* { background: url(https://evil.example) }</style>
      <rect onload="alert(1)" onclick="x()" fill="url(https://evil.example/p)" style="fill:red" width="5" height="5"/>
      <circle r="5" fill="url(#ok)" xlink:href="javascript:alert(1)" xmlns:xlink="http://www.w3.org/1999/xlink"/>
      <use href="#x"/>
    </svg>`);
    const { svg } = sanitizeSvg(evil, dom);
    for (const bad of ['<script', 'alert', 'foreignObject', '<image', 'evil.example', '<style', 'onload', 'onclick', 'style=', '<a ', '<use', 'xlink:href', 'javascript']) {
      expect(svg, bad).not.toContain(bad);
    }
    expect(svg).toContain('url(#ok)');
  });

  it('rejects invalid, empty or oversized drawings', () => {
    expect(() => sanitizeSvg('<svg><rect></svg', dom)).toThrow(/not valid XML/);
    expect(() => sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><rect/><text>a</text></svg>', dom)).toThrow(/more shapes/);
    expect(() => sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><rect/><rect/><rect/></svg>', dom)).toThrow(/labels/);
    expect(() => sanitizeSvg(`<svg>${'<rect/>'.repeat(20000)}</svg>`, dom)).toThrow(/too large/);
    expect(() => extractSvg('no drawing here')).toThrow();
  });

  it('retries with the error, then returns a clean drawing', async () => {
    const replies = ['<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>', GOOD_SVG];
    const seen = [];
    const llm = { chat: async (messages) => { seen.push(messages); return replies.shift(); } };
    const { svg } = await generateIllustration(llm, { question: 'What is a cell?', answer: 'A cell has a nucleus.' }, dom);
    expect(svg).toContain('Nucleus');
    expect(seen[1].at(-1).content).toMatch(/more shapes/);
  });
});

// A trimmed real-shape Commons API reply (formatversion=2).
const COMMONS_REPLY = {
  query: {
    pages: [
      {
        index: 2, title: 'File:No licence.jpg',
        imageinfo: [{ thumburl: 'https://upload.wikimedia.org/a.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:No_licence.jpg', mime: 'image/jpeg', extmetadata: {} }],
      },
      {
        index: 1, title: 'File:Plant cell structure.png',
        imageinfo: [{
          thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/x/xy/Plant_cell.png/800px-Plant_cell.png',
          thumbwidth: 800, thumbheight: 600, mime: 'image/png',
          descriptionurl: 'https://commons.wikimedia.org/wiki/File:Plant_cell_structure.png',
          extmetadata: {
            ObjectName: { value: 'Plant cell structure' },
            Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Example">Mariana Ruiz</a> &amp; team' },
            LicenseShortName: { value: 'Public domain' },
            AttributionRequired: { value: 'false' },
          },
        }],
      },
      {
        index: 3, title: 'File:Elodea cells.jpg',
        imageinfo: [{
          thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/el/Elodea.jpg/800px-Elodea.jpg', mime: 'image/jpeg',
          descriptionurl: 'https://commons.wikimedia.org/wiki/File:Elodea_cells.jpg',
          extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, LicenseUrl: { value: 'http://creativecommons.org/licenses/by-sa/4.0' } },
        }],
      },
      {
        index: 4, title: 'File:Elsewhere.jpg',
        imageinfo: [{ thumburl: 'https://evil.example/x.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Elsewhere.jpg', extmetadata: { LicenseShortName: { value: 'CC0' } } }],
      },
    ],
  },
};

describe('real images from Wikimedia Commons', () => {
  it('builds a search request that only names the search words', () => {
    const url = new URL(searchUrl('  plant   cell '));
    expect(url.origin).toBe('https://commons.wikimedia.org');
    expect(url.searchParams.get('gsrsearch')).toBe('plant cell filetype:bitmap');
    expect(url.searchParams.get('gsrnamespace')).toBe('6');
    expect(url.searchParams.get('iiprop')).toContain('extmetadata');
    expect(() => searchUrl('   ')).toThrow();
  });

  it('parses results with full references and skips unlicensed or off-site files', () => {
    const results = parseCommonsResponse(COMMONS_REPLY);
    expect(results.map((r) => r.title)).toEqual(['Plant cell structure', 'Elodea cells']);
    const [cell, elodea] = results;
    expect(cell).toMatchObject({
      author: 'Mariana Ruiz & team', license: 'Public domain', licenseUrl: null, attributionRequired: false,
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Plant_cell_structure.png', width: 800, provider: 'Wikimedia Commons',
    });
    expect(elodea).toMatchObject({ author: null, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', attributionRequired: true });
    expect(attributionText(cell)).toBe('"Plant cell structure" by Mariana Ruiz & team, Public domain, via Wikimedia Commons');
    expect(attributionText(elodea)).toBe('"Elodea cells" (author not stated on the source page), CC BY-SA 4.0, via Wikimedia Commons');
    expect(stripHtml('a<br/>b &lt;c&gt;')).toBe('a b <c>');
    expect(isAllowedUrl('https://upload.wikimedia.org/x')).toBe(true);
    expect(isAllowedUrl('http://upload.wikimedia.org/x')).toBe(false);
    expect(isAllowedUrl('https://upload.wikimedia.org.evil.example/x')).toBe(false);
  });

  it('downloads thumbnails only from Wikimedia, with a generic User-Agent, and checks type and size', async () => {
    const calls = [];
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const fetchImpl = async (url, init) => {
      calls.push({ url, ua: init.headers['User-Agent'] });
      if (url.startsWith('https://commons.wikimedia.org/w/api.php')) return new Response(JSON.stringify(COMMONS_REPLY), { headers: { 'content-type': 'application/json' } });
      if (url.includes('Plant_cell')) return new Response(png, { headers: { 'content-type': 'image/png' } });
      return new Response('<html>', { headers: { 'content-type': 'text/html' } }); // not a picture -> skipped
    };
    const results = await searchImages('plant cell', { limit: 4, fetchImpl });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ title: 'Plant cell structure', mime: 'image/png', data: png.toString('base64') });
    expect(results[0].thumbUrl).toBeUndefined();
    expect(calls.every((c) => isAllowedUrl(c.url))).toBe(true);
    expect(calls.every((c) => c.ua === calls[0].ua && !/@|vaishnavi/i.test(c.ua))).toBe(true);
  });

  it('gives a clear message when offline', async () => {
    const fetchImpl = async () => { throw new TypeError('fetch failed'); };
    await expect(searchImages('cell', { fetchImpl })).rejects.toThrow(/No internet connection/);
  });
});

describe('visuals and saved images in the database', () => {
  let store;
  beforeEach(async () => {
    store = createStore(openSqlite(':memory:'), { now: () => 1_765_000_000_000 });
    await store.init();
  });

  it('keeps several visuals per answer (and reads the old single-visual format)', async () => {
    expect(STORE_METHODS).toEqual(expect.arrayContaining(['addMessageVisual', 'saveImages', 'getImages']));
    const s = await store.createSession('Cells');
    const [, a] = await store.appendMessages(s._id, [{ role: 'user', content: 'What is a cell?' }, { role: 'assistant', content: 'A cell…' }]);
    expect(a.visuals).toEqual([]);
    await store.setMessageVisual(a.id, { type: 'flowchart', data: { code: 'graph TD; A-->B' } }); // old format
    let visuals = await store.addMessageVisual(a.id, { type: 'graph', data: { kind: 'function', title: 't', functions: [{ label: 'f', expression: 'x' }] } });
    expect(visuals.map((v) => v.type)).toEqual(['flowchart', 'graph']);
    for (let k = 0; k < 6; k++) visuals = await store.addMessageVisual(a.id, { type: 'illustration', svg: `<svg>${k}</svg>` });
    expect(visuals).toHaveLength(6); // capped, newest kept
    const [msg] = (await store.getMessages(s._id)).filter((m) => m.role === 'assistant');
    expect(msg.visuals).toHaveLength(6);
    expect(msg.visual).toEqual(msg.visuals[0]);
    await expect(store.addMessageVisual(a.id, { nope: true })).rejects.toThrow(/bad visual/);
  });

  it('saves web pictures with their reference so they work offline', async () => {
    const data = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    const [id] = await store.saveImages([{
      provider: 'Wikimedia Commons', title: 'Plant cell', author: 'Mariana Ruiz', license: 'Public domain', licenseUrl: null,
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Plant_cell.png', mime: 'image/png', width: 800, height: 600, data,
    }]);
    const [img] = await store.getImages([id]);
    expect(img).toMatchObject({ title: 'Plant cell', author: 'Mariana Ruiz', license: 'Public domain', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Plant_cell.png' });
    expect(img.dataUrl).toBe(`data:image/png;base64,${data}`);
    const base = { provider: 'W', title: 't', sourceUrl: 'https://commons.wikimedia.org/x', mime: 'image/png', data };
    await expect(store.saveImages([{ ...base, mime: 'image/svg+xml' }])).rejects.toThrow(/unsupported/);
    await expect(store.saveImages([{ ...base, sourceUrl: 'javascript:alert(1)' }])).rejects.toThrow(/https/);
    await expect(store.saveImages([{ ...base, data: 'not base64!' }])).rejects.toThrow(/invalid/);
    await store.deleteAllData();
    expect(await store.getImages([id])).toEqual([]);
  });

  it('upgrades a version 2 database to version 3 in place', async () => {
    const raw = openSqlite(':memory:');
    for (const m of MIGRATIONS.slice(0, 2)) await raw.exec(m);
    await raw.exec('PRAGMA user_version = 2');
    await raw.run("INSERT INTO sessions (id, title, created_at, updated_at) VALUES ('s1', 'Old', 1, 1)");
    await raw.run("INSERT INTO messages (session_id, role, content, visual, created_at) VALUES ('s1', 'assistant', 'hi', '{\"type\":\"flowchart\",\"data\":{\"code\":\"graph TD; A-->B\"}}', 1)");
    const upgraded = createStore(raw);
    await upgraded.init();
    expect((await raw.get('PRAGMA user_version')).user_version).toBe(3);
    const [m] = await upgraded.getMessages('s1');
    expect(m.visuals).toEqual([{ type: 'flowchart', data: { code: 'graph TD; A-->B' } }]);
  });
});

import { IMAGE_MODEL, SD_ENGINES, engineFor, cleanImagePrompt, sdArgs, parseSdProgress, writeImagePrompt, USE_RESTRICTIONS } from './imageModels.js';

describe('on-device image model (Stable Diffusion 1.5 via sd-cli)', () => {
  it('pins every download to a fixed release/revision and a SHA-256', () => {
    const all = [...Object.values(SD_ENGINES), IMAGE_MODEL.files.model];
    for (const f of all) {
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(f.sizeBytes).toBeGreaterThan(1_000_000);
      expect(f.url).toMatch(/^https:\/\/(github\.com\/leejet\/stable-diffusion\.cpp\/releases\/download\/master-1203-da1c031\/|huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\/)/);
    }
    expect(engineFor('win32', 'x64').binary).toBe('sd-cli.exe');
    expect(engineFor('linux', 'arm64')).toBeNull();
    expect(USE_RESTRICTIONS.length).toBeGreaterThanOrEqual(5);
  });

  it('cleans prompts and refuses unsuitable ones', () => {
    expect(cleanImagePrompt('  a <lora:x:9> plant\ncell  ')).toBe('a plant cell');
    expect(() => cleanImagePrompt('naked people')).toThrow(/not suitable/);
    expect(() => cleanImagePrompt('<b></b>')).toThrow();
  });

  it('builds sd-cli arguments with the tested sampler, a negative prompt and clamped sizes', () => {
    const args = sdArgs({ prompt: 'volcano <lora:x:1> cross-section', steps: 99, width: 5000 }, { modelPath: '/m.gguf', outPath: '/o.jpg', threads: 3 });
    const val = (f) => args[args.indexOf(f) + 1];
    expect(val('-m')).toBe('/m.gguf');
    expect(val('-p')).toBe('volcano cross-section, highly detailed, sharp focus');
    expect(args.join(' ')).not.toMatch(/lora/i);
    expect(val('-n')).toMatch(/nsfw/);
    expect(val('--sampling-method')).toBe('dpm++2m');
    expect(val('--scheduler')).toBe('karras');
    expect(val('--cfg-scale')).toBe('7');
    expect(val('--steps')).toBe('25');
    const defaults = sdArgs({ prompt: 'a cell' }, { modelPath: 'm', outPath: 'o' });
    expect(defaults[defaults.indexOf('--steps') + 1]).toBe('12');
    expect(val('-W')).toBe('768');
    expect(val('-t')).toBe('3');
    expect(val('-s')).toBe('-1');
  });

  it('reads step progress from sd-cli output', () => {
    expect(parseSdProgress('loading...')).toBeNull();
    expect(parseSdProgress('|==>   | 1/6 - 9.50s/it\r|====>  | 3/6 -  8.25s/it - ETA 00:37')).toEqual({ step: 3, total: 6, secondsPerStep: 8.25 });
    expect(parseSdProgress('|#####   | 445/686 -   3.49GB/s')).toBeNull(); // model-loading bar, not a step
    expect(parseSdProgress('| 4/4 - 2.00it/s')).toEqual({ step: 4, total: 4, secondsPerStep: 0.5 });
  });

  it('asks the tutor model for a short, clean picture description', async () => {
    const llm = { chat: async () => 'Prompt: "Cross-section of a plant cell with green chloroplasts, labelled diagram style"\nExtra text' };
    expect(await writeImagePrompt(llm, { question: 'q', answer: 'a' })).toBe('Cross-section of a plant cell with green chloroplasts, labelled diagram style');
  });
});
