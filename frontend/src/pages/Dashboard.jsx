import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { ChevronRight, Loader2, MessageSquare } from 'lucide-react';
import { store } from '../data/store';
import LearningStyleCard from '../components/LearningStyleCard';

const v = (name) => `rgb(var(--${name}))`;
const quizLink = (t) => `/quiz?topic=${encodeURIComponent(t.topic)}&subject=${encodeURIComponent(t.subject || t.topic)}`;
const minutes = (m) => (m >= 120 ? `${Math.round(m / 6) / 10} h` : `${m} min`);

/** Progress: real numbers from this computer's SQLite store only. */
const Dashboard = () => {
  const [analytics, setAnalytics] = useState(null);
  const [weakTopics, setWeakTopics] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    Promise.all([store.analytics(), store.weakTopics({ limit: 5 }), store.listSessions()])
      .then(([a, w, s]) => { setAnalytics(a); setWeakTopics(w); setSessions(s); })
      .catch((e) => { console.error('Failed to load progress', e); setFailed(true); })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return (
    <main className="page">
      <p className="flex items-center gap-2 text-sm text-muted"><Loader2 size={15} className="animate-spin" /> Loading your progress…</p>
    </main>
  );

  const quizzes = analytics?.totalQuizzes || 0;
  const subjects = Object.entries(analytics?.subjectBreakdown || {}).map(([name, d]) => ({
    name, accuracy: Math.round(d.totalAccuracy / d.count), quizzes: d.count,
  }));
  const stats = [
    { label: 'Quizzes taken', value: quizzes },
    { label: 'Average score', value: quizzes ? `${Math.round(analytics.averageAccuracy || 0)}%` : '–' },
    { label: 'Time on quizzes', value: minutes(analytics?.totalTimeSpent || 0) },
    { label: 'Days in a row', value: analytics?.streak || 0 },
  ];

  return (
    <main className="page">
      <h1 className="page-title">Your progress</h1>
      <p className="page-lead">Everything here is worked out from your own quizzes and chats, on this computer.</p>
      {failed && <p role="alert" className="notice-danger mt-6">Could not load your progress. Try reopening the app.</p>}

      <div className="card mt-8 grid grid-cols-2 divide-line md:grid-cols-4 md:divide-x [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(-n+2)]:border-line md:[&>*:nth-child(-n+2)]:border-b-0">
        {stats.map((s) => (
          <div key={s.label} className="p-5">
            <p className="stat-label">{s.label}</p>
            <p className="stat-value">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-8">
          <section>
            <h2 className="section-title">Scores by subject</h2>
            <div className="card mt-3 p-5">
              {subjects.length ? (
                <div className="h-60 w-full" data-testid="subject-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={subjects} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
                      <CartesianGrid stroke={v('line')} vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: v('muted'), fontSize: 12 }} tickLine={false} axisLine={{ stroke: v('line') }} />
                      <YAxis domain={[0, 100]} unit="%" tick={{ fill: v('muted'), fontSize: 12 }} tickLine={false} axisLine={false} />
                      <Tooltip cursor={{ fill: v('subtle') }} formatter={(val) => [`${val}%`, 'Average score']}
                        contentStyle={{ backgroundColor: v('surface'), border: `1px solid ${v('line')}`, borderRadius: 6, fontSize: 12, color: v('ink') }} />
                      <Bar dataKey="accuracy" fill={v('accent')} radius={[3, 3, 0, 0]} maxBarSize={40} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-sm text-muted">No quizzes yet. <Link to="/quiz" className="font-medium text-accent underline underline-offset-2">Take your first one</Link> and your scores will show up here.</p>
              )}
            </div>
          </section>

          <section>
            <div className="flex items-baseline justify-between">
              <h2 className="section-title">Recent chats</h2>
              {sessions.length > 5 && <Link to="/chat" className="text-[13px] text-muted hover:text-ink">All chats</Link>}
            </div>
            {sessions.length ? (
              <ul className="card mt-3 divide-y divide-line" data-testid="recent-chats">
                {sessions.slice(0, 5).map((s) => (
                  <li key={s._id}>
                    <Link to={`/chat?session=${encodeURIComponent(s._id)}`} className="group flex items-center gap-3 px-4 py-3 text-ink no-underline hover:bg-subtle">
                      <MessageSquare size={15} className="shrink-0 text-faint" />
                      <span className="flex-1 truncate text-sm">{s.title}</span>
                      <span className="shrink-0 text-[13px] text-muted">{new Date(s.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                      <ChevronRight size={15} className="shrink-0 text-faint group-hover:text-ink" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="card mt-3 p-5 text-sm text-muted">No chats yet. <Link to="/chat" className="font-medium text-accent underline underline-offset-2">Ask the tutor something</Link>.</p>
            )}
          </section>
        </div>

        <aside className="space-y-8">
          <section>
            <h2 className="section-title">Needs work</h2>
            <div className="card mt-3">
              {weakTopics.length ? (
                <ul className="divide-y divide-line" data-testid="weak-topics">
                  {weakTopics.map((t) => (
                    <li key={`${t.subject}-${t.topic}`} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{t.topic}</p>
                        {t.subject && t.subject !== t.topic && <p className="truncate text-xs text-muted">{t.subject}</p>}
                      </div>
                      <span className="text-[13px] tabular-nums text-danger">{Math.round(t.lastPercent)}%</span>
                      <Link to={quizLink(t)} className="btn-secondary btn-sm">Practise</Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="p-4 text-sm text-muted">
                  {quizzes ? 'Nothing stands out right now. Try a harder quiz to keep stretching.' : 'Weak spots appear here after a few quizzes.'}
                </p>
              )}
            </div>
          </section>

          <section>
            <h2 className="section-title">How you learn</h2>
            <div className="mt-3"><LearningStyleCard /></div>
          </section>
        </aside>
      </div>
    </main>
  );
};

export default Dashboard;
