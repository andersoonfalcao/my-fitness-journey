import { auth } from "./firebase";
import { STRAVA_WORKER, type StravaActivity } from "./strava";
import { useLocal } from "./store";

/**
 * Mi Band data from the phone's health store (Mi Fitness writes it there). Web apps can't read it, so another app
 * posts it to the Worker (strava-worker/src/health.ts) with a personal key made here: on Android the HC Webhook app
 * reads Health Connect (strava-worker/src/health-connect.ts), on an iPhone a Shortcut reads the Health app. The
 * Worker saves each day in `forma.health.YYYY-MM`. Read-only on the app side.
 */
export type HealthDay = {
  steps?: number; activeKcal?: number; restingHr?: number; vo2max?: number;
  /** Heart rate variability of last night (ms), the mean of the night's samples: SDNN from the iPhone's Health app,
   * RMSSD from Android's Health Connect (hrvKind "rmssd"). The two scales differ, so they are never compared. */
  hrv?: number;
  hrvKind?: "rmssd";
  /** Walking + running distance of the day, in metres. */
  distanceM?: number;
  /** True when distanceM is steps × the band's walking stride rather than a measured distance (see dayDistanceM). */
  distanceEst?: boolean;
  /** Sleep that ended on this day: minutes asleep, first and last moment asleep (ISO). */
  sleepMin?: number; sleepStart?: string; sleepEnd?: string;
  /** The sleep was typed in the app (bedtime and wake time); the Shortcut never overwrites it. */
  sleepManual?: boolean;
  /** When the Shortcut last sent this day (ms). */
  at: number;
};
export type HealthMonth = Record<string, HealthDay>;

export const healthKey = (date: string) => `forma.health.${date.slice(0, 7)}`;
export const HEALTH_INGEST_URL = `${STRAVA_WORKER}/health/ingest`;

/** The day's Health numbers, or null when nothing arrived for it. */
export function useHealthDay(date: string) {
  const [month] = useLocal<HealthMonth>(healthKey(date), {});
  return month[date] ?? null;
}

/** The month before `date`'s, as a date in it (for healthKey). */
const monthBefore = (date: string) => {
  const d = new Date(`${date.slice(0, 7)}-01T12:00:00`);
  d.setDate(0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};

/**
 * When the Shortcut last sent data (ms), looking at this month and the one before so a new month doesn't look like
 * the Shortcut was never used. 0 when it never sent. Sleep typed in the app (at 0) doesn't count.
 */
export function useLastHealthSend(date: string) {
  const [thisMonth] = useLocal<HealthMonth>(healthKey(date), {});
  const [prevMonth] = useLocal<HealthMonth>(healthKey(monthBefore(date)), {});
  return Math.max(0, ...[...Object.values(prevMonth), ...Object.values(thisMonth)].map((d) => d.at ?? 0));
}

/** Daily steps goal, set in Configurações → Saúde do celular. */
export const STEPS_GOAL_KEY = "forma.stepsgoal";
export const DEFAULT_STEPS_GOAL = 8000;

export type Readiness = { level: "bom" | "normal" | "baixo"; title: string; detail: string };
/** At least this many earlier days with each measure before comparing today with the person's own normal. */
export const READINESS_MIN_DAYS = 5;

/** Last night's HRV against the person's own average of the earlier days, as a fraction (−0.2 = 20% below); null without enough data. */
export function hrvChange(day: HealthDay, before: HealthDay[]) {
  const values = before.filter((d) => d.hrvKind === day.hrvKind).map((d) => d.hrv).filter((n): n is number => n !== undefined);
  if (day.hrv === undefined || values.length < READINESS_MIN_DAYS) return null;
  const avg = values.reduce((s, n) => s + n, 0) / values.length;
  return avg ? (day.hrv - avg) / avg : null;
}

/**
 * Today's sleep, resting heart rate and HRV against the person's own average of the previous 14 days: a resting rate
 * well above normal, an HRV well below it or a short night suggests a lighter session. Rules of thumb, not a diagnosis.
 */
export function readiness(day: HealthDay, before: HealthDay[]): Readiness | null {
  const sleeps = before.map((d) => d.sleepMin).filter((n): n is number => n !== undefined);
  const hrs = before.map((d) => d.restingHr).filter((n): n is number => n !== undefined);
  const hasSleep = day.sleepMin !== undefined && sleeps.length >= READINESS_MIN_DAYS;
  const hasHr = day.restingHr !== undefined && hrs.length >= READINESS_MIN_DAYS;
  const hrv = hrvChange(day, before);
  if (!hasSleep && !hasHr && hrv === null) return null;
  const avgSleep = hasSleep ? sleeps.reduce((s, n) => s + n, 0) / sleeps.length : 0;
  const avgHr = hasHr ? hrs.reduce((s, n) => s + n, 0) / hrs.length : 0;
  const sleepDiff = hasSleep ? day.sleepMin! - avgSleep : 0;
  const hrDiff = hasHr ? day.restingHr! - avgHr : 0;

  const reasons: string[] = [];
  if (hasSleep && (day.sleepMin! < 300 || sleepDiff <= -90)) reasons.push(`dormiu ${sleepLabel(day.sleepMin!)}${sleepDiff <= -30 ? `, ${sleepLabel(Math.round(-sleepDiff))} a menos que a sua média` : ""}`);
  if (hasHr && hrDiff >= 5) reasons.push(`batimento em repouso ${Math.round(hrDiff)} acima do seu normal`);
  if (hrv !== null && hrv <= -0.15) reasons.push(`variabilidade cardíaca (HRV) ${Math.round(-hrv * 100)}% abaixo do seu normal`);
  if (reasons.length) {
    const text = reasons.join(" e ");
    return { level: "baixo", title: "Recuperação baixa", detail: `${text[0]!.toUpperCase()}${text.slice(1)}: considere um treino mais leve ou mais descanso entre as séries.` };
  }
  if ((!hasHr || hrDiff <= 1) && (!hasSleep || (day.sleepMin! >= 390 && sleepDiff >= -30)) && (hrv === null || hrv >= -0.05))
    return { level: "bom", title: "Recuperado", detail: `Sono${hrv !== null ? ", batimento e HRV" : " e batimento"} dentro ou melhor que o seu normal: bom dia para puxar carga.` };
  return { level: "normal", title: "Recuperação normal", detail: "Nada fora do comum: siga o plano do dia." };
}

/** Metres per step Mi Fitness uses for walking (same value as in the Worker, which fills distanceM with it). */
const BAND_STRIDE_M = 0.566;

/**
 * Distance of the day. The band's steps reach Health without a distance, so the Worker estimates it with the walking
 * stride, which falls short on days with a run. A run or walk recorded on Strava has a real distance: what it covered
 * beyond the walking stride of its own steps (from its cadence, or a jogging stride when there is none) is added.
 */
export function dayDistanceM(day: HealthDay, date: string, strava: StravaActivity[]) {
  if (day.distanceM === undefined || !day.distanceEst) return day.distanceM;
  let left = day.steps ?? 0;
  let extra = 0;
  for (const a of strava) {
    if (a.date !== date || !a.distanceM || !/Run|Walk|Hike/.test(a.sport)) continue;
    const steps = Math.min(left, a.cadence ? (a.cadence * 2 * a.movingS) / 60 : a.distanceM / (/Run/.test(a.sport) ? 0.85 : 0.7));
    left -= steps;
    extra += Math.max(0, a.distanceM - steps * BAND_STRIDE_M);
  }
  return Math.round(day.distanceM + extra);
}

export const kmLabel =(metres: number) => `${(metres / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km`;
export const sleepLabel =(min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

async function call<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const token = await auth().currentUser?.getIdToken();
  if (!token) throw new Error("Entre na sua conta primeiro.");
  const res = await fetch(`${STRAVA_WORKER}${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Não foi possível falar com o servidor.");
  return data;
}

/** The last Health Connect send as the server saw it: records per type, and the first calorie and workout records. */
/** What the server worked a day's calories and resting rate out from (strava-worker/src/health-connect.ts). */
export type DayCheck = { day: string; active: number | null; night?: number; total: number | null; basal: number | null; pieces: number; piecesKcal: number; piecesMin: number; heart: number; heartHours: number };
export type HealthLast = { at: string; source?: string; body: Record<string, unknown>; samples?: Record<string, Record<string, unknown>[]>; checks?: DayCheck[] };
export const healthLast = () => call<{ last: HealthLast | null }>("/health/last").then((r) => r.last);

export const healthStatus = () => call<{ hasKey: boolean; createdAt: number | null }>("/health/status");

/** A new personal key for the Shortcut (the previous one stops working). Shown once. */
export const createHealthKey = () => call<{ key: string }>("/health/key", { refreshToken: auth().currentUser?.refreshToken });

/** Accepts the key the Android app made on this phone, for the signed-in account (the previous key stops working). */
export const linkHealthKey = (key: string) => call<{ key: string }>("/health/key", { refreshToken: auth().currentUser?.refreshToken, key });

export const revokeHealthKey = () => call<{ ok: boolean }>("/health/revoke", {});

/** Android phone (the Poco X8 Pro Max): Health Connect data comes through the HC Webhook app. */
export const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
/**
 * HC Webhook (Health Connect to Webhook) reads Health Connect and posts to HEALTH_INGEST_URL. It is paid on Google
 * Play, but the same app (open source, AGPL) is free as a signed APK on its GitHub releases.
 */
export const HC_WEBHOOK_RELEASES = "https://github.com/mcnaveen/health-connect-webhook/releases/latest";

/** Name of the iPhone Shortcut, as in the steps of Configurações → Saúde do celular. */
export const HEALTH_SHORTCUT = "forma Saúde";
export const isIos = () =>
  typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

/**
 * Opens the Shortcuts app on the "forma Saúde" shortcut and resolves when the person comes back to forma (the
 * shortcut posts to the Worker meanwhile). Resolves right away if the Shortcuts app didn't open within 3 s.
 * Must be called straight from the tap, before any await, or iOS may not open it.
 */
export function runHealthShortcut(): Promise<void> {
  return new Promise((resolve) => {
    let left = false;
    const fallback = setTimeout(() => { if (!left) done(); }, 3000);
    const onChange = () => {
      if (document.visibilityState === "hidden") left = true;
      else if (left) done();
    };
    function done() {
      clearTimeout(fallback);
      document.removeEventListener("visibilitychange", onChange);
      resolve();
    }
    document.addEventListener("visibilitychange", onChange);
    window.location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(HEALTH_SHORTCUT)}`;
  });
}

export type ReadinessScore = { score: number; band: "pronto" | "leve" | "recuperar"; sleep: number | null; hrDiff: number | null; hrv: number | null; run: number };

/**
 * Hoje: the readiness above as a 0–100 figure. Sleep gives up to 40 points (8 h = full), the resting heart rate up
 * to 40 (minus 5 per beat above the person's 14-day normal), the HRV up to 30 (full at the person's normal or above,
 * minus 1.5 per % below it) and the training load up to 20 (minus 4 per training day in a row past the second). Parts without data are left out and the rest is scaled to 100. The figure follows
 * the reading it comes from: a "baixo" day stays under 60 and a "bom" day at 70 or more.
 */
export function readinessScore(day: HealthDay, before: HealthDay[], ready: Readiness, run: number): ReadinessScore {
  const hrs = before.map((d) => d.restingHr).filter((n): n is number => n !== undefined);
  const hasHr = day.restingHr !== undefined && hrs.length >= READINESS_MIN_DAYS;
  const hrDiff = hasHr ? day.restingHr! - hrs.reduce((s, n) => s + n, 0) / hrs.length : null;
  let points = 0;
  let max = 0;
  if (day.sleepMin !== undefined) { points += Math.min(1, day.sleepMin / 480) * 40; max += 40; }
  if (hrDiff !== null) { points += 40 - Math.min(8, Math.max(0, hrDiff)) * 5; max += 40; }
  const hrv = hrvChange(day, before);
  if (hrv !== null) { points += 30 - Math.min(20, Math.max(0, -hrv * 100)) * 1.5; max += 30; }
  points += 20 - Math.min(4, Math.max(0, run - 1)) * 4;
  max += 20;
  let score = Math.round((points / max) * 100);
  if (ready.level === "baixo") score = Math.min(score, 59);
  if (ready.level === "bom") score = Math.max(score, 70);
  return { score, band: score >= 70 ? "pronto" : score >= 50 ? "leve" : "recuperar", sleep: day.sleepMin ?? null, hrDiff, hrv, run };
}

/**
 * Sleep from the bedtime and wake time typed in the app ("23:47", "05:58"), for the night that ended on `date`:
 * a bedtime later than the wake time was the evening before. Null outside 1 to 16 hours.
 */
export function sleepFromTimes(date: string, bed: string, wake: string) {
  const at = (day: string, hm: string) => new Date(`${day}T${hm}:00`).getTime();
  const wakeMs = at(date, wake);
  const prev = new Date(`${date}T12:00:00`);
  prev.setDate(prev.getDate() - 1);
  const prevDay = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}-${String(prev.getDate()).padStart(2, "0")}`;
  const bedMs = bed > wake ? at(prevDay, bed) : at(date, bed);
  const sleepMin = Math.round((wakeMs - bedMs) / 60000);
  if (!Number.isFinite(sleepMin) || sleepMin < 60 || sleepMin > 16 * 60) return null;
  return { sleepMin, sleepStart: new Date(bedMs).toISOString(), sleepEnd: new Date(wakeMs).toISOString() };
}
