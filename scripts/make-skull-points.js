'use strict';
// Makes public/assets/requiem-skull-points.bin, the skull of the "Requiem" visual.
//
// Original Daily Music work, GPL-3.0-only. The skull is sculpted here from simple solids that are
// melted together and carved (a signed distance field), then covered with evenly spaced points.
// No scanned, downloaded or purchased model is involved: this file is the complete source.
//
//   node scripts/make-skull-points.js
//
// Format: 32-bit floats, five per point: x, y, z, part, random seed. The part is 0.5 to 0.95 for
// bone (brighter = higher) and one more than that for the lower jaw, which opens with the music.
const fs = require('node:fs');
const path = require('node:path');

const target = path.resolve(__dirname, '..', 'public', 'assets', 'requiem-skull-points.bin');
const SPACE = 0.0111;

// ---------- Solids. Negative is inside. The skull is symmetrical, so x is mostly |x|. ----------
const length = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);
const mix = (a, b, t) => a + (b - a) * t;
const limit = (v, a, b) => Math.max(a, Math.min(b, v));
function ellipsoid(p, c, r) {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2];
  const k = length(x, y, z), g = length(x / r[0], y / r[1], z / r[2]);
  return g < 1e-9 ? -Math.min(...r) : k * (k - 1) / g;
}
// A bar from a to b, ra thick at one end and rb at the other.
function bar(p, a, b, ra, rb = ra) {
  const ab = b.map((v, i) => v - a[i]), ap = p.map((v, i) => v - a[i]);
  const t = limit((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2), 0, 1);
  return length(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t) - mix(ra, rb, t);
}
function box(p, c, h, round) {
  const q = p.map((v, i) => Math.abs(v - c[i]) - h[i] + round);
  return length(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(...q), 0) - round;
}
const melt = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; };
const carve = (a, b, k) => -melt(-a, b, k);

// Teeth stand on a curved arch, one rounded peg each; `reach` is how far the arch goes round.
function teeth(p, y, tall, width, depth, front) {
  let best = 9;
  for (let i = 0; i < 7; i += 1) {
    const turn = (i + 0.5) * 0.205, x = Math.sin(turn) * width, z = front - (1 - Math.cos(turn)) * depth;
    const wide = i < 2 ? 0.0200 : i === 2 ? 0.0185 : 0.0205, high = tall * (i === 2 ? 1.12 : i > 4 ? 0.82 : 1);
    const local = [Math.cos(turn) * (p[0] - x) + Math.sin(turn) * (p[2] - z), p[1] - y, -Math.sin(turn) * (p[0] - x) + Math.cos(turn) * (p[2] - z)];
    best = Math.min(best, box(local, [0, 0, 0], [wide, high, 0.040], 0.0165));
  }
  return best;
}

function upperSkull(x, y, z) {
  const p = [Math.abs(x), y, z];
  // Braincase: a long egg, a higher forehead, wide sides and a low back of the head.
  let d = ellipsoid(p, [0, 0.36, -0.10], [0.655, 0.665, 0.715]);
  d = melt(d, ellipsoid(p, [0.16, 0.42, 0.30], [0.42, 0.44, 0.42]), 0.22);
  d = melt(d, ellipsoid(p, [0.36, 0.20, -0.20], [0.325, 0.37, 0.46]), 0.18);
  d = melt(d, ellipsoid(p, [0, -0.02, -0.50], [0.46, 0.36, 0.32]), 0.20);
  d = carve(d, ellipsoid(p, [0.74, 0.10, 0.36], [0.17, 0.36, 0.30]), 0.14); // temples
  // Brow ridge, and the frame around the eyes.
  d = melt(d, bar(p, [0.07, 0.155, 0.715], [0.40, 0.175, 0.62], 0.062, 0.052), 0.10);
  d = melt(d, bar(p, [0.44, 0.15, 0.58], [0.505, -0.10, 0.50], 0.056, 0.060), 0.08);
  d = melt(d, bar(p, [0.09, -0.225, 0.64], [0.45, -0.19, 0.53], 0.062, 0.080), 0.09);
  // Cheekbones, with the arch running back to the ear.
  d = melt(d, ellipsoid(p, [0.445, -0.235, 0.47], [0.135, 0.105, 0.135]), 0.10);
  d = Math.min(d, bar(p, [0.50, -0.215, 0.42], [0.625, -0.20, 0.08], 0.046, 0.040));
  d = melt(d, bar(p, [0.625, -0.20, 0.08], [0.56, -0.17, -0.12], 0.040, 0.058), 0.05);
  // Nose bridge and upper jaw.
  d = melt(d, bar(p, [0.0, 0.10, 0.70], [0.028, -0.075, 0.755], 0.056, 0.034), 0.09);
  d = melt(d, ellipsoid(p, [0.10, -0.37, 0.47], [0.27, 0.215, 0.27]), 0.12);
  d = melt(d, box(p, [0, -0.47, 0.50], [0.245, 0.075, 0.215], 0.07), 0.08);
  // Openings: eyes (slightly tilted), nose, and the hollow behind the cheekbones.
  const tilt = 0.16, ex = p[0] - 0.272, ey = p[1] + 0.028, eye = [ex * Math.cos(tilt) + ey * Math.sin(tilt), -ex * Math.sin(tilt) + ey * Math.cos(tilt), p[2]];
  d = carve(d, ellipsoid(eye, [0, 0, 0.66], [0.186, 0.172, 0.33]), 0.045);
  d = carve(d, bar(p, [0.030, -0.140, 0.74], [0.074, -0.290, 0.71], 0.040, 0.076), 0.02);
  d = carve(d, ellipsoid(p, [0.05, -0.23, 0.58], [0.075, 0.10, 0.18]), 0.03);
  d = Math.min(d, box(p, [0, -0.24, 0.60], [0.009, 0.09, 0.09], 0.008)); // the thin wall in the nose
  d = carve(d, ellipsoid(p, [0.42, -0.42, 0.20], [0.125, 0.23, 0.28]), 0.07);
  d = carve(d, box(p, [0, -0.66, -0.06], [0.24, 0.27, 0.44], 0.12), 0.14); // open underneath
  d = melt(d, ellipsoid(p, [0, -0.30, -0.42], [0.30, 0.12, 0.26]), 0.16);
  // Mastoids behind the ears, and the upper teeth.
  d = melt(d, bar(p, [0.47, -0.22, -0.22], [0.43, -0.42, -0.17], 0.095, 0.052), 0.08);
  return Math.min(d, teeth(p, -0.595, 0.082, 0.262, 0.215, 0.715));
}

function lowerJaw(x, y, z) {
  const p = [Math.abs(x), y, z];
  let d = teeth(p, -0.752, 0.070, 0.250, 0.205, 0.690);
  // The body curves from the chin to the corner, then rises to the joint in front of the ear.
  let body = 9;
  const bend = [[0, -0.955, 0.655], [0.13, -0.945, 0.63], [0.27, -0.905, 0.49], [0.375, -0.855, 0.28], [0.455, -0.79, 0.06]];
  for (let i = 0; i < bend.length - 1; i += 1) body = melt(body, bar(p, bend[i], bend[i + 1], 0.082 - i * 0.004, 0.078 - i * 0.004), 0.03);
  const ridge = [[0, -0.86, 0.645], [0.14, -0.855, 0.61], [0.25, -0.84, 0.47], [0.36, -0.80, 0.26], [0.44, -0.70, 0.08]];
  for (let i = 0; i < ridge.length - 1; i += 1) body = melt(body, bar(p, ridge[i], ridge[i + 1], 0.064), 0.05);
  body = melt(body, ellipsoid(p, [0.075, -1.005, 0.655], [0.125, 0.078, 0.085]), 0.06); // chin
  body = melt(body, box([p[0] - (p[1] + 0.55) * -0.10, p[1], p[2] - (p[1] + 0.55) * 0.16], [0.500, -0.56, 0.075], [0.036, 0.25, 0.150], 0.034), 0.06);
  body = melt(body, bar(p, [0.525, -0.36, -0.01], [0.540, -0.245, -0.045], 0.052, 0.056), 0.04);
  body = melt(body, bar(p, [0.510, -0.36, 0.165], [0.500, -0.27, 0.190], 0.040, 0.022), 0.04);
  body = carve(body, ellipsoid(p, [0.52, -0.262, 0.075], [0.09, 0.075, 0.062]), 0.03);
  return Math.min(d, body);
}

// ---------- Points: spread at random over the surface, none closer to another than SPACE. ----------
function cover(solid, low, high, random) {
  const candidates = [], e = 0.0015, fine = SPACE * 0.62;
  const [nx, ny, nz] = low.map((v, i) => Math.ceil((high[i] - v) / fine));
  // Whole blocks far from the surface are skipped.
  const BLOCK = 6, near = [];
  for (let i = 0; i <= nx; i += BLOCK) for (let j = 0; j <= ny; j += BLOCK) for (let k = 0; k <= nz; k += BLOCK) {
    const middle = [i, j, k].map((n, axis) => low[axis] + (n + BLOCK / 2) * fine);
    if (Math.abs(solid(...middle)) > BLOCK * fine * 1.8) continue;
    for (let a = 0; a < BLOCK; a += 1) for (let b = 0; b < BLOCK; b += 1) for (let c = 0; c < BLOCK; c += 1) near.push([i + a, j + b, k + c]);
  }
  for (const [i, j, k] of near) {
    let x = low[0] + (i + random()) * fine, y = low[1] + (j + random()) * fine, z = low[2] + (k + random()) * fine;
    if (Math.abs(solid(x, y, z)) > fine) continue;
    let gx = 0, gy = 0, gz = 0;
    for (let turn = 0; turn < 4; turn += 1) {
      const d = solid(x, y, z);
      gx = solid(x + e, y, z) - solid(x - e, y, z); gy = solid(x, y + e, z) - solid(x, y - e, z); gz = solid(x, y, z + e) - solid(x, y, z - e);
      const g = length(gx, gy, gz) || 1;
      gx /= g; gy /= g; gz /= g;
      x -= gx * d; y -= gy * d; z -= gz * d;
    }
    if (Math.abs(solid(x, y, z)) <= 0.004) candidates.push([x, y, z, gx, gy, gz, random()]);
  }
  for (let i = candidates.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [candidates[i], candidates[j]] = [candidates[j], candidates[i]]; }
  const cells = new Map(), points = [];
  for (const point of candidates) {
    const [a, b, c] = point.slice(0, 3).map((v) => Math.floor(v / SPACE));
    let free = true;
    for (let i = -1; free && i <= 1; i += 1) for (let j = -1; free && j <= 1; j += 1) for (let k = -1; free && k <= 1; k += 1) {
      for (const other of cells.get(`${a + i},${b + j},${c + k}`) || []) {
        if (length(point[0] - other[0], point[1] - other[1], point[2] - other[2]) < SPACE) { free = false; break; }
      }
    }
    if (!free) continue;
    const key = `${a},${b},${c}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(point);
    points.push(point);
  }
  return points;
}

function make() {
  let state = 20261229;
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  const upper = cover(upperSkull, [-0.76, -0.76, -0.90], [0.76, 1.10, 0.92], random);
  const jaw = cover(lowerJaw, [-0.66, -1.12, -0.16], [0.66, -0.16, 0.80], random);
  // Only what can be seen: the inside of the braincase stays empty.
  const seen = upper.filter(([x, y, z, gx, gy, gz]) => !(y > -0.30 && gx * x + gy * (y - 0.3) + gz * (z + 0.1) < -0.02 && z < 0.30));
  const floats = [];
  const add = (points, part) => points.forEach(([x, y, z, gx, gy, gz, chance]) => {
    const light = limit(0.52 + Math.max(0, gz) * 0.16 + Math.max(0, gy) * 0.08 + (chance - 0.5) * 0.06, 0.5, 0.95);
    floats.push(x, y, z, part + light, chance * 1000);
  });
  add(seen, 0);
  add(jaw, 1);
  return Float32Array.from(floats);
}

if (require.main === module) {
  const data = make();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(data.buffer));
  console.log(`Wrote ${data.length / 5} points (${data.byteLength} bytes) to ${path.relative(process.cwd(), target)}`);
}
module.exports = { make, upperSkull, lowerJaw };
