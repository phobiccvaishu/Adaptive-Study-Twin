import React from 'react';
import { motion } from 'framer-motion';

const TreeRenderer = ({ data }) => {
  const { root, topic } = data;

    const renderNode = (node, x, y, level, parentX, parentY) => {
    if (!node) return null;

    const horizontalSpacing = 180 / (level + 1);
    const verticalSpacing = 90;

    const leftX = x - horizontalSpacing;
    const rightX = x + horizontalSpacing;
    const nextY = y + verticalSpacing;

    return (
      <g key={`${node.val}-${level}-${x}`}>
        {/* Connection to parent with curved path */}
        {parentX !== undefined && (
          <motion.path
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            d={`M ${parentX} ${parentY} C ${parentX} ${(parentY + y) / 2}, ${x} ${(parentY + y) / 2}, ${x} ${y}`}
            fill="none"
            stroke="url(#lineGradient)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}
        
        {/* Children first so they are behind lines? No, lines behind nodes. */}
        {renderNode(node.left, leftX, nextY, level + 1, x, y)}
        {renderNode(node.right, rightX, nextY, level + 1, x, y)}

        {/* Current Node with Glow and Gradient */}
        <motion.g
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ 
            type: "spring",
            stiffness: 260,
            damping: 20,
            delay: level * 0.1 
          }}
          className="cursor-help"
        >
          <circle 
            cx={x} cy={y} r="24" 
            fill="url(#nodeGradient)" 
            className="filter drop-shadow-[0_0_8px_rgba(139,92,246,0.4)]"
            stroke="rgba(255,255,255,0.2)"
            strokeWidth="1"
          />
          <text
            x={x}
            y={y}
            dy=".3em"
            textAnchor="middle"
            className="fill-white text-[13px] font-bold font-sans pointer-events-none"
          >
            {node.val}
          </text>
        </motion.g>
      </g>
    );
  };

  return (
    <div className="visual-card p-8 my-8 flex flex-col items-center bg-[#0f172a]/80 backdrop-blur-xl border border-white/10 relative overflow-hidden group">
      <div className="absolute inset-0 bg-gradient-to-br from-violet-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
      
      <div className="w-full flex justify-between items-center mb-8 relative z-10">
        <h3 className="text-white font-bold text-lg tracking-tight">{topic || 'Binary Tree Structure'}</h3>
        <span className="text-[10px] font-black bg-violet-500/20 text-violet-400 px-2 py-1 rounded uppercase tracking-tighter border border-violet-500/30">Interactive Tree</span>
      </div>

      <div className="w-full overflow-x-auto py-8 no-scrollbar">
        <svg width="600" height="400" viewBox="0 0 600 400" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="nodeGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#8b5cf6" />
              <stop offset="100%" stopColor="#6366f1" />
            </linearGradient>
            <linearGradient id="lineGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#818cf8" stopOpacity="0.6" />
            </linearGradient>
            <filter id="glow">
              <feGaussianBlur stdDeviation="2.5" result="coloredBlur"/>
              <feMerge>
                <feMergeNode in="coloredBlur"/>
                <feMergeNode in="SourceGraphic"/>
              </feMerge>
            </filter>
          </defs>
          {renderNode(root, 300, 50, 0)}
        </svg>
      </div>

      <div className="mt-4 flex gap-6 text-[11px] text-slate-500 relative z-10">
        <div className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-violet-500" /> Nodes</div>
        <div className="flex items-center gap-1.5"><div className="w-4 h-0.5 bg-slate-700" /> Connections</div>
      </div>
    </div>
  );
};

export default TreeRenderer;
