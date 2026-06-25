import express from 'express';
import { submitResult, getAnalytics } from '../controllers/performanceController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/', protect, submitResult);
router.get('/analytics', protect, getAnalytics);

export default router;
