import React from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { ZoomIn, ZoomOut, RotateCcw, Maximize2 } from 'lucide-react';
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

  return (
    <div className="visual-container w-full max-w-3xl mx-auto my-6">
      <TransformWrapper
        initialScale={1}
        minScale={0.4}
        maxScale={4}
        centerOnInit
      >
        {({ zoomIn, zoomOut, resetTransform }) => (
          <div className="relative group rounded-3xl overflow-hidden">
            {/* Zoom Controls */}
            <div className="absolute top-3 right-3 z-20 flex gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
              <button onClick={() => zoomIn()} title="Zoom In"
                className="p-1.5 bg-slate-800/90 rounded-lg hover:bg-violet-600 text-slate-300 hover:text-white transition-all backdrop-blur-sm">
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => zoomOut()} title="Zoom Out"
                className="p-1.5 bg-slate-800/90 rounded-lg hover:bg-violet-600 text-slate-300 hover:text-white transition-all backdrop-blur-sm">
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => resetTransform()} title="Reset"
                className="p-1.5 bg-slate-800/90 rounded-lg hover:bg-violet-600 text-slate-300 hover:text-white transition-all backdrop-blur-sm">
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <TransformComponent
              wrapperClassName="!w-full !min-h-[350px] bg-slate-900/20 rounded-3xl"
              contentClassName="!w-full"
            >
              <div className="w-full p-2">
                {content}
              </div>
            </TransformComponent>

            <div className="absolute bottom-3 right-3 text-[9px] text-slate-600 font-mono flex items-center gap-1 pointer-events-none">
              <Maximize2 className="w-2.5 h-2.5" /> SCROLL TO ZOOM · DRAG TO PAN
            </div>
          </div>
        )}
      </TransformWrapper>
    </div>
  );
};

export default VisualGenerator;
