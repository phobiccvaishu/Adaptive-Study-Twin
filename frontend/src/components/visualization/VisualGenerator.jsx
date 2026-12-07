import React from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import MermaidDiagram from './MermaidDiagram';
import WumpusGrid from './WumpusGrid';
import TreeRenderer from './TreeRenderer';
import BioRenderer from './BioRenderer';

/**
 * VisualGenerator — Central rendering router.
 * Routes visual.type to the correct educational diagram renderer.
 * Never renders overview cards or Infographic components.
 * 
 * Supported types:
 *   biological   → BioRenderer (SVG anatomy)
 *   grid         → WumpusGrid
 *   tree         → TreeRenderer
 *   flowchart    → MermaidDiagram
 *   architecture → MermaidDiagram
 *   layered      → MermaidDiagram
 *   cyclic       → MermaidDiagram
 *   pipeline     → MermaidDiagram
 *   process      → MermaidDiagram
 *   uml          → MermaidDiagram
 *   timeline     → MermaidDiagram
 *   roadmap      → MermaidDiagram
 */
const VisualGenerator = ({ visual }) => {
  if (!visual) return null;

  const renderContent = () => {
    const type = visual.type;
    const data = visual.data;

    switch (type) {
      case 'biological':
      case 'scientific':
        return <BioRenderer data={data} />;

      case 'grid':
        return <WumpusGrid data={data} />;

      case 'tree':
        return <TreeRenderer data={data} />;

      // All Mermaid-based diagram types
      case 'flowchart':
      case 'architecture':
      case 'layered':
      case 'pipeline':
      case 'cyclic':
      case 'process':
      case 'uml':
      case 'timeline':
      case 'roadmap':
      case 'concept': {
        const code = data?.code || (typeof data === 'string' ? data : null);
        return code ? <MermaidDiagram chart={code} /> : null;
      }

      default: {
        // Unknown type — attempt Mermaid as universal fallback (never cards)
        const code = data?.code || (typeof data === 'string' ? data : null);
        if (code) return <MermaidDiagram chart={code} />;
        // If data is a biological-style object, try BioRenderer
        if (data?.structures) return <BioRenderer data={data} />;
        return null;
      }
    }
  };

  const content = renderContent();
  if (!content) return null;

  const zoomBtn = 'icon-btn h-7 w-7 bg-surface/90';
  return (
    <figure className="card w-full overflow-hidden" data-testid="diagram">
      <TransformWrapper initialScale={1} minScale={0.4} maxScale={4} centerOnInit>
        {({ zoomIn, zoomOut, resetTransform }) => (
          <div className="group relative">
            <div className="absolute right-2 top-2 z-20 flex gap-0.5 rounded-md border border-line bg-surface/90 p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              <button type="button" onClick={() => zoomIn()} title="Zoom in" aria-label="Zoom in" className={zoomBtn}><ZoomIn size={14} /></button>
              <button type="button" onClick={() => zoomOut()} title="Zoom out" aria-label="Zoom out" className={zoomBtn}><ZoomOut size={14} /></button>
              <button type="button" onClick={() => resetTransform()} title="Reset zoom" aria-label="Reset zoom" className={zoomBtn}><RotateCcw size={14} /></button>
            </div>
            <TransformComponent wrapperClassName="!w-full !min-h-[320px]" contentClassName="!w-full">
              <div className="w-full p-4">{content}</div>
            </TransformComponent>
          </div>
        )}
      </TransformWrapper>
      <figcaption className="border-t border-line px-4 py-2 text-xs text-muted">Drawn on this device. Scroll to zoom, drag to move.</figcaption>
    </figure>
  );
};

export default VisualGenerator;
