import { useState, useEffect } from 'react';
import api from '../services/api';
import { Calendar, Clock, Target, CheckCircle2, ChevronRight, Loader2, Sparkles, AlertCircle } from 'lucide-react';
import { motion } from 'framer-motion';

const StudyPlanPage = () => {
  const [plan, setPlan] = useState([]);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [planRes, profileRes] = await Promise.all([
          api.get('/ai/study-plan'),
          api.get('/profile')
        ]);
        setPlan(planRes.data);
        setProfile(profileRes.data);
      } catch (error) {
        console.error('Failed to fetch plan', error);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  if (loading) return (
    <div className="pt-32 flex justify-center items-center flex-col h-screen">
      <div className="relative w-20 h-20 mb-8">
        <Sparkles className="absolute -top-4 -right-4 text-violet-500 animate-pulse" size={32} />
        <div className="animate-spin rounded-full h-20 w-20 border-t-2 border-b-2 border-violet-500"></div>
      </div>
      <h2 className="text-2xl font-bold">Consulting your Study Twin...</h2>
      <p className="text-gray-400 mt-2">Personalizing your daily schedule based on recent results.</p>
    </div>
  );

  return (
    <div className="pt-24 px-6 pb-12 max-w-5xl mx-auto">
      <div className="flex flex-col md:flex-row justify-between items-start gap-6 mb-12">
        <div>
          <h1 className="text-4xl font-bold mb-2 flex items-center gap-2">
            AI <span className="gradient-text">Study Plan</span>
          </h1>
          <p className="text-gray-400">Custom tailored for today: {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        </div>
        <div className="glass-card px-6 py-3 flex items-center gap-3">
          <Clock className="text-violet-400" size={20} />
          <div>
            <p className="text-xs text-gray-500">Target Hours</p>
            <p className="font-bold">{profile?.studyHoursPerDay || 2} Hours / Day</p>
          </div>
        </div>
      </div>

      {profile?.weakTopics?.length > 0 && (
        <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-6 mb-10 flex items-start gap-4">
          <AlertCircle className="text-rose-500 shrink-0" size={24} />
          <div>
            <h3 className="font-bold text-rose-400 mb-1">Focus Areas Identified</h3>
            <p className="text-sm text-gray-400">
              Your AI Twin noticed you're struggling with <span className="text-white font-medium">{profile.weakTopics.map(t => t.topic).join(', ')}</span>. 
              The plan below has prioritized these for today.
            </p>
          </div>
        </div>
      )}

      <div className="space-y-6">
        {plan.map((task, i) => (
          <motion.div 
            key={i}
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.1 }}
            className="glass-card p-6 flex flex-col md:flex-row gap-6 items-start md:items-center relative overflow-hidden group"
          >
            <div className="absolute left-0 top-0 w-1 h-full bg-violet-600 transition-all group-hover:w-2" />
            
            <div className="md:w-32 flex flex-col items-center justify-center p-3 rounded-xl bg-white/5 border border-white/10">
              <span className="text-sm font-bold text-violet-400">{task.time}</span>
            </div>

            <div className="flex-1">
              <div className="flex items-center gap-2 mb-2">
                <span className="px-2 py-0.5 rounded-md bg-white/5 text-xs text-gray-400 border border-white/10 uppercase tracking-tighter">
                  {task.subject}
                </span>
                <div className="h-1 w-1 rounded-full bg-gray-600" />
                <span className="text-sm text-gray-500 italic">Recommended focus</span>
              </div>
              <h3 className="text-xl font-bold mb-2">{task.task}</h3>
              <p className="text-sm text-gray-400 leading-relaxed">{task.reason}</p>
            </div>

            <button className="p-3 rounded-full bg-white/5 border border-white/10 text-gray-500 hover:text-emerald-500 hover:bg-emerald-500/10 hover:border-emerald-500/50 transition-all self-center md:self-auto">
              <CheckCircle2 size={24} />
            </button>
          </motion.div>
        ))}
      </div>

      <div className="mt-12 text-center">
        <p className="text-gray-500 text-sm mb-6 max-w-md mx-auto">
          This plan is dynamically updated based on your quiz performance and learning speed.
        </p>
        <button className="px-8 py-3 rounded-xl border border-violet-500/30 bg-violet-600/5 hover:bg-violet-600/10 transition-all text-violet-400 font-bold flex items-center gap-2 mx-auto">
          Recalculate Plan <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
};

export default StudyPlanPage;
