// Health Connect data (Android) sent by the HC Webhook app (github.com/mcnaveen/health-connect-webhook), posted to
// the same /health/ingest with the same personal key in an Authorization header. On Android the Mi Band reaches
// Health Connect through Mi Fitness. Pure functions: the payload in, the days to save out.
//
// The payload (docs/webhook.md of HC Webhook): snake_case arrays per data type, only what is new since the last
// sync of that type, from a rolling 48-hour window. Steps, distance and active calories come as one total per local
// day ("Diário", the app's default); the oldest day of the window is cut at the window's start, so a total that
// doesn't start at local midnight is partial and only raises what is saved.
import type { HealthDay } from "./health";
import type { StravaActivity } from "../../src/lib/strava-types";

/** Metres per step Mi Fitness uses for the day's distance (same as the iPhone path). */
const BAND_STRIDE_M = 0.566;
/** Sleep source kept when more than one app recorded the night: Mi Fitness (com.mi.health) or another Xiaomi app. */
const PREFERRED_SLEEP_ORIGIN = /mi\.health|xiaomi/i;
/** Health Connect sleep stages that count as asleep: sleeping (2), light (4), deep (5), REM (6). */
const ASLEEP = new Set(["2", "4", "5", "6", "sleeping", "light", "deep", "rem"]);

type Rec = Record<string, unknown>;
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter((x): x is Rec => !!x && typeof x === "object") : []);
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);
const ms = (v: unknown) => (typeof v === "string" ? Date.parse(v) : NaN);
const origin = (r: Rec) => String((r.metadata as Rec | undefined)?.data_origin ?? "");

/** True for a payload of HC Webhook (as opposed to the iPhone Shortcut's flat fields). */
export function isHealthConnectPayload(body: Rec) {
  return typeof body.app_version === "string" || Array.isArray(body.steps) || Array.isArray(body.sleep) || Array.isArray(body.heart_rate) || Array.isArray(body.exercise);
}

/** The payload's zone when it is a real one (the app writes "UTC" unless set to local time). */
export function payloadZone(body: Rec, fallback: string) {
  const tz = typeof body.timezone === "string" ? body.timezone : "";
  if (!tz || tz === "UTC") return fallback;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return fallback;
  }
}

const localDate = (t: number, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const localHour = (t: number, tz: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return +p.hour! + +p.minute! / 60;
};
/** The night a moment belongs to: the day whose noon ends it (a sleep or HRV at 23:00 counts for the next day). */
const nightOf = (t: number, tz: string) => localDate(t + 12 * 3600_000, tz);

/** What one payload brings for each day. `partial` names the totals that cover only part of their day. */
export type HcDay = Partial<HealthDay> & { partial?: ("steps" | "distanceM" | "activeKcal")[]; hrvKind?: "rmssd"; dropRestingHr?: true };

/** The Android app reads whole days every time; HC Webhook sends only what is new since its last send. */
const readsWholeDays = (body: Rec) => /^forma\b/.test(String(body.app_version ?? ""));

/** Daily totals (steps, distance, kcal): summed per local day; partial when not one record from local midnight. */
function dailyTotals(records: Rec[], field: string, tz: string) {
  const days = new Map<string, { total: number; count: number; full: boolean }>();
  for (const r of records) {
    const start = ms(r.start_time);
    const value = num(r[field]);
    if (Number.isNaN(start) || !(value >= 0)) continue;
    const day = localDate(start, tz);
    const cur = days.get(day) ?? { total: 0, count: 0, full: false };
    cur.total += value;
    cur.count++;
    cur.full = cur.count === 1 && localHour(start, tz) === 0;
    days.set(day, cur);
  }
  return days;
}

/** Last night's sleep per day, from the sessions (Mi Fitness wins when several apps recorded the same night). */
function sleepByNight(sessions: Rec[], tz: string) {
  const nights = new Map<string, Rec[]>();
  for (const s of sessions) {
    const end = ms(s.session_end_time);
    if (Number.isNaN(end)) continue;
    const day = nightOf(end, tz);
    nights.set(day, [...(nights.get(day) ?? []), s]);
  }
  const out = new Map<string, Pick<HealthDay, "sleepMin" | "sleepStart" | "sleepEnd">>();
  for (const [day, list] of nights) {
    const preferred = list.filter((s) => PREFERRED_SLEEP_ORIGIN.test(origin(s)));
    const kept = preferred.length && preferred.length < list.length ? preferred : list;
    const intervals: [number, number][] = [];
    for (const s of kept) {
      const stages = arr(s.stages);
      if (stages.length) {
        for (const st of stages) {
          const [a, b] = [ms(st.start_time), ms(st.end_time)];
          if (ASLEEP.has(String(st.stage ?? "").toLowerCase()) && b - a >= 60_000) intervals.push([a, b]);
        }
      } else {
        // Sleep resolution "Resumo": the session alone, from its end and length.
        const end = ms(s.session_end_time);
        const len = num(s.duration_seconds) * 1000;
        if (len >= 60_000 && len < 16 * 3600_000) intervals.push([end - len, end]);
      }
    }
    if (!intervals.length) continue;
    intervals.sort((a, b) => a[0] - b[0]);
    let total = 0;
    let [cs, ce] = intervals[0]!;
    for (const [a, b] of intervals.slice(1)) {
      if (a <= ce) ce = Math.max(ce, b);
      else { total += ce - cs; [cs, ce] = [a, b]; }
    }
    total += ce - cs;
    const sleepMin = Math.round(total / 60000);
    if (sleepMin < 30 || sleepMin > 16 * 60) continue;
    out.set(day, { sleepMin, sleepStart: new Date(intervals[0]![0]).toISOString(), sleepEnd: new Date(Math.max(...intervals.map((i) => i[1]))).toISOString() });
  }
  return out;
}

/** Minutes after a workout during which the heart is still coming down. */
const RECOVERY_MS = 30 * 60_000;

/**
 * Resting heart rate per day: the mean of the lowest tenth of the readings taken away from workouts. Null when the
 * day has readings but not enough at rest (at least 10, over 3 different hours): on some days Mi Fitness writes only
 * the workout's heart rate, and its lowest tenth (95 bpm on 2026-12-26) is not a resting rate.
 */
function restingByDay(samples: Rec[], workouts: Rec[], tz: string) {
  const busy = workouts.map((w) => [ms(w.start_time), ms(w.end_time) + RECOVERY_MS] as const);
  const days = new Map<string, { bpm: number[]; hours: Set<number> }>();
  for (const s of samples) {
    const t = ms(s.time);
    // N-minute buckets carry their mean in avg (and bpm); full samples only bpm.
    const bpm = num(s.avg ?? s.bpm);
    if (Number.isNaN(t) || !(bpm >= 30 && bpm <= 220)) continue;
    const day = localDate(t, tz);
    const cur = days.get(day) ?? { bpm: [], hours: new Set<number>() };
    days.set(day, cur);
    if (busy.some(([a, b]) => t >= a && t < b)) continue;
    cur.bpm.push(bpm);
    cur.hours.add(Math.floor(t / 3600_000));
  }
  const out = new Map<string, number | null>();
  for (const [day, { bpm, hours }] of days) {
    if (bpm.length < 10 || hours.size < 3) { out.set(day, null); continue; }
    const low = bpm.sort((a, b) => a - b).slice(0, Math.max(5, Math.round(bpm.length / 10)));
    out.set(day, Math.round(low.reduce((s, n) => s + n, 0) / low.length));
  }
  return out;
}

/** Night HRV (RMSSD, ms) per day: the mean of the readings between 18:00 the evening before and 12:00. */
function hrvByNight(samples: Rec[], tz: string) {
  const days = new Map<string, number[]>();
  for (const s of samples) {
    const t = ms(s.time);
    const v = num(s.avg ?? s.rmssd_millis);
    if (Number.isNaN(t) || !(v >= 5 && v <= 300)) continue;
    const h = localHour(t, tz);
    if (h >= 12 && h < 18) continue;
    const day = nightOf(t, tz);
    days.set(day, [...(days.get(day) ?? []), v]);
  }
  return new Map([...days].map(([d, l]) => [d, Math.round(l.reduce((s, n) => s + n, 0) / l.length)]));
}

/** What the Worker knows of the person, from `forma.profile`, for calorie estimates when the band sends none. */
export type BodyInfo = { sex: "m" | "f"; age: number; weightKg: number; heightCm: number };

/** Resting burn per day: the band's basal metabolic rate when it wrote one (watts), else Mifflin-St Jeor. */
export function basalPerDay(body: Rec, info: BodyInfo | null): number | null {
  const bmr = arr(body.basal_metabolic_rate).map((r) => num(r.watts)).filter((w) => w > 30 && w < 200).at(-1);
  if (bmr !== undefined) return bmr * 86400 / 4184;
  if (!info) return null;
  return 10 * info.weightKg + 6.25 * info.heightCm - 5 * info.age + (info.sex === "m" ? 5 : -161);
}

/**
 * Active calories per day from the total burned, for bands that write only the total (Mi Fitness): the day's total
 * minus the resting burn for the part of the day the records cover. Only day totals ("Diário", one record from
 * local midnight) are used: raw pieces arrive a few at a time (only what is new since the last send) and could
 * not be added up into a day.
 */
function activeFromTotal(body: Rec, tz: string, basal: number | null) {
  const out = new Map<string, { kcal: number; full: boolean }>();
  if (basal === null) return out;
  for (const r of arr(body.total_calories)) {
    const start = ms(r.start_time);
    const end = ms(r.end_time);
    const kcal = num(r.calories);
    if (Number.isNaN(start) || Number.isNaN(end) || !(kcal > 0) || localHour(start, tz) !== 0) continue;
    const hours = (end - start) / 3600_000;
    if (hours < 1 || hours > 25) continue;
    const active = Math.max(0, Math.round(kcal - basal * Math.min(1, hours / 24)));
    out.set(localDate(start, tz), { kcal: active, full: hours >= 23.5 });
  }
  return out;
}

/**
 * Resting burn Mi Fitness adds, by mistake, to its first active calories of the day: on 2026-12-26 it wrote 549 kcal
 * for 06:30-07:00 where its own chart has about 9, and the rest of the day matched. The extra is the resting burn
 * since midnight. `active_first` (Android app) has each app's first record of the day; one that reaches that burn has it
 * inside. An early workout alone could pass for it only if it burned more than the whole night did.
 */
function nightInActive(body: Rec, tz: string, basal: number | null) {
  const out = new Map<string, number>();
  if (basal === null) return out;
  for (const r of arr(body.active_first)) {
    const [start, end, kcal] = [ms(r.start_time), ms(r.end_time), num(r.calories)];
    if (!PREFERRED_SLEEP_ORIGIN.test(origin(r)) || !(end > start) || end - start > 3600_000) continue;
    const hours = localHour(start, tz) + (end - start) / 3600_000;
    const night = Math.round((basal * hours) / 24);
    if (localHour(start, tz) >= 2 && kcal >= 0.85 * night) out.set(localDate(start, tz), Math.min(night, Math.round(kcal)));
  }
  return out;
}

/** What the calories and the resting rate of a day were worked out from, shown in Configurações to check them. */
export type DayCheck = { day: string; active: number | null; night: number; total: number | null; basal: number | null; pieces: number; piecesKcal: number; piecesMin: number; heart: number; heartHours: number };

export function dayChecks(body: Rec, tz: string, info: BodyInfo | null): DayCheck[] {
  const basal = basalPerDay(body, info);
  const days = new Map<string, DayCheck & { hours: Set<number> }>();
  const at = (t: number) => {
    const day = localDate(t, tz);
    const cur = days.get(day) ?? { day, active: null, night: 0, total: null, basal: basal === null ? null : Math.round(basal), pieces: 0, piecesKcal: 0, piecesMin: 0, heart: 0, heartHours: 0, hours: new Set<number>() };
    days.set(day, cur);
    return cur;
  };
  for (const [d, t] of dailyTotals(arr(body.active_calories), "calories", tz)) at(Date.parse(`${d}T12:00:00Z`)).active = Math.round(t.total);
  for (const [d, kcal] of nightInActive(body, tz, basal)) at(Date.parse(`${d}T12:00:00Z`)).night = kcal;
  for (const r of arr(body.total_calories)) {
    const [start, end, kcal] = [ms(r.start_time), ms(r.end_time), num(r.calories)];
    if (!(end > start) || !(kcal >= 0)) continue;
    const day = at(start);
    if (localHour(start, tz) === 0) { day.total = Math.round(kcal); continue; }
    day.pieces++;
    day.piecesKcal += kcal;
    day.piecesMin += (end - start) / 60_000;
  }
  for (const s of arr(body.heart_rate)) {
    const t = ms(s.time);
    if (Number.isNaN(t)) continue;
    const day = at(t);
    day.heart++;
    day.hours.add(Math.floor(t / 3600_000));
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day)).map(({ hours, ...d }) => ({ ...d, piecesKcal: Math.round(d.piecesKcal), piecesMin: Math.round(d.piecesMin), heartHours: hours.size }));
}

/** Every day the payload has something for, with what it brings. */
export function healthConnectDays(body: Rec, tz: string, info: BodyInfo | null = null): Map<string, HcDay> {
  const days = new Map<string, HcDay>();
  const at = (d: string) => days.get(d) ?? (days.set(d, {}), days.get(d)!);
  const night = nightInActive(body, tz, basalPerDay(body, info));
  const totals = [["steps", "count", "steps"], ["distance", "meters", "distanceM"], ["active_calories", "calories", "activeKcal"]] as const;
  for (const [key, field, target] of totals) {
    for (const [d, t] of dailyTotals(arr(body[key]), field, tz)) {
      const day = at(d);
      day[target] = Math.max(0, Math.round(t.total) - (target === "activeKcal" ? night.get(d) ?? 0 : 0));
      if (!t.full) day.partial = [...(day.partial ?? []), target];
    }
  }
  // No active calories from the band: worked out from its total (Mi Fitness writes only the total to Health Connect).
  for (const [d, t] of activeFromTotal(body, tz, basalPerDay(body, info))) {
    if (days.get(d)?.activeKcal !== undefined) continue;
    const day = at(d);
    day.activeKcal = t.kcal;
    if (!t.full) day.partial = [...(day.partial ?? []), "activeKcal"];
  }
  for (const [d, s] of sleepByNight(arr(body.sleep), tz)) Object.assign(at(d), s);
  // Resting rate written by the band's app, else worked out from the day's readings.
  const written = new Map<string, number>();
  for (const r of arr(body.resting_heart_rate)) {
    const t = ms(r.time);
    const bpm = num(r.bpm);
    if (!Number.isNaN(t) && bpm >= 30 && bpm <= 150) written.set(localDate(t, tz), Math.round(bpm));
  }
  for (const [d, bpm] of restingByDay(arr(body.heart_rate), arr(body.exercise), tz)) {
    if (written.has(d)) continue;
    if (bpm !== null) at(d).restingHr = bpm;
    // Every reading of the day is here and none is at rest: a rate saved before came from a workout.
    else if (readsWholeDays(body)) at(d).dropRestingHr = true;
  }
  for (const [d, bpm] of written) at(d).restingHr = bpm;
  for (const [d, hrv] of hrvByNight(arr(body.heart_rate_variability), tz)) Object.assign(at(d), { hrv, hrvKind: "rmssd" as const });
  for (const r of arr(body.vo2_max).sort((a, b) => ms(a.time) - ms(b.time))) {
    const t = ms(r.time);
    const v = num(r.ml_per_kg_per_min);
    if (!Number.isNaN(t) && v >= 10 && v <= 90) at(localDate(t, tz)).vo2max = Math.round(v * 10) / 10;
  }
  return days;
}

/**
 * A day already saved plus what a payload brings. Full-day totals replace, partial ones only raise; a resting rate
 * worked out again keeps the lower (a short window of readings can only overestimate it); a sleep typed in the app
 * stays; without a measured distance the band's steps × stride stands in for it, as on the iPhone.
 */
export function mergeHealthDay(saved: HealthDay | undefined, add: HcDay, now: number): HealthDay {
  const { partial = [], ...fields } = add;
  const next: HealthDay = { ...saved, at: now };
  for (const k of ["steps", "distanceM", "activeKcal"] as const) {
    const v = fields[k];
    if (v === undefined) continue;
    next[k] = partial.includes(k) && saved?.[k] !== undefined ? Math.max(saved[k]!, v) : v;
    if (k === "distanceM") next.distanceEst = false;
  }
  if (fields.restingHr !== undefined) next.restingHr = saved?.restingHr !== undefined && saved.at > now - 36 * 3600_000 ? Math.min(saved.restingHr, fields.restingHr) : fields.restingHr;
  else if (fields.dropRestingHr) delete next.restingHr;
  if (fields.hrv !== undefined) Object.assign(next, { hrv: fields.hrv, hrvKind: fields.hrvKind });
  if (fields.vo2max !== undefined) next.vo2max = fields.vo2max;
  if (fields.sleepMin !== undefined && !saved?.sleepManual) {
    next.sleepMin = fields.sleepMin;
    next.sleepStart = fields.sleepStart;
    next.sleepEnd = fields.sleepEnd;
  }
  if (next.steps !== undefined && (next.distanceM === undefined || next.distanceEst)) {
    next.distanceM = Math.round(next.steps * BAND_STRIDE_M);
    next.distanceEst = true;
  }
  return next;
}

const hm = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
const fmt = (n: number, digits = 0) => n.toLocaleString("pt-BR", { maximumFractionDigits: digits });

/** One line per day for HC Webhook's log ("forma recebeu 17/12: sono 6h40 · 8.432 passos …"). */
export function healthConnectSummary(days: Map<string, HcDay>) {
  if (!days.size) return "forma recebeu o envio, mas sem dados novos (passos, sono, batimentos). Confira as permissões do HC Webhook no Health Connect.";
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([d, day]) => {
    const parts = [
      day.sleepMin !== undefined && `sono ${hm(day.sleepMin)}`,
      day.steps !== undefined && `${fmt(day.steps)} passos`,
      day.distanceM !== undefined && `${fmt(day.distanceM / 1000, 2)} km`,
      day.activeKcal !== undefined && `${fmt(day.activeKcal)} kcal ativas`,
      day.restingHr !== undefined && `repouso ${day.restingHr} bpm`,
      day.hrv !== undefined && `HRV ${day.hrv} ms`,
      day.vo2max !== undefined && `VO2 máx ${fmt(day.vo2max, 1)}`,
    ].filter(Boolean);
    return `forma recebeu ${d.slice(8)}/${d.slice(5, 7)}: ${parts.join(" · ") || "nada novo"}`;
  }).join("\n");
}

/**
 * Health Connect exercise types (ExerciseSessionRecord.EXERCISE_TYPE_*) as Strava sport types, so a band workout is
 * shown and counted like a Strava one. HC Webhook may send the number or the name; both are accepted.
 */
const EXERCISE_SPORT: Record<string, string> = {
  "8": "Ride", biking: "Ride", "9": "VirtualRide", bikingstationary: "VirtualRide", "13": "Workout", calisthenics: "Workout",
  "25": "Elliptical", elliptical: "Elliptical", "36": "HighIntensityIntervalTraining", highintensityintervaltraining: "HighIntensityIntervalTraining",
  "37": "Hike", hiking: "Hike", "48": "Pilates", pilates: "Pilates", "54": "Rowing", rowingmachine: "Rowing", rowing: "Rowing",
  "56": "Run", running: "Run", "57": "VirtualRun", runningtreadmill: "VirtualRun", "68": "StairStepper", stairclimbing: "StairStepper",
  "69": "StairStepper", stairclimbingmachine: "StairStepper", "70": "WeightTraining", strengthtraining: "WeightTraining",
  "73": "Swim", swimmingopenwater: "Swim", "74": "Swim", swimmingpool: "Swim", "79": "Walk", walking: "Walk",
  "81": "WeightTraining", weightlifting: "WeightTraining", "83": "Yoga", yoga: "Yoga", "64": "Soccer", soccer: "Soccer", footballsoccer: "Soccer",
};
export const exerciseSport = (type: unknown) => EXERCISE_SPORT[String(type ?? "").toLowerCase().replace(/^exercise_type_/, "").replace(/[^a-z0-9]/g, "")] ?? "Workout";

/** Band workouts (Mi Fitness → Health Connect) as activities; id = minus the start in seconds, so a resend is the same one. */
/** Calorie records short enough to place in time (the daily totals of "Diário" are not). */
const MAX_PIECE_MS = 2 * 3600_000;
type Piece = { start: number; end: number; kcal: number };
const pieces = (records: Rec[]): Piece[] =>
  records
    .map((r) => ({ start: ms(r.start_time), end: ms(r.end_time), kcal: num(r.calories) }))
    .filter((p) => p.end > p.start && p.end - p.start <= MAX_PIECE_MS && p.kcal >= 0);

/** Calories inside [start, end), each piece counted by the share of it that falls inside; null when under 80% is covered. */
function kcalIn(list: Piece[], start: number, end: number) {
  let kcal = 0;
  let covered = 0;
  for (const p of list) {
    const overlap = Math.min(end, p.end) - Math.max(start, p.start);
    if (overlap <= 0) continue;
    kcal += (p.kcal * overlap) / (p.end - p.start);
    covered += overlap;
  }
  return covered >= 0.8 * (end - start) ? kcal : null;
}

/**
 * A workout's active calories, like Mi Fitness shows them. Active calories in the workout's window when the band
 * writes them in pieces; otherwise total calories in the window minus the resting burn for that time, the resting
 * rate being the payload's lowest total-calorie pace (the 10th percentile of kcal per minute: sleep and rest).
 */
export function workoutKcal(body: Rec, start: number, end: number): number | null {
  const active = kcalIn(pieces(arr(body.active_calories)), start, end);
  if (active !== null) return Math.round(active);
  const total = pieces(arr(body.total_calories));
  const inWindow = kcalIn(total, start, end);
  if (inWindow === null) return null;
  const rates = total.filter((p) => p.end <= start || p.start >= end).map((p) => p.kcal / ((p.end - p.start) / 60_000)).sort((a, b) => a - b);
  if (rates.length < 5) return null;
  const resting = rates[Math.floor(rates.length * 0.1)]!;
  return Math.max(0, Math.round(inWindow - resting * ((end - start) / 60_000)));
}

/**
 * A workout's calories from the heart rate when the band's calorie records can't be placed in time: Keytel et al.
 * 2005 (J Sports Sci 23:289) gives the gross burn per minute from the mean heart rate, weight, age and sex; the
 * resting burn for the same minutes is taken off, as Mi Fitness shows active calories.
 */
export function heartRateKcal(avgHr: number, minutes: number, info: BodyInfo, basal: number | null) {
  const { weightKg: w, age: a } = info;
  const perMin = info.sex === "m" ? (-55.0969 + 0.6309 * avgHr + 0.1988 * w + 0.2017 * a) / 4.184 : (-20.4022 + 0.4472 * avgHr - 0.1263 * w + 0.074 * a) / 4.184;
  if (!(perMin > 0)) return null;
  const resting = (basal ?? 1500) / 1440;
  return Math.max(0, Math.round((perMin - resting) * minutes));
}

/** Mean heart rate of the readings inside [start, end), null with fewer than 5. */
function meanHrIn(body: Rec, start: number, end: number) {
  const bpm = arr(body.heart_rate).filter((s) => { const t = ms(s.time); return t >= start && t < end; }).map((s) => num(s.avg ?? s.bpm)).filter((n) => n >= 30 && n <= 230);
  return bpm.length >= 5 ? bpm.reduce((a, b) => a + b, 0) / bpm.length : null;
}

export function exerciseActivities(body: Rec, tz: string, info: BodyInfo | null = null): StravaActivity[] {
  const out: StravaActivity[] = [];
  const basal = basalPerDay(body, info);
  const byHeart = (start: number, seconds: number, avg: number | null) => {
    const mean = avg ?? meanHrIn(body, start, start + seconds * 1000);
    return info && mean ? heartRateKcal(mean, seconds / 60, info, basal) : null;
  };
  for (const r of arr(body.exercise)) {
    const start = ms(r.start_time);
    const end = ms(r.end_time);
    const seconds = num(r.duration_seconds) > 0 ? Math.round(num(r.duration_seconds)) : Math.round((end - start) / 1000);
    if (Number.isNaN(start) || !(seconds >= 60)) continue;
    const sport = exerciseSport(r.type);
    const hr = (v: unknown) => (num(v) >= 30 && num(v) <= 230 ? Math.round(num(v)) : null);
    const dist = num(r.distance_meters);
    const cadence = num(r.avg_cadence_spm);
    out.push({
      id: -Math.floor(start / 1000),
      name: `${sportLabelPt(sport)} (Mi Fitness)`,
      sport,
      date: localDate(start, tz),
      start: new Date(start).toISOString(),
      distanceM: dist > 0 ? Math.round(dist) : 0,
      movingS: seconds,
      // Strava keeps one foot's steps per minute for runs and walks; Health Connect counts both.
      cadence: cadence > 0 ? Math.round(/Run|Walk|Hike/.test(sport) ? cadence / 2 : cadence) : null,
      elevationM: 0,
      avgHr: hr(r.avg_heart_rate_bpm),
      maxHr: hr(r.max_heart_rate_bpm),
      kcal: workoutKcal(body, start, Number.isNaN(end) ? start + seconds * 1000 : end) ?? byHeart(start, seconds, hr(r.avg_heart_rate_bpm)),
      source: "band",
    });
  }
  return out;
}
const SPORT_PT: Record<string, string> = { Run: "Corrida", VirtualRun: "Corrida na esteira", Walk: "Caminhada", Ride: "Pedal", VirtualRide: "Bike ergométrica", WeightTraining: "Musculação", Workout: "Treino", Hike: "Trilha", Swim: "Natação", Yoga: "Yoga", Elliptical: "Elíptico", Rowing: "Remo", StairStepper: "Escada", Pilates: "Pilates", HighIntensityIntervalTraining: "HIIT", Soccer: "Futebol" };
const sportLabelPt = (sport: string) => SPORT_PT[sport] ?? "Treino";
