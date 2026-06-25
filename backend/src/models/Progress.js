const mongoose = require('mongoose');

const progressSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    sessionId: { type: String, required: true },
    topic: String,
    rawScore: Number,
    weightedScore: Number,
    confidenceScores: [Number],
    action: String,
    timestamp: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Progress', progressSchema);
