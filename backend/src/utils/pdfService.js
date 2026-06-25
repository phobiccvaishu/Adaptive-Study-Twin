import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const PDFDocument = require('pdfkit');

export const generateNotesPDF = (data, outputStream) => {
    const doc = new PDFDocument({ margin: 50 });
    doc.pipe(outputStream);
    doc.fontSize(25).text(data.title, { align: 'center' });
    doc.moveDown();
    if (Array.isArray(data.notes)) {
        data.notes.forEach((note, i) => {
            doc.fontSize(16).text(`Section ${i + 1}`, { underline: true });
            doc.fontSize(12).text(note.notes || "No content");
            doc.moveDown();
        });
    } else {
        doc.fontSize(12).text(JSON.stringify(data.notes, null, 2));
    }
    doc.end();
};
