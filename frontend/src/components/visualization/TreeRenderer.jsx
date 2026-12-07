import React from 'react';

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
          <path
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
        <g
          className="cursor-help"
        >
          <circle 
            cx={x} cy={y} r="24" 
            fill="rgb(var(--accent-soft))"
            stroke="rgb(var(--accent))"
            strokeWidth="1"
          />
          <text
            x={x}
            y={y}
            dy=".3em"
            textAnchor="middle"
            className="text-[13px] font-medium font-sans pointer-events-none" fill="rgb(var(--ink))"
          >
            {node.val}
          </text>
        </g>
      </g>
    );
  };

  return (
    <div className="flex flex-col items-center">
      
      <div className="w-full flex justify-between items-center mb-2">
        <h3 className="text-sm font-medium text-ink">{topic || 'Binary Tree Structure'}</h3>
        <span className="tag">Tree</span>
      </div>

      <div className="w-full overflow-x-auto py-8 no-scrollbar">
        <svg width="600" height="400" viewBox="0 0 600 400" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="nodeGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#8b5cf6" />
              <stop offset="100%" stopColor="#6366f1" />
            </linearGradient>
            <linearGradient id="lineGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="rgb(var(--faint))" />
              <stop offset="100%" stopColor="rgb(var(--faint))" />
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

      <div className="mt-2 flex gap-6 text-xs text-muted">
        <div className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-accent" /> Nodes</div>
        <div className="flex items-center gap-1.5"><div className="w-4 h-0.5 bg-faint" /> Connections</div>
      </div>
    </div>
  );
};

export default TreeRenderer;
