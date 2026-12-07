import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, RefreshCw } from 'lucide-react';
import { llm } from '../llm';
import { useTutorStatus } from '../llm/useTutorStatus';
import { useAuth } from '../context/useAuth';
import { store, errorText } from '../data/store';
import { generateStudyPlan } from '@shared/studyPlan.js';

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Today's plan is made on the device from quiz results and kept until tomorrow (or "Recalculate"). */
const StudyPlanPage = () => {
  const { user } = useAuth();
  const tutor = useTutorStatus();
  const tutorReady = tutor.status?.state === 'ready';
  const [plan, setPlan] = useState([]);
  const [done, setDone] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState(null);
  const hoursPerDay = Number(user?.studyHoursPerDay) || 2;

  const build = async (force = false) => {
    try {
      const [weakTopics, analytics, learner, saved] = await Promise.all([
        store.weakTopics({ limit: 5 }),
        store.analytics(),
        store.learnerProfile(),
        store.getSetting('studyPlan.today'),
      ]);
      setProfile({ weakTopics, studyHoursPerDay: hoursPerDay });
      if (!force && saved?.date === todayKey() && saved.tasks?.length) {
        setPlan(saved.tasks);
        setDone(saved.done || []);
        return;
      }
      if (!tutorReady) { setPlan([]); return; }
      const tasks = await generateStudyPlan(llm, {
        weakTopics,
        recentTopics: analytics.recentTopics,
        hoursPerDay,
        styleLabel: learner.confidence > 0 ? learner.labels[learner.primaryStyle] : null,
        course: user?.course || '',
      });
      setPlan(tasks);
      setDone([]);
      await store.setSetting('studyPlan.today', { date: todayKey(), tasks, done: [] });
    } catch (e) {
      console.error('Failed to build plan', e);
      setError(`Could not make a plan: ${errorText(e)}`);
    } finally {
      setLoading(false);
    }
  };

  const hasStatus = Boolean(tutor.status);
  useEffect(() => {
    // Runs after the effect returns, so the plan state updates happen asynchronously.
    if (hasStatus) queueMicrotask(() => build());
  }, [tutorReady, hasStatus]); // eslint-disable-line react-hooks/exhaustive-deps -- rebuild only when the tutor state changes

  const toggleDone = async (i) => {
    const next = done.includes(i) ? done.filter(x => x !== i) : [...done, i];
    setDone(next);
    await store.setSetting('studyPlan.today', { date: todayKey(), tasks: plan, done: next }).catch(() => {});
  };

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const recalc = () => { setLoading(true); setError(''); build(true); };

  return (
    <main className="page-narrow">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-muted">{today}</p>
          <h1 className="page-title mt-0.5">Today's study plan</h1>
          <p className="page-lead">About {profile?.studyHoursPerDay || hoursPerDay} hours, built from your quiz results.</p>
        </div>
        <button type="button" onClick={recalc} disabled={!tutorReady || loading} className="btn-secondary btn-sm">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Make a new plan
        </button>
      </div>

      {profile?.weakTopics?.length > 0 && (
        <p className="notice-info mt-6">
          <span className="font-medium">Focus today:</span> {profile.weakTopics.map(t => t.topic).join(', ')}.
          <span className="text-muted"> These came up as weak spots in your recent quizzes.</span>
        </p>
      )}

      {error && <p role="alert" className="notice-danger mt-6">{error}</p>}

      {loading ? (
        <div className="card mt-6 flex items-center gap-3 p-6 text-sm text-muted">
          <Loader2 size={16} className="animate-spin text-accent" /> Putting today's plan together…
        </div>
      ) : !plan.length && !error && (
        <div className="card mt-6 p-6 text-sm text-muted">
          {tutorReady ? 'No plan yet. Take a quiz or two and the plan will follow your results.' : <>The tutor isn't set up yet. <Link to="/chat" className="font-medium text-accent underline underline-offset-2">Set it up in Tutor</Link> to get a daily plan.</>}
        </div>
      )}

      {!loading && plan.length > 0 && (
        <>
          <p className="mt-8 text-[13px] text-muted">{done.length} of {plan.length} done</p>
          <ol className="card mt-2 divide-y divide-line">
            {plan.map((task, i) => {
              const isDone = done.includes(i);
              return (
                <li key={i} className="flex gap-4 p-4">
                  <button type="button" onClick={() => toggleDone(i)} aria-label={isDone ? 'Mark task not done' : 'Mark task done'} aria-pressed={isDone}
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${isDone ? 'border-accent bg-accent text-accent-ink' : 'border-faint bg-surface hover:border-accent'}`}>
                    {isDone && <Check size={13} strokeWidth={3} />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <h3 className={`font-medium ${isDone ? 'text-muted line-through decoration-faint' : 'text-ink'}`}>{task.task}</h3>
                      <span className="tag">{task.subject}</span>
                    </div>
                    {task.reason && <p className="mt-1 text-sm leading-relaxed text-muted">{task.reason}</p>}
                  </div>
                  <span className="shrink-0 text-[13px] tabular-nums text-muted">{task.time}</span>
                </li>
              );
            })}
          </ol>
          <p className="hint mt-3">The plan stays the same for the rest of today. It changes as your quiz results change.</p>
        </>
      )}
    </main>
  );
};

export default StudyPlanPage;
