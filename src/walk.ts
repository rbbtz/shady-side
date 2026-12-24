import type { Grid } from "./sun.ts";

/** Finds walks that trade distance for shade, on a network with a sidewalk on each side of every street. */

export type CityMap = {
  south: number;
  west: number;
  north: number;
  east: number;
  width: number;
  height: number;
  unit: number;
  buildings: number[][];
  trees: number[];
  nodes: number[];
  /** From corner, to corner, street name, side of the street, shape. */
  edges: [number, number, number, number, number[]][];
  names: string[];
  labels: [number, number, number, number][];
};
export type Point = [number, number];
/** Meters in the sun and how long the walk takes. `strip` holds sun strength from 0 to 1 for each slice of the walk. */
export type Walk = { points: Point[]; meters: number; minutes: number; sun: number; strip: number[]; steps: { name: number; side: number; minutes: number }[] };

export const PACE = 80; // Meters a minute, about 3 miles an hour.
export const WAIT = 15; // Each crossing counts as this many extra meters, for waiting at the curb.
const STEP = 2;
const CROSSING = 5;

export function unpack(shape: number[], unit: number): Point[] {
  const out: Point[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < shape.length; i += 2) {
    x += shape[i];
    y += shape[i + 1];
    out.push([x * unit, y * unit]);
  }
  return out;
}

type Edge = { a: number; b: number; name: number; side: number; meters: number; at: Point[]; sun: Float32Array };
type Spot = { edge: number; i: number; away: number };
type Leg = { edge: number; from: number; to: number };

export class Walker {
  edges: Edge[];
  links: number[][];

  constructor(map: CityMap) {
    this.links = Array.from({ length: map.nodes.length / 2 }, () => []);
    this.edges = map.edges.map(([a, b, name, side, shape], e) => {
      this.links[a].push(e);
      this.links[b].push(e);
      const line = unpack(shape, map.unit);
      const lengths = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
      const meters = lengths.reduce((s, d) => s + d, 0);
      // Evenly spaced points, each standing for the stretch of sidewalk around it.
      const n = Math.max(1, Math.round(meters / STEP));
      const at: Point[] = [];
      let k = 0;
      let past = 0;
      for (let i = 0; i <= n; i++) {
        const want = (i / n) * meters;
        while (k < lengths.length - 1 && past + lengths[k] < want) past += lengths[k++];
        const f = lengths[k] ? Math.min(1, (want - past) / lengths[k]) : 0;
        at.push([line[k][0] + (line[k + 1][0] - line[k][0]) * f, line[k][1] + (line[k + 1][1] - line[k][1]) * f]);
      }
      return { a, b, name, side, meters, at, sun: new Float32Array(n + 1) };
    });
  }

  /** Reads how sunny every stretch of sidewalk is, and keeps running totals. */
  light(g: Pick<Grid, "w" | "h" | "cell">, shade: Uint8Array) {
    for (const e of this.edges) {
      let total = 0;
      for (let i = 1; i < e.at.length; i++) {
        const x = Math.min(g.w - 1, Math.max(0, Math.floor((e.at[i][0] + e.at[i - 1][0]) / 2 / g.cell)));
        const y = Math.min(g.h - 1, Math.max(0, Math.floor((e.at[i][1] + e.at[i - 1][1]) / 2 / g.cell)));
        total += 1 - shade[y * g.w + x] / 255;
        e.sun[i] = total;
      }
    }
  }

  /** The nearest stretch of sidewalk to a point. */
  nearest(p: Point): Spot {
    let best: Spot = { edge: 0, i: 0, away: Infinity };
    this.edges.forEach((e, edge) => {
      if (e.side === CROSSING) return;
      // Nothing on this stretch can be closer than this, so skip it early.
      if (Math.hypot(e.at[0][0] - p[0], e.at[0][1] - p[1]) - e.meters > best.away) return;
      e.at.forEach((q, i) => {
        const away = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (away < best.away) best = { edge, i, away };
      });
    });
    return best;
  }

  private weigh(leg: Leg, mind: number, seek: boolean) {
    const e = this.edges[leg.edge];
    const n = e.at.length - 1;
    const part = Math.abs(leg.to - leg.from) / n;
    const lit = (Math.abs(e.sun[leg.to] - e.sun[leg.from]) / n) * e.meters;
    const meters = part * e.meters;
    return { meters, lit, cost: meters + (e.side === CROSSING ? WAIT * part : 0) + mind * (seek ? meters - lit : lit) };
  }

  /** The cheapest walk when each meter of sun (or shade, if you are seeking sun) counts as `mind` extra meters. */
  walk(from: Spot, to: Spot, mind: number, seek: boolean): Walk {
    const n = this.links.length;
    const cost = new Float64Array(n + 1).fill(Infinity);
    const via: (Leg & { back: number })[] = new Array(n + 1);
    const done = new Uint8Array(n + 1);
    const heap: [number, number][] = [];
    const push = (c: number, node: number) => {
      let i = heap.push([c, node]) - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heap[up][0] <= heap[i][0]) break;
        [heap[up], heap[i]] = [heap[i], heap[up]];
        i = up;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop() as [number, number];
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          let s = i;
          for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[s][0]) s = c;
          if (s === i) break;
          [heap[s], heap[i]] = [heap[i], heap[s]];
          i = s;
        }
      }
      return top;
    };
    const reach = (node: number, leg: Leg, back: number, base: number) => {
      const c = base + this.weigh(leg, mind, seek).cost;
      if (c < cost[node]) {
        cost[node] = c;
        via[node] = { ...leg, back };
        push(c, node);
      }
    };
    const start = this.edges[from.edge];
    const end = this.edges[to.edge];
    const goal = n;
    reach(start.a, { edge: from.edge, from: from.i, to: 0 }, -1, 0);
    reach(start.b, { edge: from.edge, from: from.i, to: start.at.length - 1 }, -1, 0);
    if (from.edge === to.edge) reach(goal, { edge: from.edge, from: from.i, to: to.i }, -1, 0);
    while (heap.length) {
      const [c, node] = pop();
      if (done[node]) continue;
      done[node] = 1;
      if (node === goal) break;
      for (const k of this.links[node]) {
        const e = this.edges[k];
        const last = e.at.length - 1;
        if (e.a === node) reach(e.b, { edge: k, from: 0, to: last }, node, c);
        if (e.b === node) reach(e.a, { edge: k, from: last, to: 0 }, node, c);
      }
      if (node === end.a) reach(goal, { edge: to.edge, from: 0, to: to.i }, node, c);
      if (node === end.b) reach(goal, { edge: to.edge, from: end.at.length - 1, to: to.i }, node, c);
    }
    const legs: Leg[] = [];
    for (let at = goal; at !== -1; at = via[at].back) legs.unshift(via[at]);
    return this.describe(legs);
  }

  private describe(legs: Leg[]): Walk {
    const points: Point[] = [];
    const lit: [number, number][] = [];
    const steps: Walk["steps"] = [];
    let meters = 0;
    let slow = 0;
    let sun = 0;
    for (const leg of legs) {
      const e = this.edges[leg.edge];
      const w = this.weigh(leg, 0, false);
      if (leg.from === leg.to) continue;
      meters += w.meters;
      sun += w.lit;
      const wait = e.side === CROSSING ? WAIT : 0;
      slow += w.meters + wait;
      const way = leg.to > leg.from ? 1 : -1;
      const size = e.meters / (e.at.length - 1);
      points.push(e.at[leg.from]);
      for (let i = leg.from; i !== leg.to; i += way) {
        points.push(e.at[i + way]);
        lit.push([size, Math.abs(e.sun[i + way] - e.sun[i])]);
      }
      const last = steps.at(-1);
      if (e.side === CROSSING) {
        if (last) last.minutes += (w.meters + wait) / PACE;
      } else if (last && last.name === e.name && last.side === e.side) last.minutes += w.meters / PACE;
      else steps.push({ name: e.name, side: e.side, minutes: w.meters / PACE });
    }
    // Slice the walk into equal pieces, so two walks can be compared at a glance.
    const slices = Math.max(1, Math.round(meters / 10));
    const sums = new Float64Array(slices);
    const sizes = new Float64Array(slices);
    let past = 0;
    for (const [size, on] of lit) {
      const k = Math.min(slices - 1, Math.floor((past / meters) * slices));
      sums[k] += on * size;
      sizes[k] += size;
      past += size;
    }
    return { points, meters, minutes: slow / PACE, sun: sun / PACE, strip: Array.from(sums, (s, i) => (sizes[i] ? s / sizes[i] : 0)), steps };
  }

  /** The most direct walk, and the best one that adds no more than `extra` minutes. */
  compare(a: Point, b: Point, extra: number, seek: boolean) {
    const from = this.nearest(a);
    const to = this.nearest(b);
    const direct = this.walk(from, to, 0, seek);
    let best = direct;
    for (const mind of [0.1, 0.25, 0.5, 1, 2, 4, 8, 16]) {
      const w = this.walk(from, to, mind, seek);
      const better = seek ? w.sun > best.sun + 0.05 : w.sun < best.sun - 0.05;
      if (better && w.minutes <= direct.minutes + extra) best = w;
    }
    return { direct, best };
  }
}
