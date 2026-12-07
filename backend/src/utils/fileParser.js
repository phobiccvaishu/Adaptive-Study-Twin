import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdfModule = require('pdf-parse');
const PDFParse = pdfModule.PDFParse || pdfModule;
const mammoth = require('mammoth');

export const parseFile = async (mimetype, buffer) => {
  if (!buffer) throw new Error("No file buffer found");

  try {
    if (mimetype === 'application/pdf') {
      const parser = new PDFParse({ data: buffer });
      try {
        const result = await parser.getText();
        return { text: (result && result.text) ? result.text : "", type: 'pdf' };
      } finally {
        if (typeof parser.destroy === 'function') {
          await parser.destroy();
        }
      }
    }

    if (mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      const result = await mammoth.extractRawText({ buffer });
      return { text: result.value, type: 'docx' };
    }

    if (mimetype === 'text/plain') {
      return { text: buffer.toString('utf-8'), type: 'txt' };
    }

    if (mimetype.startsWith('image/')) {
      return { text: "Image uploaded. OCR not implemented.", type: "image" };
    }

    return { text: buffer.toString(), type: 'text' };
  } catch (err) {
    console.error('Parsing error:', err);
    throw new Error(`Parsing failed: ${err.message}`);
  }
};
