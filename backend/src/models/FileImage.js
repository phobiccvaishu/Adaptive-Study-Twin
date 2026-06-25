import mongoose from 'mongoose';

const fileImageSchema = mongoose.Schema({
  sessionId: { type: String, required: true },
  filename: { type: String, required: true },
  mimetype: { type: String, required: true },
  data: { type: String, required: true },
  caption: { type: String, default: '' }
}, {
  timestamps: true
});

const FileImage = mongoose.model('FileImage', fileImageSchema);
export default FileImage;
