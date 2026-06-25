import React, { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';

// Initialize once globally — do not call mermaid.run() after this
mermaid.initialize({
  startOnLoad: false,
  theme: 'dark',
  themeVariables: {
    primaryColor: '#8b5cf6',
    primaryTextColor: '#e2e8f0',
    primaryBorderColor: '#7c3aed',
    lineColor: '#6366f1',
    secondaryColor: '#1e293b',
    tertiaryColor: '#0f172a',
    edgeLabelBackground: '#1e293b',
    fontSize: '14px',
  },
  securityLevel: 'loose',
  fontFamily: 'Inter, system-ui, sans-serif',
  flowchart: { htmlLabels: true, curve: 'basis' },
});

/**
 * sanitizeMermaid — Fix common AI-generated Mermaid syntax issues.
 *
 * Problems addressed:
 *  1. Escaped newlines (\n as literal backslash-n)
 *  2. Markdown code fences (```mermaid ... ```)
 *  3. Stray backtick characters
 *  4. Inner brackets in node labels: A[vars: i=1, key=array[i]]
 *     → The inner [i] makes Mermaid think a new node starts.
 *     → We replace them with parentheses inside labels.
 *  5. Angle brackets inside node labels (<T> generics etc.)
 *     → Replace < > with « »
 *  6. Bare double-quotes inside labels that break tokenizer.
 */
function sanitizeMermaid(raw) {
  // Step 1: global string-level fixes
  let code = raw
    .replace(/\\n/g, '\n')                          // Fix escaped newlines
    .replace(/^```(?:mermaid)?\s*/im, '')           // Strip opening fence
    .replace(/```\s*$/m, '')                        // Strip closing fence
    .replace(/`/g, '')                              // Remove stray backticks
    .trim();

  // Step 2: line-by-line fixes for node label syntax
  const lines = code.split('\n').map(line => {
    // Match Mermaid node definitions with bracket labels, e.g.:
    //   A[some label]  A{label}  A(label)  A([label])  A[[label]]
    // We only want to fix labels that contain INNER brackets/specials.
    // Strategy: find bracket-enclosed labels and sanitize their contents.
    return line
      // Fix square-bracket labels containing inner square brackets
      // e.g. A[vars: array[i]] → A[vars: array(i)]
      .replace(/(\w+)\[([^\]]*)\[([^\]]*)\]([^\]]*)\]/g, (_, id, pre, inner, post) =>
        `${id}[${pre}(${inner})${post}]`
      )
      // Fix angle brackets inside any label shape [ < > ]
      .replace(/(\[|\{|\()[^)\]}]*<([^>]*)>[^)\]}]*(\]|\}|\))/g, match =>
        match.replace(/<([^>]*)>/g, '«$1»')
      )
      // Remove double-quotes that are not part of Mermaid string syntax
      // (keep quotes only at the very start/end of a label)
      .replace(/(\[|{|\()([^)\]}]+)(\]|}|\))/g, (_, open, content, close) => {
        const safe = content.replace(/"/g, "'");
        return `${open}${safe}${close}`;
      });
  });

  return lines.join('\n');
}

const MermaidDiagram = ({ chart }) => {
  const [svg, setSvg] = useState('');
  const [error, setError] = useState(null);
  const idRef = useRef(`mermaid_${Math.random().toString(36).substr(2, 9)}`);

  useEffect(() => {
    if (!chart?.trim()) return;

    let cancelled = false;

    const render = async () => {
      try {
        setError(null);
        setSvg('');

        const cleaned = sanitizeMermaid(chart);

        const { svg: renderedSvg } = await mermaid.render(idRef.current, cleaned);

        if (!cancelled) {
          const responsiveSvg = renderedSvg
            .replace(/width="[^"]*"/, 'width="100%"')
            .replace(/height="[^"]*"/, 'height="auto"');
          setSvg(responsiveSvg);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('[MermaidDiagram] Render failed:', err.message);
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
      <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs font-mono whitespace-pre-wrap">
        <strong>Diagram render error:</strong> {error}
        <details className="mt-2 opacity-60">
          <summary className="cursor-pointer">Show raw diagram code</summary>
          <pre className="mt-1 text-[10px]">{chart}</pre>
        </details>
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="w-full h-48 bg-slate-900/40 rounded-2xl border border-white/5 flex items-center justify-center">
        <div className="flex gap-1">
          {[0, 0.15, 0.3].map((d, i) => (
            <div
              key={i}
              className="w-2 h-2 bg-violet-400 rounded-full animate-bounce"
              style={{ animationDelay: `${d}s` }}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className="mermaid-container w-full bg-slate-900/40 backdrop-blur-md p-6 rounded-2xl border border-white/5 overflow-x-auto"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};

export default MermaidDiagram;
