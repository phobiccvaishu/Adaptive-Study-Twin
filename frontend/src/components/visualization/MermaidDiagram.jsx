import { useEffect, useId, useRef, useState } from 'react';
import mermaid from 'mermaid';
import { sanitizeMermaid, validateMermaidHeader } from '../../utils/mermaidSanitize.js';

// Mermaid gets plain colours (it cannot read CSS variables), picked to match
// the light and dark themes in index.css. Re-initialised before each render
// so a diagram follows the system theme.
const PALETTE = {
  light: { bg: '#ffffff', node: '#f3f1ec', border: '#1e5e4a', text: '#1d1c1a', line: '#68645d', soft: '#e6f0ea' },
  dark: { bg: '#1f2120', node: '#292b2a', border: '#74be9e', text: '#eae8e3', line: '#a8a49c', soft: '#21352d' },
};

function initMermaid() {
  const dark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const c = PALETTE[dark ? 'dark' : 'light'];
  mermaid.initialize({
    startOnLoad: false,
    suppressErrorRendering: true, // Prevents Mermaid from injecting the bomb icon error element into document.body
    theme: 'base',
    themeVariables: {
      background: c.bg,
      primaryColor: c.node,
      primaryTextColor: c.text,
      primaryBorderColor: c.border,
      secondaryColor: c.soft,
      tertiaryColor: c.bg,
      lineColor: c.line,
      textColor: c.text,
      edgeLabelBackground: c.bg,
      clusterBkg: c.soft,
      clusterBorder: c.line,
      fontSize: '14px',
    },
    securityLevel: 'strict',
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    flowchart: { htmlLabels: true, curve: 'basis' },
  });
}

const MermaidDiagram = ({ chart }) => {
  const [svg, setSvg] = useState('');
  const [error, setError] = useState(null);
  const [isSimplified, setIsSimplified] = useState(false);
  const reactId = useId();
  const idRef = useRef(`mermaid_${reactId.replace(/[^a-zA-Z0-9]/g, '')}`);

  useEffect(() => {
    if (!chart?.trim()) return;

    let cancelled = false;

    const render = async () => {
      let cleaned = '';
      try {
        setError(null);
        setIsSimplified(false);
        setSvg('');

        initMermaid();

        // Step 1: sanitize raw diagram code (fixes brackets, quotes, missing/combined headers)
        cleaned = sanitizeMermaid(chart);

        // Step 2: validate header AFTER sanitization
        validateMermaidHeader(cleaned);

        const { svg: renderedSvg } = await mermaid.render(idRef.current, cleaned);

        if (!cancelled) {
          const responsiveSvg = renderedSvg
            .replace(/width="[^"]*"/, 'width="100%"')
            .replace(/height="[^"]*"/, 'height="auto"');
          setSvg(responsiveSvg);
          setIsSimplified(false);
        }
      } catch (err) {
        // Remove any leftover error element Mermaid may have injected into document.body
        const errEl = document.getElementById('d' + idRef.current);
        if (errEl) errEl.remove();
        document.querySelectorAll('[id^="dmermaid"]').forEach((el) => el.remove());
        document.querySelectorAll('.error-icon').forEach((el) => {
          const container = el.closest('div[id^="d"], svg[id^="mermaid"]');
          if (container) container.remove();
        });

        if (!cancelled) {
          console.warn('[MermaidDiagram] Primary render failed, attempting simplified fallback:', err.message);
          
          // Fallback attempt: simplify all node labels to alphanumeric text
          try {
            const baseToSimplify = cleaned || sanitizeMermaid(chart);
            const simplified = baseToSimplify
              .replace(/\["([^"]*)"\]/g, (_, c) => `["${c.replace(/[^a-zA-Z0-9 _-]/g, ' ').trim()}"]`)
              .replace(/\{"([^"]*)"\}/g, (_, c) => `{"${c.replace(/[^a-zA-Z0-9 _-]/g, ' ').trim()}"}`)
              .replace(/\("([^"]*)"\)/g, (_, c) => `("${c.replace(/[^a-zA-Z0-9 _-]/g, ' ').trim()}")`)
              .replace(/\[([^\]]*)\]/g, (_, c) => `["${c.replace(/[^a-zA-Z0-9 _-]/g, ' ').trim()}"]`)
              .replace(/\{([^}]*)\}/g, (_, c) => `{"${c.replace(/[^a-zA-Z0-9 _-]/g, ' ').trim()}"}`);
            const cleanedFallback = sanitizeMermaid(simplified);
            validateMermaidHeader(cleanedFallback);

            const { svg: fallbackSvg } = await mermaid.render(`${idRef.current}_fb`, cleanedFallback);
            const responsiveFallback = fallbackSvg
              .replace(/width="[^"]*"/, 'width="100%"')
              .replace(/height="[^"]*"/, 'height="auto"');
            setSvg(responsiveFallback);
            setIsSimplified(true);
            return;
          } catch (fbErr) {
            const fbEl = document.getElementById(`d${idRef.current}_fb`);
            if (fbEl) fbEl.remove();
            console.error('[MermaidDiagram] Fallback render also failed:', fbErr.message);
          }

          setError(`Could not render diagram: ${err.message}`);
        }
      }
    };

    render();
    return () => { cancelled = true; };
  }, [chart]);

  if (!chart?.trim()) return null;

  if (error) {
    return (
      <div className="notice-danger text-[13px]">
        <p className="font-medium">This diagram could not be drawn.</p>
        <p className="mt-0.5 text-muted">{error}</p>
        <details className="mt-2">
          <summary className="cursor-pointer text-muted">Show diagram code</summary>
          <pre className="mt-1 whitespace-pre-wrap font-mono text-xs">{chart}</pre>
        </details>
      </div>
    );
  }

  if (!svg) {
    return <div className="flex h-48 w-full items-center justify-center text-[13px] text-muted">Drawing diagram…</div>;
  }

  return (
    <div className="relative">
      {isSimplified && (
        <span data-testid="simplified-badge" className="simplified-badge tag absolute right-0 top-0 z-10 bg-warn-soft text-warn"
          title="Some labels were simplified so the diagram could be drawn">
          Simplified
        </span>
      )}
      <div className="mermaid-container w-full overflow-x-auto" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
};

export default MermaidDiagram;
