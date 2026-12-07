export const sourceLabel = (src) => `${src.documentName}${src.page ? `, page ${src.page}` : ''}`;

/**
 * Returns a `cite(n, key)` function for <Markdown>: a citation like [2] becomes
 * a small button that opens that reference. Unknown numbers stay plain text.
 */
export function makeCite(sources, openRef, onOpen) {
  const byN = new Map((sources || []).map((s) => [s.n, s]));
  if (!byN.size) return undefined;
  return (n, key) => {
    const src = byN.get(n);
    if (!src) return null;
    const open = openRef === src.n;
    return (
      <button key={key} type="button" onClick={() => onOpen(open ? null : src.n)}
        title={sourceLabel(src)} aria-label={`Reference ${src.n}: ${sourceLabel(src)}`} aria-expanded={open}
        className={`mx-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded px-1 align-[2px] text-[11px] font-semibold tabular-nums transition-colors ${open ? 'bg-accent text-accent-ink' : 'bg-accent-soft text-accent hover:bg-accent/20'}`}>
        {src.n}
      </button>
    );
  };
}
