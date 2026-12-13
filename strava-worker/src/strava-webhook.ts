// Strava webhook: Strava calls the Worker as soon as an activity is saved, so it reaches the app without anyone
// opening it. The new activity is added to the user's month document (`forma.strava.YYYY-MM`, the same one the app's
// sync fills), joined with a cardio started in the app, and a notice tells which run of the plan it completed.
// The subscription is created by the cron, once, with the app's Strava client (one subscription per app).
import { buildPlan, formatPace, matchWeek, pacesFor, runPerformance, weekOf, type RunPlanConfig } from "../../src/lib/running";
import { cardioKey, joinCardio, type CardioRecord } from "../../src/lib/cardio-core";
import { sportLabel, type StravaActivity } from "../../src/lib/strava-types";
import { pushUser, readUserDocs, userIdToken, userRefreshToken, writeUserDocs, type Message, type NotifyEnv } from "./notify";

export interface StravaEnv extends NotifyEnv {
  STRAVA_CLIENT_ID: string;
  STRAVA_CLIENT_SECRET: string;
  /** Public address of this Worker, where Strava sends the events. */
  WORKER_URL: string;
}

/** An activity as Strava's API sends it (summary or detail). */
export type StravaApiActivity = {
  id: number; name: string; sport_type?: string; type?: string; start_date: string; start_date_local: string;
  distance?: number; moving_time?: number; total_elevation_gain?: number;
  average_heartrate?: number; max_heartrate?: number; kilojoules?: number; calories?: number; average_cadence?: number;
};

/** The app's shape of an activity (src/lib/strava-types.ts). */
export function toAppActivity(a: StravaApiActivity): StravaActivity {
  return {
    id: a.id,
    name: a.name,
    sport: a.sport_type ?? a.type ?? "Workout",
    date: a.start_date_local.slice(0, 10),
    start: a.start_date,
    distanceM: Math.round(a.distance ?? 0),
    movingS: a.moving_time ?? 0,
    cadence: a.average_cadence ?? null,
    elevationM: Math.round(a.total_elevation_gain ?? 0),
    avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
    maxHr: a.max_heartrate ? Math.round(a.max_heartrate) : null,
    // Summaries often lack calories; for power-based activities kJ ≈ kcal burned.
    kcal: a.calories ? Math.round(a.calories) : a.kilojoules ? Math.round(a.kilojoules) : null,
  };
}

/** Event Strava posts: https://developers.strava.com/docs/webhooks/ */
export type StravaEvent = {
  object_type: "activity" | "athlete";
  object_id: number;
  aspect_type: "create" | "update" | "delete";
  owner_id: number;
  updates?: Record<string, string>;
};

const stravaKey = (date: string) => `forma.strava.${date.slice(0, 7)}`;
const athleteKey = (athleteId: number) => `ath:${athleteId}`;

/** Token Strava echoes when the subscription is checked: derived from the client secret, so it is never written down. */
async function verifyToken(env: StravaEnv) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`forma-webhook:${env.STRAVA_CLIENT_SECRET}`));
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** GET /strava/webhook: Strava checks the callback when the subscription is created. */
export async function webhookChallenge(url: URL, env: StravaEnv) {
  const challenge = url.searchParams.get("hub.challenge");
  if (url.searchParams.get("hub.mode") !== "subscribe" || !challenge || url.searchParams.get("hub.verify_token") !== (await verifyToken(env))) {
    return new Response("forbidden", { status: 403 });
  }
  return Response.json({ "hub.challenge": challenge });
}

/** Remembers which app account a Strava athlete is, and a sign-in to write their documents with. */
export async function linkAthlete(env: StravaEnv, uid: string, athleteId: number, refreshToken: string | null) {
  if (athleteId) await env.TOKENS.put(athleteKey(athleteId), uid);
  if (refreshToken) await env.TOKENS.put(`srt:${uid}`, refreshToken);
}

export async function unlinkAthlete(env: StravaEnv, uid: string, athleteId: number) {
  if (athleteId) await env.TOKENS.delete(athleteKey(athleteId));
  await env.TOKENS.delete(`srt:${uid}`);
}

const km = (m: number) => (m / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clock = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}h${String(m).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};
const isRun = (a: StravaActivity) => /^(Run|TrailRun|VirtualRun)$/.test(a.sport);
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => isoDate(new Date(new Date(`${date}T12:00:00Z`).getTime() + n * 86400000));

/**
 * The notice for a new activity: a run says which workout of the plan it completed (or how far it went), anything else
 * says what arrived. Weight training is the band's copy of a gym workout logged in the app, so it gets none.
 */
export function noticeFor(a: StravaActivity, plan: RunPlanConfig | null, monthActivities: StravaActivity[], today: string): Message | null {
  if (a.sport === "WeightTraining") return null;
  const base = a.distanceM ? `${km(a.distanceM)} km em ${clock(a.movingS)}` : clock(a.movingS);
  if (!isRun(a)) return { title: `${sportLabel(a.sport)} registrado pelo Strava`, body: `${base}. Já está no forma.`, tag: `forma-strava-${a.id}`, url: "/evolucao" };
  const pace = a.distanceM ? ` a ${formatPace(a.movingS / (a.distanceM / 1000))}/km` : "";
  const url = "/treinos?aba=corrida";
  if (plan) {
    const week = weekOf(buildPlan(plan), a.date);
    const match = week ? matchWeek(week, monthActivities, today, pacesFor(plan.vdot)).find((m) => m.activity?.id === a.id) : undefined;
    if (match?.status === "done") {
      // A 5 km test on a run day closes the workout too; the push says the 5 km time (records are judged in the app,
      // which reads three months of runs; the Worker only has two).
      const perf = runPerformance(a, match.workout, []);
      const five = perf.fiveK === null ? "" : ` 5 km em ${clock(Math.round(perf.fiveK))}.`;
      return { title: "Corrida registrada pelo Strava", body: `${base}${pace}. ${match.workout.title}: feito ✅${five}`, tag: `forma-strava-${a.id}`, url };
    }
    if (match?.status === "partial") {
      const goal = match.workout.km ? ` (${km(a.distanceM)} de ${match.workout.km.toLocaleString("pt-BR")} km)` : "";
      return { title: "Corrida registrada pelo Strava", body: `${base}${pace}. ${match.workout.title}: parcial${goal}.`, tag: `forma-strava-${a.id}`, url };
    }
  }
  return { title: "Corrida registrada pelo Strava", body: `${base}${pace}. Já está no forma.`, tag: `forma-strava-${a.id}`, url };
}

type Tokens = { access_token: string; refresh_token: string; expires_at: number; athlete: { id: number; name: string } };

/** Handles one event (run with waitUntil: Strava wants the answer within 2 seconds). */
export async function handleEvent(env: StravaEnv, event: StravaEvent, accessToken: (uid: string) => Promise<Tokens | null>) {
  const uid = await env.TOKENS.get(athleteKey(event.owner_id));
  if (!uid) return "atleta desconhecido";
  if (event.object_type === "athlete") {
    // The person removed the app in Strava's settings: forget the tokens, as /disconnect does.
    if (event.updates?.authorized === "false") {
      await env.TOKENS.delete(uid);
      await unlinkAthlete(env, uid, event.owner_id);
    }
    return "atleta";
  }
  if (event.aspect_type === "update") return "ignorado";
  const refreshToken = await userRefreshToken(env, uid);
  if (!refreshToken) return "sem sessão";
  const idToken = await userIdToken(env, refreshToken);

  if (event.aspect_type === "delete") {
    // The month isn't known for a deleted activity: look in this month and the last.
    const now = new Date();
    const months = [isoDate(now), addDays(isoDate(now), -31)].map(stravaKey);
    const docs = await readUserDocs(env, uid, refreshToken, months, idToken);
    const changed = months.flatMap((key): [string, unknown][] => {
      const list = (docs[key] as StravaActivity[] | undefined) ?? [];
      const next = list.filter((x) => x.id !== event.object_id);
      return next.length === list.length ? [] : [[key, next]];
    });
    if (changed.length) await writeUserDocs(env, uid, idToken, changed);
    return "removida";
  }

  const tokens = await accessToken(uid);
  if (!tokens) return "sem strava";
  const res = await fetch(`https://www.strava.com/api/v3/activities/${event.object_id}`, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  if (!res.ok) return `strava ${res.status}`;
  const activity = toAppActivity((await res.json()) as StravaApiActivity);
  const key = stravaKey(activity.date);
  // The week of a run can start in the previous month: its activities are needed to match the plan.
  const prevKey = stravaKey(addDays(`${activity.date.slice(0, 7)}-01`, -1));
  const docs = await readUserDocs(env, uid, refreshToken, [key, prevKey, cardioKey(activity.date), "forma.run.plan"], idToken);
  const current = (docs[key] as StravaActivity[] | undefined) ?? [];
  if (current.some((x) => x.id === activity.id)) return "já estava";
  const next = [...current, activity].sort((x, y) => x.start.localeCompare(y.start));
  // A cardio started in the app is waiting for this activity: the two become one record, as in the app's sync.
  const joined = joinCardio((docs[cardioKey(activity.date)] as CardioRecord[] | undefined) ?? [], next);
  await writeUserDocs(env, uid, idToken, joined.joined ? [[key, joined.activities], [cardioKey(activity.date), joined.waiting]] : [[key, next]]);

  const plan = (docs["forma.run.plan"] as RunPlanConfig | null | undefined) ?? null;
  const all = [...((docs[prevKey] as StravaActivity[] | undefined) ?? []), ...joined.activities];
  const message = noticeFor(activity, plan, all, activity.date);
  if (message) await pushUser(env, uid, message);
  return "adicionada";
}

/**
 * Cron: makes sure Strava has this Worker's webhook (one per app). Checked at most every 6 hours; a subscription
 * pointing elsewhere is left alone.
 */
export async function ensureWebhook(env: StravaEnv) {
  if (!env.STRAVA_CLIENT_SECRET || !env.WORKER_URL) return;
  if (await env.TOKENS.get("strava:hook:checked")) return;
  await env.TOKENS.put("strava:hook:checked", "1", { expirationTtl: 6 * 3600 });
  const auth = `client_id=${encodeURIComponent(env.STRAVA_CLIENT_ID)}&client_secret=${encodeURIComponent(env.STRAVA_CLIENT_SECRET)}`;
  const callback = `${env.WORKER_URL}/strava/webhook`;
  const list = await fetch(`https://www.strava.com/api/v3/push_subscriptions?${auth}`);
  if (list.ok) {
    const subs = (await list.json()) as { id: number; callback_url: string }[];
    const ours = subs.find((s) => s.callback_url === callback);
    if (ours || subs.length) {
      await env.TOKENS.put("strava:hook", JSON.stringify(ours ?? { other: subs[0]!.callback_url }));
      return;
    }
  }
  const res = await fetch("https://www.strava.com/api/v3/push_subscriptions", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `${auth}&callback_url=${encodeURIComponent(callback)}&verify_token=${await verifyToken(env)}`,
  });
  await env.TOKENS.put("strava:hook", JSON.stringify(res.ok ? await res.json() : { error: res.status, body: (await res.text()).slice(0, 300) }));
}
