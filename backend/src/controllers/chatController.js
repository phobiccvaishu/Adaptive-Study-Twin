import ChatSession from '../models/ChatSession.js';
import ChatMessage from '../models/ChatMessage.js';
import StudySession from '../models/StudySession.js';
import { ragDelete } from '../services/mlClient.js';

// @desc    Get all chat sessions for a user
// @route   GET /api/chat/sessions
export const getChatSessions = async (req, res) => {
  try {
    const sessions = await ChatSession.find({ user: req.user._id }).sort({ updatedAt: -1 });
    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// @desc    Get all messages for a specific session
// @route   GET /api/chat/sessions/:id/messages
export const getSessionMessages = async (req, res) => {
  try {
    const messages = await ChatMessage.find({ sessionId: req.params.id }).sort({ createdAt: 1 });
    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// @desc    Create a new chat session
// @route   POST /api/chat/sessions
export const createChatSession = async (req, res) => {
  try {
    const { title, topic } = req.body;
    const session = new ChatSession({
      user: req.user._id,
      title: title || 'New Study Session',
      topic
    });
    const createdSession = await session.save();
    res.status(201).json(createdSession);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// @desc    Delete a chat session
// @route   DELETE /api/chat/sessions/:id
export const deleteChatSession = async (req, res) => {
  try {
    const session = await ChatSession.findById(req.params.id);
    await ChatSession.findByIdAndDelete(req.params.id);
    await ChatMessage.deleteMany({ sessionId: req.params.id });

    // Best-effort cleanup of linked RAG vector store
    if (process.env.USE_ML_SERVICE === 'true') {
      const docSessionId = session?.documentSessionId;
      if (docSessionId) {
        ragDelete(docSessionId).catch((e) => {
          console.warn(`[RAG Cleanup] Failed to delete vector store for ${docSessionId}:`, e.message);
        });
      }
    }

    res.json({ message: 'Session deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// @desc    Rename a chat session
// @route   PUT /api/chat/sessions/:id
export const renameChatSession = async (req, res) => {
  try {
    const session = await ChatSession.findById(req.params.id);
    if (session) {
      session.title = req.body.title || session.title;
      const updatedSession = await session.save();
      res.json(updatedSession);
    } else {
      res.status(404).json({ message: 'Session not found' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
