import React from 'react';
import { motion } from 'framer-motion';
import * as Icons from 'lucide-react';

const Infographic = ({ data }) => {
  const { title, cards = [] } = data;

  return (
    <div className="bg-gradient-to-br from-slate-900 to-slate-950 p-6 rounded-3xl border border-slate-800 shadow-xl my-6">
      <h2 className="text-xl font-bold text-white mb-6 flex items-center gap-3">
        <div className="w-8 h-8 bg-blue-500 rounded-lg flex items-center justify-center">
          <Icons.Layout className="w-5 h-5 text-white" />
        </div>
        {title}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {cards.map((card, idx) => {
          const IconComponent = Icons[card.icon] || Icons.HelpCircle;
          return (
            <motion.div
              key={idx}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.1 }}
              className="bg-slate-800/40 p-4 rounded-2xl border border-slate-700/50 hover:bg-slate-800/60 transition-all group"
            >
              <div className="flex items-start gap-4">
                <div className="p-3 bg-slate-900 rounded-xl group-hover:scale-110 transition-transform text-blue-400">
                  <IconComponent className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-slate-200 font-semibold mb-1">{card.title}</h4>
                  <p className="text-slate-400 text-sm leading-relaxed">{card.description}</p>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};

export default Infographic;
