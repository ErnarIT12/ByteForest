import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OverviewLoadChart } from './OverviewLoadChart';

const chart = (cpu: number[]) => renderToStaticMarkup(
  <OverviewLoadChart cpuPct={null} memPct={null} memHistory={[]} cpuHistory={cpu.map((v, i) => ({ t: 1000 * i, v }))} />,
);

describe('OverviewLoadChart', () => {
  it('marks where the load is now with a round point, outside of the drawing that is stretched to the width', () => {
    const [drawing, beside] = chart([10, 50]).split('</svg>');
    expect(drawing).not.toContain('chart-point');
    expect(beside).toMatch(/class="chart-point" style="left:100%;top:50%"/);
    expect(chart([])).not.toContain('chart-point');
  });
});
