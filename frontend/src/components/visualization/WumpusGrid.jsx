import React from 'react';
import { Ghost, Skull, Trophy, Wind, ArrowUp, ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react';

const WumpusGrid = ({ data }) => {
  const { size = 4, agent, wumpus, pits = [], gold, percepts = {} } = data;
  
  const cells = [];
  for (let r = size; r >= 1; r--) {
    for (let c = 1; c <= size; c++) {
      cells.push({ r, c });
    }
  }

  const getCellContent = (r, c) => {
    const isPosMatch = (pos, c, r) => {
      if (!pos) return false;
      if (Array.isArray(pos)) return pos[0] === c && pos[1] === r;
      return (pos.x === c || pos.col === c) && (pos.y === r || pos.row === r);
    };

    const isAgent = isPosMatch(agent, c, r);
    const isWumpus = isPosMatch(wumpus, c, r);
    const isPit = pits.some(p => isPosMatch(p, c, r));
    const isGold = isPosMatch(gold, c, r);
    const percept = percepts[`${c},${r}`] || percepts[`[${c},${r}]`];

    return (
      <div className="relative w-full h-full flex items-center justify-center border border-line group">
        {/* Coordinate label */}
        <span className="absolute top-1 left-1 text-[8px] text-faint">{c},{r}</span>
        
        {/* Cell Percepts */}
        {percept && (
          <div className="absolute top-1 right-1 flex gap-1">
            {percept.includes('stench') && <div className="w-2 h-2 rounded-full bg-ok" title="Stench" />}
            {percept.includes('breeze') && <div className="w-2 h-2 rounded-full bg-[rgb(var(--chart-3))]" title="Breeze" />}
          </div>
        )}

        <div className="flex flex-wrap gap-1 items-center justify-center p-1">
          {isAgent && (
            <div className="text-warn z-10">
              <div className="bg-warn-soft p-1 rounded-full border border-warn/40">
                <ArrowUp className="w-4 h-4" />
              </div>
            </div>
          )}
          {isWumpus && (
            <div className="text-danger z-10">
              <Ghost className="w-7 h-7" />
            </div>
          )}
          {isPit && (
            <div>
              <div className="w-6 h-6 bg-ink rounded-full" />
            </div>
          )}
          {isGold && (
            <div 
              className="text-warn z-20 flex items-center justify-center"
            >
              <div className="relative">
                <Trophy className="w-8 h-8" />
                
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div>
      <h3 className="text-ink text-sm font-medium mb-3 flex items-center gap-2">
        
        Wumpus World Simulation
      </h3>
      <div 
        className="grid gap-px bg-line p-px rounded-md border border-line overflow-hidden"
        style={{ 
          gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
          aspectRatio: '1/1'
        }}
      >
        {cells.map(({ r, c }) => (
          <div key={`${r}-${c}`} className="aspect-square bg-surface">
            {getCellContent(r, c)}
          </div>
        ))}
      </div>
      <div className="mt-4 flex gap-4 text-xs text-muted justify-center">
        <div className="flex items-center gap-1"><ArrowUp className="w-3 h-3 text-warn" /> Agent</div>
        <div className="flex items-center gap-1"><Ghost className="w-3 h-3 text-danger" /> Wumpus</div>
        <div className="flex items-center gap-1"><Trophy className="w-3 h-3 text-warn" /> Gold</div>
        <div className="flex items-center gap-1"><div className="w-3 h-3 bg-ink rounded-full" /> Pit</div>
      </div>
    </div>
  );
};

export default WumpusGrid;
