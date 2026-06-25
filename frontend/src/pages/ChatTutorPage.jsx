import { useState, useRef, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { generateImageFromPrompt } from '../services/imageService';
import {
  Send, User, Brain, Sparkles, Trash2, Paperclip,
  Plus, MessageSquare, ChevronLeft, ChevronRight,
  Clock, Search, BarChart3, RotateCcw
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import VisualGenerator from '../components/visualization/VisualGenerator';

const Loader2 = ({ className, size }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
  </svg>
);

const ChatTutorPage = () => {
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [currentSessionId, setCurrentSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState('');
  const [fileContext, setFileContext] = useState('');
  const [documentSessionId, setDocumentSessionId] = useState(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const messagesEndRef = useRef(null);

  useEffect(() => { fetchSessions(); }, []);

  useEffect(() => {
    if (currentSessionId) {
      fetchMessages(currentSessionId);
    } else {
      setMessages([{
        role: 'assistant',
        content: "Hello! I'm your Adaptive Study Twin. Choose a session or start a new one to begin learning."
      }]);
    }
  }, [currentSessionId]);

  const fetchSessions = async () => {
    try {
      const { data } = await api.get('/chat/sessions');
      setSessions(data);
      if (data.length > 0 && !currentSessionId) setCurrentSessionId(data[0]._id);
    } catch (err) {
      console.error('Failed to fetch sessions', err);
    }
  };

  const fetchMessages = async (id) => {
    setLoading(true);
    try {
      const { data } = await api.get(`/chat/sessions/${id}/messages`);
      setMessages(data.length > 0
        ? data
        : [{ role: 'assistant', content: "New session started. What would you like to study today?" }]
      );
    } catch (err) {
      console.error('Failed to fetch messages', err);
    } finally {
      setLoading(false);
    }
  };

  const createNewSession = async () => {
    try {
      const { data } = await api.post('/chat/sessions', { title: 'New Study Session' });
      setSessions(prev => [data, ...prev]);
      setCurrentSessionId(data._id);
    } catch (err) {
      console.error('Failed to create session', err);
    }
  };

  const deleteSession = async (id, e) => {
    e.stopPropagation();
    if (!window.confirm('Delete this conversation?')) return;
    try {
      await api.delete(`/chat/sessions/${id}`);
      setSessions(prev => prev.filter(s => s._id !== id));
      if (currentSessionId === id) setCurrentSessionId(null);
    } catch (err) {
      console.error('Failed to delete session', err);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    setFileLoading(true);
    try {
      const { data } = await api.post('/ai/upload', formData);
      setFileContext(data.text);
      setDocumentSessionId(data.sessionId);
    } catch (err) {
      alert('Failed to parse file. Please ensure it is a valid PDF, DOCX, PPTX, or Image.');
    } finally {
      setFileLoading(false);
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const [nextTopicSuggestion, setNextTopicSuggestion] = useState(null);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!input.trim() || loading) return;

    setLoading(true);
    setNextTopicSuggestion(null);

    try {
      let sessionId = currentSessionId;
      if (!sessionId) {
        const { data } = await api.post('/chat/sessions', { title: input.substring(0, 30) });
        sessionId = data._id;
        setCurrentSessionId(sessionId);
        setSessions(prev => [data, ...prev]);
      }

      const currentInput = input;
      setInput('');
      setMessages(prev => [...prev, { role: 'user', content: currentInput }]);
      setLoadingStatus('Academic Assistant is thinking...');

      // --- PIPELINE A: TEXT RESPONSE ---
      const { data: chatData } = await api.post('/ai/chat', {
        message: currentInput,
        history: messages.map(m => ({ role: m.role, content: m.content })),
        context: fileContext,
        sessionId,
      });

      // Update UI with text immediately
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: chatData.message,
        visual: null,
        visualLoading: true // Show loading state for diagram
      }]);

      setLoading(false); 

      // --- PIPELINE B: ASYNC VISUALIZATION ---
      const fetchVisual = async () => {
        try {
          const { data: visualData } = await api.post('/ai/visualize', {
            topic: currentInput,
            context: chatData.message.substring(0, 500)
          });

          setMessages(prev => {
            const newMessages = [...prev];
            const lastMsg = newMessages[newMessages.length - 1];
            if (lastMsg && lastMsg.role === 'assistant') {
              lastMsg.visual = visualData;
              lastMsg.visualLoading = false;
            }
            return newMessages;
          });
        } catch (vErr) {
          console.warn('[Visualization Engine] Schema generation skipped or failed.');
          setMessages(prev => {
            const newMessages = [...prev];
            const lastMsg = newMessages[newMessages.length - 1];
            if (lastMsg && lastMsg.role === 'assistant') {
              lastMsg.visualLoading = false;
            }
            return newMessages;
          });
        }
      };

      // Start visual generation in background (don't await)
      fetchVisual();

      // Rename session if it's new
      const currentSession = sessions.find(s => s._id === sessionId);
      if (currentSession?.title === 'New Study Session') {
        const newTitle = currentInput.substring(0, 30);
        await api.put(`/chat/sessions/${sessionId}`, { title: newTitle });
        setSessions(prev => prev.map(s =>
          s._id === sessionId ? { ...s, title: newTitle } : s
        ));
      }

    } catch (err) {
      console.error(err);
      const errMsg = err.response?.data?.message || "Sorry, I had trouble connecting. Please try again.";
      setMessages(prev => [...prev, { role: 'assistant', content: errMsg }]);
    } finally {
      setLoading(false);
      setLoadingStatus('');
    }
  };

  const filteredSessions = sessions.filter(s =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="pt-16 h-screen bg-[#020617] flex overflow-hidden">

      {/* Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarOpen ? 320 : 0, opacity: sidebarOpen ? 1 : 0 }}
        className="bg-[#0f172a] border-r border-white/5 flex flex-col h-full overflow-hidden relative z-20"
      >
        <div className="p-4 border-b border-white/5 flex items-center justify-between">
          <h2 className="font-bold text-sm tracking-widest uppercase text-gray-500">History</h2>
          <button
            onClick={createNewSession}
            className="p-2 bg-violet-600 hover:bg-violet-700 rounded-lg transition-colors"
          >
            <Plus size={16} />
          </button>
        </div>

        <div className="p-3">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 text-gray-500" size={14} />
            <input
              type="text"
              placeholder="Search chats..."
              className="w-full bg-white/5 border border-white/10 rounded-lg pl-9 pr-4 py-2 text-xs focus:outline-none focus:border-violet-500"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredSessions.map((session) => (
            <div
              key={session._id}
              onClick={() => setCurrentSessionId(session._id)}
              className={`p-3 rounded-xl cursor-pointer flex items-center justify-between group transition-all ${currentSessionId === session._id
                ? 'bg-violet-600/20 border border-violet-500/30'
                : 'hover:bg-white/5 border border-transparent'
                }`}
            >
              <div className="flex items-center gap-3 overflow-hidden">
                <MessageSquare
                  size={16}
                  className={currentSessionId === session._id ? 'text-violet-400' : 'text-gray-500'}
                />
                <span className={`text-sm truncate ${currentSessionId === session._id ? 'text-white font-medium' : 'text-gray-400'
                  }`}>
                  {session.title}
                </span>
              </div>
              <button
                onClick={(e) => deleteSession(session._id, e)}
                className="opacity-0 group-hover:opacity-100 p-1 hover:text-rose-500 transition-all"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <div className="p-4 border-t border-white/5 bg-black/20">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-violet-600 flex items-center justify-center font-bold text-xs uppercase">
              {user?.name?.substring(0, 2)}
            </div>
            <div className="overflow-hidden">
              <p className="text-sm font-bold truncate">{user?.name}</p>
              <p className="text-[10px] text-gray-500 uppercase tracking-widest">Premium Plan</p>
            </div>
          </div>
        </div>
      </motion.aside>

      {/* Sidebar Toggle */}
      <button
        onClick={() => setSidebarOpen(!sidebarOpen)}
        className="fixed top-1/2 -translate-y-1/2 z-30 p-1 bg-[#0f172a] border border-white/10 rounded-r-xl text-gray-500 hover:text-white transition-all shadow-xl"
        style={{ left: sidebarOpen ? 320 : 0 }}
      >
        {sidebarOpen ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
      </button>

      {/* Main Chat */}
      <main className="flex-1 flex flex-col relative bg-[#020617]">

        {/* Header */}
        <header className="p-4 border-b border-white/5 flex items-center justify-between bg-[#020617]/80 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-violet-600/20 rounded-xl">
              <Brain size={24} className="text-violet-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold flex items-center gap-2">
                Adaptive <span className="gradient-text">Study Twin</span>
              </h1>
              <p className="text-[10px] text-gray-500 uppercase tracking-widest font-bold">
                {currentSessionId
                  ? sessions.find(s => s._id === currentSessionId)?.title
                  : 'Select a session'}
              </p>
            </div>
          </div>
          <div className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-bold text-emerald-400 flex items-center gap-1">
            <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
            LIVE ANALYSIS
          </div>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8 scrollbar-hide">
          <AnimatePresence>
            {messages.map((m, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex gap-6 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}
              >
                <div className={`w-10 h-10 rounded-2xl shrink-0 flex items-center justify-center border shadow-xl ${m.role === 'user'
                  ? 'bg-violet-600 border-violet-500 text-white'
                  : 'bg-[#1e293b] border-white/5 text-emerald-400'
                  }`}>
                  {m.role === 'user' ? <User size={20} /> : <Brain size={20} />}
                </div>

                <div className="max-w-[75%] space-y-4">
                  <div className={`p-5 rounded-3xl shadow-2xl ${m.role === 'user'
                    ? 'bg-violet-600 text-white rounded-tr-none'
                    : 'bg-[#1e293b] text-gray-200 rounded-tl-none border border-white/5'
                    }`}>
                    {m.content && (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">
                        {m.content
                          .replace(/<visual_json>[\s\S]*?<\/visual_json>/gi, '')
                          .replace(/```(?:json)?\s*\{[\s\S]*?type["']\s*:\s*["'][^"']+["'][\s\S]*?\}\s*```/gi, '')
                          .replace(/\{[\s\S]*?type["']\s*:\s*["'][^"']+["'][\s\S]*?\}/gi, '')
                          .replace(/```(?:json)?\s*```/gi, '')
                          .trim()}
                      </p>
                    )}
                  </div>

                  {/* Programmatic Visualization */}
                  {m.visualLoading && (
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="w-full h-[300px] bg-white/5 rounded-3xl border border-dashed border-white/20 flex flex-col items-center justify-center gap-4 mt-4 overflow-hidden relative"
                    >
                      <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent animate-shimmer" />
                      <RotateCcw className="w-8 h-8 text-violet-400/50 animate-spin" />
                      <p className="text-[10px] text-gray-500 uppercase tracking-widest font-bold">Constructing Structural Diagram...</p>
                    </motion.div>
                  )}

                  {m.visual && (
                    <VisualGenerator visual={m.visual} />
                  )}

                  {/* Quiz Trigger */}
                  {m.role === 'assistant' && (m.content?.toLowerCase().includes('quiz') || m.content?.toLowerCase().includes('next topic') || nextTopicSuggestion) && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-4"
                    >
                      <button
                        onClick={() => {
                          const topic = nextTopicSuggestion || sessions.find(s => s._id === currentSessionId)?.title || "Current Lesson";
                          const subject = sessions.find(s => s._id === currentSessionId)?.title || "Adaptive Study";
                          window.location.href = `/quiz?topic=${encodeURIComponent(topic)}&subject=${encodeURIComponent(subject)}`;
                        }}
                        className="flex items-center gap-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-bold shadow-lg shadow-emerald-900/20 transition-all group"
                      >
                        <BarChart3 className="w-5 h-5 group-hover:scale-110 transition-transform" />
                        Start Knowledge Check: {nextTopicSuggestion || "Current Topic"}
                      </button>
                    </motion.div>
                  )}

                  {/* Image Display (Fallback) */}
                  {m.imageUrl && (
                    <motion.div
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="rounded-3xl overflow-hidden border border-white/10 shadow-2xl relative group max-w-md bg-white/5 p-2"
                    >
                      <img
                        src={m.imageUrl}
                        alt="AI Visual"
                        className="w-full h-auto rounded-2xl group-hover:scale-[1.02] transition-transform duration-700"
                        onLoad={() => console.log('✅ Image loaded:', m.imageUrl)}
                        onError={(e) => {
                          console.error('❌ Image failed:', m.imageUrl);
                          if (!e.target.dataset.retried && m.imageUrl.startsWith('http')) {
                            e.target.dataset.retried = 'true';
                            e.target.src = m.imageUrl + (m.imageUrl.includes('?') ? '&' : '?') + 't=' + Date.now();
                          } else {
                            e.target.parentElement.style.display = 'none';
                          }
                        }}
                      />
                      <div className="absolute top-4 right-4 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full flex items-center gap-2 border border-white/20 shadow-xl z-10">
                        <div className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                        <span className="text-[10px] font-bold text-white tracking-widest uppercase">
                          {m.imageUrl && m.imageUrl.startsWith('data:') ? 'Source: Document' : 'Source: Web'}
                        </span>
                      </div>
                    </motion.div>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>

          {/* Loading indicator */}
          {loading && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex gap-6"
            >
              <div className="w-10 h-10 rounded-2xl bg-[#1e293b] border border-white/5 flex items-center justify-center text-emerald-400">
                <Brain size={20} className="animate-pulse" />
              </div>
              <div className="bg-[#1e293b] p-5 rounded-3xl rounded-tl-none border border-white/5 flex items-center gap-4">
                <div className="flex gap-1.5">
                  {[0, 0.2, 0.4].map((delay, i) => (
                    <motion.div
                      key={i}
                      animate={{ scale: [1, 1.5, 1] }}
                      transition={{ repeat: Infinity, duration: 1, delay }}
                      className="w-2 h-2 bg-violet-400 rounded-full"
                    />
                  ))}
                </div>
                <span className="text-xs text-gray-500 font-medium italic">{loadingStatus}</span>
              </div>
            </motion.div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Footer */}
        <footer className="p-6 bg-gradient-to-t from-[#020617] to-transparent">
          <div className="max-w-4xl mx-auto relative">

            {fileContext && (
              <div className="absolute -top-12 left-0 right-0 px-4 py-2 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex justify-between items-center text-xs text-emerald-400 backdrop-blur-md">
                <span className="flex items-center gap-2">
                  <Paperclip size={14} /> Knowledge Source: Active Document
                </span>
                <button onClick={() => setFileContext('')} className="hover:text-rose-400">
                  Remove
                </button>
              </div>
            )}

            <form onSubmit={handleSend} className="relative group">
              <div className="absolute inset-0 bg-violet-600/20 blur-2xl group-focus-within:bg-violet-600/40 transition-all duration-500 rounded-full -z-10" />
              <div className="flex items-center gap-2 bg-[#1e293b] border border-white/10 rounded-[2rem] p-2 pr-4 shadow-2xl group-focus-within:border-violet-500/50 transition-all">
                <label className="p-3 text-gray-500 hover:text-white cursor-pointer transition-colors">
                  {fileLoading
                    ? <Loader2 size={20} className="animate-spin" />
                    : <Paperclip size={20} />}
                  <input type="file" className="hidden" onChange={handleFileUpload} />
                </label>
                <input
                  type="text"
                  placeholder="Ask your study twin anything..."
                  className="flex-1 bg-transparent py-4 px-2 text-sm focus:outline-none"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={loading}
                />
                <button
                  type="submit"
                  disabled={!input.trim() || loading}
                  className="w-12 h-12 bg-violet-600 rounded-full flex items-center justify-center hover:bg-violet-500 hover:scale-105 active:scale-95 disabled:opacity-50 disabled:grayscale transition-all shadow-lg"
                >
                  <Send size={20} />
                </button>
              </div>
            </form>

            <div className="flex justify-center mt-4 gap-6 text-[9px] text-gray-600 uppercase tracking-[0.2em] font-black">
              <span className="flex items-center gap-2">
                <Sparkles size={10} className="text-amber-500" /> Puter AI V2
              </span>
              <span className="flex items-center gap-2">
                <Clock size={10} /> Real-time Memory
              </span>
            </div>
          </div>
        </footer>

      </main>
    </div>
  );
};

export default ChatTutorPage;