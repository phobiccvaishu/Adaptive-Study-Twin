import mongoose from 'mongoose';

const chatSessionSchema = mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'User',
    },
    title: {
      type: String,
      required: true,
      default: 'New Study Session',
    },
    topic: {
      type: String,
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
    lastMessage: {
      type: String,
    }
  },
  {
    timestamps: true,
  }
);

const ChatSession = mongoose.model('ChatSession', chatSessionSchema);
export default ChatSession;
