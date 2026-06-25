import mongoose from 'mongoose';

const studySessionSchema = mongoose.Schema({
    sessionId: { type: String, required: true, unique: true },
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
