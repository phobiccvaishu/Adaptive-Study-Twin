import express from 'express';
import * as aiController from '../controllers/aiController.js';
import upload from '../middleware/upload.js';
import { protect } from '../middleware/authMiddleware.js';
import multer from 'multer';

const router = express.Router();

console.log(`[AI Routes] Protect middleware loaded: ${typeof protect}`);
if (typeof protect !== 'function') {
    console.error('[AI Routes Error] Protect middleware is NOT a function! Check authMiddleware.js exports.');
}

// Helper to handle Multer errors and file validation
function handleUpload(req, res, next) {
    upload.single('file')(req, res, (err) => {
        if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({ error: 'File too large. Maximum size is 10MB.' });
            }
            return res.status(400).json({ error: `Upload error: ${err.message}` });
        } else if (err) {
            return res.status(400).json({ error: err.message });
        }
        next();
    });
}

/**
 * @route   POST /api/ai/upload
 * @desc    Upload and parse file
 */
router.post('/upload', handleUpload, aiController.uploadFile);

/**
 * @route   POST /api/ai/generate-notes
 * @desc    Generate notes for a session or manual text
 */
router.post('/generate-notes', protect, aiController.generateNotes);

/**
 * @route   POST /api/ai/generate-quiz
 * @desc    Generate a 10-question quiz
 */
router.post('/generate-quiz', protect, aiController.generateQuiz);

/**
 * @route   POST /api/ai/evaluate
 * @desc    Evaluate quiz answers and update adaptive profile
 */
router.post('/evaluate', protect, aiController.evaluateAnswers);

/**
 * @route   GET /api/ai/next-step
 * @desc    Get next step recommendations
 */
router.get('/next-step', protect, aiController.getNextStep);

/**
 * @route   POST /api/ai/export-pdf
 * @desc    Download notes as PDF
 */
router.post('/export-pdf', protect, aiController.exportPDF);

/**
 * @route   POST /api/ai/visualize
 * @desc    Generate visualization schema for a specific topic
 */
router.post('/visualize', protect, aiController.getVisualization);

/**
 * @route   POST /api/ai/chat
 * @desc    Real-time AI tutor interaction (Fast-response mode)
 */
router.post('/chat', protect, aiController.chatTutor);

export default router;
