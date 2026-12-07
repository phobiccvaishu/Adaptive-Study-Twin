import { useEffect, useRef, useState } from 'react';
import { Library } from 'lucide-react';
import { store } from '../data/store';

/**
 * Lets the student attach notes they uploaded before, without uploading again.
 * `variant="button"` shows a labelled button (quiz setup); the default is an icon (chat composer).
 */
const NotesLibrary = ({ attachedIds, onAttach, disabled, variant = 'icon' }) => {
  const [open, setOpen] = useState(false);
  const [docs, setDocs] = useState([]);
  const [picked, setPicked] = useState([]);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    store.listDocuments().then(setDocs).catch(() => setDocs([]));
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const available = docs.filter((d) => !attachedIds.includes(d.id));
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const attach = () => {
    onAttach(docs.filter((d) => picked.includes(d.id)));
    setPicked([]);
    setOpen(false);
  };

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} disabled={disabled} aria-expanded={open}
        aria-label="From your notes" title="Use notes you added before"
        className={variant === 'button' ? 'btn-secondary btn-sm' : 'icon-btn'}>
        <Library size={variant === 'button' ? 14 : 18} />
        {variant === 'button' && 'From your notes'}
      </button>
      {open && (
        <div className={`absolute z-40 w-80 rounded-lg border border-line bg-surface p-2 shadow-pop ${variant === 'button' ? 'left-0 top-full mt-1.5' : 'bottom-full left-0 mb-2'}`}
          role="dialog" aria-label="Your notes">
          <p className="px-2 pb-1.5 pt-1 text-[13px] font-medium text-ink">Your notes</p>
          <div className="max-h-60 overflow-y-auto">
            {docs.length === 0 && <p className="px-2 py-2 text-[13px] text-muted">No notes added yet. Use the paperclip to add files.</p>}
            {docs.length > 0 && available.length === 0 && <p className="px-2 py-2 text-[13px] text-muted">All your notes are already in use here.</p>}
            {available.map((d) => (
              <label key={d.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] text-ink hover:bg-subtle">
                <input type="checkbox" checked={picked.includes(d.id)} onChange={() => toggle(d.id)} className="accent-[rgb(var(--accent))]" />
                <span className="flex-1 truncate" title={d.name}>{d.name}</span>
                {d.pageCount > 1 && <span className="shrink-0 text-xs text-faint">{d.pageCount} pages</span>}
              </label>
            ))}
          </div>
          {available.length > 0 && (
            <button type="button" onClick={attach} disabled={!picked.length} className="btn-primary btn-sm mt-1.5 w-full">
              Use {picked.length ? `${picked.length} selected` : 'selected'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default NotesLibrary;
