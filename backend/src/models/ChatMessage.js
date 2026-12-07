import mongoose from 'mongoose';

const chatMessageSchema = mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'User',
    },
    sessionId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'ChatSession',
    },
    role: {
      type: String,
      required: true,
      enum: ['user', 'assistant'],
    },
    content: {
      type: String,
      required: true,
    },
    context: {
      type: String, 
    },
    imageUrl: {
      type: String,
    },
    visual: {
      type: Object,
    },
    // Teaching style the answer was written in (set by the study-style model).
    style: {
      type: String,
    },
    subject: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema);
export default ChatMessage;
