// Schwarzschild null geodesics in the plane of each ray. Distances are in Rs.
// We need contours of constant disk radius for the SVG, so integrate a fan of
// rays once and invert the monotone u(b) curves at the requested deflections.
const { PI, sin, cos, atan2, sqrt } = Math;
export const CRITICAL = 1.5 * sqrt(3);
const STEPS = 768;
const step = PI / STEPS;

export function lens(elevation, shadowRadius) {
  // Spend extra samples near the critical impact parameter. A difference of
  // 0.001 Rs can separate light paths that wind around the hole different times.
  const b = [];
  for (let i = 0; i < 512; i++) b.push(0.01 + (CRITICAL - 0.11) * i / 512);
  for (let i = 0; i < 256; i++) b.push(CRITICAL - 0.1 * 10 ** (-6 * i / 256));
  b.push(CRITICAL);
  for (let i = 0; i <= 768; i++) b.push(CRITICAL + 10 ** (-7 + 7 * i / 768));
  for (let i = 1; i <= 1536; i++) b.push(CRITICAL + 32 ** (i / 1536));

  // Leapfrog for u'' = 3/2 u² - u, u = Rs/r. Start at infinity, stop at
  // escape or at the horizon. Each row is a fixed angle in the ray plane.
  const velocity = b.map(x => 1 / x);
  const rows = [new Float64Array(b.length)];
  for (let i = 1; i <= STEPS * 3; i++) {
    const prev = rows[i - 1], row = new Float64Array(b.length);
    for (let j = 0; j < b.length; j++) {
      const u = prev[j] + step * velocity[j];
      if (u >= 1 || u <= 0) {
        row[j] = u >= 1 ? 1 : 0;
        velocity[j] = 0;
      } else {
        row[j] = u;
        velocity[j] += step * u * (1.5 * u - 1);
      }
    }
    rows.push(row);
  }

  function invert(row, u) {
    let lo = 0, hi = row.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (row[mid] >= u) lo = mid;
      else hi = mid;
    }
    return b[lo] + (b[hi] - b[lo]) * (row[lo] - u) / (row[lo] - row[hi]);
  }

  const si = sin(elevation), ci = cos(elevation);
  const scale = shadowRadius / CRITICAL;
  return function project(radius, bearing, order = 0) {
    // Direct, opposite-side and full-turn images of the same surface.
    const x = sin(bearing), y = cos(bearing);
    const phi = atan2(si, ci * y);
    const angle = [phi, 2 * PI - phi, 2 * PI + phi][order] / step;
    const i = Math.floor(angle);
    const a = invert(rows[i], 1 / radius);
    const z = invert(rows[i + 1], 1 / radius);
    const impact = (a + (z - a) * (angle - i)) * scale;
    const d = order === 1 ? -impact : impact;
    return [x * d, y * d];
  };
}
