import mongoose from 'mongoose';

const studySessionSchema = mongoose.Schema({
    sessionId: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    filename: String,
    mimetype: String,
    extractedText: String,
    notes: [Object],
    quizQuestions: [Object],
    nextStep: {
      type: Object,
      default: { action: 'start' }
    }
}, {
    timestamps: true
});

const StudySession = mongoose.model('StudySession', studySessionSchema);
export default StudySession;
