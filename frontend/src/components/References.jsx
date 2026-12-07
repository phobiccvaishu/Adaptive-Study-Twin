import { FileText, ChevronDown } from 'lucide-react';
import { sourceLabel as label } from './cite';

/** The references under an answer; each opens the exact passage from the notes. */
export function ReferenceList({ sources, openRef, onOpen }) {
  if (!sources?.length) return null;
  const docs = new Set(sources.map((s) => s.documentId || s.documentName)).size;
  return (
    <div className="mt-4 border-t border-line pt-3 text-[13px]" data-testid="sources">
      <p className="mb-1.5 font-medium text-muted">
        {sources.some((s) => s.cited) ? 'Sources from your notes' : 'Related passages in your notes'}
        {docs > 1 ? ` · ${docs} documents` : ''}
      </p>
      <ol className="space-y-0.5">
        {sources.map((src) => {
          const open = openRef === src.n;
          return (
            <li key={src.n}>
              <button type="button" onClick={() => onOpen(open ? null : src.n)} aria-expanded={open}
                className="-mx-1.5 flex w-full items-start gap-2 rounded px-1.5 py-1 text-left text-ink hover:bg-subtle">
                <span className="w-5 shrink-0 tabular-nums text-faint">{src.n}.</span>
                <FileText size={14} className="mt-0.5 shrink-0 text-muted" />
                <span className="flex-1">{label(src)}</span>
                <ChevronDown size={14} className={`mt-0.5 shrink-0 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
              </button>
              {open && (
                <blockquote className="mb-2 ml-7 mt-1 whitespace-pre-wrap rounded-md border border-line bg-subtle px-3 py-2.5 leading-relaxed text-ink" data-testid="reference-passage">
                  {src.text || src.snippet}
                </blockquote>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
