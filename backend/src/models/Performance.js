import mongoose from 'mongoose';

const performanceSchema = mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'User',
    },
    subject: {
      type: String,
      required: true,
    },
    topic: {
      type: String,
      required: true,
    },
    score: {
      type: Number,
      required: true,
    },
    totalQuestions: {
      type: Number,
      required: true,
    },
    accuracy: {
      type: Number,
      required: true,
    },
    timeSpent: {
      type: Number,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

const Performance = mongoose.model('Performance', performanceSchema);
export default Performance;
