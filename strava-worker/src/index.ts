// Strava bridge for the forma app (Cloudflare Worker).
// Strava tokens never reach the browser: they live in KV keyed by the Firebase user id, and every request
// must carry that user's Firebase ID token. The Strava client secret is a Worker secret.
import { accountRoute } from "./account";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { listPushKeys, pushRoute, runDaily, type NotifyEnv } from "./notify";
import { healthKeyRoute, ingestHealth } from "./health";
import { backupRoute, runBackups } from "./backup";
import { runSmart } from "./smart";
import { errorsRoute } from "./errors";
import { ensureWebhook, handleEvent, linkAthlete, toAppActivity, unlinkAthlete, webhookChallenge, type StravaApiActivity, type StravaEnv, type StravaEvent } from "./strava-webhook";

export { RestTimer } from "./notify";

export interface Env extends NotifyEnv, StravaEnv {
  TOKENS: KVNamespace;
  STRAVA_CLIENT_ID: string;
  STRAVA_CLIENT_SECRET: string;
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string; // comma-separated
  /** The app's administrator (same as ADMIN_EMAIL in src/lib/firebase.ts and firestore.rules). */
  ADMIN_EMAIL: string;
}

type Stored = { access_token: string; refresh_token: string; expires_at: number; athlete: { id: number; name: string } };

const GOOGLE_KEYS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));

type Caller = { uid: string; email: string; verified: boolean; token: string };

async function firebaseCaller(request: Request, env: Env): Promise<Caller | null> {
  const token = request.headers.get("Authorization")?.replace(/^Bearer /, "");
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, GOOGLE_KEYS, {
      issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
      audience: env.FIREBASE_PROJECT_ID,
    });
    if (typeof payload.sub !== "string") return null;
    return { uid: payload.sub, email: typeof payload["email"] === "string" ? payload["email"].toLowerCase() : "", verified: payload["email_verified"] === true, token };
  } catch {
    return null;
  }
}

const INVITE_CACHE_S = 600;

/**
 * Same access as firestore.rules: a confirmed e-mail that is the administrator's or has an invite. The invite is
 * read with the caller's own token (the rules let a person read their own invite) and remembered for ten minutes,
 * so anyone can create an account in the project's sign-in but only invited people reach Strava, push and Health.
 */
async function invited(env: Env, caller: Caller) {
  if (!caller.email || !caller.verified) return false;
  if (caller.email === env.ADMIN_EMAIL) {
    // Remembered so error notices know whose devices to reach.
    if ((await env.TOKENS.get("admin:uid")) !== caller.uid) await env.TOKENS.put("admin:uid", caller.uid);
    return true;
  }
  if (await env.TOKENS.get(`inv:${caller.uid}`)) return true;
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/invites/${encodeURIComponent(caller.email)}`,
    { headers: { Authorization: `Bearer ${caller.token}` } },
  );
  if (!res.ok) return false;
  await env.TOKENS.put(`inv:${caller.uid}`, "1", { expirationTtl: INVITE_CACHE_S });
  return true;
}

function cors(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((o) => o.trim());
  // Firebase preview channels (apptreino--<channel>.web.app) are used to review changes before publishing.
  return allowed.includes(origin) || /^https:\/\/apptreino--[a-z0-9-]+\.web\.app$/.test(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", Vary: "Origin" }
    : {};
}

const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

async function stravaToken(env: Env, params: Record<string, string>) {
  const res = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, ...params }),
  });
  if (!res.ok) throw new Error(`strava token ${res.status}`);
  return (await res.json()) as { access_token: string; refresh_token: string; expires_at: number; athlete?: { id: number; firstname?: string; lastname?: string } };
}

/** Valid access token for the user, refreshing it (and saving the new pair) when it is about to expire. */
async function accessToken(env: Env, uid: string): Promise<Stored | null> {
  const stored = await env.TOKENS.get<Stored>(uid, "json");
  if (!stored) return null;
  if (stored.expires_at - 300 > Date.now() / 1000) return stored;
  const fresh = await stravaToken(env, { grant_type: "refresh_token", refresh_token: stored.refresh_token });
  const next = { ...stored, access_token: fresh.access_token, refresh_token: fresh.refresh_token, expires_at: fresh.expires_at };
  await env.TOKENS.put(uid, JSON.stringify(next));
  return next;
}

/**
 * Removes the app from the athlete's Strava account (Configurações → Meus aplicativos). The access token lasts 6 hours,
 * so an old one is refreshed first: revoking with an expired token fails, and the athlete would stay connected,
 * still taking one of the app's athlete slots on Strava.
 */
async function revokeStrava(env: Env, uid: string, stored: Stored) {
  const token = await accessToken(env, uid).catch(() => stored);
  const res = await fetch("https://www.strava.com/oauth/deauthorize", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `access_token=${encodeURIComponent((token ?? stored).access_token)}`,
  }).catch(() => null);
  return !!res?.ok;
}

type StravaDetail = StravaApiActivity & {
  elapsed_time?: number; description?: string; average_speed?: number; max_speed?: number;
  average_watts?: number; suffer_score?: number; pr_count?: number; achievement_count?: number; kudos_count?: number;
  device_name?: string; map?: { polyline?: string; summary_polyline?: string };
  splits_metric?: { split: number; distance: number; moving_time: number; average_speed: number; average_heartrate?: number; elevation_difference?: number }[];
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const headers = cors(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const path = new URL(request.url).pathname;

    // The iPhone Shortcut signs with the personal Health key, not with a Firebase sign-in.
    if (path === "/health/ingest") {
      try {
        return await ingestHealth(request, env);
      } catch (error) {
        return new Response(`Erro no forma: ${error instanceof Error ? error.message : "desconhecido"}`, { status: 502 });
      }
    }

    // Strava's webhook: the check when the subscription is created (GET) and each event (POST), answered at once.
    if (path === "/strava/webhook") {
      if (request.method === "GET") return webhookChallenge(new URL(request.url), env);
      if (request.method === "POST") {
        const event = (await request.json().catch(() => null)) as StravaEvent | null;
        if (event && typeof event.owner_id === "number" && typeof event.object_id === "number") {
          ctx.waitUntil(handleEvent(env, event, (uid) => accessToken(env, uid)).then((r) => console.log(`webhook ${event.aspect_type} ${event.object_id}: ${r}`), (e) => console.log(`webhook erro: ${e}`)));
        }
        return new Response("ok");
      }
    }

    const caller = await firebaseCaller(request, env);
    if (!caller) return json({ error: "não autenticado" }, 401, headers);
    if (!(await invited(env, caller))) return json({ error: "acesso não liberado para esta conta" }, 403, headers);
    const uid = caller.uid;

    try {
      const pushed = await pushRoute(path, request, env, uid);
      if (pushed) return json(pushed[0], pushed[1], headers);
      const errors = await errorsRoute(path, request, env, caller, caller.email === env.ADMIN_EMAIL && caller.verified);
      if (errors) return json(errors[0], errors[1], headers);
      const backup = await backupRoute(path, request, env, uid);
      if (typeof backup === "string") return new Response(backup, { headers: { "Content-Type": "application/json", ...headers } });
      if (backup) return json(backup[0], backup[1], headers);
      // Deleting the account revokes Strava too: refresh its token first so the revoke works.
      if (path.startsWith("/account")) await accessToken(env, uid).catch(() => null);
      const account = await accountRoute(path, request, env, uid);
      if (account) return json(account[0], account[1], headers);
      const health = await healthKeyRoute(path, request, env, uid);
      if (health) return json(health[0], health[1], headers);

      if (path === "/connect" && request.method === "POST") {
        const { code, refreshToken } = (await request.json()) as { code?: string; refreshToken?: string };
        if (!code) return json({ error: "código ausente" }, 400, headers);
        const t = await stravaToken(env, { grant_type: "authorization_code", code });
        const athlete = { id: t.athlete?.id ?? 0, name: [t.athlete?.firstname, t.athlete?.lastname].filter(Boolean).join(" ") };
        // Switching to another Strava account: the old one stops sending its activities to this user.
        const previous = await env.TOKENS.get<Stored>(uid, "json");
        if (previous?.athlete.id && previous.athlete.id !== athlete.id) {
          await revokeStrava(env, uid, previous);
          await unlinkAthlete(env, uid, previous.athlete.id);
        }
        await env.TOKENS.put(uid, JSON.stringify({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at, athlete }));
        await linkAthlete(env, uid, athlete.id, typeof refreshToken === "string" ? refreshToken : null);
        return json({ connected: true, athlete }, 200, headers);
      }

      // The app sends its sign-in so the webhook can save new activities in the account while it is closed.
      if (path === "/strava/link" && request.method === "POST") {
        const { refreshToken } = (await request.json().catch(() => ({}))) as { refreshToken?: string };
        const stored = await env.TOKENS.get<Stored>(uid, "json");
        if (!stored) return json({ connected: false }, 200, headers);
        await linkAthlete(env, uid, stored.athlete.id, typeof refreshToken === "string" && refreshToken.length < 4000 ? refreshToken : null);
        return json({ connected: true, linked: true }, 200, headers);
      }

      if (path === "/status") {
        const stored = await env.TOKENS.get<Stored>(uid, "json");
        return json(stored ? { connected: true, athlete: stored.athlete } : { connected: false }, 200, headers);
      }

      if (path === "/activities") {
        const token = await accessToken(env, uid);
        if (!token) return json({ connected: false, activities: [] }, 200, headers);
        const after = new URL(request.url).searchParams.get("after") ?? "0";
        const res = await fetch(`https://www.strava.com/api/v3/athlete/activities?after=${encodeURIComponent(after)}&per_page=100`, {
          headers: { Authorization: `Bearer ${token.access_token}` },
        });
        if (res.status === 401) return json({ connected: false, activities: [] }, 200, headers);
        if (!res.ok) return json({ error: `strava ${res.status}` }, 502, headers);
        const activities = ((await res.json()) as StravaApiActivity[]).map(toAppActivity);
        return json({ connected: true, activities }, 200, headers);
      }

      if (path === "/activity") {
        const id = new URL(request.url).searchParams.get("id") ?? "";
        if (!/^\d+$/.test(id)) return json({ error: "atividade inválida" }, 400, headers);
        const token = await accessToken(env, uid);
        if (!token) return json({ connected: false }, 200, headers);
        const res = await fetch(`https://www.strava.com/api/v3/activities/${id}`, { headers: { Authorization: `Bearer ${token.access_token}` } });
        if (res.status === 401) return json({ connected: false }, 200, headers);
        if (res.status === 404) return json({ error: "atividade não encontrada" }, 404, headers);
        if (!res.ok) return json({ error: `strava ${res.status}` }, 502, headers);
        const a = (await res.json()) as StravaDetail;
        return json(
          {
            connected: true,
            activity: {
              id: a.id,
              name: a.name,
              sport: a.sport_type ?? a.type ?? "Workout",
              start: a.start_date,
              startLocal: a.start_date_local,
              description: a.description ?? null,
              distanceM: Math.round(a.distance ?? 0),
              movingS: a.moving_time ?? 0,
              elapsedS: a.elapsed_time ?? 0,
              elevationM: Math.round(a.total_elevation_gain ?? 0),
              avgSpeed: a.average_speed ?? null,
              maxSpeed: a.max_speed ?? null,
              avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
              maxHr: a.max_heartrate ? Math.round(a.max_heartrate) : null,
              avgCadence: a.average_cadence ? Math.round(a.average_cadence) : null,
              avgWatts: a.average_watts ? Math.round(a.average_watts) : null,
              kcal: a.calories ? Math.round(a.calories) : a.kilojoules ? Math.round(a.kilojoules) : null,
              sufferScore: a.suffer_score ?? null,
              prCount: a.pr_count ?? 0,
              achievements: a.achievement_count ?? 0,
              kudos: a.kudos_count ?? 0,
              device: a.device_name ?? null,
              polyline: a.map?.polyline ?? a.map?.summary_polyline ?? null,
              splits: (a.splits_metric ?? []).map((s) => ({
                km: s.split,
                distanceM: Math.round(s.distance),
                movingS: s.moving_time,
                avgSpeed: s.average_speed,
                avgHr: s.average_heartrate ? Math.round(s.average_heartrate) : null,
                elevationM: Math.round(s.elevation_difference ?? 0),
              })),
            },
          },
          200,
          headers,
        );
      }

      if (path === "/disconnect" && request.method === "POST") {
        const stored = await env.TOKENS.get<Stored>(uid, "json");
        if (stored) {
          await revokeStrava(env, uid, stored);
          await env.TOKENS.delete(uid);
          await unlinkAthlete(env, uid, stored.athlete.id);
        }
        return json({ connected: false }, 200, headers);
      }

      return json({ error: "rota não encontrada" }, 404, headers);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "erro" }, 502, headers);
    }
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    // One KV list of the devices per run, shared: 288 runs a day must stay under the free plan's 1,000 lists.
    const keys = listPushKeys(env);
    ctx.waitUntil(keys.then((k) => runDaily(env, k)).catch((e) => console.log(`daily: ${e}`)));
    ctx.waitUntil(keys.then((k) => runSmart(env, k)).catch((e) => console.log(`smart: ${e}`)));
    ctx.waitUntil(keys.then((k) => runBackups(env, k)).catch((e) => console.log(`backup: ${e}`)));
    ctx.waitUntil(ensureWebhook(env).catch((e) => console.log(`webhook strava: ${e}`)));
  },
};
