/** Icons of the climb powers: one set of shapes for the world and for the counters on the screen. */
import type { PowerId } from '../game/tower.ts';

const SHAPES: Record<PowerId, string> = {
  shield: 'M12 2.5l8 2.800v6.200c0 5-3.400 8.600-8 10.300-4.600-1.700-8-5.300-8-10.300V5.300z',
  freeze: 'M12 2.500v19M3.800 7.250l16.400 9.500M20.200 7.250L3.800 16.750M9.300 4.200L12 6.600l2.700-2.400M9.300 19.800l2.700-2.400 2.700 2.400M4 11l3.500-1.200-.7-3.600M20 13l-3.500 1.200.7 3.600M20 11l-3.500-1.200.7-3.600M4 13l3.500 1.200-.7 3.600',
  wings: 'M5 12.500l7-7 7 7M5 19.500l7-7 7 7',
  magnet: 'M5.500 4v8a6.500 6.500 0 0 0 13 0V4M3.500 8.500h4M16.500 8.500h4',
  double: 'M4 8l6.500 8M10.500 8L4 16M14 9.700c.4-3.300 5.800-3.200 5.800 0 0 2.300-3.600 3.800-5.800 6.600h6.200',
  boost: 'M12 2.500c3.600 2.600 5 6.400 4.500 11h-9C7 8.900 8.400 5.100 12 2.500zM7.400 10.500L4 15.500l3.800-.6M16.600 10.500l3.400 5-3.800-.6M10 17.500l2 4 2-4z',
};
const SOLID: Partial<Record<PowerId, boolean>> = { shield: true, boost: true };

export const powerSvg = (id: PowerId) => `<svg viewBox="0 0 24 24"><path ${SOLID[id] ? 'class="f"' : ''} d="${SHAPES[id]}"/></svg>`;

export function powerIcon(id: PowerId, px: number): HTMLCanvasElement {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, p = new Path2D(SHAPES[id]);
  c.width = c.height = px;
  g.scale(px / 28, px / 28); g.translate(2, 2);
  g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#fff';
  g.lineWidth = SOLID[id] ? 1.2 : id === 'freeze' ? 1.9 : 3.4;
  if (SOLID[id]) g.fill(p);
  g.stroke(p);
  return c;
}
