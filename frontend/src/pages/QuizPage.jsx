import { useState, useEffect } from 'react';
import api from '../services/api';
import { Brain, CheckCircle2, XCircle, ChevronRight, Loader2, Award, ArrowLeft } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';

import { useLocation } from 'react-router-dom';

const QuizPage = () => {
  const location = useLocation();
  const queryParams = new URLSearchParams(location.search);
  const initialTopic = queryParams.get('topic') || '';
  const initialSubject = queryParams.get('subject') || (initialTopic ? 'Study Material' : '');

  const normalize = (text) => (text || '').trim().toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ');

  const [step, setStep] = useState(initialTopic ? 'loading' : 'setup'); 
  const [subject, setSubject] = useState(initialSubject);
  const [topic, setTopic] = useState(initialTopic);

  useEffect(() => {
    if (initialTopic && initialSubject) {
      startQuiz();
    }
  }, []);

  const [difficulty, setDifficulty] = useState('medium');
  const [fileContext, setFileContext] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [questions, setQuestions] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [showExplanation, setShowExplanation] = useState(false);
  const [score, setScore] = useState(0);

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    setFileLoading(true);
    try {
      const { data } = await api.post('/ai/upload', formData);
      setFileContext(data.text);
    } catch (error) {
      console.error(error);
      alert('Failed to parse file. Please try a different format.');
    } finally {
      setFileLoading(false);
    }
  };

  const startQuiz = async () => {
    if (!subject || !topic) return;
    setStep('loading');
    try {
      const { data } = await api.post('/ai/generate-quiz', { 
        subject, 
        topic, 
        difficulty,
        context: fileContext 
      });
      setQuestions(data);
      setStep('quiz');
      setCurrentIndex(0);
      setAnswers({});
      setShowExplanation(false);
    } catch (error) {
      console.error(error);
      setStep('setup');
      alert('AI failed to generate quiz. Try again.');
    }
  };

  const handleAnswer = (option) => {
    if (showExplanation) return;
    setAnswers({ ...answers, [currentIndex]: option });
    setShowExplanation(true);
  };

  const nextQuestion = () => {
    if (currentIndex < questions.length - 1) {
      setCurrentIndex(currentIndex + 1);
      setShowExplanation(false);
    } else {
      finishQuiz();
    }
  };

  const finishQuiz = async () => {
    let finalScore = 0;
    questions.forEach((q, i) => {
      const selectedIndex = q.options.indexOf(answers[i]);
      if (selectedIndex !== -1 && selectedIndex === q.correctAnswerIndex) finalScore++;
    });
    setScore(finalScore);
    setStep('results');

    // Submit to backend
    try {
      await api.post('/performance', {
        subject,
        topic,
        score: finalScore,
        totalQuestions: questions.length,
        timeSpent: 10, // Assuming 10 mins for now
      });
    } catch (error) {
      console.error('Failed to save score', error);
    }
  };

  if (step === 'setup') return (
    <div className="pt-32 px-6 max-w-2xl mx-auto">
      <div className="glass-card p-8">
        <h2 className="text-3xl font-bold mb-6 flex items-center gap-2">
          <Brain className="text-violet-500" /> AI Quiz Generator
        </h2>
        <div className="space-y-6">
          <div>
            <label className="block text-sm font-medium mb-2">Subject</label>
            <input 
              type="text" 
              className="input-field" 
              placeholder="e.g. World History"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-2">Topic</label>
            <input 
              type="text" 
              className="input-field" 
              placeholder="e.g. Industrial Revolution"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-2">Difficulty</label>
            <div className="grid grid-cols-3 gap-3">
              {['easy', 'medium', 'hard'].map((d) => (
                <button
                  key={d}
                  onClick={() => setDifficulty(d)}
                  className={`py-2 rounded-xl capitalize transition-all ${
                    difficulty === d ? 'bg-violet-600 border-violet-500' : 'bg-white/5 border border-white/10 hover:bg-white/10'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-2">Knowledge Base (Optional)</label>
            <div className={`relative flex items-center justify-center border-2 border-dashed rounded-xl p-4 transition-all ${
              fileContext ? 'border-emerald-500 bg-emerald-500/5' : 'border-white/10 hover:border-violet-500/50'
            }`}>
              {fileLoading ? (
                <div className="flex items-center gap-2 text-violet-400">
                  <Loader2 className="animate-spin" size={18} />
                  <span>Parsing Knowledge...</span>
                </div>
              ) : fileContext ? (
                <div className="flex items-center gap-2 text-emerald-400">
                  <CheckCircle2 size={18} />
                  <span>Knowledge Integrated!</span>
                  <button onClick={() => setFileContext('')} className="ml-2 text-xs text-rose-400 hover:underline">Clear</button>
                </div>
              ) : (
                <div className="text-center">
                  <p className="text-xs text-gray-500 mb-2">Import notes (PDF, DOCX, PPT) to quiz yourself on specific material.</p>
                  <label className="cursor-pointer px-4 py-1.5 bg-white/5 rounded-lg border border-white/10 hover:bg-white/10 transition-all text-sm inline-block">
                    Upload File
                    <input type="file" className="hidden" accept=".pdf,.docx,.txt" onChange={handleFileUpload} />
                  </label>
                </div>
              )}
            </div>
          </div>
          <button onClick={startQuiz} className="btn-primary w-full py-4 mt-4">
            Generate Quiz with AI
          </button>
        </div>
      </div>
    </div>
  );

  if (step === 'loading') return (
    <div className="pt-32 text-center h-screen">
      <Loader2 className="animate-spin mx-auto text-violet-500 mb-4" size={48} />
      <h2 className="text-2xl font-bold">Generating Questions...</h2>
      <p className="text-gray-400 mt-2">Your Adaptive Twin is curating the best material for you.</p>
    </div>
  );

  if (step === 'quiz') {
    const q = questions[currentIndex];
    const selected = answers[currentIndex];

    return (
      <div className="pt-32 px-6 max-w-3xl mx-auto">
        <div className="mb-8 flex justify-between items-end">
          <div>
            <p className="text-violet-400 text-sm font-bold uppercase tracking-wider">
              {subject !== topic ? `${subject} / ` : ''}{topic}
            </p>
            <h2 className="text-xl font-bold mt-1">Question {currentIndex + 1} of {questions.length}</h2>
          </div>
          <div className="bg-white/5 px-4 py-1 rounded-full text-sm">
            Progress: {Math.round(((currentIndex + 1) / questions.length) * 100)}%
          </div>
        </div>

        <div className="glass-card p-8 min-h-[400px] flex flex-col">
          <p className="text-xl leading-relaxed mb-10">{q.question}</p>
          
          <div className="grid grid-cols-1 gap-4 mb-auto">
            {q.options.map((option, i) => (
              <button
                key={i}
                onClick={() => handleAnswer(option)}
                className={`p-4 rounded-xl text-left border transition-all ${
                  selected === option 
                    ? (i === q.correctAnswerIndex ? 'bg-emerald-500/10 border-emerald-500' : 'bg-rose-500/10 border-rose-500')
                    : (showExplanation && i === q.correctAnswerIndex ? 'bg-emerald-500/10 border-emerald-500' : 'bg-white/5 border-white/10 hover:bg-white/10')
                }`}
              >
                <div className="flex justify-between items-center">
                  <span>{option}</span>
                  {showExplanation && i === q.correctAnswerIndex && <CheckCircle2 className="text-emerald-500" size={20} />}
                  {showExplanation && selected === option && i !== q.correctAnswerIndex && <XCircle className="text-rose-500" size={20} />}
                </div>
              </button>
            ))}
          </div>

          <AnimatePresence>
            {showExplanation && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-8 p-4 bg-violet-600/10 border border-violet-500/30 rounded-xl"
              >
                <p className="text-sm font-bold text-violet-400 mb-1">Explanation</p>
                <p className="text-sm text-gray-300">{q.explanation}</p>
                <button onClick={nextQuestion} className="btn-primary w-full mt-4 flex items-center justify-center gap-2">
                  {currentIndex < questions.length - 1 ? 'Next Question' : 'View Results'} <ChevronRight size={18} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  if (step === 'results') return (
    <div className="pt-32 px-6 max-w-2xl mx-auto text-center">
      <motion.div 
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="glass-card p-12"
      >
        <div className="bg-violet-600/20 w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-6">
          <Award size={48} className="text-violet-400" />
        </div>
        <h2 className="text-4xl font-bold mb-2">Quiz Completed!</h2>
        <p className="text-gray-400 mb-8">Great job on finishing the {subject} quiz.</p>
        
        <div className="grid grid-cols-2 gap-4 mb-10">
          <div className="p-6 bg-white/5 rounded-2xl">
            <p className="text-sm text-gray-400">Score</p>
            <p className="text-3xl font-bold">{score} / {questions.length}</p>
          </div>
          <div className="p-6 bg-white/5 rounded-2xl">
            <p className="text-sm text-gray-400">Accuracy</p>
            <p className="text-3xl font-bold">{Math.round((score / questions.length) * 100)}%</p>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <Link to="/dashboard" className="btn-primary w-full py-4 text-lg">Back to Dashboard</Link>
          <button onClick={() => setStep('setup')} className="text-gray-400 hover:text-white transition-colors">Take another quiz</button>
        </div>
      </motion.div>
    </div>
  );
};

export default QuizPage;
