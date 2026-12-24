import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Grid, grid, shade, sun } from "../src/sun";
import { clock, moment, wall } from "../src/time";
import { type CityMap, type Point, Walker } from "../src/walk";

describe("sun", () => {
  // Reference values come from the astral library for Python, with refraction off.
  it.each([
    ["2026-07-15T17:00Z", 70.755, 178.647],
    ["2026-07-15T21:30Z", 30.905, 272.662],
    ["2026-12-24T17:00Z", 25.905, 181.136],
    ["2026-03-20T13:00Z", 21.677, 110.018],
    ["2026-10-05T20:00Z", 26.079, 236.769],
  ])("matches the reference at %s", (at, height, compass) => {
    const s = sun(new Date(at), 40.68, -73.97);
    expect(Math.abs(s.height - height)).toBeLessThan(0.02);
    expect(Math.abs(s.compass - compass)).toBeLessThan(0.02);
  });
});

/** One wall, 20 meters tall and 2 meters thick, in the middle of an empty lot. */
function lot(): Grid {
  const g = { w: 101, h: 101, cell: 2, roof: new Float32Array(101 * 101), crown: new Float32Array(101 * 101) };
  for (let x = 20; x <= 80; x++) g.roof[50 * 101 + x] = 20;
  return g;
}
const column = (out: Uint8Array, x: number) => Array.from({ length: 101 }, (_, y) => out[y * 101 + x]);

describe("shade", () => {
  it("throws a shadow of the right length, away from the sun", () => {
    // Sun due south at 45 degrees: a 20 meter wall shades 18.5 meters of ground at head height, to the north.
    const col = column(shade(lot(), 45, 180, 0), 50);
    const dark = col.map((v, y) => (v > 127 ? y : -1)).filter((y) => y >= 0);
    expect(Math.max(...dark)).toBeLessThan(50);
    expect(dark.length * 2).toBeGreaterThanOrEqual(16);
    expect(dark.length * 2).toBeLessThanOrEqual(20);
  });
  it("makes longer shadows when the sun is low", () => {
    const count = (h: number) => shade(lot(), h, 180, 0).reduce((s, v) => s + v / 255, 0);
    expect(count(20)).toBeGreaterThan(2 * count(45));
  });
  it("is the same from every compass direction", () => {
    const north = column(shade(lot(), 45, 180, 0), 50);
    const south = column(shade(lot(), 45, 0, 0), 50).reverse();
    expect(north).toEqual(south);
  });
  it("goes fully dark at night", () => expect(shade(lot(), -3, 300, 0).every((v) => v === 255)).toBe(true));
  it("lets light through trees", () => {
    const g = grid(100, 100, 0.5, [], [100, 100, 20]);
    const at = (leaves: number) => shade(g, 60, 180, leaves)[25 * g.w + 25];
    expect(at(0.8)).toBe(204);
    expect(at(0.2)).toBe(51);
  });
});

describe("New York time", () => {
  it("handles summer and winter clocks", () => {
    expect(moment(2026, 6, 15, 17 * 60).toISOString()).toBe("2026-07-15T21:00:00.000Z");
    expect(moment(2026, 11, 24, 17 * 60).toISOString()).toBe("2026-12-24T22:00:00.000Z");
    expect(wall(new Date("2026-12-25T03:30:00Z"))).toEqual({ year: 2026, month: 11, day: 24, minute: 1350 });
    expect(clock(12 * 60 + 5)).toBe("12:05 pm");
  });
});

describe("walks on the real map", () => {
  const map: CityMap = JSON.parse(readFileSync("public/map.json", "utf8"));
  const g = grid(map.width, map.height, map.unit, map.buildings, map.trees);
  const walker = new Walker(map);
  const s = sun(moment(2026, 6, 15, 17 * 60), 40.68, -73.97);
  walker.light(g, shade(g, s.height, s.compass, 0.8));
  const a: Point = [1410, 1600];
  const b: Point = [2380, 2820];

  it("joins every sidewalk into one network", () => {
    const seen = new Set([0]);
    const todo = [0];
    for (let n = todo.pop(); n !== undefined; n = todo.pop())
      for (const e of walker.links[n]) for (const m of [walker.edges[e].a, walker.edges[e].b]) if (!seen.has(m)) seen.add(m) && todo.push(m);
    expect(seen.size).toBe(walker.links.length);
  });
  it("gives unbroken walks", () => {
    for (const w of Object.values(walker.compare(a, b, 10, false))) {
      const gaps = w.points.slice(1).map((p, i) => Math.hypot(p[0] - w.points[i][0], p[1] - w.points[i][1]));
      expect(Math.max(...gaps)).toBeLessThan(3.5);
      expect(Math.abs(gaps.reduce((x, y) => x + y, 0) - w.meters)).toBeLessThan(3);
    }
  });
  it("finds the true shortest walk", () => {
    // Bellman-Ford is slower and simpler, so it makes a good check on the faster search.
    const [from, to] = [walker.nearest(a), walker.nearest(b)];
    const cost = new Float64Array(walker.links.length).fill(Infinity);
    const share = (e: number, i: number) => (i / (walker.edges[e].at.length - 1)) * walker.edges[e].meters;
    const [s0, e0] = [walker.edges[from.edge], walker.edges[to.edge]];
    cost[s0.a] = share(from.edge, from.i);
    cost[s0.b] = s0.meters - cost[s0.a];
    for (let moved = true; moved; ) {
      moved = false;
      for (const e of walker.edges) {
        const c = e.meters + (e.side === 5 ? 15 : 0);
        if (cost[e.a] + c < cost[e.b] - 1e-9) [cost[e.b], moved] = [cost[e.a] + c, true];
        if (cost[e.b] + c < cost[e.a] - 1e-9) [cost[e.a], moved] = [cost[e.b] + c, true];
      }
    }
    const best = Math.min(cost[e0.a] + share(to.edge, to.i), cost[e0.b] + e0.meters - share(to.edge, to.i));
    expect(walker.walk(from, to, 0, false).minutes * 80).toBeCloseTo(best, 3);
  });
  it("keeps its promise about extra minutes, and never does worse", () => {
    for (const extra of [0, 2, 5, 10])
      for (const seek of [false, true]) {
        const { direct, best } = walker.compare(a, b, extra, seek);
        expect(best.minutes - direct.minutes).toBeLessThanOrEqual(extra + 1e-6);
        if (seek) expect(best.sun).toBeGreaterThanOrEqual(direct.sun);
        else expect(best.sun).toBeLessThanOrEqual(direct.sun);
      }
  });
});
