// Rebuild with node scripts/build.mjs --black-hole. Work in the
// camera's frame, with the projected disk along x and the near side at +y.
import { lens } from "./lensing.mjs";

const { PI, sin, cos, exp, sqrt, hypot, round, max, min } = Math;
const TAU = PI * 2;
const WIDTH = 1260, HEIGHT = 478, SHADOW = 103;
const inner = 2.86, outer = 26, ELEVATION = .063;
const num = x => Math.round(x * 100) / 100;
const orbitalPeriod = r => num(18 * (r / 3) ** 1.5);
const point = ([x, y]) => `${num(x)} ${num(y)}`;
const clamp = x => min(1, max(0, x));
const mix = (a, b, t) => a + (b - a) * t;
const line = (count, make) => Array.from({ length: count }, (_, i) => make(i)).join("\n");

function random(seed) {
  return (low = 0, high = 1) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return mix(low, high, seed / 4294967296);
  };
}

function stops(colors) {
  return colors.map(([at, color, alpha = 1]) =>
    `<stop offset="${at}" stop-color="${color}" stop-opacity="${num(alpha)}"/>`).join("");
}

function glow(id, color, power = 1) {
  return `<radialGradient id="${id}">${stops([[0, color, power], [.23, color, power * .57],
    [.55, color, power * .16], [1, color, 0]])}</radialGradient>`;
}

function oval(id, x, y, rx, ry, strength) {
  return `<ellipse cx="${x}" cy="${y}" rx="${num(rx)}" ry="${num(ry)}" fill="url(#${id})" opacity="${num(strength)}"/>`;
}

// A sparse, static field of unresolved points, not a map of a particular
// sky. Do not paint a Galactic plane, artificial diffraction or twinkling.
function sky() {
  const rnd = random(739742);
  const stars = line(760, () => {
    const x = rnd(-666, 666), y = rnd(-320, 320);
    const d = hypot(x, y);
    if (d < SHADOW + 1) return "";
    const flux = rnd() ** 6;
    const radius = .22 + .44 * flux;
    const alpha = (.21 + .58 * flux) * clamp((d - SHADOW) / 48);
    return `<circle cx="${num(x)}" cy="${num(y)}" r="${num(radius)}" opacity="${num(alpha)}"/>`;
  });
  return `<rect x="-700" y="-360" width="1400" height="720" fill="#020306"/>
  <g fill="#edeef0">${stars}</g>`;
}

function definitions() {
  const bounds = 'filterUnits="userSpaceOnUse" x="-680" y="-351" width="1360" height="702" color-interpolation-filters="sRGB"';
  return `<defs>
  <clipPath id="frame"><rect width="${WIDTH}" height="${HEIGHT}" rx="25"/></clipPath>
  ${glow("amber", "#ff671a")}
  ${glow("flame", "#ffa747")}
  ${glow("pearl", "#fff4d7")}
  ${glow("rust", "#b7300b")}
  <radialGradient id="falloff" r=".63">${stops([[0, "#00020a", 0], [.56, "#00020a", .03], [.83, "#000007", .26], [1, "#000007", .8]])}</radialGradient>
  <radialGradient id="shadow">${stops([[0, "#000003"], [.74, "#010106"], [.94, "#050306"], [.993, "#1b0f0a"], [1, "#341b0c"]])}</radialGradient>
  <linearGradient id="rim">${stops([[0, "#fff9ec"], [.33, "#ffdc9b"], [.66, "#ffa344"], [1, "#c04218"]])}</linearGradient>
  <linearGradient id="filament" gradientUnits="userSpaceOnUse" x1="-666" x2="666">
    ${stops([[0, "#ef6220", .5], [.205, "#ffb859", .75], [.38, "#fffde9"], [.49, "#fff0b2"], [.6, "#ffac51", .84], [.8, "#fe6826", .66], [1, "#d32b12", .51]])}
  </linearGradient>
  <linearGradient id="depth" x2="0" gradientUnits="userSpaceOnUse" y1="-300" y2="75">
    ${stops([[0, "#000"], [.15, "#202020"], [.28, "#999"], [.415, "#fff"], [.85, "#fff"], [.89, "#ccc"], [.945, "#181818"], [1, "#000"]])}
  </linearGradient>
  <mask id="transmission" maskUnits="userSpaceOnUse" x="-690" y="-355" width="1380" height="710">
    <rect x="-690" y="-355" width="1380" height="710" fill="url(#depth)"/>
  </mask>
  <radialGradient id="occlusion">
    ${stops([[0, "#000"], [.86, "#000"], [.96, "#0a0a0a"], [.99, "#242424"], [1, "#fff"]])}
  </radialGradient>
  <linearGradient id="foreground" x2="0" y2="1">
    ${stops([[0, "#000", 0], [.25, "#fff", .025], [.43, "#fff", .26], [.54, "#fff", 1], [.74, "#fff", .44], [1, "#000", 0]])}
  </linearGradient>
  <mask id="visibleLight" maskUnits="userSpaceOnUse" x="-690" y="-355" width="1380" height="710">
    <rect x="-690" y="-355" width="1380" height="710" fill="white"/>
    <circle r="${SHADOW + 1}" fill="url(#occlusion)"/>
    <rect x="-112" y="-35" width="224" height="78" fill="url(#foreground)"/>
  </mask>
  <filter id="plasma" ${bounds}>
    <feGaussianBlur stdDeviation=".18"/>
  </filter>
  ${[1.6, 5, 14, 42, 85].map((v, i) => `<filter id="blur${i}" ${bounds}><feGaussianBlur stdDeviation="${v}"/></filter>`).join("\n")}
</defs>`;
}

// Sample densely where a small change in bearing sweeps across the near
// edge. Fit each quadratic through the actual midpoint of the projected arc.
function orbit(project, radius, order, perturb = () => 0) {
  const at = t => project(radius + perturb(t), t, order);
  const knots = [0, 38, 58, 70, 76, 80, 83, 85, 87, 88.5, 90, 91.5, 93, 95,
    98, 102, 108, 116, 126, 138, 152, 166, 180];
  const angles = knots.concat(knots.slice(0, -1).reverse().map(t => 360 - t));
  let a = at(0), d = "M" + point(a) + "Q";
  for (let i = 1; i < angles.length; i++) {
    const t = angles[i] * PI / 180, prev = angles[i - 1] * PI / 180;
    const b = at(t), mid = at((t + prev) * .5);
    const control = mid.map((v, k) => 2 * v - (a[k] + b[k]) / 2);
    d += point(control) + " " + point(b) + " ";
    a = b;
  }
  return d.trimEnd() + "Z";
}

// Exposure and temperature fall with radius. Approximate Doppler asymmetry
// with a gradient across each band of constant radius. The left limb approaches us.
function spectrum(r, order) {
  const peak = 1 - exp(-(r - inner) * 6.8);
  const heat = peak * (3.23 / r) ** (order ? 3.8 : 2.36);
  const gradient = [-1, -.73, -.35, 0, .34, .72, 1].map(x => {
    const speed = .69 / sqrt(r);
    const t = heat * (1 - speed * x) ** 1.72 * (order ? .87 : 1.1);
    const red = 1 - exp(-3.4 * t ** .81);
    const green = 1 - exp(-1.62 * t ** .98);
    const blue = 1 - exp(-.79 * t ** 1.3);
    const rgb = [red, green, blue].map(v => round(v * 255).toString(16).padStart(2, "0"));
    return [(x + 1) / 2, "#" + rgb.join(""), 1];
  });
  return stops(gradient);
}

function surface(project, order) {
  const count = order ? 38 : 78;
  const limit = order ? 10 : outer;
  const id = order ? "secondary" : "direct";
  const at = i => inner * (limit / inner) ** (i / count);
  const bands = [], colors = [];
  // Stack continuous surfaces down to a common inner edge. At grazing
  // incidence a narrow annulus can be much thinner than a pixel. Adjacent
  // antialiased annuli otherwise let the dark background leak between them.
  const innerEdge = orbit(project, inner, order);
  const coverage = i => clamp((limit - at(i)) / (limit * .39));
  for (let i = count; i > 0; i--) {
    const r = at(i), mid = at(i - .5);
    const prev = coverage(i);
    const alpha = prev >= 1 ? 1 : (coverage(i - 1) - prev) / (1 - prev);
    // The outer disk is optically thin and should disappear into the black
    // background. Keeping a dark, opaque tail reads as dirty spots at profile
    // image size, so let the emission fall off exponentially with radius.
    const fade = order
      ? exp(-.36 * (mid - inner))
      : exp(-.24 * (mid - inner));
    const paint = id + i;
    colors.push(`<linearGradient id="${paint}">${spectrum(mid, order)}</linearGradient>`);
    const ring = orbit(project, r, order) + innerEdge;
    bands.push(`<path d="${ring}" fill="url(#${paint})" opacity="${num(alpha * fade)}"/>`);
  }
  return `<defs>${colors.join("\n")}</defs>
  <g id="${id}" fill-rule="evenodd">${bands.join("\n")}</g>`;
}

// Dashes close on a whole number of pattern repetitions. Different starting
// offsets de-correlate the filaments. The same radius has the same period
// in every image, with larger orbits following the r^(3/2) rotation law.
function flow(project, order) {
  const rnd = random(5941231 + order);
  const numRings = [132, 58, 12][order];
  const maxR = [outer, 10, 7][order];
  const streams = line(numRings, i => {
    const r = inner * (maxR / inner) ** ((i + rnd()) / numRings);
    const t = (r - inner) / (maxR - inner);
    const emission = rnd(.075, .24);
    const amount = (order === 2 ? .64 : order ? .86 : 1) * (1 - t ** .66);
    const width = (.18 + rnd() ** 3 * .64) * (order ? .58 : .82) * (1 + t * .7);
    const phase = rnd(0, TAU), wave = round(rnd(2, 11));
    const path = orbit(project, r, order, a =>
      (.029 * r) * (.37 * sin(wave * a + phase) + .63 * cos(3 * a - phase)));
    const period = orbitalPeriod(r);
    const segments = Array.from({ length: 2 * Math.floor(rnd(9, 24)) }, (_, k) =>
      num((k % 2 ? rnd(2, 38) : .35 + rnd() ** 3 * 25)));
    const length = num(segments.reduce((sum, x) => sum + x, 0));
    const start = num(-length * rnd());
    const opacity = num(emission * amount);
    return `<path class="stream" d="${path}" pathLength="${length}" stroke="url(#filament)" stroke-width="${num(width)}" stroke-opacity="${opacity}" stroke-dasharray="${segments.join(" ")}" stroke-dashoffset="${start}" style="--travel:${num(start - length)}px;--period:${period}s"/>`;
  });
  return `<g fill="none" stroke-linecap="round">${streams}</g>`;
}

// Sheared sheets of gas, laid out in the disk plane before projecting.
// All strands in a bundle follow the same spiral and fold around the same
// eddy. Crossing the far side stretches them into the vertical images.
function ribbons(project, order) {
  const rnd = random(81913 + order);
  const limit = order ? 7 : 24;
  const inclination = sin(ELEVATION);
  const bundles = line(order ? 18 : 38, i => {
    const r = 2.97 * (limit / 2.97) ** rnd();
    const start = i % 3 === 0 ? PI + rnd(-.43, .09) : rnd(-PI, PI);
    const span = rnd(.22, 1.42);
    const tilt = rnd(-.09, .06);
    const phase = rnd(0, TAU);
    const strength = (order ? .62 : .83) * (1 - (r / limit) ** 1.6);
    const folds = rnd(4, 11);
    const points = [];
    for (let t = 0; ; ) {
      const angle = start + span * t;
      const bearing = Math.atan2(sin(angle), inclination * cos(angle));
      const drift = .014 * sin(phase + folds * t) + .004 * sin(phase + 31 * t);
      points.push([bearing, t, r * (1 + tilt * t + drift)]);
      if (t === 1) break;
      t = min(1, t + min(.055, .14 * (.065 + Math.abs(sin(angle))) / span));
    }
    return line(4, j => {
      const upper = [], lower = [];
      const w = j ? rnd(.0012, .005) : rnd(.008, .026);
      const separation = rnd(-.048, .048);
      for (const [a, t, center] of points) {
        const radius = max(inner, center + r * separation * (.66 + .34 * cos(phase + t * 8)));
        const width = r * w * sin(t * PI) ** 1.4 * (.75 + .25 * cos(phase + 15 * t));
        upper.push(point(project(radius + width, a, order)));
        lower.push(point(project(radius - width, a, order)));
      }
      const opacity = strength * (j ? rnd(.025, .11) : rnd(.035, .12));
      return `<path fill="url(#filament)" opacity="${num(opacity)}" d="M${upper.join(" ")} ${lower.reverse().join(" ")}Z"/>`;
    });
  });
  return `<g>${bundles}</g>`;
}

// A few hot knots pull out long luminous tails. Each strand is layered
// head to tail, with a single path shared by all the exposures. One dash
// pattern cycle is exactly one orbit, including for still-image renderers.
function hotSpots(project, order) {
  const rnd = random(161201 + order);
  return line(order ? 13 : 42, i => {
    const r = 2.96 + rnd() ** 1.8 * (order ? 2.5 : 12);
    const period = orbitalPeriod(r);
    const id = `knot${order}-${i}`;
    const path = orbit(project, r, order);
    const phase = num(1000 * rnd());
    const alpha = num((order ? .44 : .65) * min(1, (3 / r) ** .6));
    const length = rnd(17, 86);
    const trail = [.12, .23, .43, 1].map((fraction, j) => {
      const dash = num(fraction * length);
      const start = num(phase + dash);
      return `<use href="#${id}" class="stream" stroke="${j > 1 ? "url(#filament)" : "#fff9e1"}" stroke-width="${[.83, 1.6, 2.7, 6][j]}" opacity="${[1, .63, .42, .14][j]}" stroke-dasharray="${dash} ${num(1000 - dash)}" stroke-dashoffset="${start}" style="--travel:${num(start - 1000)}px"/>`;
    });
    return `<g fill="none" stroke-linecap="round" opacity="${alpha}" style="--period:${period}s">
      <defs><path id="${id}" d="${path}" pathLength="1000"/></defs>
      ${trail.reverse().join("")}
    </g>`;
  });
}

function caustics(project, order) {
  const rnd = random(440864 + order);
  return `<g fill="none" stroke="url(#rim)" style="mix-blend-mode:screen" opacity="${order ? .71 : .91}">
    ${line(12, i => {
      const r = 3.06 + rnd() * .49;
      const width = [.65, .91, .33, .59][i % 4];
      const path = orbit(project, r, order, t => .026 * sin(6 * t + i));
      return `<path d="${path}" stroke-width="${width}" opacity="${num(.28 + rnd() * .64)}"/>`;
    })}
  </g>`;
}

// Short tapered eddies run along the local tangent. Distributing their
// centres along the projected circumference avoids polar clumps.
function eddies(project, order) {
  const rnd = random(271831 + order), limit = order ? 8 : 23;
  const strokes = new Map();
  const count = order ? 180 : 620;
  for (let i = 0; i < count; i++) {
    const r = inner * (limit / inner) ** rnd();
    const t = rnd(0, TAU);
    const a = !order && rnd() < .55 ? (rnd() < .5 ? -1 : 1) * (PI / 2 + rnd(-.19, .19)) : t;
    const [x, y] = project(r, a, order);
    if (Math.abs(y) > 334 || Math.abs(x) > 684) continue;
    const [xx, yy] = project(r, a + .001, order);
    const speed = hypot(xx - x, yy - y) / .001;
    const len = min(.14, rnd(2, 23) * (r / 4) ** .39 / speed);
    const width = (.11 + rnd() ** 4 * 1.12) * (order ? .55 : 1);
    const q = project(r, a - len, order), p = project(r + rnd(-.05, .05), a + len, order);
    const cx = 2 * x - (q[0] + p[0]) / 2, cy = 2 * y - (q[1] + p[1]) / 2;
    const u = (yy - y) * 1000 / speed * width, v = (x - xx) * 1000 / speed * width;
    const path = `M${point(q)}Q${point([cx + u, cy + v])} ${point(p)}Q${point([cx - u, cy - v])} ${point(q)}Z`;
     const opacity = round(16 * rnd(.025, .19) * (1 - (r / limit) ** 1.25)) / 16;
    const key = `fill="url(#filament)" opacity="${num(opacity)}"`;
    if (!strokes.has(key)) strokes.set(key, []);
    strokes.get(key).push(path);
  }
  return Array.from(strokes, ([props, paths]) => `<path ${props} d="${paths.join("")}"/>`).join("\n");
}

function bloom(project, order) {
  const id = order ? "echo" : "main";
  const scale = order ? .54 : 1;
  const d = orbit(project, 3.21, order);
  return `<defs><path id="${id}Glow" fill="none" d="${d}" stroke="url(#rim)"/></defs>
  <g style="mix-blend-mode:screen">
  ${[.54, .43, .29, .25, .17].map((power, i) => {
    const w = [2, 6, 16, 43, 79][i] * scale;
    return `<use href="#${id}Glow" filter="url(#blur${i})" opacity="${num(power * scale)}" stroke-width="${num(w)}"/>`;
  }).join("\n")}
  </g>`;
}

// The surface supplies the dark and light variations. Added structures
// only contribute emission, even when a moving filament crosses a hot spot.
function emission(project, order) {
  return `<g style="mix-blend-mode:screen">
    ${ribbons(project, order)}
    ${eddies(project, order)}
    ${flow(project, order)}
    ${hotSpots(project, order)}
  </g>`;
}

function photonRing(project) {
  return `<circle r="${SHADOW + 1}" fill="none" stroke="url(#rim)" stroke-width="9" filter="url(#blur2)" opacity=".47"/>
  <circle r="${SHADOW}" fill="url(#shadow)"/>
  <g fill="none" stroke="url(#rim)">
    <circle r="${SHADOW}" stroke-width="3" filter="url(#blur1)" opacity=".85"/>
    <circle r="${SHADOW}" stroke-width="1.4"/>
    <circle r="${SHADOW - 1.35}" stroke-width=".4" opacity=".84"/>
    <path d="${orbit(project, 3.4, 2)}" stroke-width=".66"/>
  </g>
  <g style="mix-blend-mode:screen">${flow(project, 2)}</g>`;
}

export function blackHoleSvg() {
  const project = lens(ELEVATION, SHADOW);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="title desc">
  <title id="title">OddlyLabs · Photon orbit</title>
  <desc id="desc">A hot accretion disk crosses a black hole’s shadow. Gravity bends light from the far side into fine arcs above and below the shadow.</desc>
  <style>
    @media (prefers-reduced-motion: no-preference) {
      .stream { animation: orbit var(--period) linear infinite }
      @keyframes orbit { to { stroke-dashoffset: var(--travel) } }
    }
  </style>
  ${definitions()}
  <g clip-path="url(#frame)">
    <g transform="translate(630 242) rotate(-6.5)">
      ${sky()}
      ${oval("rust", -37, -15, 483, 274, .33)}
      ${oval("amber", -131, -45, 233, 210, .22)}
      ${surface(project, 1)}
      ${emission(project, 1)}
      ${caustics(project, 1)}
      ${bloom(project, 1)}
      ${photonRing(project)}
      <g mask="url(#transmission)">
        ${surface(project, 0)}
        ${emission(project, 0)}
        ${caustics(project, 0)}
      </g>
      <g mask="url(#visibleLight)">
        ${bloom(project, 0)}
        <g style="mix-blend-mode:screen">
          ${oval("flame", -164, 0, 227, 36, .25)}
          ${oval("pearl", -142, -2, 58, 23, .41)}
          ${oval("flame", 142, 0, 91, 25, .13)}
        </g>
      </g>
    </g>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#falloff)"/>
  </g>
</svg>\n`;
}
