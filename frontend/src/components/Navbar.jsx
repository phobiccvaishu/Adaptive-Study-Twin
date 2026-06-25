import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { BookOpen, LayoutDashboard, Target, MessageSquare, LogOut, User } from 'lucide-react';

const Navbar = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <nav className="fixed top-0 w-full z-50 glass-morphism px-6 py-4 border-b border-white/10">
      <div className="max-w-7xl mx-auto flex justify-between items-center">
        <Link to="/" className="flex items-center gap-2 group">
          <div className="p-2 bg-violet-600 rounded-lg group-hover:rotate-12 transition-transform">
            <BookOpen size={24} className="text-white" />
          </div>
          <span className="text-xl font-bold gradient-text">Adaptive Study Twin</span>
        </Link>

        {user ? (
          <div className="flex items-center gap-6">
            <Link to="/dashboard" className="flex items-center gap-2 hover:text-violet-400 transition-colors">
              <LayoutDashboard size={18} />
              <span className="hidden sm:inline">Dashboard</span>
            </Link>
            <Link to="/study-plan" className="flex items-center gap-2 hover:text-violet-400 transition-colors">
              <Target size={18} />
              <span className="hidden sm:inline">Study Plan</span>
            </Link>
            <Link to="/chat" className="flex items-center gap-2 hover:text-violet-400 transition-colors">
              <MessageSquare size={18} />
              <span className="hidden sm:inline">AI Tutor</span>
            </Link>
            <div className="h-6 w-px bg-white/10 mx-2" />
            <button 
              onClick={handleLogout}
              className="flex items-center gap-2 text-gray-400 hover:text-red-400 transition-colors"
            >
              <LogOut size={18} />
              <span className="hidden sm:inline">Logout</span>
            </button>
            <div className="w-10 h-10 rounded-full bg-violet-600/20 border border-violet-500/50 flex items-center justify-center text-violet-400">
              <User size={20} />
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <Link to="/login" className="hover:text-violet-400 transition-colors">Login</Link>
            <Link to="/signup" className="btn-primary">Get Started</Link>
          </div>
        )}
      </div>
    </nav>
  );
};

export default Navbar;
