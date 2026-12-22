/**
 * Portable math for the simulation. Browsers are free to round Math.sin, cos, exp and hypot
 * differently, which would slowly tear two phones apart in a duel. Plain arithmetic and sqrt are
 * exact by the standard, so these versions give identical bits everywhere.
 */
const HALF_PI_HI = 1.5707963267341256, HALF_PI_LO = 6.077100506506192e-11, LN2 = 0.6931471805599453;

// Both kernels expect |r| <= pi/4.
function sinK(r: number) {
  const z = r * r;
  return r + r * z * (-1.66666666666666324348e-1 + z * (8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)))));
}
function cosK(r: number) {
  const z = r * r;
  return 1 - 0.5 * z + z * z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5 + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 - z * 1.13596475577881948265e-11)))));
}
function quadrant(x: number, shift: number) {
  const k = Math.round(x / (HALF_PI_HI + HALF_PI_LO)), r = x - k * HALF_PI_HI - k * HALF_PI_LO, q = (((k + shift) % 4) + 4) % 4;
  return q === 0 ? sinK(r) : q === 1 ? cosK(r) : q === 2 ? -sinK(r) : -cosK(r);
}
export const dsin = (x: number) => quadrant(x, 0);
export const dcos = (x: number) => quadrant(x, 1);

export function dexp(x: number) {
  const k = Math.round(x / LN2), r = x - k * LN2;
  let sum = 1, term = 1;
  for (let i = 1; i < 16; i++) { term *= r / i; sum += term; }
  for (let i = 0; i < k; i++) sum *= 2;
  for (let i = 0; i > k; i--) sum *= 0.5;
  return sum;
}
export const hyp = (x: number, y: number) => Math.sqrt(x * x + y * y);
