import { type CityMap, type Point, unpack, type Walk } from "./walk";

/** Draws the map: shaded ground, white buildings, street names and the two walks. */

export type View = { x: number; y: number; zoom: number };
export type Scene = { picture?: ImageBitmap; direct?: Walk; best?: Walk; from: Point; to: Point; height: number };
const TILE = 200;

function trace(path: Path2D | CanvasRenderingContext2D, pts: Point[]) {
  path.moveTo(...pts[0]);
  for (const p of pts.slice(1)) path.lineTo(...p);
}

export class City {
  private tiles = new Map<string, Path2D>();

  constructor(readonly map: CityMap) {
    for (const b of map.buildings) {
      const pts = unpack(b.slice(1), map.unit);
      const key = `${Math.floor(pts[0][0] / TILE)},${Math.floor(pts[0][1] / TILE)}`;
      const path = this.tiles.get(key) ?? new Path2D();
      this.tiles.set(key, path);
      trace(path, pts);
      path.closePath();
    }
  }

  draw(c: CanvasRenderingContext2D, w: number, h: number, v: View, s: Scene, font: string) {
    const ratio = devicePixelRatio;
    const night = s.height <= 0;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.fillStyle = night ? "#437742" : "#f5ecc2";
    c.fillRect(0, 0, w, h);
    c.translate(w / 2 - v.x * v.zoom, h / 2 - v.y * v.zoom);
    c.scale(v.zoom, v.zoom);
    if (s.picture) c.drawImage(s.picture, 0, 0, this.map.width, this.map.height);
    c.fillStyle = "#fff";
    const [l, t] = [v.x - w / 2 / v.zoom, v.y - h / 2 / v.zoom];
    const [r, b] = [v.x + w / 2 / v.zoom, v.y + h / 2 / v.zoom];
    for (let x = Math.floor(l / TILE) - 1; x <= r / TILE; x++)
      for (let y = Math.floor(t / TILE) - 1; y <= b / TILE; y++) {
        const path = this.tiles.get(`${x},${y}`);
        if (path) c.fill(path, "evenodd");
      }
    this.names(c, w, h, v, font);
    const line = (walk: Walk, width: number, color: string, dash: number[] = []) => {
      c.beginPath();
      trace(c, walk.points);
      c.lineWidth = width / v.zoom;
      c.strokeStyle = color;
      c.setLineDash(dash.map((d) => d / v.zoom));
      c.stroke();
    };
    c.lineJoin = c.lineCap = "round";
    if (s.direct && s.best) {
      line(s.direct, 8, "#fff");
      line(s.direct, 4, "#253122", [0.1, 8]);
      line(s.best, 13, "#fff");
      line(s.best, 8, "#f48067");
    }
    c.setLineDash([]);
    for (const [name, p] of [
      ["A", s.from],
      ["B", s.to],
    ] as [string, Point][]) {
      const [x, y] = [w / 2 + (p[0] - v.x) * v.zoom, h / 2 + (p[1] - v.y) * v.zoom];
      c.setTransform(ratio, 0, 0, ratio, x * ratio, y * ratio);
      c.beginPath();
      c.arc(0, 0, 17, 0, 7);
      c.fillStyle = "#253122";
      c.fill();
      c.lineWidth = 3;
      c.strokeStyle = "#fff";
      c.stroke();
      c.fillStyle = "#fff";
      c.font = `800 18px ${font}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(name, 0, 1);
    }
  }

  private names(c: CanvasRenderingContext2D, w: number, h: number, v: View, font: string) {
    if (v.zoom < 0.42) return;
    const ratio = devicePixelRatio;
    const size = Math.min(15, 9 + v.zoom * 4);
    const put: { x: number; y: number; bw: number; bh: number; name: number }[] = [];
    c.font = `700 ${size}px ${font}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineJoin = "round";
    const { unit, names, labels } = this.map;
    for (const [lx, ly, turn, name] of labels) {
      const x = w / 2 + (lx * unit - v.x) * v.zoom;
      const y = h / 2 + (ly * unit - v.y) * v.zoom;
      if (x < 30 || y < 12 || x > w - 30 || y > h - 12) continue;
      const text = names[name];
      const half = c.measureText(text).width / 2 + 8;
      const a = (turn * Math.PI) / 180;
      const [bw, bh] = [half * Math.abs(Math.cos(a)) + 10, half * Math.abs(Math.sin(a)) + 10];
      // Leave a name out if it would touch another, or if the same name is already close by.
      if (put.some((p) => (Math.abs(p.x - x) < p.bw + bw && Math.abs(p.y - y) < p.bh + bh) || (p.name === name && Math.hypot(p.x - x, p.y - y) < 520)))
        continue;
      put.push({ x, y, bw, bh, name });
      c.save();
      c.setTransform(ratio, 0, 0, ratio, x * ratio, y * ratio);
      c.rotate(a);
      c.lineWidth = 4;
      c.strokeStyle = "#fff";
      c.strokeText(text, 0, 0);
      c.fillStyle = "#253122";
      c.fillText(text, 0, 0);
      c.restore();
    }
  }
}
