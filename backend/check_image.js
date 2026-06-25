const mongoose = require('mongoose');
require('dotenv').config();
const ChatMessage = require('./src/models/ChatMessage');

async function check() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/studytwin');
  const msg = await ChatMessage.findOne({ imageUrl: { $exists: true } }).sort({ createdAt: -1 });
  if (msg) {
    console.log('Last Image URL:', msg.imageUrl);
  } else {
    console.log('No image message found');
  }
  process.exit(0);
}

check();
