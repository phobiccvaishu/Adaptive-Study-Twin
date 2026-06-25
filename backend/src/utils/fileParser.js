import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdf = require('pdf-parse');
const mammoth = require('mammoth');

export const parseFile = async (mimetype, buffer) => {
  if (!buffer) throw new Error("No file buffer found");

  try {
    if (mimetype === 'application/pdf') {
      const data = await pdf(buffer);
      return { text: data.text || "", type: 'pdf' };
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