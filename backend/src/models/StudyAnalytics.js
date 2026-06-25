import mongoose from 'mongoose';

const studyAnalyticsSchema = mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: String,
    topic: String,
    duration: Number
}, {
    timestamps: true
});

const StudyAnalytics = mongoose.model('StudyAnalytics', studyAnalyticsSchema);
export default StudyAnalytics;
