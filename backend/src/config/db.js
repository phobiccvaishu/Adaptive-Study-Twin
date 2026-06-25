const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config();

const connectDB = async () => {
    try {
        const conn = await mongoose.connect(process.env.MONGODB_URI);
        console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    } catch (error) {
        console.error(`❌ MongoDB Connection Error: ${error.message}`);
        console.error(`👉 TIP: Make sure your MongoDB service is running or check your MONGODB_URI in .env.`);
        // Don't exit if it's development to allow the user to see the UI
        if (process.env.NODE_ENV === 'production') process.exit(1);
    }
};

module.exports = connectDB;
