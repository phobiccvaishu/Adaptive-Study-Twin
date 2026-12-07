import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import Navbar from './components/Navbar';
import Dashboard from './pages/Dashboard';
import QuizPage from './pages/QuizPage';
import StudyPlanPage from './pages/StudyPlanPage';
import ChatTutorPage from './pages/ChatTutorPage';

// Desktop builds load from app://bundle (served by Electron); Capacitor serves from
// http://localhost. Both support history routing, but a file:// fallback needs hashes.
const Router = window.location.protocol === 'file:' ? HashRouter : BrowserRouter;

// No account is needed: the app opens straight into the tutor with the local profile.
function App() {
  return (
    <AuthProvider>
      <Router>
        <div className="min-h-screen bg-bg">
          <Navbar />
          <Routes>
            <Route path="/chat" element={<ChatTutorPage />} />
            <Route path="/quiz" element={<QuizPage />} />
            <Route path="/study-plan" element={<StudyPlanPage />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="*" element={<Navigate to="/chat" replace />} />
          </Routes>
        </div>
      </Router>
    </AuthProvider>
  );
}

export default App;
