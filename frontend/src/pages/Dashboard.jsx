import { useState, useEffect } from 'react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import { 
  Trophy, Clock, Target, AlertCircle, Play, ChevronRight, 
  Brain, BookOpen, Layers, Image as ImageIcon, MessageSquare,
  Sparkles, TrendingUp, History
} from 'lucide-react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';

const Dashboard = () => {
  const { user } = useAuth();
  const [analytics, setAnalytics] = useState(null);
  const [profile, setProfile] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [visuals, setVisuals] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [analyticsRes, profileRes, sessionsRes] = await Promise.all([
          api.get('/performance/analytics'),
          api.get('/profile'),
          api.get('/chat/sessions')
        ]);
        setAnalytics(analyticsRes.data);
        setProfile(profileRes.data);
        setSessions(sessionsRes.data);
        
        // Fetch generated visuals for gallery
        // Assuming we have an endpoint for this, if not we'll use session data
      } catch (error) {
        console.error('Failed to fetch dashboard data', error);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  if (loading) return (
    <div className="pt-32 flex justify-center items-center h-screen bg-[#020617]">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="animate-spin text-violet-500" size={48} />
        <p className="text-gray-400 animate-pulse">Syncing your study twin...</p>
      </div>
    </div>
  );

  return (
    <div className="pt-24 px-6 pb-12 max-w-7xl mx-auto min-h-screen">
      {/* Header */}
      <header className="mb-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <h1 className="text-4xl font-bold mb-2">Study <span className="gradient-text">Dashboard</span></h1>
          <p className="text-gray-400">Welcome back, {user.name}. Your learning twin is active.</p>
        </div>
        <div className="flex gap-4">
          <div className="px-4 py-2 bg-violet-600/10 border border-violet-500/20 rounded-xl flex items-center gap-2">
            <Trophy className="text-amber-400" size={18} />
            <span className="font-bold text-sm">{user.streak || 0} Day Streak</span>
          </div>
          <div className="px-4 py-2 bg-emerald-600/10 border border-emerald-500/20 rounded-xl flex items-center gap-2">
            <TrendingUp className="text-emerald-400" size={18} />
            <span className="font-bold text-sm">Lv. {Math.floor((analytics?.totalQuizzes || 0) / 5) + 1}</span>
          </div>
        </div>
      </header>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-10">
        {[
          { label: 'Study Sessions', value: sessions.length, icon: <History className="text-violet-400" />, color: 'bg-violet-500/10' },
          { label: 'Time Spent', value: `${analytics?.totalTimeSpent || 0}m`, icon: <Clock className="text-blue-400" />, color: 'bg-blue-500/10' },
          { label: 'Accuracy', value: `${Math.round(analytics?.averageAccuracy || 0)}%`, icon: <Target className="text-emerald-400" />, color: 'bg-emerald-500/10' },
          { label: 'Style Preference', value: profile?.learningStyle?.toUpperCase() || 'TEXTUAL', icon: <Brain className="text-amber-400" />, color: 'bg-amber-500/10' },
        ].map((stat, i) => (
          <motion.div 
            key={i} 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="glass-card p-6 flex items-center gap-4 border-white/5 hover:border-white/10 transition-all"
          >
            <div className={`p-3 rounded-xl ${stat.color}`}>
              {stat.icon}
            </div>
            <div>
              <p className="text-xs text-gray-500 uppercase font-bold tracking-wider">{stat.label}</p>
              <p className="text-2xl font-bold">{stat.value}</p>
            </div>
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Content Area */}
        <div className="lg:col-span-2 space-y-8">
          
          {/* Performance Chart */}
          <div className="glass-card p-8">
            <div className="flex justify-between items-center mb-8">
              <h3 className="text-xl font-bold flex items-center gap-2">
                <TrendingUp size={24} className="text-violet-400" /> Topic Proficiency
              </h3>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={Object.entries(analytics?.subjectBreakdown || {}).map(([name, data]) => ({
                  name,
                  accuracy: data.totalAccuracy / data.count
                }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                  <XAxis dataKey="name" stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} domain={[0, 100]} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #1e293b', borderRadius: '12px' }}
                    itemStyle={{ color: '#8b5cf6' }}
                  />
                  <Bar dataKey="accuracy" fill="url(#colorProficiency)" radius={[4, 4, 0, 0]} barSize={32} />
                  <defs>
                    <linearGradient id="colorProficiency" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.8}/>
                      <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.2}/>
                    </linearGradient>
                  </defs>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Recent Conversations */}
          <div className="glass-card p-6">
            <h3 className="font-bold mb-6 flex items-center gap-2">
              <MessageSquare size={20} className="text-emerald-400" /> Saved Conversations
            </h3>
            <div className="space-y-4">
              {sessions.slice(0, 5).map((session, i) => (
                <div key={i} className="flex items-center justify-between p-4 rounded-2xl bg-white/5 border border-white/5 hover:border-white/10 transition-all cursor-pointer group">
                  <div className="flex items-center gap-4">
                    <div className="p-2 bg-emerald-500/10 rounded-lg group-hover:bg-emerald-500/20 transition-colors">
                      <BookOpen size={18} className="text-emerald-400" />
                    </div>
                    <div>
                      <p className="font-bold text-sm">{session.title}</p>
                      <p className="text-xs text-gray-500">{new Date(session.updatedAt).toLocaleDateString()}</p>
                    </div>
                  </div>
                  <ChevronRight size={18} className="text-gray-600 group-hover:text-white group-hover:translate-x-1 transition-all" />
                </div>
              ))}
              <Link to="/chat" className="block text-center text-sm text-violet-400 hover:underline mt-4 font-medium">
                View all sessions
              </Link>
            </div>
          </div>
        </div>

        {/* Action Sidebar */}
        <div className="space-y-8">
          {/* Quick Study Card */}
          <div className="glass-card p-6 bg-gradient-to-br from-violet-600/20 to-indigo-600/20 border-violet-500/30">
            <h3 className="font-bold mb-4 flex items-center gap-2">
              <Sparkles size={20} className="text-amber-400" /> AI Recommendations
            </h3>
            <p className="text-sm text-gray-300 mb-6 leading-relaxed">
              Based on your last quiz, we recommend reviewing <span className="text-violet-400 font-bold">Data Structures</span>.
            </p>
            <Link to="/chat" className="btn-primary w-full py-3 flex items-center justify-center gap-2">
              Start Tutoring <Play size={16} />
            </Link>
          </div>

          {/* Learning Style Card */}
          <div className="glass-card p-6">
            <h3 className="font-bold mb-4 flex items-center gap-2">
              <Brain size={20} className="text-blue-400" /> Learning Profile
            </h3>
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-white/5 border border-white/5">
                <div className="flex justify-between text-xs mb-2">
                  <span className="text-gray-500">Visual Engagement</span>
                  <span className="text-blue-400">{analytics?.visualEngagementCount || 0} Clicks</span>
                </div>
                <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-blue-500 transition-all duration-1000" 
                    style={{ width: `${Math.min((analytics?.visualEngagementCount || 0) * 5, 100)}%` }} 
                  />
                </div>
              </div>
              <div className="p-4 rounded-xl bg-white/5 border border-white/5">
                <div className="flex justify-between text-xs mb-2">
                  <span className="text-gray-500">Quiz Engagement</span>
                  <span className="text-emerald-400">{analytics?.totalQuizzes || 0} Taken</span>
                </div>
                <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-emerald-500 transition-all duration-1000" 
                    style={{ width: `${Math.min((analytics?.totalQuizzes || 0) * 10, 100)}%` }} 
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Weak Topics */}
          <div className="glass-card p-6 border-rose-500/20">
            <h3 className="font-bold mb-4 flex items-center gap-2">
              <AlertCircle size={20} className="text-rose-400" /> Focus Areas
            </h3>
            {profile?.weakTopics?.length > 0 ? (
              <div className="space-y-4">
                {profile.weakTopics.map((topic, i) => (
                  <div key={i} className="flex justify-between items-center text-sm">
                    <div>
                      <p className="font-medium">{topic.topic}</p>
                      <p className="text-[10px] text-gray-500 uppercase tracking-tighter">{topic.subject}</p>
                    </div>
                    <span className="text-rose-400 font-bold">{Math.round(topic.lastScored)}%</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-500 italic">Excellent progress! No weak areas detected currently.</p>
            )}
          </div>
        </div>
      </div>

      {/* Visual Gallery */}
      <div className="mt-12">
        <h3 className="text-2xl font-bold mb-6 flex items-center gap-2">
          <ImageIcon size={28} className="text-amber-400" /> Generated Study Visuals
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {[1,2,3,4,5,6].map((i) => (
            <div key={i} className="aspect-square glass-card overflow-hidden group cursor-pointer relative">
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity z-10 flex items-end p-3">
                <p className="text-[10px] text-white font-bold truncate">Technical Schematic {i}</p>
              </div>
              <div className="w-full h-full bg-white/5 flex items-center justify-center text-gray-600 group-hover:scale-110 transition-transform">
                <ImageIcon size={32} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const Loader2 = ({ className, size }) => (
  <svg 
    xmlns="http://www.w3.org/2000/svg" 
    width={size} 
    height={size} 
    viewBox="0 0 24 24" 
    fill="none" 
    stroke="currentColor" 
    strokeWidth="2" 
    strokeLinecap="round" 
    strokeLinejoin="round" 
    className={className}
  >
    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
  </svg>
);

export default Dashboard;
