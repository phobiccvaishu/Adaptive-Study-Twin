import express from 'express';
import {
  getChatSessions,
  getSessionMessages,
  createChatSession,
  deleteChatSession,
  renameChatSession
} from '../controllers/chatController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.route('/sessions')
  .get(protect, getChatSessions)
  .post(protect, createChatSession);

router.route('/sessions/:id')
  .delete(protect, deleteChatSession)
  .put(protect, renameChatSession);

router.get('/sessions/:id/messages', protect, getSessionMessages);

router.get('/health', (req, res) => res.json({ status: 'chat-ok' }));

export default router;
