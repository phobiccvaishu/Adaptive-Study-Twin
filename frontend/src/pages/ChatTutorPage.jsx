import { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { llm } from '../llm';
import { useTutorStatus } from '../llm/useTutorStatus';
import TutorSetup from '../components/TutorSetup';
import { store, migrateLegacyChats, errorText } from '../data/store';
import { ACCEPTED_FILES } from '../data/parseFile';
import { uploadFiles, describeUpload } from '../data/uploads';
import { ReferenceList } from '../components/References';
import { makeCite } from '../components/cite';
import Markdown from '../components/Markdown';
import NotesLibrary from '../components/NotesLibrary';
import { prepareTutorTurn, sourcesForAnswer } from '@shared/tutor.js';
import {
  ArrowUp, Paperclip, Plus, Search, Square, ThumbsUp, ThumbsDown, X, Trash2, PanelLeft, ListChecks, Loader2,
} from 'lucide-react';
import AnswerVisuals, { VisualView } from '../components/visualization/AnswerVisuals';

const NEW_SESSION = 'New Study Session';

const ChatTutorPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [sessions, setSessions] = useState([]);
  const [currentSessionId, setCurrentSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState('');
  const [fileLoading, setFileLoading] = useState(null); // {index, total, name} while reading files
  const [openRefs, setOpenRefs] = useState({}); // message index -> open reference number
  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 900);
  const [searchQuery, setSearchQuery] = useState('');
  const messagesEndRef = useRef(null);
  const abortRef = useRef(null);
  const [streaming, setStreaming] = useState(false);
  const [nextTopicSuggestion, setNextTopicSuggestion] = useState(null);
  const tutor = useTutorStatus();
  const tutorReady = tutor.status?.state === 'ready';
  const currentSession = sessions.find(s => s._id === currentSessionId);
  // Notes attached to this session (kept on the session in the database).
  const activeDocs = currentSession?.documents || [];

  const fetchSessions = async () => {
    try {
      const data = await store.listSessions();
      setSessions(data);
      const wanted = searchParams.get('session');
      if (wanted && data.some(s => s._id === wanted)) setCurrentSessionId(wanted);
      else if (data.length > 0 && !currentSessionId) setCurrentSessionId(data[0]._id);
    } catch (e) {
      setMessages([{ role: 'assistant', content: errorText(e), isError: true }]);
    }
  };

  useEffect(() => {
    migrateLegacyChats().then(fetchSessions);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- load once on open

  // Load the chosen chat. Clearing happens where the session is unset (delete).
  useEffect(() => {
    if (!currentSessionId) return undefined;
    let alive = true; // ignore a slow load if the student already switched chats
    store.getMessages(currentSessionId)
      .then((data) => { if (alive) { setOpenRefs({}); setMessages(data); } })
      .catch((e) => { if (alive) setMessages([{ role: 'assistant', content: errorText(e), isError: true }]); });
    return () => { alive = false; };
  }, [currentSessionId]);

  const createNewSession = async () => {
    const data = await store.createSession(NEW_SESSION);
    setSessions(prev => [data, ...prev]);
    setCurrentSessionId(data._id);
    return data;
  };

  const deleteSession = async (id, e) => {
    e.stopPropagation();
    if (!window.confirm('Delete this conversation?')) return;
    await store.deleteSession(id);
    setSessions(prev => prev.filter(s => s._id !== id));
    if (currentSessionId === id) { setCurrentSessionId(null); setMessages([]); }
  };

  const setSessionDocs = (sessionId, documents) =>
    setSessions(prev => prev.map(s => s._id === sessionId ? { ...s, documents } : s));

  const attachDocuments = async (docs) => {
    if (!docs.length) return;
    let sessionId = currentSessionId;
    if (!sessionId) sessionId = (await createNewSession())._id;
    const documents = await store.addSessionDocuments(sessionId, docs.map(d => d.id));
    setSessionDocs(sessionId, documents);
    return documents;
  };

  // Notes are read on this device, split into passages and indexed for search.
  const handleFileUpload = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    setFileLoading({ index: 0, total: files.length, name: files[0].name });
    try {
      const result = await uploadFiles(files, { onProgress: setFileLoading });
      if (result.added.length) await attachDocuments(result.added);
      setMessages(prev => [...prev, { role: 'assistant', notice: true, content: describeUpload(result), isError: !result.added.length }]);
    } catch (err) {
      alert(`Could not add those files: ${errorText(err)}`);
    } finally {
      setFileLoading(null);
    }
  };

  const attachFromLibrary = async (docs) => {
    try {
      await attachDocuments(docs);
      setMessages(prev => [...prev, {
        role: 'assistant', notice: true,
        content: `Now also using: ${docs.map(d => `"${d.name}"`).join(', ')}.`,
      }]);
    } catch (err) {
      alert(errorText(err));
    }
  };

  const removeDocument = async (documentId) => {
    if (!currentSessionId) return;
    setSessionDocs(currentSessionId, await store.removeSessionDocument(currentSessionId, documentId));
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const stopGeneration = () => abortRef.current?.abort();

  const patchMessage = (index, patch) => setMessages(prev => prev.map((m, i) => i === index ? { ...m, ...patch } : m));

  const rate = async (index, value) => {
    const m = messages[index];
    if (!m?.id) return;
    const next = m.feedback === value ? 0 : value;
    patchMessage(index, { feedback: next || null });
    try { await store.rateMessage(m.id, next); } catch (e) { console.warn(e); }
  };

  const questionBefore = (index) => [...messages.slice(0, index)].reverse().find(x => x.role === 'user')?.content || '';

  const handleSend = async (e) => {
    e.preventDefault();
    if (!input.trim() || loading || !tutorReady) return;

    setLoading(true);
    setNextTopicSuggestion(null);

    let sessionId = currentSessionId;
    let sessionTitle = currentSession?.title;
    const currentInput = input;
    if (!sessionId) {
      const created = await store.createSession(currentInput.substring(0, 30));
      sessionId = created._id;
      sessionTitle = created.title;
      setCurrentSessionId(sessionId);
      setSessions(prev => [created, ...prev]);
    }

    setInput('');
    const history = messages
      .filter(m => (m.role === 'user' || m.role === 'assistant') && m.content && !m.isError && !m.notice)
      .map(m => ({ role: m.role, content: m.content }));
    setMessages(prev => [...prev, { role: 'user', content: currentInput }, { role: 'assistant', content: '', streaming: true }]);
    setLoadingStatus(activeDocs.length ? `Searching ${activeDocs.length > 1 ? `${activeDocs.length} documents` : 'your notes'}...` : 'Thinking on this device...');

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    let answer = '';
    const updateLast = (patch) => setMessages(prev => {
      const next = [...prev];
      next[next.length - 1] = { ...next[next.length - 1], ...patch };
      return next;
    });

    try {
      const turn = await prepareTutorTurn(store, {
        question: currentInput,
        subject: sessionTitle && sessionTitle !== NEW_SESSION ? sessionTitle : currentInput.slice(0, 60),
        documentIds: activeDocs.map(d => d.id),
        history,
      });
      setLoadingStatus('Thinking on this device...');
      const final = await llm.chat(turn.messages, {
        signal: controller.signal,
        onToken: (t) => {
          answer += t;
          if (answer.length === t.length) setLoading(false); // first token: hide the typing dots
          updateLast({ content: answer });
        },
      });
      const stopped = controller.signal.aborted;
      answer = final || answer;
      const sources = sourcesForAnswer(answer, turn.sources);
      updateLast({ content: answer || (stopped ? '(stopped)' : ''), streaming: false, stopped, sources, style: turn.style });
      const saved = await store.appendMessages(sessionId, [
        { role: 'user', content: currentInput },
        { role: 'assistant', content: answer || '(stopped)', stopped, style: turn.style, sources },
      ]);
      updateLast({ id: saved[1].id });

      const nextStep = /\*\*Next Step:\*\*\s*(.+)/i.exec(answer);
      if (nextStep) setNextTopicSuggestion(nextStep[1].replace(/[*_`]/g, '').trim().slice(0, 80));

      if (sessionTitle === NEW_SESSION) {
        const newTitle = currentInput.substring(0, 30);
        await store.renameSession(sessionId, newTitle);
        setSessions(prev => prev.map(s => s._id === sessionId ? { ...s, title: newTitle } : s));
      }
    } catch (err) {
      console.error(err);
      updateLast({ content: `Sorry, the tutor hit a problem: ${errorText(err)}`, streaming: false, isError: true });
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setLoading(false);
      setLoadingStatus('');
    }
  };

  const startQuiz = () => {
    const subject = currentSession?.title && currentSession.title !== NEW_SESSION ? currentSession.title : 'Adaptive Study';
    const topic = nextTopicSuggestion || subject;
    const params = new URLSearchParams({ topic, subject });
    if (activeDocs.length) params.set('docs', activeDocs.map(d => d.id).join(','));
    navigate(`/quiz?${params}`);
  };

  const filteredSessions = sessions.filter(s =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const cleanAnswer = (text) => String(text || '')
    .replace(/<visual_json>[\s\S]*?<\/visual_json>/gi, '')
    .replace(/```(?:json)?\s*\{[\s\S]*?type["']\s*:\s*["'][^"']+["'][\s\S]*?\}\s*```/gi, '')
    .replace(/```(?:json)?\s*```/gi, '')
    .trim();

  const isEmpty = messages.filter(m => !m.notice).length === 0;

  return (
    <div className="flex h-[calc(100vh-52px)] overflow-hidden">
      {/* Conversations */}
      {sidebarOpen && (
        <aside className="flex w-[264px] shrink-0 flex-col border-r border-line bg-subtle/50" aria-label="Conversations">
          <div className="space-y-2 p-3">
            <button type="button" onClick={createNewSession} className="btn-secondary w-full justify-start" aria-label="New chat">
              <Plus size={16} /> New chat
            </button>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" size={14} />
              <input type="search" placeholder="Search chats" aria-label="Search chats" value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)} className="input py-1.5 pl-8 text-[13px]" />
            </div>
          </div>
          <nav className="flex-1 overflow-y-auto px-2 pb-3">
            {filteredSessions.length === 0 && (
              <p className="px-2 py-6 text-center text-[13px] text-faint">{sessions.length ? 'No chats match.' : 'Your chats will appear here.'}</p>
            )}
            <ul className="space-y-px">
              {filteredSessions.map((session) => {
                const active = currentSessionId === session._id;
                return (
                  <li key={session._id}>
                    <div className={`group flex items-center rounded-md ${active ? 'bg-surface shadow-card ring-1 ring-line' : 'hover:bg-surface/70'}`}>
                      <button type="button" onClick={() => setCurrentSessionId(session._id)} aria-current={active ? 'page' : undefined}
                        className="min-w-0 flex-1 px-2.5 py-2 text-left">
                        <span className={`block truncate text-[13.5px] ${active ? 'font-medium text-ink' : 'text-ink/85'}`}>{session.title}</span>
                        <span className="block text-xs text-faint">
                          {new Date(session.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                          {session.documents?.length ? ` · ${session.documents.length} ${session.documents.length === 1 ? 'note' : 'notes'}` : ''}
                        </span>
                      </button>
                      <button type="button" onClick={(e) => deleteSession(session._id, e)} aria-label={`Delete chat ${session.title}`}
                        className="mr-1 rounded p-1.5 text-faint opacity-0 transition-opacity hover:bg-danger-soft hover:text-danger focus:opacity-100 group-hover:opacity-100">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </nav>
        </aside>
      )}

      {/* Conversation */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
          <button type="button" onClick={() => setSidebarOpen(o => !o)} className="icon-btn" aria-label={sidebarOpen ? 'Hide chats' : 'Show chats'}>
            <PanelLeft size={18} />
          </button>
          <h1 className="truncate text-sm font-medium text-ink">{currentSession?.title || 'New chat'}</h1>
          {activeDocs.length > 0 && <span className="tag ml-1">{activeDocs.length} {activeDocs.length === 1 ? 'note' : 'notes'} attached</span>}
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[760px] px-6 py-8">
            {!tutorReady && <div className="mb-8"><TutorSetup tutor={tutor} /></div>}

            {isEmpty && tutorReady && (
              <div className="py-16 text-center" data-testid="empty-chat">
                <h2 className="font-serif text-2xl font-semibold">What are you studying today?</h2>
                <p className="mx-auto mt-2 max-w-md text-muted">
                  Ask a question, or attach your notes with the paperclip and ask about them. Answers point to the page they came from.
                </p>
              </div>
            )}

            <div className="space-y-8">
              {messages.map((m, i) => {
                if (m.notice) {
                  return (
                    <div key={i} data-testid="message" data-role="notice" className={m.isError ? 'notice-danger' : 'notice-info'}>{m.content}</div>
                  );
                }
                if (m.role === 'user') {
                  return (
                    <div key={i} data-testid="message" data-role="user" className="flex justify-end">
                      <div className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-subtle px-4 py-2.5 text-[15px] leading-relaxed text-ink">{m.content}</div>
                    </div>
                  );
                }
                const done = m.id && !m.streaming && !m.isError;
                return (
                  <article key={i} data-testid="message" data-role="assistant">
                    {m.isError ? (
                      <div className="notice-danger">{m.content}</div>
                    ) : m.streaming && !m.content ? (
                      <p className="flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" /> {loadingStatus || 'Thinking…'}</p>
                    ) : (
                      <div aria-live={m.streaming ? 'polite' : undefined}>
                        <Markdown text={cleanAnswer(m.content)} cite={m.streaming ? undefined : makeCite(m.sources, openRefs[i], (n) => setOpenRefs(r => ({ ...r, [i]: n })))} />
                        {m.stopped && <p className="mt-2 text-[13px] text-faint">Stopped.</p>}
                      </div>
                    )}

                    <ReferenceList sources={m.sources} openRef={openRefs[i]} onOpen={(n) => setOpenRefs(r => ({ ...r, [i]: n }))} />

                    {done ? (
                      <div className="mt-3">
                        <AnswerVisuals
                          messageId={m.id}
                          question={questionBefore(i)}
                          answer={m.content}
                          visuals={m.visuals || (m.visual ? [m.visual] : [])}
                          disabled={streaming}
                          onChange={(visuals) => patchMessage(i, { visuals, visual: visuals[0] ?? null })}
                          leading={(
                            <div className="mr-1 flex items-center">
                              <button type="button" aria-label="This explanation helped" aria-pressed={m.feedback === 1} onClick={() => rate(i, 1)}
                                className={`icon-btn ${m.feedback === 1 ? 'text-ok' : ''}`} title="This helped">
                                <ThumbsUp size={15} fill={m.feedback === 1 ? 'currentColor' : 'none'} />
                              </button>
                              <button type="button" aria-label="This explanation did not help" aria-pressed={m.feedback === -1} onClick={() => rate(i, -1)}
                                className={`icon-btn ${m.feedback === -1 ? 'text-danger' : ''}`} title="This didn't help">
                                <ThumbsDown size={15} fill={m.feedback === -1 ? 'currentColor' : 'none'} />
                              </button>
                            </div>
                          )}
                        />
                      </div>
                    ) : (
                      (m.visuals || (m.visual ? [m.visual] : [])).map((v, k) => <div key={k} className="mt-4"><VisualView visual={v} /></div>)
                    )}

                    {done && i === messages.length - 1 && (m.content?.toLowerCase().includes('quiz') || m.content?.toLowerCase().includes('next topic') || nextTopicSuggestion) && (
                      <button type="button" onClick={startQuiz} className="btn-secondary mt-4">
                        <ListChecks size={16} /> Quiz me on {nextTopicSuggestion || currentSession?.title || 'this topic'}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="shrink-0 px-6 pb-5 pt-2">
          <div className="mx-auto w-full max-w-[760px]">
            <form onSubmit={handleSend} className="rounded-lg border border-line bg-surface shadow-card transition-colors focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/15">
              <div className="flex flex-wrap items-center gap-1.5 px-2.5 pt-2.5 empty:hidden" data-testid="notes-tray">
                {activeDocs.map(d => (
                  <span key={d.id} className="chip">
                    <Paperclip size={12} className="shrink-0 text-faint" />
                    <span className="truncate" title={d.name}>{d.name}</span>
                    <button type="button" onClick={() => removeDocument(d.id)} aria-label={`Stop using ${d.name}`} className="rounded p-0.5 text-faint hover:bg-subtle hover:text-ink">
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {fileLoading && (
                  <span className="flex items-center gap-1.5 px-1 text-[13px] text-muted">
                    <Loader2 size={13} className="animate-spin" />
                    Reading {fileLoading.total > 1 ? `file ${fileLoading.index + 1} of ${fileLoading.total}: ` : ''}{fileLoading.name}…
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 p-1.5">
                <label className={`icon-btn cursor-pointer ${fileLoading ? 'pointer-events-none opacity-50' : ''}`} title="Attach notes (PDF, Word, text). You can pick several files.">
                  <Paperclip size={18} />
                  <input type="file" multiple className="hidden" accept={ACCEPTED_FILES} onChange={handleFileUpload} disabled={Boolean(fileLoading)} aria-label="Add notes files" />
                </label>
                <NotesLibrary attachedIds={activeDocs.map(d => d.id)} onAttach={attachFromLibrary} disabled={Boolean(fileLoading)} />
                <input
                  type="text"
                  placeholder={tutorReady ? 'Ask a question…' : 'Download the tutor above to start'}
                  aria-label="Message"
                  className="min-w-0 flex-1 bg-transparent px-2 py-2 text-[15px] text-ink placeholder:text-faint focus:outline-none"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={loading || streaming || !tutorReady}
                />
                {streaming ? (
                  <button type="button" onClick={stopGeneration} aria-label="Stop generating" title="Stop"
                    className="flex h-9 w-9 items-center justify-center rounded-md bg-ink text-bg hover:bg-ink/85">
                    <Square size={13} fill="currentColor" />
                  </button>
                ) : (
                  <button type="submit" disabled={!input.trim() || loading || !tutorReady} aria-label="Send" title="Send"
                    className="flex h-9 w-9 items-center justify-center rounded-md bg-accent text-accent-ink hover:bg-accent/90 disabled:bg-subtle disabled:text-faint">
                    <ArrowUp size={18} />
                  </button>
                )}
              </div>
            </form>
            <p className="mt-2 text-center text-xs text-faint">The tutor can make mistakes. Check important facts against your notes.</p>
          </div>
        </div>
      </main>
    </div>
  );
};

export default ChatTutorPage;
