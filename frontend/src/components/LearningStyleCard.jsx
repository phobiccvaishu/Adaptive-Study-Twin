import { useEffect, useState } from 'react';
import { store } from '../data/store';

const LABELS = {
  visual: 'Visual',
  textual: 'Reading / notes',
  practical: 'Worked examples',
  analogy: 'Stories & analogies',
  socratic: 'Guided questions',
  stepwise: 'Step-by-step',
};

/**
 * Shows what the study-style model has learned about this student,
 * and offers the onboarding questionnaire while it has little evidence.
 */
const LearningStyleCard = () => {
  const [profile, setProfile] = useState(null);
  const [questions, setQuestions] = useState(null);
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState(false);

  useEffect(() => {
    store.learnerProfile().then(setProfile).catch(() => setError(true));
  }, []);

  const startOnboarding = async () => {
    try {
      setQuestions(await store.onboardingQuestions());
    } catch {
      setError(true);
    }
  };

  const submitOnboarding = async () => {
    setProfile(await store.submitOnboarding(Object.values(answers)));
    setQuestions(null);
  };

  if (error) return null;
  if (!profile) return null;

  if (questions) {
    return (
      <div className="card space-y-5 p-5">
        <h3 className="text-sm font-medium">How do you like to learn?</h3>
        {questions.map(q => (
          <fieldset key={q.id} className="space-y-2">
            <legend className="mb-1 text-[13px] text-ink">{q.question}</legend>
            <div className="grid grid-cols-1 gap-1.5">
              {q.options.map(o => (
                <button key={o.text} type="button" aria-pressed={answers[q.id] === o.style} onClick={() => setAnswers(a => ({ ...a, [q.id]: o.style }))}
                  className={`rounded-md border px-3 py-2 text-left text-[13px] transition-colors ${answers[q.id] === o.style ? 'border-accent bg-accent-soft text-ink' : 'border-line text-muted hover:bg-subtle hover:text-ink'}`}>
                  {o.text}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="flex gap-2">
          <button type="button" disabled={Object.keys(answers).length < questions.length} onClick={submitOnboarding} className="btn-primary btn-sm">
            Save my answers
          </button>
          <button type="button" onClick={() => setQuestions(null)} className="btn-ghost btn-sm">Cancel</button>
        </div>
      </div>
    );
  }

  const ranked = profile.ranking || [];
  const pct = Math.round((profile.confidence || 0) * 100);

  return (
    <div className="card p-5" data-testid="learning-style">
      {profile.interactions > 0 || pct > 0 ? (
        <p className="text-sm">
          You seem to learn best with <span className="font-medium text-accent">{(LABELS[profile.primaryStyle] || profile.primaryStyle).toLowerCase()}</span>.
          <span className="text-muted"> The tutor leans this way when it explains.</span>
        </p>
      ) : (
        <p className="text-sm text-muted">The tutor is still getting to know you. It learns from your lessons, thumbs up/down and quiz scores.</p>
      )}
      <div className="mt-4 space-y-2.5">
        {ranked.map(style => {
          const score = Math.round((profile.scores?.[style] || 0) * 100);
          const top = style === profile.primaryStyle;
          return (
            <div key={style}>
              <div className="mb-1 flex justify-between text-[13px]">
                <span className={top ? 'font-medium text-ink' : 'text-muted'}>{LABELS[style] || style}</span>
                <span className="tabular-nums text-faint">{score}%</span>
              </div>
              <div className="progress"><div className={top ? '' : '!bg-faint/60'} style={{ width: `${score}%` }} /></div>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-muted">
        Based on {profile.interactions} lesson{profile.interactions === 1 ? '' : 's'} · {pct}% sure
      </p>
      {pct < 30 && (
        <button type="button" onClick={startOnboarding} className="btn-secondary btn-sm mt-3">
          Answer 5 quick questions
        </button>
      )}
    </div>
  );
};

export default LearningStyleCard;
