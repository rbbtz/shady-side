/**
 * Measures how much shade the method buys, on random walks. Writes src/study.json.
 *
 *     node tools/study.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { grid, leafiness, shade, sun } from "../src/sun.ts";
import { type CityMap, type Point, Walker } from "../src/walk.ts";

const map: CityMap = JSON.parse(readFileSync("public/map.json", "utf8"));
const g = grid(map.width, map.height, map.unit, map.buildings, map.trees);
const walker = new Walker(map);
let seed = 7;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const trips: [Point, Point][] = [];
while (trips.length < 300) {
  const pick = (): Point => [200 + rand() * (map.width - 400), 200 + rand() * (map.height - 400)];
  const a = pick();
  const b = pick();
  const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (d > 700 && d < 1800 && walker.nearest(a).away < 40 && walker.nearest(b).away < 40) trips.push([a, b]);
}
const lat = (map.south + map.north) / 2;
const lon = (map.west + map.east) / 2;
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const hours = [];
for (let hour = 8; hour <= 18; hour++) {
  const at = sun(new Date(Date.UTC(2026, 6, 15, hour + 4)), lat, lon);
  walker.light(g, shade(g, at.height, at.compass, leafiness(6)));
  const pairs = trips.map(([a, b]) => walker.compare(a, b, 5, false));
  const all = walker.edges.filter((e) => e.side < 4 && e.meters > 60);
  const row = {
    hour,
    height: Math.round(at.height),
    walk: +mean(pairs.map((p) => p.direct.minutes)).toFixed(1),
    direct: +mean(pairs.map((p) => p.direct.sun)).toFixed(2),
    shady: +mean(pairs.map((p) => p.best.sun)).toFixed(2),
    extra: +mean(pairs.map((p) => p.best.minutes - p.direct.minutes)).toFixed(2),
    street: +mean(all.map((e) => e.sun[e.at.length - 1] / (e.at.length - 1))).toFixed(3),
  };
  hours.push(row);
  console.log(row);
}
writeFileSync("src/study.json", `${JSON.stringify({ trips: trips.length, day: "July 15", hours }, null, 1)}\n`);
