import mongoose from 'mongoose';

const queryLogSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false,
    },
    text: {
        type: String,
        required: true,
        maxlength: 500,
    },
    predictedRoute: {
        type: String,
        required: false,
    },
    confidence: {
        type: Number,
        required: false,
    },
    source: {
        type: String,
        required: false,
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

const QueryLog = mongoose.model('QueryLog', queryLogSchema);

export default QueryLog;
