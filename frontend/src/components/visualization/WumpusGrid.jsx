import React from 'react';
import { motion } from 'framer-motion';
import { Ghost, Skull, Trophy, Wind, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Sparkles } from 'lucide-react';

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
      <div className="relative w-full h-full flex items-center justify-center border border-slate-700/30 group">
        {/* Coordinate label */}
        <span className="absolute top-1 left-1 text-[8px] text-slate-500 opacity-50">{c},{r}</span>
        
        {/* Cell Percepts */}
        {percept && (
          <div className="absolute top-1 right-1 flex gap-1">
            {percept.includes('stench') && <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.5)]" title="Stench" />}
            {percept.includes('breeze') && <div className="w-2 h-2 rounded-full bg-sky-400 animate-pulse shadow-[0_0_8px_rgba(56,189,248,0.5)]" title="Breeze" />}
          </div>
        )}

        <div className="flex flex-wrap gap-1 items-center justify-center p-1">
          {isAgent && (
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} className="text-yellow-400 z-10">
              <div className="bg-yellow-400/20 p-1 rounded-full border border-yellow-400/50 shadow-lg shadow-yellow-500/20">
                <ArrowUp className="w-4 h-4" />
              </div>
            </motion.div>
          )}
          {isWumpus && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-purple-500 z-10">
              <Ghost className="w-7 h-7 filter drop-shadow-[0_0_8px_rgba(168,85,247,0.4)]" />
            </motion.div>
          )}
          {isPit && (
            <div className="text-slate-950">
              <div className="w-6 h-6 bg-black rounded-full border-2 border-slate-800 shadow-inner" />
            </div>
          )}
          {isGold && (
            <motion.div 
              animate={{ 
                scale: [1, 1.2, 1],
                rotate: [0, 10, -10, 0]
              }} 
              transition={{ repeat: Infinity, duration: 2 }} 
              className="text-yellow-400 z-20 flex items-center justify-center"
            >
              <div className="relative">
                <Trophy className="w-8 h-8 filter drop-shadow-[0_0_12px_rgba(234,179,8,0.8)]" />
                <Sparkles className="absolute -top-1 -right-1 w-3 h-3 text-white animate-ping" />
              </div>
            </motion.div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-2xl my-6">
      <h3 className="text-slate-300 text-sm font-medium mb-4 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-yellow-500" />
        Wumpus World Simulation
      </h3>
      <div 
        className="grid gap-1 bg-slate-800/50 p-1 rounded-lg border border-slate-700 overflow-hidden"
        style={{ 
          gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
          aspectRatio: '1/1'
        }}
      >
        {cells.map(({ r, c }) => (
          <div key={`${r}-${c}`} className="aspect-square bg-slate-900/80">
            {getCellContent(r, c)}
          </div>
        ))}
      </div>
      <div className="mt-4 flex gap-4 text-[11px] text-slate-400 justify-center">
        <div className="flex items-center gap-1"><ArrowUp className="w-3 h-3 text-yellow-400" /> Agent</div>
        <div className="flex items-center gap-1"><Ghost className="w-3 h-3 text-purple-500" /> Wumpus</div>
        <div className="flex items-center gap-1"><Trophy className="w-3 h-3 text-amber-300" /> Gold</div>
        <div className="flex items-center gap-1"><div className="w-3 h-3 bg-slate-900 rounded-full border border-slate-700" /> Pit</div>
      </div>
    </div>
  );
};

export default WumpusGrid;
