import mongoose from 'mongoose';

const studyProfileSchema = mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    studyHoursPerDay: { type: Number, default: 2 },
    learningStyle: { type: String, enum: ['visual', 'textual', 'practical', 'analogy', 'socratic', 'stepwise'], default: 'textual' },
    strongSubjects: [String],
    weakSubjects: [String],
    weakTopics: [{
        subject: String,
        topic: String,
        lastScored: Number
    }],
    preferredVisualTypes: [{
        vType: String,
        count: { type: Number, default: 0 }
    }],
    visualEfficacy: [{
        visualType: String,
        scoreImprovement: { type: Number, default: 0 }
    }],
    engagementStats: {
        totalVisualsViewed: { type: Number, default: 0 },
        timeSpentOnVisuals: { type: Number, default: 0 }
    }
}, {
    timestamps: true
});

const StudyProfile = mongoose.model('StudyProfile', studyProfileSchema);
export default StudyProfile;
