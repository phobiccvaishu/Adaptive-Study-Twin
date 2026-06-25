import React, { useState } from 'react';
import { motion } from 'framer-motion';

/**
 * BioRenderer — SVG-based anatomical structure renderer.
 * Renders biological diagrams with labeled shapes and connection arrows.
 * Data shape:
 * {
 *   title: string,
 *   structures: [{ id, label, description, shape, x, y, width, height, color }],
 *   connections: [{ from, to, label }]  // optional
 * }
 */
const BioRenderer = ({ data }) => {
  const [hoveredId, setHoveredId] = useState(null);

  if (!data?.structures?.length) return null;

  const { title, structures, connections = [] } = data;
  const VIEWBOX_W = 800;
  const VIEWBOX_H = 520;

  // Build a lookup map for quick coord access
  const structureMap = {};
  structures.forEach(s => { structureMap[s.id] = s; });

  const renderShape = (s) => {
    const isHovered = hoveredId === s.id;
    const fill = s.color || '#4f46e5';
    const commonProps = {
      fill,
      fillOpacity: isHovered ? 0.45 : 0.2,
      stroke: fill,
      strokeWidth: isHovered ? 2.5 : 1.5,
      style: { transition: 'all 0.25s ease', filter: isHovered ? `drop-shadow(0 0 8px ${fill})` : 'none' },
    };

    switch (s.shape) {
      case 'ellipse':
        return <ellipse key={s.id} cx={s.x} cy={s.y} rx={s.width / 2} ry={s.height / 2} {...commonProps} />;
      case 'circle':
        return <circle key={s.id} cx={s.x} cy={s.y} r={Math.min(s.width, s.height) / 2} {...commonProps} />;
      case 'diamond': {
        const hw = s.width / 2, hh = s.height / 2;
        return <polygon key={s.id} points={`${s.x},${s.y - hh} ${s.x + hw},${s.y} ${s.x},${s.y + hh} ${s.x - hw},${s.y}`} {...commonProps} />;
      }
      default: // rect
        return <rect key={s.id} x={s.x - s.width / 2} y={s.y - s.height / 2} width={s.width} height={s.height} rx={10} {...commonProps} />;
    }
  };

  const renderArrow = (conn, idx) => {
    const from = structureMap[conn.from];
    const to = structureMap[conn.to];
    if (!from || !to) return null;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len === 0) return null;

    // Offset endpoints to edge of shapes
    const fromR = Math.max(from.width, from.height) / 2 + 4;
    const toR = Math.max(to.width, to.height) / 2 + 10;
    const x1 = from.x + (dx / len) * fromR;
    const y1 = from.y + (dy / len) * fromR;
    const x2 = to.x - (dx / len) * toR;
    const y2 = to.y - (dy / len) * toR;

    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;

    return (
      <g key={idx}>
        <defs>
          <marker id={`arrow-${idx}`} markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L0,6 L8,3 z" fill="#6366f1" opacity="0.7" />
          </marker>
        </defs>
        <line x1={x1} y1={y1} x2={x2} y2={y2}
          stroke="#6366f1" strokeWidth="1.5" strokeOpacity="0.6"
          strokeDasharray="4 2"
          markerEnd={`url(#arrow-${idx})`}
        />
        {conn.label && (
          <text x={mx} y={my - 6} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="Inter, sans-serif">
            {conn.label}
          </text>
        )}
      </g>
    );
  };

  const hoveredStructure = structures.find(s => s.id === hoveredId);

  return (
    <div className="relative bg-[#0a0f1e] border border-white/10 rounded-3xl overflow-hidden shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-white/5">
        <div>
          <h3 className="text-base font-bold text-white">{title || 'Biological Structure'}</h3>
          <p className="text-[10px] text-gray-500 uppercase tracking-widest mt-0.5">Interactive Anatomical Diagram</p>
        </div>
        <div className="px-3 py-1 bg-emerald-500/10 border border-emerald-500/20 rounded-full text-[10px] text-emerald-400 font-bold uppercase tracking-widest">
          Biology Mode
        </div>
      </div>

      {/* SVG Canvas */}
      <svg
        viewBox={`0 0 ${VIEWBOX_W} ${VIEWBOX_H}`}
        className="w-full"
        preserveAspectRatio="xMidYMid meet"
        style={{ maxHeight: '420px' }}
      >
        {/* Background grid */}
        <defs>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="0.5" />
          </pattern>
        </defs>
        <rect width={VIEWBOX_W} height={VIEWBOX_H} fill="url(#grid)" />

        {/* Connection arrows (rendered behind shapes) */}
        {connections.map((conn, idx) => renderArrow(conn, idx))}

        {/* Structures */}
        {structures.map((s, idx) => (
          <motion.g
            key={s.id || idx}
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: idx * 0.07, type: 'spring', stiffness: 200 }}
            onMouseEnter={() => setHoveredId(s.id)}
            onMouseLeave={() => setHoveredId(null)}
            style={{ cursor: 'pointer' }}
          >
            {renderShape(s)}
            <text
              x={s.x} y={s.y - 2}
              textAnchor="middle"
              dominantBaseline="middle"
              fill="white"
              fontSize="11"
              fontWeight="600"
              fontFamily="Inter, sans-serif"
              style={{ pointerEvents: 'none', userSelect: 'none' }}
            >
              {s.label.length > 18 ? s.label.substring(0, 16) + '…' : s.label}
            </text>
          </motion.g>
        ))}
      </svg>

      {/* Hover tooltip */}
      {hoveredStructure && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="absolute bottom-20 left-4 right-4 bg-slate-900/95 border border-white/10 rounded-2xl p-4 backdrop-blur-md shadow-xl"
        >
          <div className="flex items-center gap-3 mb-1">
            <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: hoveredStructure.color || '#4f46e5' }} />
            <p className="text-sm font-bold text-white">{hoveredStructure.label}</p>
          </div>
          <p className="text-xs text-gray-400 leading-relaxed">{hoveredStructure.description || 'Biological component'}</p>
        </motion.div>
      )}

      {/* Legend grid */}
      <div className="px-4 pb-4 pt-2 grid grid-cols-2 sm:grid-cols-3 gap-2 border-t border-white/5">
        {structures.map((s, i) => (
          <div
            key={i}
            onMouseEnter={() => setHoveredId(s.id)}
            onMouseLeave={() => setHoveredId(null)}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer transition-all ${hoveredId === s.id ? 'bg-white/10' : 'bg-white/3 hover:bg-white/5'}`}
          >
            <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color || '#4f46e5' }} />
            <span className="text-[10px] font-medium text-gray-300 truncate">{s.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default BioRenderer;
