// Notifications of the forma app: the daily "what's left to fill in" reminder (cron) and the end of a rest
// when the phone screen is off (a Durable Object alarm per user, since a sleeping page can't run timers).
// Subscriptions live in KV as push:{uid}:{id}, with the reminder settings in the key metadata so the cron
// can find who is due from one list call.
import { DurableObject } from "cloudflare:workers";
import { b64url, sendPush, type PushSubscriptionJSON, type Vapid } from "./webpush";

export interface NotifyEnv {
  TOKENS: KVNamespace;
  REST: DurableObjectNamespace<RestTimer>;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_API_KEY: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_JWK: string; // secret
}

/**
 * A reminder the person wrote in the app: title, optional text, HH:MM and weekdays (0 = Sunday). `monthDay` (only the
 * app's own monthly review sets it) sends it on that day of the month instead of by weekday.
 */
type Custom = { id: string; title: string; body: string; time: string; days: number[]; on: boolean; url?: string; monthDay?: number };
/** `custom` and the day each one last went out (`customLast`) live in the value: they don't fit the 1 KB metadata. */
/** Coach notices the device wants (src/lib/push.ts `SmartNotices`). */
export type Smart = { corrida: boolean; proteina: boolean; peso: boolean; sono: boolean };
/** Numbers only the app computes, sent with the subscription: the day's protein target and the goal weight. */
export type SmartContext = { proteinTarget?: number; goalWeight?: number };
export type Stored = { sub: PushSubscriptionJSON; refreshToken: string; custom?: Custom[]; customLast?: Record<string, string>; smart?: Smart; context?: SmartContext };
/** `custom`: the device has reminders switched on, so the cron reads its value. */
export type Meta = { daily: boolean; time: string; tz: string; last: string; custom?: boolean; smart?: boolean };
export type Message = { title: string; body: string; tag: string; url: string };

const vapid = (env: NotifyEnv): Vapid => ({ publicKey: env.VAPID_PUBLIC_KEY, privateJwk: JSON.parse(env.VAPID_PRIVATE_JWK), subject: "https://apptreino.web.app" });
const keyOf = (uid: string, id: string) => `push:${uid}:${id}`;

async function deviceId(endpoint: string) {
  return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint))).slice(0, 16);
}

/** Sends to one stored device; a subscription the push service no longer knows is removed. */
export async function push(env: NotifyEnv, key: string, message: Message, ttl?: number) {
  const stored = await env.TOKENS.get<Stored>(key, "json");
  if (!stored) return 0;
  const status = await sendPush(stored.sub, message, vapid(env), ttl);
  if (status === 404 || status === 410) await env.TOKENS.delete(key);
  return status;
}

export function localNow(tz: string, at = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  return { date, minutes: Number(parts.hour) * 60 + Number(parts.minute), weekday: new Date(`${date}T12:00:00Z`).getUTCDay() };
}

/** Monday of the week of a YYYY-MM-DD date. */
function weekStart(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** A fresh ID token of the user from the sign-in kept on the server (fails when they signed out or changed password). */
export async function userIdToken(env: NotifyEnv, refreshToken: string) {
  const tokenRes = await fetch(`https://securetoken.googleapis.com/v1/token?key=${env.FIREBASE_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: "https://apptreino.web.app/" },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
  });
  if (!tokenRes.ok) throw new Error(`token ${tokenRes.status}`);
  return ((await tokenRes.json()) as { id_token: string }).id_token;
}

/** Reads the user's own documents with their own credentials, so Firestore's rules still apply. */
export async function readUserDocs(env: NotifyEnv, uid: string, refreshToken: string, keys: string[], idToken?: string) {
  const id_token = idToken ?? (await userIdToken(env, refreshToken));
  const base = `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  const res = await fetch(`https://firestore.googleapis.com/v1/${base}:batchGet`, {
    method: "POST",
    headers: { Authorization: `Bearer ${id_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ documents: keys.map((k) => `${base}/users/${uid}/data/${k}`) }),
  });
  if (!res.ok) throw new Error(`firestore ${res.status}`);
  const docs = (await res.json()) as { found?: { name: string; fields?: { json?: { stringValue?: string } } } }[];
  const values: Record<string, unknown> = {};
  for (const d of docs) {
    const json = d.found?.fields?.json?.stringValue;
    if (d.found && json !== undefined) values[d.found.name.split("/").at(-1)!] = JSON.parse(json);
  }
  return values;
}

/** Saves the user's own documents with their own credentials (same `{ json, updatedAt }` shape the app writes). */
export async function writeUserDocs(env: NotifyEnv, uid: string, idToken: string, docs: [string, unknown][]) {
  const base = `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  const now = new Date().toISOString();
  const res = await fetch(`https://firestore.googleapis.com/v1/${base}:commit`, {
    method: "POST",
    headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      writes: docs.map(([key, value]) => ({
        update: { name: `${base}/users/${uid}/data/${key}`, fields: { json: { stringValue: JSON.stringify(value) }, updatedAt: { timestampValue: now } } },
      })),
    }),
  });
  if (!res.ok) throw new Error(`firestore ${res.status}`);
}

/** A sign-in of the user kept on the server: the one sent for Strava, else one of their devices' push subscriptions. */
export async function userRefreshToken(env: NotifyEnv, uid: string) {
  const linked = await env.TOKENS.get(`srt:${uid}`);
  if (linked) return linked;
  const page = await env.TOKENS.list({ prefix: `push:${uid}:` });
  for (const k of page.keys) {
    const stored = await env.TOKENS.get<Stored>(k.name, "json");
    if (stored?.refreshToken) return stored.refreshToken;
  }
  return null;
}

/** Sends a notice to every device of the user that has notifications on; returns how many got it. */
export async function pushUser(env: NotifyEnv, uid: string, message: Message, ttl = 3600) {
  const page = await env.TOKENS.list({ prefix: `push:${uid}:` });
  let sent = 0;
  for (const k of page.keys) {
    const status = await push(env, k.name, message, ttl).catch(() => 0);
    if (status >= 200 && status < 300) sent++;
  }
  return sent;
}

const MEALS: [string, string][] = [["cafe", "café da manhã"], ["almoco", "almoço"], ["lanche", "lanche"], ["jantar", "jantar"]];
const liters = (ml: number) => `${(ml / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L`;

/** What is still missing today, same rules as the app: the four meals, the water target, the week's workouts and closing the day. */
export async function dailySummary(env: NotifyEnv, uid: string, refreshToken: string, date: string): Promise<Message> {
  const month = date.slice(0, 7);
  const docs = await readUserDocs(env, uid, refreshToken, ["forma.profile", `forma.foods.${month}`, `forma.water.${month}`, `forma.days.${month}`, "forma.done", "forma.supplements"]);
  const profile = docs["forma.profile"] as { weight?: number; days?: number } | undefined;
  const foods = ((docs[`forma.foods.${month}`] as { date: string; meal: string; suppId?: string }[] | undefined) ?? []).filter((f) => f.date === date);
  const routine = (docs["forma.supplements"] as { id: string; name: string }[] | undefined) ?? [];
  const waterMl = ((docs[`forma.water.${month}`] as Record<string, number> | undefined) ?? {})[date] ?? 0;
  const closed = ((docs[`forma.days.${month}`] as { date: string }[] | undefined) ?? []).some((d) => d.date === date);
  const done = ((docs["forma.done"] as string[] | undefined) ?? []).map((d) => d.split("|")[0]!);

  const missing: string[] = [];
  const meals = MEALS.filter(([v]) => !foods.some((f) => f.meal === v)).map(([, label]) => label);
  if (meals.length === MEALS.length) missing.push("nenhuma refeição registrada");
  else if (meals.length) missing.push(`refeições: ${meals.join(", ")}`);
  // Same target as targets() in the app: ~35 ml/kg, kept within 1.5–4 L.
  const waterTarget = profile?.weight ? Math.round(Math.min(4000, Math.max(1500, profile.weight * 35)) / 50) * 50 : 0;
  if (waterTarget && waterMl < waterTarget) missing.push(`água: ${liters(waterMl)} de ${liters(waterTarget)}`);
  const from = weekStart(date);
  const weekWorkouts = done.filter((d) => d >= from && d <= date).length;
  if (!done.includes(date) && profile?.days && weekWorkouts < profile.days) missing.push(`treino (${weekWorkouts} de ${profile.days} na semana)`);
  const supplements = routine.filter((sup) => !foods.some((f) => f.suppId === sup.id)).map((sup) => sup.name);
  if (supplements.length) missing.push(`suplementos: ${supplements.join(", ")}`);
  if (!closed) missing.push("fechar o dia");

  return missing.length
    ? { title: "O que falta hoje", body: missing.map((m) => `• ${m[0]!.toUpperCase()}${m.slice(1)}`).join("\n"), tag: "forma-lembrete", url: "/" }
    : { title: "Dia completo ✅", body: "Tudo registrado hoje. Bom descanso!", tag: "forma-lembrete", url: "/" };
}

async function dailyFor(env: NotifyEnv, key: string, uid: string, date: string) {
  const stored = await env.TOKENS.get<Stored>(key, "json");
  if (!stored) return 0;
  let message: Message;
  try {
    message = await dailySummary(env, uid, stored.refreshToken, date);
  } catch {
    // Signed out or password changed: the reminder still goes out, without the details.
    message = { title: "O que falta hoje", body: "Abra o forma para conferir o que falta registrar hoje.", tag: "forma-lembrete", url: "/" };
  }
  return push(env, key, message, 3600);
}

/** Within the hour after HH:MM, local minutes. */
const due = (time: string, minutes: number) => {
  const [h, m] = time.split(":").map(Number);
  const target = h! * 60 + m!;
  return minutes >= target && minutes - target < 60;
};

/** Cron (every 5 min): sends each device's daily reminder and custom reminders once, within an hour after their times. */
export type PushKey = { name: string; metadata?: Meta };

/** Every device's push key with its metadata. Each page is one KV list, and the free plan allows 1,000 a day, so the
 * cron lists once per run and shares the result (runDaily, runSmart, runBackups). */
export async function listPushKeys(env: NotifyEnv): Promise<PushKey[]> {
  const keys: PushKey[] = [];
  let cursor: string | undefined;
  do {
    const page: KVNamespaceListResult<Meta> = await env.TOKENS.list<Meta>({ prefix: "push:", cursor });
    for (const k of page.keys) keys.push({ name: k.name, metadata: k.metadata });
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return keys;
}

export async function runDaily(env: NotifyEnv, keys?: PushKey[]) {
  for (const k of keys ?? (await listPushKeys(env))) {
    const meta = k.metadata;
    if (!meta) continue;
    const now = localNow(meta.tz);
    const daily = meta.daily && meta.last !== now.date && due(meta.time, now.minutes);
    if (!daily && !meta.custom) continue;
    const stored = await env.TOKENS.get<Stored>(k.name, "json");
    if (stored === null) continue;
    const customDue = (stored.custom ?? []).filter((c) => c.on && (c.monthDay ? Number(now.date.slice(8)) === c.monthDay : c.days.includes(now.weekday)) && stored.customLast?.[c.id] !== now.date && due(c.time, now.minutes));
    if (!daily && !customDue.length) continue;
    // Marked as sent first, so a slow push never goes out twice from overlapping runs.
    const customLast = { ...stored.customLast, ...Object.fromEntries(customDue.map((c) => [c.id, now.date])) };
    await env.TOKENS.put(k.name, JSON.stringify({ ...stored, customLast } satisfies Stored), { metadata: { ...meta, ...(daily ? { last: now.date } : {}) } });
    if (daily) await dailyFor(env, k.name, k.name.split(":")[1]!, now.date).catch(() => undefined);
    for (const c of customDue) await push(env, k.name, { title: c.title, body: c.body, tag: `forma-lembrete-${c.id}`, url: c.url ?? "/" }, 3600).catch(() => undefined);
  }
}

function cleanSmart(value: unknown): Smart | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  return { corrida: v.corrida === true, proteina: v.proteina === true, peso: v.peso === true, sono: v.sono === true };
}

/** Reminders from the app, checked and trimmed (10 of the person's plus the app's own, like the weekly summary). */
function cleanCustom(value: unknown): Custom[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap((c): Custom[] => {
    if (!c || typeof c !== "object") return [];
    const r = c as Record<string, unknown>;
    const title = typeof r.title === "string" ? r.title.trim().slice(0, 60) : "";
    const time = typeof r.time === "string" && TIME.test(r.time) ? r.time : null;
    const days = Array.isArray(r.days) ? [...new Set(r.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
    if (!title || !time || !days.length || typeof r.id !== "string" || !/^[\w-]{1,32}$/.test(r.id)) return [];
    // Only a path inside the app (e.g. "/semana") may be opened by a tap.
    const url = typeof r.url === "string" && /^\/[a-z0-9/?=&-]{0,60}$/.test(r.url) ? r.url : undefined;
    const monthDay = Number.isInteger(r.monthDay) && (r.monthDay as number) >= 1 && (r.monthDay as number) <= 28 ? (r.monthDay as number) : undefined;
    return [{ id: r.id, title, body: typeof r.body === "string" ? r.body.trim().slice(0, 140) : "", time, days, on: r.on !== false, ...(url ? { url } : {}), ...(monthDay ? { monthDay } : {}) }];
  });
}

/** `message`: a notice other than the end of a rest (the closed-app test), sent at `endsAt` the same way. */
type Rest = { key: string; endsAt: number; next: string; message?: Message };
/** A guided run: one notice at the end of each step, sent in order while the phone is locked. */
type RunStep = { at: number; message: Message };
type Run = { key: string; steps: RunStep[] };

/** One per user: holds the running rest and wakes up when it ends. */
export class RestTimer extends DurableObject<NotifyEnv> {
  async start(rest: Rest) {
    await this.ctx.storage.put("rest", rest);
    await this.ctx.storage.setAlarm(rest.endsAt);
  }

  async cancel() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.delete("rest");
    await this.ctx.storage.delete("run");
  }

  /** Replaces the run's queue (the app sends it again on every pause, skip or change of pace). */
  async startRun(run: Run) {
    if (!run.steps.length) return this.cancel();
    await this.ctx.storage.put("run", run);
    await this.ctx.storage.setAlarm(run.steps[0]!.at);
  }

  async alarm() {
    const run = await this.ctx.storage.get<Run>("run");
    if (run) {
      const now = Date.now();
      const due = run.steps.filter((s) => s.at <= now + 1000);
      const rest = run.steps.filter((s) => s.at > now + 1000);
      // Only the latest due step is worth a buzz; older ones were overtaken (device offline, alarm late).
      const last = due.at(-1);
      if (last && now - last.at <= 120_000) await push(this.env, run.key, last.message, 180);
      if (rest.length) {
        await this.ctx.storage.put("run", { ...run, steps: rest });
        await this.ctx.storage.setAlarm(rest[0]!.at);
      } else await this.ctx.storage.delete("run");
      return;
    }
    const rest = await this.ctx.storage.get<Rest>("rest");
    if (!rest) return;
    await this.ctx.storage.delete("rest");
    // A rest that ended long ago (device offline) is no longer worth a buzz.
    if (Date.now() - rest.endsAt > 120_000) return;
    // Three minutes to deliver: a locked phone in low power may take a while to wake for it.
    await push(this.env, rest.key, rest.message ?? { title: "Descanso acabou!", body: `Próxima: ${rest.next}`, tag: "forma-descanso", url: "/treinos" }, 180);
  }
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Routes under /push/ for a signed-in user; returns null for any other path. */
export async function pushRoute(path: string, request: Request, env: NotifyEnv, uid: string): Promise<[unknown, number] | null> {
  if (!path.startsWith("/push/") || request.method !== "POST") return null;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const timer = () => env.REST.get(env.REST.idFromName(uid));
  // A fast runs for hours alongside rests, so it has its own alarm.
  const fastTimer = () => env.REST.get(env.REST.idFromName(`${uid}:jejum`));
  const runTimer = () => env.REST.get(env.REST.idFromName(`${uid}:corrida`));

  if (path === "/push/subscribe") {
    const sub = body.subscription as PushSubscriptionJSON | undefined;
    const refreshToken = body.refreshToken;
    if (!sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth || typeof refreshToken !== "string") return [{ error: "inscrição inválida" }, 400];
    const time = typeof body.time === "string" && TIME.test(body.time) ? body.time : "21:00";
    const tz = typeof body.tz === "string" && body.tz ? body.tz : "America/Fortaleza";
    try {
      localNow(tz);
    } catch {
      return [{ error: "fuso inválido" }, 400];
    }
    const id = await deviceId(sub.endpoint);
    const key = keyOf(uid, id);
    const previous = await env.TOKENS.getWithMetadata<Meta>(key);
    const previousValue = previous.value ? (JSON.parse(previous.value) as Stored) : null;
    const custom = cleanCustom(body.custom);
    const smart = cleanSmart(body.smart);
    const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && v >= lo && v <= hi ? Math.round(v * 10) / 10 : undefined);
    const context: SmartContext = { proteinTarget: num(body.proteinTarget, 20, 500), goalWeight: num(body.goalWeight, 30, 300) };
    // Keep "sent today" (daily and each custom one) so changing a time after it went out doesn't send it twice.
    const meta: Meta = { daily: body.daily === true, time, tz, last: previous.metadata?.last ?? "", custom: custom.some((c) => c.on), smart: !!smart && Object.values(smart).some(Boolean) };
    const stored: Stored = { sub, refreshToken, custom, customLast: previousValue?.customLast ?? {}, ...(smart ? { smart } : {}), context };
    await env.TOKENS.put(key, JSON.stringify(stored), { metadata: meta });
    return [{ id }, 200];
  }

  const id = typeof body.id === "string" && /^[\w-]{16}$/.test(body.id) ? body.id : null;
  if (!id) return [{ error: "aparelho inválido" }, 400];
  const key = keyOf(uid, id);

  if (path === "/push/unsubscribe") {
    await env.TOKENS.delete(key);
    await timer().cancel();
    await fastTimer().cancel();
    await runTimer().cancel();
    return [{ ok: true }, 200];
  }
  if (path === "/push/test") {
    // Closed-app test: goes out a few seconds later, through the same alarm as the end of a rest.
    const delay = Number(body.delay);
    if (Number.isFinite(delay) && delay > 0) {
      if (!(await env.TOKENS.get(key))) return [{ error: "Este aparelho não está inscrito. Desative e ative as notificações." }, 404];
      const message: Message = { title: "Teste do forma", body: "Chegou com o app fechado: as notificações estão funcionando.", tag: "forma-teste", url: "/configuracoes" };
      await timer().start({ key, endsAt: Date.now() + Math.min(delay, 60) * 1000, next: "", message });
      return [{ ok: true }, 200];
    }
    const now = localNow(typeof body.tz === "string" ? body.tz : "America/Fortaleza");
    const status = await dailyFor(env, key, uid, now.date);
    return status >= 200 && status < 300 ? [{ ok: true }, 200] : [{ error: `push ${status}` }, 502];
  }
  if (path === "/push/rest") {
    const endsAt = Number(body.endsAt);
    const next = typeof body.next === "string" ? body.next.slice(0, 200) : "";
    if (!Number.isFinite(endsAt) || endsAt < Date.now() - 5000 || endsAt > Date.now() + 3_600_000) return [{ error: "descanso inválido" }, 400];
    await timer().start({ key, endsAt, next });
    return [{ ok: true }, 200];
  }
  if (path === "/push/rest/cancel") {
    await timer().cancel();
    return [{ ok: true }, 200];
  }
  if (path === "/push/fast") {
    const endsAt = Number(body.endsAt);
    const goalH = Number(body.goalH);
    if (!Number.isFinite(endsAt) || endsAt < Date.now() - 5000 || endsAt > Date.now() + 48 * 3_600_000 || !Number.isInteger(goalH) || goalH < 1 || goalH > 48) return [{ error: "jejum inválido" }, 400];
    const message: Message = { title: "Jejum completo ✅", body: `Você chegou às ${goalH} horas de jejum.`, tag: "forma-jejum", url: "/alimentacao" };
    await fastTimer().start({ key, endsAt, next: "", message });
    return [{ ok: true }, 200];
  }
  if (path === "/push/run") {
    // Steps of a guided run: [{ at, title, body }], in order, within the next 4 hours.
    const raw = Array.isArray(body.steps) ? (body.steps as Record<string, unknown>[]).slice(0, 120) : [];
    const now = Date.now();
    const steps: RunStep[] = [];
    for (const r of raw) {
      const at = Number(r.at);
      if (!Number.isFinite(at) || at < now - 5000 || at > now + 4 * 3_600_000 || (steps.length && at < steps.at(-1)!.at)) return [{ error: "etapas inválidas" }, 400];
      const title = typeof r.title === "string" ? r.title.slice(0, 80) : "";
      if (!title) return [{ error: "etapas inválidas" }, 400];
      steps.push({ at, message: { title, body: typeof r.body === "string" ? r.body.slice(0, 160) : "", tag: "forma-corrida", url: "/treinos?aba=corrida" } });
    }
    await runTimer().startRun({ key, steps });
    return [{ ok: true }, 200];
  }
  if (path === "/push/run/cancel") {
    await runTimer().cancel();
    return [{ ok: true }, 200];
  }
  if (path === "/push/fast/cancel") {
    await fastTimer().cancel();
    return [{ ok: true }, 200];
  }
  return [{ error: "rota não encontrada" }, 404];
}
