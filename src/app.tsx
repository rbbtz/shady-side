import "@fontsource-variable/mona-sans/wdth.css";
import "./style.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { City, type View } from "./city";
import study from "./study.json";
import { sun } from "./sun";
import { clock, moment, wall } from "./time";
import type { CityMap, Point, Walk } from "./walk";
import type { Answer, Ask } from "./worker";

const FONT = '"Mona Sans Variable", "Mona Backup", sans-serif';
const BOX = { south: 40.664, west: -73.992, north: 40.697, east: -73.949 };
const MID = [(BOX.south + BOX.north) / 2, (BOX.west + BOX.east) / 2];
const KX = 111320 * Math.cos((MID[0] * Math.PI) / 180);
const KY = 111132;
const place = (lat: number, lon: number): Point => [(lon - BOX.west) * KX, (BOX.north - lat) * KY];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SIDES = ["north side", "east side", "south side", "west side", ""];
const EXTRA = [0, 2, 5, 10];
const FIRST = 5 * 60;
const LAST = 21 * 60;

type Spot = { name: string; at: Point };
const TRIPS: [Spot, Spot][] = [
  [
    { name: "Barclays Center", at: place(40.682579, -73.975263) },
    { name: "Brooklyn Museum", at: place(40.6716, -73.9637) },
  ],
  [
    { name: "Fort Greene Park", at: place(40.6906, -73.9737) },
    { name: "Grand Army Plaza", at: place(40.6744, -73.9702) },
  ],
  [
    { name: "Brooklyn Academy of Music", at: place(40.686333, -73.97769) },
    { name: "Pratt Institute", at: place(40.6901, -73.9634) },
  ],
];

const mins = (n: number) => {
  const r = Math.round(n);
  return r < 1 ? (n < 0.05 ? "0 min" : "under 1 min") : `${r} min`;
};

/** The map's colors for sun and shade, so the strips and the map read the same way. */
const tint = (sunny: number) =>
  sunny >= 0.5 ? `color-mix(in srgb, #ffd400 ${Math.round(sunny * 200 - 100)}%, #5c48c8)` : `color-mix(in srgb, #5c48c8 ${Math.round(sunny * 200)}%, #2c1a92)`;

/** The headline's shadow, thrown away from the sun and longer when the sun is low. */
function cast(height: number, compass: number) {
  if (height <= 0) return "none";
  const long = Math.min(46, 9 / Math.tan((height * Math.PI) / 180));
  const a = (compass * Math.PI) / 180;
  const n = Math.ceil(long);
  return Array.from(
    { length: n },
    (_, i) => `${((-Math.sin(a) * long * (i + 1)) / n).toFixed(1)}px ${((Math.cos(a) * long * (i + 1)) / n).toFixed(1)}px 0 #f2a900`,
  ).join(",");
}

function Strip({ walk, longest, label }: { walk?: Walk; longest: number; label: string }) {
  return (
    <div className="strip" role="img" aria-label={label}>
      {walk && (
        <svg viewBox={`0 0 ${walk.strip.length} 1`} preserveAspectRatio="none" style={{ width: `${(walk.minutes / longest) * 100}%` }} aria-hidden="true">
          {walk.strip.map((v, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: slices have no other identity
            <rect key={i} x={i} width="1.05" height="1" fill={tint(v)} />
          ))}
        </svg>
      )}
    </div>
  );
}

type Found = { properties: { label: string }; geometry: { coordinates: [number, number] } };

function Search({ letter, label, spot, onPick }: { letter: string; label: string; spot: Spot; onPick: (s: Spot) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [found, setFound] = useState<Spot[]>([]);
  const [note, setNote] = useState("");
  const [at, setAt] = useState(0);
  const query = text?.trim() ?? "";
  useEffect(() => {
    setFound([]);
    setNote("");
    if (query.length < 3) return;
    const stop = new AbortController();
    const wait = setTimeout(async () => {
      try {
        const q = new URLSearchParams({
          text: query,
          size: "6",
          "boundary.rect.min_lat": `${BOX.south}`,
          "boundary.rect.max_lat": `${BOX.north}`,
          "boundary.rect.min_lon": `${BOX.west}`,
          "boundary.rect.max_lon": `${BOX.east}`,
        });
        const r = await fetch(`https://geosearch.planninglabs.nyc/v2/autocomplete?${q}`, { signal: stop.signal });
        if (!r.ok) throw new Error(String(r.status));
        const { features } = (await r.json()) as { features: Found[] };
        const spots = features.map((f) => ({
          name: f.properties.label.replace(/, Brooklyn, NY, USA$/, "").replace(/\B[A-Z]+/g, (s) => s.toLowerCase()),
          at: place(f.geometry.coordinates[1], f.geometry.coordinates[0]),
        }));
        setFound(spots.filter((s, i) => spots.findIndex((o) => o.name === s.name) === i));
        setAt(0);
        if (!spots.length) setNote("Nothing by that name on this map.");
      } catch (e) {
        if (!stop.signal.aborted)
          setNote(`Address search did not answer${e instanceof Error && /^\d+$/.test(e.message) ? ` (${e.message})` : ""}. Tap the map instead.`);
      }
    }, 250);
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [query]);
  const pick = (s: Spot) => {
    onPick(s);
    setText(null);
  };
  const id = `find-${letter}`;
  return (
    <div className="search">
      <label htmlFor={id}>
        <b aria-hidden="true">{letter}</b>
        <span>{label}</span>
      </label>
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={found.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={found.length ? `${id}-${at}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        value={text ?? spot.name}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => setText(null)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setText(null);
          if (e.key === "Enter" && found[at]) pick(found[at]);
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (found.length) setAt((at + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
          }
        }}
      />
      <div className="found" id={`${id}-list`} role="listbox" aria-label={`Places for ${letter}`}>
        {found.map((s, i) => (
          // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the text box, as in any combobox
          // biome-ignore lint/a11y/useKeyWithClickEvents: the text box handles the keys
          <div key={s.name} id={`${id}-${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(s)}>
            {s.name}
          </div>
        ))}
      </div>
      <p role="status">{note}</p>
    </div>
  );
}

type Now = { year: number; month: number; day: number; minute: number };

/** The sun's path across the day, with the time slider laid along it. */
function Sky({ now, onMinute }: { now: Now; onMinute: (m: number) => void }) {
  const path = useMemo(
    () =>
      Array.from({ length: (LAST - FIRST) / 20 + 1 }, (_, i) => Math.max(-6, sun(moment(now.year, now.month, now.day, FIRST + i * 20), MID[0], MID[1]).height)),
    [now.year, now.month, now.day],
  );
  const y = (h: number) => 84 - h;
  const x = ((now.minute - FIRST) / (LAST - FIRST)) * 100;
  const here = sun(moment(now.year, now.month, now.day, now.minute), MID[0], MID[1]).height;
  const high = Math.round(Math.max(0, here));
  return (
    <div className="sky">
      <svg viewBox="0 0 100 92" preserveAspectRatio="none" aria-hidden="true">
        <path d={`M0 84${path.map((h, i) => `L${(i / (path.length - 1)) * 100} ${y(Math.max(0, h))}`).join("")}L100 84Z`} />
      </svg>
      <i style={{ left: `${x}%`, top: `${(y(Math.max(0, here)) / 92) * 100}%` }} className={here > 0 ? "" : "down"} aria-hidden="true" />
      <input
        type="range"
        min={FIRST}
        max={LAST}
        step={10}
        value={now.minute}
        onChange={(e) => onMinute(Number(e.target.value))}
        aria-label="Time of day"
        aria-valuetext={`${clock(now.minute)}, ${here > 0 ? `sun ${high} degrees up` : "sun down"}`}
      />
    </div>
  );
}

function read(): { trip: [Spot, Spot]; now: Now; seek: boolean; extra: number } {
  const year = wall(new Date()).year;
  const base = { trip: TRIPS[0], now: { year, month: 6, day: 15, minute: 17 * 60 }, seek: false, extra: 5 };
  const q = new URLSearchParams(location.hash.slice(1));
  const spot = (k: string, was: Spot): Spot => {
    const [a, b, ...name] = (q.get(k) ?? "").split(",");
    const at = place(Number(a), Number(b));
    const inside = a && b && at[0] >= 0 && at[1] >= 0 && at[0] <= (BOX.east - BOX.west) * KX && at[1] <= (BOX.north - BOX.south) * KY;
    return inside ? { name: name.join(",").slice(0, 60) || "A point on the map", at } : was;
  };
  const [month, day, minute] = (q.get("t") ?? "").split("-").map(Number);
  if (month >= 0 && month < 12 && day > 0 && day < 32 && minute >= FIRST && minute <= LAST) base.now = { year, month, day, minute };
  return {
    trip: [spot("a", base.trip[0]), spot("b", base.trip[1])],
    now: base.now,
    seek: q.get("sun") === "1",
    extra: EXTRA.includes(Number(q.get("x") ?? NaN)) ? Number(q.get("x")) : base.extra,
  };
}

function App() {
  const first = useMemo(read, []);
  const [trip, setTrip] = useState(first.trip);
  const [now, setNow] = useState(first.now);
  const [seek, setSeek] = useState(first.seek);
  const [extra, setExtra] = useState(first.extra);
  const [city, setCity] = useState<City>();
  const [result, setResult] = useState<Answer>();
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const picture = useRef<ImageBitmap>(undefined);
  const worker = useRef<Worker>(undefined);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ x: 1400, y: 2200, zoom: 0.5 });
  const next = useRef(0);
  const turn = useRef(0); // Which pin the next tap moves.
  const [tapped, setTapped] = useState(0);

  useEffect(() => {
    const url = new URL("map.json", document.baseURI).href;
    fetch(url)
      .then((r) => r.json())
      .then((m: CityMap) => setCity(new City(m)))
      .catch(() => setFailed(true));
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: url });
    w.onmessage = ({ data }: MessageEvent<Answer & { failed?: boolean }>) => {
      if (data.failed) return setFailed(true);
      if (data.picture) picture.current = data.picture;
      setResult(data);
    };
    worker.current = w;
    return () => w.terminate();
  }, []);

  useEffect(() => {
    const ask: Ask = { id: ++next.current, ...now, from: trip[0].at, to: trip[1].at, extra, seek };
    worker.current?.postMessage(ask);
    const q = [trip[0], trip[1]].map(
      (s, i) => `${"ab"[i]}=${(BOX.north - s.at[1] / KY).toFixed(5)},${(BOX.west + s.at[0] / KX).toFixed(5)},${encodeURIComponent(s.name)}`,
    );
    const save = setTimeout(
      () => history.replaceState(null, "", `#${q.join("&")}&t=${now.month}-${now.day}-${now.minute}&x=${extra}${seek ? "&sun=1" : ""}`),
      400,
    );
    return () => clearTimeout(save);
  }, [trip, now, extra, seek]);

  const sky = useMemo(() => sun(moment(now.year, now.month, now.day, now.minute), MID[0], MID[1]), [now]);

  const draw = useCallback(() => {
    const el = canvas.current;
    const c = el?.getContext("2d", { alpha: false });
    if (!el || !c || !city) return;
    const [w, h] = [el.clientWidth, el.clientHeight];
    const r = devicePixelRatio;
    if (el.width !== Math.round(w * r) || el.height !== Math.round(h * r)) {
      el.width = Math.round(w * r);
      el.height = Math.round(h * r);
    }
    city.draw(
      c,
      w,
      h,
      view.current,
      { picture: picture.current, direct: result?.direct, best: result?.best, from: trip[0].at, to: trip[1].at, height: result?.height ?? 1 },
      FONT,
    );
  }, [city, result, trip]);

  useEffect(draw, [draw]);
  useEffect(() => {
    document.fonts.ready.then(draw);
    const el = canvas.current;
    if (!el) return;
    const watch = new ResizeObserver(draw);
    watch.observe(el);
    return () => watch.disconnect();
  }, [draw]);

  const frame = useCallback(() => {
    const el = canvas.current;
    if (!el) return;
    const [a, b] = [trip[0].at, trip[1].at];
    view.current = {
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      zoom: Math.min(1.6, Math.max(0.3, Math.min(el.clientWidth / (Math.abs(a[0] - b[0]) + 420), el.clientHeight / (Math.abs(a[1] - b[1]) + 420)))),
    };
  }, [trip]);
  // Frame the walk when it changes, but not while someone is dragging a pin. A new shadow picture should not move the map.
  const holding = useRef(false);
  const redraw = useRef(draw);
  redraw.current = draw;
  // biome-ignore lint/correctness/useExhaustiveDependencies: frames once more when the city arrives
  useEffect(() => {
    if (holding.current) return;
    frame();
    redraw.current();
  }, [frame, city]);

  const zoom = (by: number) => {
    view.current.zoom = Math.min(5, Math.max(0.25, view.current.zoom * by));
    draw();
  };

  // Mouse: drag to move the map. Touch: one finger scrolls the page, two fingers move the map, and pins can always be dragged.
  const live = useRef({ draw, trip });
  live.current = { draw, trip };
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ground = (x: number, y: number): Point => {
      const b = el.getBoundingClientRect();
      const v = view.current;
      return [v.x + (x - b.left - b.width / 2) / v.zoom, v.y + (y - b.top - b.height / 2) / v.zoom];
    };
    const pin = (x: number, y: number) => {
      const p = ground(x, y);
      return live.current.trip.findIndex((s) => Math.hypot(s.at[0] - p[0], s.at[1] - p[1]) * view.current.zoom < 26);
    };
    const move = (k: number, p: Point) => {
      const at: Point = [Math.min((BOX.east - BOX.west) * KX, Math.max(0, p[0])), Math.min((BOX.north - BOX.south) * KY, Math.max(0, p[1]))];
      setTrip((t) => (k ? [t[0], { name: "A point on the map", at }] : [{ name: "A point on the map", at }, t[1]]));
    };
    const tap = (x: number, y: number) => {
      holding.current = true;
      move(turn.current, ground(x, y));
      turn.current = 1 - turn.current;
      setTapped(turn.current);
      setTimeout(() => {
        holding.current = false;
      }, 50);
    };
    let mouse: { x: number; y: number; k: number; far: boolean } | undefined;
    const down = (e: PointerEvent) => {
      if (e.pointerType === "touch" || e.button) return;
      mouse = { x: e.clientX, y: e.clientY, k: pin(e.clientX, e.clientY), far: false };
      holding.current = mouse.k >= 0;
      el.setPointerCapture(e.pointerId);
    };
    const drag = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (!mouse) {
        el.style.cursor = pin(e.clientX, e.clientY) >= 0 ? "grab" : "crosshair";
        return;
      }
      if (Math.hypot(e.clientX - mouse.x, e.clientY - mouse.y) > 4) mouse.far = true;
      if (!mouse.far) return;
      if (mouse.k >= 0) return move(mouse.k, ground(e.clientX, e.clientY));
      view.current.x -= (e.clientX - mouse.x) / view.current.zoom;
      view.current.y -= (e.clientY - mouse.y) / view.current.zoom;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      live.current.draw();
    };
    const up = (e: PointerEvent) => {
      if (mouse && !mouse.far && mouse.k < 0 && e.type === "pointerup") tap(e.clientX, e.clientY);
      mouse = undefined;
      holding.current = false;
    };
    let touch: { k: number; x: number; y: number; far: boolean; gap?: number } | undefined;
    const middle = (t: TouchList) => ({
      x: (t[0].clientX + t[1].clientX) / 2,
      y: (t[0].clientY + t[1].clientY) / 2,
      gap: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY),
    });
    const touchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        touch = { k: -1, far: true, ...middle(e.touches) };
        e.preventDefault();
        return;
      }
      const { clientX: x, clientY: y } = e.touches[0];
      touch = { k: pin(x, y), x, y, far: false };
      if (touch.k >= 0) {
        holding.current = true;
        e.preventDefault();
      }
    };
    const touchMove = (e: TouchEvent) => {
      if (!touch) return;
      if (e.touches.length === 2 && touch.gap) {
        const m = middle(e.touches);
        const v = view.current;
        v.x -= (m.x - touch.x) / v.zoom;
        v.y -= (m.y - touch.y) / v.zoom;
        v.zoom = Math.min(5, Math.max(0.25, (v.zoom * m.gap) / touch.gap));
        Object.assign(touch, m);
        live.current.draw();
        e.preventDefault();
        return;
      }
      const { clientX: x, clientY: y } = e.touches[0];
      if (Math.hypot(x - touch.x, y - touch.y) > 8) touch.far = true;
      if (touch.k >= 0) {
        move(touch.k, ground(x, y));
        e.preventDefault();
      }
    };
    const touchEnd = (e: TouchEvent) => {
      if (touch && !touch.far && touch.k < 0) {
        tap(touch.x, touch.y);
        e.preventDefault();
      }
      if (!e.touches.length) {
        touch = undefined;
        holding.current = false;
      }
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return; // A plain scroll moves the page.
      e.preventDefault();
      const p = ground(e.clientX, e.clientY);
      const v = view.current;
      const z = Math.min(5, Math.max(0.25, v.zoom * Math.exp(-e.deltaY * 0.01)));
      v.x = p[0] - ((p[0] - v.x) * v.zoom) / z;
      v.y = p[1] - ((p[1] - v.y) * v.zoom) / z;
      v.zoom = z;
      live.current.draw();
    };
    const stop = new AbortController();
    const on = { signal: stop.signal, passive: false } as const;
    el.addEventListener("pointerdown", down, on);
    el.addEventListener("pointermove", drag, on);
    el.addEventListener("pointerup", up, on);
    el.addEventListener("pointercancel", up, on);
    el.addEventListener("touchstart", touchStart, on);
    el.addEventListener("touchmove", touchMove, on);
    el.addEventListener("touchend", touchEnd, on);
    el.addEventListener("touchcancel", touchEnd, on);
    el.addEventListener("wheel", wheel, on);
    return () => stop.abort();
  }, []);

  const night = sky.height <= 0;
  // Label a result by what was asked for it, since a newer request may still be on its way.
  const shown = result?.seek ?? seek;
  const allowed = result?.extra ?? extra;
  const direct = result?.direct;
  const best = result?.best;
  const longest = Math.max(direct?.minutes ?? 1, best?.minutes ?? 1);
  const same = direct && best && Math.abs(best.sun - direct.sun) < 0.06;
  const gain = best && direct ? Math.abs(Math.round(direct.sun) - Math.round(best.sun)) || "under 1" : 0;
  const more = best && direct ? Math.round(best.minutes) - Math.round(direct.minutes) : 0;
  const say = (w?: Walk) => (w ? `${mins(w.minutes)} walk with ${mins(w.sun)} in the sun` : "Working it out");
  const today = wall(new Date());
  const isNow = now.month === today.month && now.day === today.day && Math.abs(now.minute - today.minute) <= 10;

  return (
    <main>
      <section className={`stage${night ? " night" : ""}`}>
        <header>
          <h1 style={{ textShadow: cast(sky.height, sky.compass) }}>{seek ? "Take the sunny side" : "Take the shady side"}</h1>
          <p>
            One sidewalk bakes while the other stays cool. This finds the cool one, using the height of every building in this part of Brooklyn, its street
            trees and the sun.
          </p>
        </header>

        <div className="map">
          <canvas
            ref={canvas}
            role="img"
            aria-label={`Map of shadows at ${clock(now.minute)} with a walk from ${trip[0].name} to ${trip[1].name}. ${best ? say(best) : ""}`}
          />
          {failed && (
            <p className="failed" role="alert">
              The map did not load. Check your connection and reload the page.
            </p>
          )}
          <div className="zoom">
            <button type="button" onClick={() => zoom(1.5)} aria-label="Zoom in">
              +
            </button>
            <button type="button" onClick={() => zoom(1 / 1.5)} aria-label="Zoom out">
              −
            </button>
            <button
              type="button"
              className="word"
              onClick={() => {
                frame();
                draw();
              }}
            >
              Fit
            </button>
          </div>
          <p className="hint">Tap the map to move {tapped ? "B" : "A"}</p>
        </div>

        <div className="panel">
          <div className="result" aria-live="polite">
            <div className="way">
              <p>
                <i className="dots" aria-hidden="true" />
                Most direct
              </p>
              <b>{direct ? mins(direct.sun) : "\u00a0"}</b>
              <span>{direct ? `in the sun, of ${mins(direct.minutes)}` : "\u00a0"}</span>
              <Strip walk={direct} longest={longest} label={`Most direct: ${say(direct)}`} />
            </div>
            <div className="way main">
              <p>
                <i aria-hidden="true" />
                {shown ? "Sunny side" : "Shady side"}
              </p>
              <b>{best ? mins(best.sun) : "\u00a0"}</b>
              <span>{best ? `in the sun, of ${mins(best.minutes)}` : "\u00a0"}</span>
              <Strip walk={best} longest={longest} label={`${shown ? "Sunny" : "Shady"} side: ${say(best)}`} />
            </div>
            <p className="verdict">
              {!best
                ? "Casting shadows for 23,616 buildings."
                : night
                  ? "The sun is down, so every side is the shady side."
                  : same
                    ? `Nothing ${shown ? "sunnier" : "shadier"} within ${allowed ? `${allowed} extra minutes` : "the same time"}.`
                    : `${more > 0 ? `${more} extra minute${more === 1 ? "" : "s"}` : "No extra time"}, ${gain} min ${shown ? "more" : "less"} sun.`}
            </p>
          </div>

          <div className="when">
            <div className="clock">
              <b>{clock(now.minute)}</b>
              <span>
                {MONTHS[now.month]} {now.day}
              </span>
              <button
                type="button"
                aria-pressed={isNow}
                onClick={() => setNow({ ...today, minute: Math.min(LAST, Math.max(FIRST, Math.round(today.minute / 10) * 10)) })}
              >
                Right now
              </button>
            </div>
            <Sky now={now} onMinute={(minute) => setNow({ ...now, minute })} />
            <fieldset className="months">
              <legend>Month</legend>
              {MONTHS.map((m, i) => (
                <button key={m} type="button" aria-pressed={now.month === i} aria-label={m} onClick={() => setNow({ ...now, month: i, day: 15 })}>
                  {m[0]}
                </button>
              ))}
            </fieldset>
          </div>

          <div className="where">
            <Search letter="A" label="From" spot={trip[0]} onPick={(s) => setTrip([s, trip[1]])} />
            <Search letter="B" label="To" spot={trip[1]} onPick={(s) => setTrip([trip[0], s])} />
          </div>

          <div className="choices">
            <fieldset>
              <legend>I want</legend>
              <button type="button" aria-pressed={!seek} onClick={() => setSeek(false)}>
                Shade
              </button>
              <button type="button" aria-pressed={seek} onClick={() => setSeek(true)}>
                Sun
              </button>
            </fieldset>
            <fieldset>
              <legend>Extra minutes I would walk</legend>
              {EXTRA.map((n) => (
                <button key={n} type="button" aria-pressed={extra === n} onClick={() => setExtra(n)}>
                  {n}
                </button>
              ))}
            </fieldset>
          </div>
        </div>
      </section>

      <section className="turns">
        <div>
          <h2>Which side, block by block</h2>
          <p>
            {trip[0].name} to {trip[1].name}
          </p>
          <ol>
            {(best?.steps ?? []).map((s, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a walk can use the same side twice
              <li key={i}>
                <b>{city?.map.names[s.name]}</b>
                <span>{SIDES[s.side]}</span>
                <em>{mins(s.minutes)}</em>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h2>Other walks to try</h2>
          <ul>
            {TRIPS.map((t) => (
              <li key={t[0].name}>
                <button
                  type="button"
                  aria-pressed={trip[0] === t[0] && trip[1] === t[1]}
                  onClick={() => {
                    setTrip(t);
                    document.querySelector(".stage")?.scrollIntoView();
                  }}
                >
                  {t[0].name} to {t[1].name}
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard.writeText(location.href).then(
                    () => setCopied(true),
                    () => setCopied(false),
                  )
                }
              >
                {copied ? "Link copied" : "Copy a link to this walk"}
              </button>
            </li>
          </ul>
        </div>
      </section>
      <Proof />
    </main>
  );
}

function Proof() {
  const five = study.hours.find((h) => h.hour === 17) as (typeof study.hours)[number];
  const one = study.hours.find((h) => h.hour === 13) as (typeof study.hours)[number];
  const top = Math.max(...study.hours.map((h) => h.direct));
  return (
    <section className="proof">
      <h2>At 5 pm it cuts the sun in half. At 1 pm it barely helps.</h2>
      <p>
        I ran {study.trips} random walks through the July map, averaging {Math.round(five.walk)} minutes each. At 5 pm the shady side took them from{" "}
        {Math.round(five.direct)} minutes of sun to {Math.round(five.shady)}, for {Math.round(five.extra)} extra minutes of walking. At 1 pm the sun is almost
        overhead and buildings shade very little, so {Math.round(one.direct)} minutes only drops to {Math.round(one.shady)}.
      </p>
      <figure>
        <div
          className="bars"
          role="img"
          aria-label={`Average minutes in the sun by hour. ${study.hours.map((h) => `${clock(h.hour * 60)}: ${h.direct.toFixed(1)} direct, ${h.shady.toFixed(1)} shady side`).join(". ")}`}
        >
          {study.hours.map((h) => (
            <div key={h.hour}>
              <div>
                <i className="direct" style={{ height: `${(h.direct / top) * 100}%` }} />
                <i className="shady" style={{ height: `${(h.shady / top) * 100}%` }} />
              </div>
              <b>{h.shady.toFixed(1)}</b>
              <span>{clock(h.hour * 60).replace(":00", "")}</span>
            </div>
          ))}
        </div>
        <figcaption>
          Average minutes in the sun on July 15. <i className="direct" /> Most direct <i className="shady" /> Shady side, with up to 5 extra minutes
        </figcaption>
      </figure>
      <div className="notes">
        <div>
          <h3>Why it matters</h3>
          <p>
            About 500 New Yorkers die of heat each year, and roughly 80% of those deaths come on ordinary hot days of 82 to 94 degrees. Cooling at home matters
            far more than any map, but people still have to walk to the train. (
            <a href="https://www.nyc.gov/site/doh/about/press/pr2026/nyc-health-department-releases-report-on-heat-related-deaths.page">
              NYC Health Department, 2026
            </a>
            )
          </p>
        </div>
        <div>
          <h3>How it works</h3>
          <p>
            The map is cut into squares two meters wide. Shadows are swept across them away from the sun, and each stretch of sidewalk is scored on both sides
            of the street. The route then weighs a meter of sun as if it were several meters of walking. It all runs in your browser.
          </p>
        </div>
        <div>
          <h3>What it leaves out</h3>
          <p>
            Hills, awnings, scaffolding and clouds are missing. Tree crowns are estimated from trunk width. Shade is fixed at the moment you set out, and
            sidewalks are drawn from each street's width. I have not checked the shadows on foot, so treat this as a good guess.
          </p>
        </div>
      </div>
      <p className="credit">
        Built by <a href="https://github.com/rbbtz">Rob Betz</a>. <a href="https://github.com/rbbtz/shady-side">Read the code</a>. Buildings, street trees and
        streets come from <a href="https://opendata.cityofnewyork.us/">NYC Open Data</a>. Address search is{" "}
        <a href="https://geosearch.planninglabs.nyc/">NYC GeoSearch</a> by the Department of City Planning.
      </p>
    </section>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<App />);
