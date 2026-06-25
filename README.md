# Adaptive Study Twin - AI-Powered Personal Student Clone

Adaptive Study Twin is an AI-driven web application designed for students to track their progress, identify weak areas, and generate personalized study material in real-time.

## Features
- **AI Study Profile**: Personalized onboarding to learn your study style.
- **Adaptive Quiz Engine**: AI-generated MCQs that adjust difficulty based on your performance.
- **Smart Study Plan**: Daily task generation focused on your weakest topics.
- **AI Chat Tutor**: A context-aware assistant to answer your doubts.
- **Premium Dashboard**: Analytics and progress tracking with sleek glassmorphism UI.

## Tech Stack
- **Frontend**: React, Tailwind CSS, Framer Motion, Recharts.
- **Backend**: Node.js, Express, MongoDB, Mongoose.
- **AI**: OpenAI GPT-4o.

## Setup Instructions

### 1. Prerequisites
- Node.js (v18 or higher)
- MongoDB (Running locally or an Atlas connection string)
- OpenAI API Key

### 2. Backend Setup
1. Navigate to the `backend` folder:
   ```bash
   cd backend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Configure your environment:
   Update the `.env` file with your credentials:
   ```env
   PORT=5000
   MONGODB_URI=mongodb://localhost:27017/adaptive-study-twin
   JWT_SECRET=your_jwt_secret
   OPENAI_API_KEY=your_openai_api_key
   ```
4. Start the server:
   ```bash
   npm start
   ```

### 3. Frontend Setup
1. Navigate to the `frontend` folder:
   ```bash
   cd frontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the development server:
   ```bash
   npm run dev
   ```

## Folder Structure
- `/backend`: Node.js/Express server and API routes.
- `/frontend`: React application with Tailwind CSS and Vite.
- `/src/models`: Database schemas for Users, Profiles, Performance, and Chat.
- `/src/controllers`: Business logic and AI interaction logic.
