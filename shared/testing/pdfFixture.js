/** Test helper: builds small, valid PDFs with text (used by tests and app checks). */

/** Builds a small valid PDF with one text line per entry on each page. */
export function makePdf(pages) {
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  const catalog = add(null);
  const pagesObj = add(null);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const kids = [];
  for (const lines of pages) {
    const ops = lines.map((l, i) => `BT /F1 12 Tf 72 ${720 - i * 18} Td (${l.replace(/[()\\]/g, '\\$&')}) Tj ET`).join('\n');
    const content = add(`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

export const LECTURE = [
  ['Lecture 4: The Water Cycle', 'Water moves between oceans, air and land.'],
  ['Evaporation turns liquid water into vapour using heat from the sun.', 'Condensation forms clouds when vapour cools.'],
  ['Osmosis is the movement of water across a semi-permeable membrane.', 'It goes from low solute concentration to high solute concentration.'],
];

export const CHEMISTRY = [
  ['Chemistry notes: solutions', 'A solution is a solute dissolved in a solvent.'],
  ['Osmotic pressure is the pressure needed to stop osmosis.', 'Raising solute concentration raises osmotic pressure.'],
];
