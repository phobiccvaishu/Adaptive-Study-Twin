import express from 'express';
import {
  recordInteraction,
  getFullAnalytics
} from '../controllers/analyticsController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.route('/')
  .get(protect, getFullAnalytics)
  .post(protect, recordInteraction);

export default router;
