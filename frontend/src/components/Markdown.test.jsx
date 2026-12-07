import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from './Markdown';
import { mathParts, parseBlocks } from '../utils/markdown';

const html = (text, cite) => renderToStaticMarkup(<Markdown text={text} cite={cite} />);

describe('tutor answer Markdown', () => {
  it('turns $maths$ into text with superscripts and symbols', () => {
    expect(html('Plot $y = x^2$ now.')).toContain('<span class="math">y = x<sup>2</sup></span>');
    expect(html(String.raw`$a_1 \times b^{n+1}$`)).toContain('a<sub>1</sub> × b<sup>n+1</sup>');
    expect(mathParts(String.raw`\frac{1}{2}`)).toEqual([{ t: '(1)/(2)' }]);
  });

  it('leaves money alone', () => {
    const out = html('It costs $5 and $10 in total.');
    expect(out).not.toContain('class="math"');
    expect(out).toContain('$5 and $10');
  });

  it('draws dividers instead of printing *** or ---', () => {
    expect(parseBlocks('One\n\n***\n\nTwo').map((b) => b.type)).toEqual(['p', 'hr', 'p']);
    expect(parseBlocks('One\n---\nTwo').map((b) => b.type)).toEqual(['p', 'hr', 'p']);
    expect(html('A\n\n- - -\n\nB')).toContain('<hr/>');
  });

  it('keeps lists, headings and bold working', () => {
    expect(parseBlocks('## Title\n- a\n- b\n1. c').map((b) => b.type)).toEqual(['h3', 'ul', 'ol']);
    expect(html('**bold** and *it*')).toContain('<strong>bold</strong> and <em>it</em>');
  });

  it('renders pipe tables', () => {
    const text = 'Parts:\n| Part | Job |\n|---|:---:|\n| Nucleus | **Control** |\n| Wall | Support | extra |\n\nAfter.';
    expect(parseBlocks(text).map((b) => b.type)).toEqual(['p', 'table', 'p']);
    const out = html(text);
    expect(out).toContain('<th>Part</th><th>Job</th>');
    expect(out).toContain('<td>Nucleus</td><td><strong>Control</strong></td>');
    expect(out).not.toContain('extra'); // extra cells beyond the header are dropped
    expect(parseBlocks('| not | a table |\nplain')[0].type).toBe('p');
  });

  it('never renders HTML from the model', () => {
    const out = html('<img src=x onerror=alert(1)> $<b>x</b>$');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('<b>');
  });

  it('renders [n] through the cite function only when it knows the number', () => {
    const cite = (n, key) => (n === 1 ? <button key={key}>ref {n}</button> : null);
    const out = html('Fact [1], other [7].', cite);
    expect(out).toContain('<button>ref 1</button>');
    expect(out).toContain('[7]');
  });
});
