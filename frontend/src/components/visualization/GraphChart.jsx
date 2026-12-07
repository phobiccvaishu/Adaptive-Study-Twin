import { useMemo } from 'react';
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, ScatterChart, Scatter, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts';
import { buildChart } from '@shared/graph.js';

// Colours follow the theme tokens in index.css, so charts read well in light and dark.
const v = (name) => `rgb(var(--${name}))`;
const COLORS = [v('accent'), 'rgb(var(--chart-2))', 'rgb(var(--chart-3))', 'rgb(var(--chart-4))'];
const axis = { stroke: v('faint'), fontSize: 11, tickLine: false, tick: { fill: v('muted') } };
const tooltip = {
  contentStyle: { backgroundColor: v('surface'), border: `1px solid ${v('line')}`, borderRadius: 6, fontSize: 12, color: v('ink') },
  labelStyle: { color: v('ink') },
};
const fmt = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);

/** Renders a validated graph spec (see shared/graph.js). */
const GraphChart = ({ spec }) => {
  const chart = useMemo(() => {
    try { return buildChart(spec); } catch (e) { return { error: e.message }; }
  }, [spec]);

  if (chart.error) return <p className="error-text">Could not draw this graph: {chart.error}</p>;

  const xAxis = (dataKey, type = 'number') => (
    <XAxis dataKey={dataKey} type={type} domain={type === 'number' ? ['dataMin', 'dataMax'] : undefined} tickFormatter={fmt} {...axis}
      label={chart.xLabel ? { value: chart.xLabel, position: 'insideBottom', offset: -4, fill: v('muted'), fontSize: 11 } : undefined} />
  );
  const yAxis = (
    <YAxis tickFormatter={fmt} {...axis} width={48}
      label={chart.yLabel ? { value: chart.yLabel, angle: -90, position: 'insideLeft', fill: v('muted'), fontSize: 11 } : undefined} />
  );
  const grid = <CartesianGrid strokeDasharray="3 3" stroke={v('line')} />;
  const legend = chart.keys.length > 1 ? <Legend wrapperStyle={{ fontSize: 11 }} /> : null;

  let body;
  if (chart.kind === 'line') {
    body = (
      <LineChart data={chart.data} margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
        {grid}{xAxis('x')}{yAxis}<Tooltip {...tooltip} formatter={fmt} labelFormatter={(v) => `${chart.xLabel || 'x'} = ${fmt(v)}`} />{legend}
        {chart.keys.map((k, i) => (
          <Line key={k.key} dataKey={k.key} name={k.label} stroke={COLORS[i % 4]} strokeWidth={2} dot={chart.smooth ? false : { r: 3 }}
            type={chart.smooth ? 'monotone' : 'linear'} connectNulls={false} isAnimationActive={false} />
        ))}
      </LineChart>
    );
  } else if (chart.kind === 'scatter') {
    body = (
      <ScatterChart margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
        {grid}{xAxis('x')}{yAxis}<Tooltip {...tooltip} formatter={fmt} />{legend}
        {chart.keys.map((k, i) => (
          <Scatter key={k.key} name={k.label} data={chart.data.filter((r) => r[k.key] !== null).map((r) => ({ x: r.x, y: r[k.key] }))}
            fill={COLORS[i % 4]} dataKey="y" isAnimationActive={false} />
        ))}
      </ScatterChart>
    );
  } else if (chart.kind === 'bar') {
    body = (
      <BarChart data={chart.data} margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
        {grid}{xAxis('name', 'category')}{yAxis}<Tooltip {...tooltip} formatter={fmt} />{legend}
        {chart.keys.map((k, i) => <Bar key={k.key} dataKey={k.key} name={k.label} fill={COLORS[i % 4]} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}
      </BarChart>
    );
  } else {
    body = (
      <PieChart>
        <Tooltip {...tooltip} formatter={fmt} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Pie data={chart.data} dataKey="value" nameKey="name" outerRadius="75%" isAnimationActive={false} label={({ name }) => name}>
          {chart.data.map((_, i) => <Cell key={i} fill={COLORS[i % 4]} />)}
        </Pie>
      </PieChart>
    );
  }

  return (
    <figure className="card w-full p-4" data-testid="graph">
      <figcaption className="mb-2 text-sm font-medium text-ink">{chart.title}</figcaption>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">{body}</ResponsiveContainer>
      </div>
      {spec.kind === 'function' && (
        <p className="mt-2 text-xs text-muted">
          Plotted on this device from: {(spec.functions || []).map((f) => f.expression).join(', ')}
        </p>
      )}
    </figure>
  );
};

export default GraphChart;
