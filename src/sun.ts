/** Where the sun is, and which ground it reaches. */

/** Sun height and compass direction in degrees, from the low precision formulas in the Astronomical Almanac. Good to about a hundredth of a degree. */
export function sun(at: Date, lat: number, lon: number) {
  const R = Math.PI / 180;
  const n = at.getTime() / 86400000 + 2440587.5 - 2451545;
  const mean = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * R;
  const long = (mean + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R;
  const tilt = (23.439 - 0.0000004 * n) * R;
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(long), Math.cos(long));
  const dec = Math.asin(Math.sin(tilt) * Math.sin(long));
  const turn = ((18.697374558 + 24.06570982441908 * n) % 24) * 15 * R + lon * R - ra;
  const up = Math.asin(Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(turn));
  const dir = Math.atan2(-Math.sin(turn), Math.tan(dec) * Math.cos(lat * R) - Math.sin(lat * R) * Math.cos(turn));
  return { height: up / R, compass: (dir / R + 360) % 360 };
}

export type Grid = { w: number; h: number; cell: number; roof: Float32Array; crown: Float32Array };

/** Draws building heights and tree crowns onto a grid of small squares. Shapes use the packed form in map.json. */
export function grid(width: number, height: number, unit: number, buildings: number[][], trees: number[], cell = 2): Grid {
  const w = Math.ceil(width / cell);
  const h = Math.ceil(height / cell);
  const roof = new Float32Array(w * h);
  const crown = new Float32Array(w * h);
  for (const b of buildings) {
    const xs: number[] = [];
    const ys: number[] = [];
    let x = 0;
    let y = 0;
    for (let i = 1; i < b.length; i += 2) {
      x += b[i];
      y += b[i + 1];
      xs.push((x * unit) / cell);
      ys.push((y * unit) / cell);
    }
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(...ys)));
    for (let row = y0; row <= y1; row++) {
      const cy = row + 0.5;
      const hits: number[] = [];
      for (let i = 0, j = xs.length - 1; i < xs.length; j = i++)
        if (ys[i] > cy !== ys[j] > cy) hits.push(xs[i] + ((cy - ys[i]) / (ys[j] - ys[i])) * (xs[j] - xs[i]));
      hits.sort((p, q) => p - q);
      for (let k = 0; k + 1 < hits.length; k += 2)
        for (let c = Math.max(0, Math.ceil(hits[k] - 0.5)); c <= Math.min(w - 1, Math.floor(hits[k + 1] - 0.5)); c++)
          roof[row * w + c] = Math.max(roof[row * w + c], b[0]);
    }
  }
  for (let i = 0; i < trees.length; i += 3) {
    const t = tree(trees[i + 2]);
    const cx = (trees[i] * unit) / cell;
    const cy = (trees[i + 1] * unit) / cell;
    const r = t.radius / cell;
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, cy + r); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, cx + r); x++)
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) crown[y * w + x] = Math.max(crown[y * w + x], t.tall);
  }
  return { w, h, cell, roof, crown };
}

/** Rough size of a street tree in meters, from the width of its trunk in inches. Bigger trunks grow more slowly. */
export function tree(trunk: number) {
  const cm = trunk * 2.54;
  return { radius: Math.min(8.5, 1 + 0.105 * cm), tall: Math.min(24, 3.5 + 0.27 * cm) };
}

/**
 * Shade on the ground, from 0 for full sun to 255 for full shade.
 * It sweeps the grid away from the sun and carries each shadow's height along, dropping it a little at every step.
 */
export function shade(g: Grid, height: number, compass: number, leaves: number): Uint8Array {
  const { w, h, cell, roof, crown } = g;
  const out = new Uint8Array(w * h);
  if (height <= 0) return out.fill(255);
  const R = Math.PI / 180;
  // The way the shadow falls, with x to the east and y to the south.
  const dx = -Math.sin(compass * R);
  const dy = Math.cos(compass * R);
  const wide = Math.abs(dx) >= Math.abs(dy);
  const slope = wide ? dy / Math.abs(dx) : dx / Math.abs(dy);
  const drop = (cell * Math.hypot(1, slope) * Math.sin(height * R)) / Math.cos(height * R);
  const long = wide ? w : h;
  const across = wide ? h : w;
  const ahead = (wide ? dx : dy) > 0;
  let wall = new Float32Array(across);
  let leaf = new Float32Array(across);
  let nextWall = new Float32Array(across);
  let nextLeaf = new Float32Array(across);
  for (let s = 0; s < long; s++) {
    const line = ahead ? s : long - 1 - s;
    for (let a = 0; a < across; a++) {
      const from = a - slope;
      const lo = Math.floor(from);
      const f = from - lo;
      const p = lo >= 0 && lo < across ? wall[lo] : 0;
      const q = lo + 1 >= 0 && lo + 1 < across ? wall[lo + 1] : 0;
      const u = lo >= 0 && lo < across ? leaf[lo] : 0;
      const v = lo + 1 >= 0 && lo + 1 < across ? leaf[lo + 1] : 0;
      const carried = p * (1 - f) + q * f - drop;
      const shadeOf = u * (1 - f) + v * f - drop;
      const i = wide ? a * w + line : line * w + a;
      // Shade counts at head height, about 1.5 meters up.
      const dark = Math.max(0, Math.min(1, (carried - 1.5) / Math.max(1, drop) + 0.5));
      const green = Math.max(0, Math.min(1, (Math.max(shadeOf, crown[i]) - 1.5) / Math.max(1, drop) + 0.5)) * leaves;
      out[i] = 255 * Math.max(dark, green);
      nextWall[a] = Math.max(carried, roof[i]);
      nextLeaf[a] = Math.max(shadeOf, crown[i]);
    }
    [wall, nextWall] = [nextWall, wall];
    [leaf, nextLeaf] = [nextLeaf, leaf];
  }
  return out;
}

/** How much light street trees block. Leafy from May to October, bare in winter. */
export const leafiness = (month: number) => [0.2, 0.2, 0.2, 0.45, 0.8, 0.8, 0.8, 0.8, 0.8, 0.75, 0.4, 0.2][month];
