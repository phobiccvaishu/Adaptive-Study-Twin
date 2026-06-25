const pdf = require('pdf-parse');
const mammoth = require('mammoth');
const officeParser = require('officeparser');
const Tesseract = require('tesseract.js');

/**
 * Parsers for different file types
 */
const parsePDF = async (buffer) => {
    try {
        // Use officeparser for PDFs as it is generally more robust
        const data = await officeParser.parseOffice(buffer);
        return typeof data.toText === 'function' ? data.toText() : data;
    } catch (error) {
        console.error('PDF Parsing Error (Primary):', error);
        try {
            // Fallback to pdf-parse
            const data = await pdf(buffer);
            return data.text;
        } catch (err) {
            console.error('PDF Parsing Error (Fallback):', err);
            throw new Error('Failed to parse PDF. Please ensure the file is not corrupted.');
        }
    }
};

const parseDocx = async (buffer) => {
    try {
        const data = await mammoth.extractRawText({ buffer });
        return data.value;
    } catch (error) {
        console.error('DOCX Parsing Error:', error);
        throw new Error('Failed to parse Word document.');
    }
};

const parsePPTX = async (buffer) => {
    try {
        // officeparser 6.x+ returns an AST object; use .toText() to get plain text
        const data = await officeParser.parseOffice(buffer);
        return typeof data.toText === 'function' ? data.toText() : data;
    } catch (error) {
        console.error('PPTX Parsing Error:', error);
        throw new Error('Failed to parse PowerPoint. Try saving as PDF first.');
    }
};

const parsePlainText = async (buffer) => {
    return buffer.toString('utf-8');
};

const parseImage = async (buffer) => {
    try {
        const { data: { text } } = await Tesseract.recognize(buffer, 'eng');
        return text;
    } catch (error) {
        console.error('OCR Error:', error);
        throw new Error('Failed to extract text from image.');
    }
};

const parseFile = async (file) => {
    const { mimetype, buffer, originalname } = file;

    if (mimetype === 'application/pdf') {
        return await parsePDF(buffer);
    } else if (mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        return await parseDocx(buffer);
    } else if (mimetype === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' || originalname.toLowerCase().endsWith('.pptx')) {
        return await parsePPTX(buffer);
    } else if (mimetype === 'text/plain') {
        return await parsePlainText(buffer);
    } else if (mimetype.startsWith('image/')) {
        return await parseImage(buffer);
    } else {
        throw new Error(`Unsupported file type: ${mimetype}. Please upload PDF, DOCX, PPTX, or Images.`);
    }
};

module.exports = { parseFile };
