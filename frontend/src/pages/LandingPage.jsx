import { Link } from 'react-router-dom';
import { BookOpen, Zap, Brain, TrendingUp, Shield, HelpCircle } from 'lucide-react';
import { motion } from 'framer-motion';

const LandingPage = () => {
  return (
    <div className="pt-24 min-h-screen">
      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-6 py-20 text-center">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
        >
          <h1 className="text-6xl md:text-7xl font-extrabold mb-6 leading-tight">
            Meet Your <span className="gradient-text">Adaptive Study Twin</span>
          </h1>
          <p className="text-xl text-gray-400 mb-10 max-w-2xl mx-auto">
            A personalized AI clone that learns how you study, tracks your weak areas, and builds your perfect study plan in real-time.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link to="/signup" className="btn-primary text-lg">Start Free Trial</Link>
            <Link to="/about" className="px-6 py-2 rounded-xl border border-white/10 hover:bg-white/5 transition-all flex items-center justify-center gap-2">
              Learn More <Zap size={18} className="text-yellow-400" />
            </Link>
          </div>
        </motion.div>

        {/* Feature Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-32">
          {[
            { 
              icon: <Brain className="text-violet-500" />, 
              title: "AI Personalization", 
              desc: "Learns your study habits and preferred learning style (Visual, Text, or Practice)." 
            },
            { 
              icon: <Zap className="text-amber-500" />, 
              title: "Adaptive Quizzes", 
              desc: "Generates real-time quizzes that adjust difficulty based on your previous performance." 
            },
            { 
              icon: <TrendingUp className="text-emerald-500" />, 
              title: "Weak Area Tracking", 
              desc: "Dynamic identification of topics you struggle with, ensuring you focus on what matters." 
            }
          ].map((feature, idx) => (
            <motion.div 
              key={idx}
              whileHover={{ y: -10 }}
              className="glass-card p-8 text-left hover:border-violet-500/30 transition-all cursor-default"
            >
              <div className="p-3 bg-white/5 rounded-2xl w-fit mb-6">
                {feature.icon}
              </div>
              <h3 className="text-xl font-bold mb-3">{feature.title}</h3>
              <p className="text-gray-400 leading-relaxed">{feature.desc}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Decorative background elements */}
      <div className="fixed top-0 left-0 w-full h-full -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-[10%] left-[10%] w-96 h-96 bg-violet-600/10 rounded-full blur-[120px]" />
        <div className="absolute bottom-[10%] right-[10%] w-96 h-96 bg-blue-600/10 rounded-full blur-[120px]" />
      </div>
    </div>
  );
};

export default LandingPage;
