import 'dotenv/config';

if (!process.env.JWT_SECRET) {
    console.error('[FATAL STARTUP ERROR] Missing required environment variable: JWT_SECRET');
    console.error('Please define JWT_SECRET in your backend environment configuration.');
    process.exit(1);
}

import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';

// Route Imports from src
import aiRoutes from './src/routes/aiRoutes.js';
import performanceRoutes from './src/routes/performanceRoutes.js';
import profileRoutes from './src/routes/profileRoutes.js';
import userRoutes from './src/routes/userRoutes.js';
import chatRoutes from './src/routes/chatRoutes.js';
import analyticsRoutes from './src/routes/analyticsRoutes.js';

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Global Request Logger
app.use((req, res, next) => {
    console.log(`[Request] ${req.method} ${req.url}`);
    next();
});

// Health Check
app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date() }));

// Routes
app.use('/api/ai', aiRoutes);
app.use('/api/performance', performanceRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/users', userRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/analytics', analyticsRoutes);

// MongoDB Connection
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/studytwin')
    .then(() => console.log('MongoDB Connected: studytwin'))
    .catch(err => console.error('MongoDB Connection Error:', err));

/**
 * Global Error Handler
 */
app.use((err, req, res, next) => {
    console.error(err);
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: "File too large (max 10MB)" });
    }
    res.status(500).json({ 
        error: err.message || "Internal server error" 
    });
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log('AI Tutor Backend v2.5 [Build: RELOADED]');
});

export default app;
