import { Fragment } from 'react';
import { INLINE, mathParts, parseBlocks } from '../utils/markdown';

/**
 * Small, safe Markdown for tutor answers: headings, paragraphs, bullet and
 * numbered lists, quotes, code blocks, dividers, **bold**, *italic*, `code`,
 * simple $maths$ (x^2 becomes a superscript) and [n] citations (rendered by
 * `cite`). It builds React elements only, so text from the model can never
 * inject HTML.
 */

const MathText = ({ src }) => (
  <span className="math">
    {mathParts(src).map((p, i) => {
      if (p.sup != null) return <sup key={i}>{p.sup}</sup>;
      if (p.sub != null) return <sub key={i}>{p.sub}</sub>;
      return <Fragment key={i}>{p.t}</Fragment>;
    })}
  </span>
);

function inline(text, cite, keyBase = 'i') {
  const out = [];
  let last = 0;
  let k = 0;
  for (const m of String(text).matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const key = `${keyBase}-${k++}`;
    if (t.startsWith('$')) out.push(<MathText key={key} src={t.replace(/^\$\$?|\$\$?$/g, '')} />);
    else if (t.startsWith('**') || t.startsWith('__')) out.push(<strong key={key}>{inline(t.slice(2, -2), cite, key)}</strong>);
    else if (t.startsWith('`')) out.push(<code key={key}>{t.slice(1, -1)}</code>);
    else if (t.startsWith('[')) {
      const n = Number(t.slice(1, -1));
      const el = cite?.(n, key);
      out.push(el || t);
    } else out.push(<em key={key}>{inline(t.slice(1, -1), cite, key)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function withBreaks(lines, cite, key) {
  return lines.map((l, i) => (
    <Fragment key={`${key}-${i}`}>{i > 0 && <br />}{inline(l, cite, `${key}-${i}`)}</Fragment>
  ));
}

const Markdown = ({ text, cite, className = 'answer' }) => {
  const blocks = parseBlocks(text);
  return (
    <div className={className}>
      {blocks.map((b, i) => {
        const key = `b${i}`;
        switch (b.type) {
          case 'h3': return <h3 key={key}>{inline(b.text, cite, key)}</h3>;
          case 'h4': return <h4 key={key}>{inline(b.text, cite, key)}</h4>;
          case 'code': return <pre key={key}><code>{b.text}</code></pre>;
          case 'hr': return <hr key={key} />;
          case 'table': return (
            <div key={key} className="table-wrap">
              <table>
                <thead><tr>{b.head.map((c, j) => <th key={j}>{inline(c, cite, `${key}-h${j}`)}</th>)}</tr></thead>
                <tbody>
                  {b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c, cite, `${key}-${j}-${k}`)}</td>)}</tr>)}
                </tbody>
              </table>
            </div>
          );
          case 'quote': return <blockquote key={key}>{withBreaks(b.lines, cite, key)}</blockquote>;
          case 'ul':
          case 'ol': {
            const List = b.type;
            return <List key={key}>{b.items.map((parts, j) => <li key={j}>{withBreaks(parts, cite, `${key}-${j}`)}</li>)}</List>;
          }
          default: return <p key={key}>{withBreaks(b.lines, cite, key)}</p>;
        }
      })}
    </div>
  );
};

export default Markdown;
