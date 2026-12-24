/** New York wall clock time, whatever time zone the reader is in. */
const CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});

export function wall(at: Date) {
  const p = Object.fromEntries(CLOCK.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return { year: p.year, month: p.month - 1, day: p.day, minute: p.hour * 60 + p.minute };
}

export function moment(year: number, month: number, day: number, minute: number): Date {
  const guess = Date.UTC(year, month, day, 0, minute);
  const w = wall(new Date(guess));
  return new Date(guess + (guess - Date.UTC(w.year, w.month, w.day, 0, w.minute)));
}

export function clock(minute: number) {
  const h = Math.floor(minute / 60);
  return `${h % 12 || 12}:${String(minute % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
