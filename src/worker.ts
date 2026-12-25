import { type Grid, grid, leafiness, shade, sun } from "./sun";
import { moment } from "./time";
import { type CityMap, type Point, type Walk, Walker } from "./walk";

export type Ask = { id: number; year: number; month: number; day: number; minute: number; from: Point; to: Point; extra: number; seek: boolean };
export type Answer = { id: number; seek: boolean; extra: number; height: number; compass: number; direct: Walk; best: Walk; picture?: ImageBitmap };

/** Colors for each level of shade, from full sun to full shade. */
const STOPS: [number, number[]][] = [
  [0, [245, 236, 194]],
  [0.2, [221, 214, 164]],
  [0.8, [109, 157, 104]],
  [1, [67, 119, 66]],
];
const INK = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  const k = Math.max(
    1,
    STOPS.findIndex(([at]) => at >= v),
  );
  const [a, p] = STOPS[k - 1];
  const [b, q] = STOPS[k];
  const [r, g, bl] = p.map((c, j) => Math.round(c + ((q[j] - c) * (v - a)) / (b - a)));
  INK[i] = (255 << 24) | (bl << 16) | (g << 8) | r;
}

let map: CityMap;
let ground: Grid;
let walker: Walker;
let drawn = "";
// The page passes the address of the map as this worker's name.
const ready = fetch(self.name)
  .then((r) => r.json())
  .then((m: CityMap) => {
    map = m;
    ground = grid(m.width, m.height, m.unit, m.buildings, m.trees);
    walker = new Walker(m);
  });

let latest = 0;
self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  latest = data.id;
  try {
    await ready;
  } catch {
    self.postMessage({ failed: true });
    return;
  }
  // Skip anything the reader has already moved past.
  await new Promise((r) => setTimeout(r));
  if (data.id !== latest) return;
  const at = sun(moment(data.year, data.month, data.day, data.minute), (map.south + map.north) / 2, (map.west + map.east) / 2);
  const key = [data.year, data.month, data.day, data.minute].join();
  let picture: ImageBitmap | undefined;
  if (key !== drawn) {
    const dark = shade(ground, at.height, at.compass, leafiness(data.month));
    walker.light(ground, dark);
    const image = new ImageData(ground.w, ground.h);
    const px = new Uint32Array(image.data.buffer);
    for (let i = 0; i < px.length; i++) px[i] = INK[dark[i]];
    picture = await createImageBitmap(image);
    drawn = key;
  }
  const { direct, best } = walker.compare(data.from, data.to, data.extra, data.seek);
  const answer: Answer = { id: data.id, seek: data.seek, extra: data.extra, ...at, direct, best, picture };
  self.postMessage(answer, { transfer: picture ? [picture] : [] });
};
