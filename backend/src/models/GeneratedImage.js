import mongoose from 'mongoose';

const generatedImageSchema = mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    sessionId: String,
    prompt: String,
    imageUrl: String
}, {
    timestamps: true
});

const GeneratedImage = mongoose.model('GeneratedImage', generatedImageSchema);
export default GeneratedImage;
