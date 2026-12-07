import { useState, useEffect, useRef } from 'react';
import { CheckCircle2, XCircle, ChevronRight, Loader2, X, Upload } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { llm } from '../llm';
import { useTutorStatus } from '../llm/useTutorStatus';
import { store, errorText } from '../data/store';
import { ACCEPTED_FILES } from '../data/parseFile';
import { uploadFiles } from '../data/uploads';
import NotesLibrary from '../components/NotesLibrary';
import { generateQuiz } from '@shared/quiz.js';

const QuizPage = () => {
  const location = useLocation();
  const queryParams = new URLSearchParams(location.search);
  const initialTopic = queryParams.get('topic') || '';
  const initialSubject = queryParams.get('subject') || (initialTopic ? 'Study Material' : '');
  const docParam = queryParams.get('docs') || queryParams.get('doc') || '';
  const initialDocIds = docParam.split(',').filter(Boolean);

  const tutor = useTutorStatus();
  const tutorReady = tutor.status?.state === 'ready';
  const [step, setStep] = useState('setup');
  const [subject, setSubject] = useState(initialSubject);
  const [topic, setTopic] = useState(initialTopic);
  const [difficulty, setDifficulty] = useState('medium');
  const [docs, setDocs] = useState([]); // [{id, name}]: quiz from these notes
  const [docsLoaded, setDocsLoaded] = useState(initialDocIds.length === 0);
  const [fileLoading, setFileLoading] = useState(null);
  const [uploadErrors, setUploadErrors] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState({}); // question index -> selected option index
  const [showExplanation, setShowExplanation] = useState(false);
  const [result, setResult] = useState(null); // {correct, total, percent}
  const [error, setError] = useState('');
  const startedAt = useRef(0);
  const abortRef = useRef(null);
  const autoStarted = useRef(false);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    const ids = docParam.split(',').filter(Boolean);
    if (!ids.length) return;
    store.listDocuments()
      .then(all => setDocs(all.filter(d => ids.includes(d.id)).map(d => ({ id: d.id, name: d.name }))))
      .catch(() => {})
      .finally(() => setDocsLoaded(true));
  }, [docParam]);

  const addDocs = (list) => setDocs(prev => [...prev, ...list.filter(d => !prev.some(p => p.id === d.id)).map(d => ({ id: d.id, name: d.name }))]);

  const handleFileUpload = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    setFileLoading({ index: 0, total: files.length, name: files[0].name });
    try {
      const { added, failed } = await uploadFiles(files, { onProgress: setFileLoading });
      addDocs(added);
      setUploadErrors(failed);
    } finally {
      setFileLoading(null);
    }
  };

  const startQuiz = async () => {
    if (!subject || !topic || !tutorReady) return;
    setStep('loading');
    setError('');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let notes = '';
      if (docs.length) {
        const found = await store.searchNotes(`${topic} ${subject}`, { documentIds: docs.map(d => d.id), k: docs.length > 1 ? 6 : 5, maxChars: 4500 });
        notes = found.text;
      }
      const weak = (await store.weakTopics({ limit: 3 })).map(t => t.topic);
      const qs = await generateQuiz(llm, { subject, topic, difficulty, notes, weakTopics: weak }, { signal: controller.signal });
      setQuestions(qs);
      setCurrentIndex(0);
      setAnswers({});
      setShowExplanation(false);
      setResult(null);
      startedAt.current = Date.now();
      setStep('quiz');
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error(err);
      setError(`The tutor could not make a quiz: ${errorText(err)}. Please try again.`);
      setStep('setup');
    }
  };

  // Coming from the chat's "Knowledge Check" button: start straight away once the tutor is ready.
  useEffect(() => {
    if (initialTopic && initialSubject && tutorReady && !autoStarted.current && docsLoaded) {
      autoStarted.current = true;
      startQuiz();
    }
  }, [tutorReady, docsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps -- run once when ready

  const handleAnswer = (optionIndex) => {
    if (showExplanation) return;
    setAnswers({ ...answers, [currentIndex]: optionIndex });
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
    const answerList = questions.map((_, i) => (Number.isInteger(answers[i]) ? answers[i] : null));
    try {
      const saved = await store.saveQuizAttempt({
        subject, topic, difficulty, documentIds: docs.map(d => d.id), questions, answers: answerList,
        timeSpentSec: Math.round((Date.now() - startedAt.current) / 1000),
      });
      setResult(saved);
    } catch (err) {
      console.error('Failed to save score', err);
      const correct = questions.filter((q, i) => answerList[i] === q.correctAnswerIndex).length;
      setResult({ correct, total: questions.length, percent: Math.round((correct / questions.length) * 100), unsaved: true });
    }
    setStep('results');
  };

  const where = docs.length ? ` from ${docs.length > 1 ? `${docs.length} documents` : docs[0].name}` : '';

  if (step === 'setup') return (
    <main className="page-narrow">
      <h1 className="page-title">Quiz yourself</h1>
      <p className="page-lead">Five questions written on this computer. Use your own notes to keep them on what you're studying.</p>

      {!tutorReady && (
        <p className="notice-warn mt-6">
          {tutor.status?.state === 'loading' ? 'The tutor is starting up…' : <>The tutor isn't set up yet. <Link to="/chat" className="font-medium underline underline-offset-2">Set it up in Tutor</Link> first.</>}
        </p>
      )}
      {error && <p role="alert" className="notice-danger mt-6">{error}</p>}

      <form className="card mt-6 space-y-5 p-6" onSubmit={(e) => { e.preventDefault(); startQuiz(); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="quiz-subject">Subject</label>
            <input id="quiz-subject" type="text" className="input" placeholder="World history" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="quiz-topic">Topic</label>
            <input id="quiz-topic" type="text" className="input" placeholder="The Industrial Revolution" value={topic} onChange={(e) => setTopic(e.target.value)} />
          </div>
        </div>

        <fieldset>
          <legend className="label">Difficulty</legend>
          <div className="inline-flex rounded-md border border-line bg-subtle p-0.5" role="radiogroup" data-testid="difficulty">
            {['easy', 'medium', 'hard'].map((d) => (
              <button key={d} type="button" role="radio" aria-checked={difficulty === d} onClick={() => setDifficulty(d)}
                className={`rounded px-4 py-1.5 text-sm capitalize transition-colors ${difficulty === d ? 'bg-surface font-medium text-ink shadow-card' : 'text-muted hover:text-ink'}`}>
                {d}
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <p className="label">Your notes <span className="font-normal text-muted">(optional)</span></p>
          {docs.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5" data-testid="quiz-notes">
              {docs.map(d => (
                <span key={d.id} className="chip">
                  <span className="truncate" title={d.name}>{d.name}</span>
                  <button type="button" onClick={() => setDocs(prev => prev.filter(x => x.id !== d.id))} aria-label={`Remove ${d.name}`} className="icon-btn h-5 w-5"><X size={12} /></button>
                </span>
              ))}
            </div>
          )}
          {fileLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Loader2 className="animate-spin" size={15} />
              Reading {fileLoading.total > 1 ? `file ${fileLoading.index + 1} of ${fileLoading.total}: ` : ''}{fileLoading.name}…
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-secondary btn-sm cursor-pointer">
                <Upload size={14} /> {docs.length ? 'Add more files' : 'Upload files'}
                <input type="file" multiple className="hidden" accept={ACCEPTED_FILES} onChange={handleFileUpload} aria-label="Upload notes files" />
              </label>
              <NotesLibrary attachedIds={docs.map(d => d.id)} onAttach={addDocs} variant="button" />
              {!docs.length && <span className="hint">PDF, Word or text files.</span>}
            </div>
          )}
          {uploadErrors.map(f => <p key={f.name} className="error-text mt-2">Could not read "{f.name}": {f.error}</p>)}
        </div>

        <div className="border-t border-line pt-5">
          <button type="submit" disabled={!tutorReady || !subject || !topic} className="btn-primary btn-lg">
            Make my quiz
          </button>
        </div>
      </form>
    </main>
  );

  if (step === 'loading') return (
    <main className="page-narrow">
      <div className="card flex flex-col items-center px-6 py-16 text-center">
        <Loader2 className="animate-spin text-accent" size={28} />
        <h1 className="section-title mt-4">Writing your questions…</h1>
        <p className="mt-1 max-w-sm text-sm text-muted">Five questions on {topic}{where}. This usually takes under a minute.</p>
        <button type="button" onClick={() => { abortRef.current?.abort(); setStep('setup'); }} className="btn-ghost btn-sm mt-6">Cancel</button>
      </div>
    </main>
  );

  if (step === 'quiz') {
    const q = questions[currentIndex];
    const selected = answers[currentIndex];
    const optionClass = (i) => {
      if (!showExplanation) return 'border-line bg-surface hover:border-faint hover:bg-subtle';
      if (i === q.correctAnswerIndex) return 'border-ok bg-ok-soft';
      if (i === selected) return 'border-danger bg-danger-soft';
      return 'border-line bg-surface opacity-60';
    };

    return (
      <main className="page-narrow">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-muted">{subject !== topic ? `${subject} · ` : ''}{topic}</p>
            <h1 className="mt-0.5 text-sm font-medium">Question {currentIndex + 1} of {questions.length}</h1>
          </div>
          <div className="flex gap-1" aria-hidden="true">
            {questions.map((_, i) => (
              <span key={i} className={`h-1.5 w-6 rounded-full ${i < currentIndex || (i === currentIndex && showExplanation) ? 'bg-accent' : i === currentIndex ? 'bg-accent/40' : 'bg-line'}`} />
            ))}
          </div>
        </div>

        <div className="card p-6">
          <p className="font-serif text-xl leading-snug">{q.question}</p>
          <div className="mt-6 space-y-2" data-testid="options">
            {q.options.map((option, i) => (
              <button key={i} type="button" onClick={() => handleAnswer(i)} disabled={showExplanation && i !== selected && i !== q.correctAnswerIndex}
                className={`flex w-full items-center gap-3 rounded-md border px-4 py-3 text-left text-[15px] transition-colors ${optionClass(i)}`}>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-line bg-surface text-xs font-medium text-muted">{String.fromCharCode(65 + i)}</span>
                <span className="flex-1">{option}</span>
                {showExplanation && i === q.correctAnswerIndex && <CheckCircle2 className="text-ok" size={18} aria-label="Correct answer" />}
                {showExplanation && selected === i && i !== q.correctAnswerIndex && <XCircle className="text-danger" size={18} aria-label="Your answer" />}
              </button>
            ))}
          </div>

          {showExplanation && (
            <div className="mt-6 border-t border-line pt-5">
              <p className={`text-sm font-medium ${selected === q.correctAnswerIndex ? 'text-ok' : 'text-danger'}`}>
                {selected === q.correctAnswerIndex ? 'Correct.' : 'Not quite.'}
              </p>
              <p className="mt-1 text-[15px] leading-relaxed text-ink">{q.explanation}</p>
              <button type="button" onClick={nextQuestion} className="btn-primary mt-5">
                {currentIndex < questions.length - 1 ? 'Next question' : 'See results'} <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>
      </main>
    );
  }

  if (step === 'results') return (
    <main className="page-narrow">
      <p className="text-[13px] text-muted">{subject !== topic ? `${subject} · ` : ''}{topic}</p>
      <h1 className="page-title mt-0.5">Quiz finished</h1>
      {result?.unsaved && <p className="error-text mt-2">This result could not be saved on this computer.</p>}

      <div className="card mt-6 grid grid-cols-2 divide-x divide-line">
        <div className="p-5">
          <p className="stat-label">Score</p>
          <p className="stat-value" data-testid="score">{result?.correct} / {result?.total}</p>
        </div>
        <div className="p-5">
          <p className="stat-label">Accuracy</p>
          <p className="stat-value" data-testid="accuracy">{result?.percent}%</p>
        </div>
      </div>

      <div className="mt-6 space-y-2">
        {questions.map((q, i) => {
          const right = answers[i] === q.correctAnswerIndex;
          return (
            <div key={i} className="flex gap-3 text-sm">
              {right ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-ok" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-danger" />}
              <p><span className="text-ink">{q.question}</span>{!right && <span className="block text-muted">Answer: {q.options[q.correctAnswerIndex]}</span>}</p>
            </div>
          );
        })}
      </div>

      <div className="mt-8 flex flex-wrap gap-2">
        <button type="button" onClick={() => setStep('setup')} className="btn-primary">Take another quiz</button>
        <Link to="/dashboard" className="btn-secondary">See your progress</Link>
      </div>
    </main>
  );
};

export default QuizPage;
