const express = require('express');
const router = express.Router();
const multer = require('multer');
const { parseFile } = require('../utils/parseService');
const { protect } = require('../middleware/authMiddleware');

// Configure multer for memory storage
const storage = multer.memoryStorage();
const upload = multer({ 
    storage,
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// @desc    Upload and parse file
// @route   POST /api/ai/upload
router.post('/upload', protect, upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'No file uploaded' });
        }

        const text = await parseFile(req.file);
        res.json({ text });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: error.message || 'File parsing failed' });
    }
});

module.exports = router;
