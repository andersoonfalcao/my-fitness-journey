import { auth } from "./firebase";
import { readCloudOnce, writeCloud, writeCloudMany } from "./cloud-store";
import { cardioKey, joinCardio, type CardioRecord } from "./cardio";
import { mergeActivities, type StravaActivity } from "./strava-types";

// Cloudflare Worker that holds the Strava tokens (strava-worker/). Public client id; the secret stays there.
export { STRAVA_WORKER } from "./strava-types";
import { STRAVA_WORKER } from "./strava-types";
const STRAVA_CLIENT_ID = "284730";

export type { StravaActivity } from "./strava-types";

/**
 * A weight training activity on a day with a workout finished here is that same workout, recorded by the band
 * (Mi Fitness sends it to Strava). It stays listed, since the effort and the calories come from it, but it is one
 * training session with the workout, never a second one.
 */
export const isGymCopy = (a: StravaActivity, history: { date: string }[]) => a.sport === "WeightTraining" && history.some((r) => r.date === a.date);

/** Strava activities are kept one document per month, like food logs. */
export const stravaKey = (date: string) => `forma.strava.${date.slice(0, 7)}`;
const SYNC_KEY = "forma.strava.sync";

export { sportLabel } from "./strava-types";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await auth().currentUser?.getIdToken();
  if (!token) throw new Error("Entre na sua conta para usar o Strava.");
  const res = await fetch(`${STRAVA_WORKER}${path}`, { ...init, headers: { ...init?.headers, Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
  if (!res.ok) throw new Error("Não foi possível falar com o Strava agora. Tente de novo.");
  return (await res.json()) as T;
}

/**
 * Strava has no "choose account" option on its authorization page: it always uses the account signed in on
 * strava.com in this browser. To connect another one, the user signs out there and in with the right account first.
 */
export const STRAVA_LOGOUT_URL = "https://www.strava.com/logout";
export const STRAVA_LOGIN_URL = "https://www.strava.com/login";

/**
 * Sends the user to Strava to authorize read access; Strava returns to /strava with a code. "force" always shows
 * the authorization page (with the account's name), even for an account that already authorized the app.
 */
export function startStravaConnect() {
  const state = Math.random().toString(36).slice(2);
  sessionStorage.setItem("forma.strava.state", state);
  const params = new URLSearchParams({
    client_id: STRAVA_CLIENT_ID,
    redirect_uri: `${window.location.origin}/strava`,
    response_type: "code",
    approval_prompt: "force",
    scope: "activity:read_all",
    state,
  });
  window.location.href = `https://www.strava.com/oauth/authorize?${params}`;
}

export async function finishStravaConnect(code: string, state: string | null) {
  if (state !== sessionStorage.getItem("forma.strava.state")) throw new Error("A conexão com o Strava expirou. Tente conectar de novo.");
  sessionStorage.removeItem("forma.strava.state");
  const result = await call<{ connected: boolean; athlete: { name: string } }>("/connect", { method: "POST", body: JSON.stringify({ code, refreshToken: auth().currentUser?.refreshToken }) });
  // A new connection (maybe another account) fetches the last 60 days again, not only what is newer than the
  // previous account's last activity; activities already saved are kept once (same id).
  const uid = auth().currentUser?.uid;
  if (uid) writeCloud(uid, SYNC_KEY, null);
  return result;
}

export type StravaDetail = {
  id: number; name: string; sport: string; start: string; startLocal: string; description: string | null;
  distanceM: number; movingS: number; elapsedS: number; elevationM: number;
  avgSpeed: number | null; maxSpeed: number | null; avgHr: number | null; maxHr: number | null;
  avgCadence: number | null; avgWatts: number | null; kcal: number | null; sufferScore: number | null;
  prCount: number; achievements: number; kudos: number; device: string | null; polyline: string | null;
  splits: { km: number; distanceM: number; movingS: number; avgSpeed: number; avgHr: number | null; elevationM: number }[];
};

/**
 * Full details of one activity (fetched on demand: the synced list only has the summary). When Strava
 * reports exact calories, the stored activity is updated so the day close uses the better number.
 */
export async function stravaActivityDetail(uid: string, activity: StravaActivity): Promise<StravaDetail | null> {
  if (activity.source === "band") return bandDetail(activity);
  const { connected, activity: detail } = await call<{ connected: boolean; activity?: StravaDetail }>(`/activity?id=${activity.id}`);
  if (!connected || !detail) return null;
  if (detail.kcal !== null && detail.kcal !== activity.kcal) {
    const key = stravaKey(activity.date);
    const list = await readCloudOnce<StravaActivity[]>(uid, key, []);
    writeCloud(uid, key, list.map((a) => (a.id === activity.id ? { ...a, kcal: detail.kcal } : a)));
  }
  return detail;
}

/** A band workout (Health Connect) has no more detail than what was saved: shown with what it has. */
function bandDetail(a: StravaActivity): StravaDetail {
  return {
    id: a.id, name: a.name, sport: a.sport, start: a.start, startLocal: new Date(Date.parse(a.start) - new Date(a.start).getTimezoneOffset() * 60_000).toISOString(), description: null,
    distanceM: a.distanceM, movingS: a.movingS, elapsedS: a.movingS, elevationM: 0,
    avgSpeed: a.distanceM && a.movingS ? a.distanceM / a.movingS : null, maxSpeed: null, avgHr: a.avgHr, maxHr: a.maxHr,
    avgCadence: /Run|Walk|Hike|Ride/.test(a.sport) ? (a.cadence ?? null) : null, avgWatts: null, kcal: a.kcal, sufferScore: null,
    prCount: 0, achievements: 0, kudos: 0, device: "Mi Band (Mi Fitness)", polyline: null, splits: [],
  };
}

/** Sports measured by pace (min/km) rather than speed (km/h). */
export const usesPace = (sport: string) => /Run|Walk|Hike|Swim/.test(sport);
export const pace = (secondsPerKm: number) => {
  const total = Math.round(secondsPerKm);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")} /km`;
};

/** Decodes a Google encoded polyline (Strava map) into [lat, lng] points. */
export function decodePolyline(encoded: string): [number, number][] {
  const points: [number, number][] = [];
  let index = 0, lat = 0, lng = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let shift = 0, result = 0, byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lng += delta;
    }
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

export const stravaStatus = () => call<{ connected: boolean; athlete?: { name: string } }>("/status");
export const disconnectStrava = () => call<{ connected: boolean }>("/disconnect", { method: "POST" });

/**
 * Pulls activities newer than the last sync into the account (monthly documents), at most every 15 minutes
 * unless forced. Returns how many new activities arrived, or null when Strava isn't connected.
 */
/**
 * Once a day, gives the Worker this sign-in so Strava's webhook can save new activities in the account while the app
 * is closed (a password change or signing out invalidates the previous one).
 */
async function linkWebhook() {
  const KEY = "forma.strava.linked";
  const today = new Date().toDateString();
  try {
    if (localStorage.getItem(KEY) === today) return;
    const refreshToken = auth().currentUser?.refreshToken;
    if (!refreshToken) return;
    await call("/strava/link", { method: "POST", body: JSON.stringify({ refreshToken }) });
    localStorage.setItem(KEY, today);
  } catch {
    // The next sync tries again.
  }
}

export async function syncStrava(uid: string, force = false): Promise<number | null> {
  void linkWebhook();
  const sync = await readCloudOnce<{ after: number; at: number } | null>(uid, SYNC_KEY, null);
  if (!force && sync && Date.now() - sync.at < 15 * 60 * 1000) return 0;
  // First sync brings the last 60 days.
  const after = sync?.after ?? Math.floor(Date.now() / 1000) - 60 * 86400;
  const { connected, activities } = await call<{ connected: boolean; activities: StravaActivity[] }>(`/activities?after=${after}`);
  if (!connected) return null;
  const byMonth = new Map<string, StravaActivity[]>();
  for (const a of activities) byMonth.set(stravaKey(a.date), [...(byMonth.get(stravaKey(a.date)) ?? []), a]);
  let added = 0;
  for (const [key, list] of byMonth) {
    const current = await readCloudOnce<StravaActivity[]>(uid, key, []);
    const merged = mergeActivities(current, list);
    added += merged.added;
    if (merged.list.length === current.length && merged.list.every((a, i) => a === current[i])) continue;
    const next = merged.list;
    // A cardio started in the app is waiting for this activity: the two become one record, never two.
    const month = list[0]!.date;
    const joined = joinCardio(await readCloudOnce<CardioRecord[]>(uid, cardioKey(month), []), next);
    if (joined.joined) writeCloudMany(uid, [[key, joined.activities], [cardioKey(month), joined.waiting]]);
    else writeCloud(uid, key, next);
  }
  const newest = activities.reduce((max, a) => Math.max(max, Math.floor(new Date(a.start).getTime() / 1000)), after);
  writeCloud(uid, SYNC_KEY, { after: newest, at: Date.now() });
  return added;
}

export const km = (m: number) => (m / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const duration = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h}h${String(m).padStart(2, "0")}` : `${m} min`;
};
