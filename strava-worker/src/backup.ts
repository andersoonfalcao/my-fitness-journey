// Weekly backup of every account (the free Firebase plan has none). On Sunday from 03:00 (Fortaleza time) the cron
// copies all of the person's documents, read with their own sign-in, into KV as one gzipped JSON in the same shape as
// "Baixar meus dados" ({ app, exportedAt, data }). Copies are kept 13 weeks (KV expires them by itself).
// The documents' JSON is copied as text, never parsed here: the free Workers plan allows little CPU per run.
import { listPushKeys, userIdToken, userRefreshToken, type NotifyEnv, type PushKey } from "./notify";

const KEEP_S = 13 * 7 * 86400;
const TZ = "America/Fortaleza";

export type BackupMeta = { at: string; docs: number; bytes: number };
export type BackupFile = { app: "forma"; exportedAt: string; data: Record<string, unknown> };

const keyOf = (uid: string, date: string) => `bkp:${uid}:${date}`;

function local(tz: string, at = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), sunday: p.weekday === "Sun" };
}

/** Every document under users/{uid}/data as its stored JSON text, read page by page with the person's token. */
export async function readAllDocs(env: NotifyEnv, uid: string, idToken: string) {
  const base = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${uid}/data`;
  const data: Record<string, string> = {};
  let pageToken = "";
  do {
    const res = await fetch(`${base}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`, { headers: { Authorization: `Bearer ${idToken}` } });
    if (!res.ok) throw new Error(`firestore ${res.status}`);
    const page = (await res.json()) as { documents?: { name: string; fields?: { json?: { stringValue?: string } } }[]; nextPageToken?: string };
    for (const d of page.documents ?? []) {
      const json = d.fields?.json?.stringValue;
      data[d.name.split("/").at(-1)!] = json ?? "null";
    }
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return data;
}

/** Copies one account now; returns what was saved. */
export async function backupUser(env: NotifyEnv, uid: string, date = local(TZ).date): Promise<BackupMeta> {
  const refreshToken = await userRefreshToken(env, uid);
  if (!refreshToken) throw new Error("sem sessão guardada");
  const data = await readAllDocs(env, uid, await userIdToken(env, refreshToken));
  const at = new Date().toISOString();
  const text = `{"app":"forma","exportedAt":"${at}","data":{${Object.entries(data).map(([k, json]) => `${JSON.stringify(k)}:${json}`).join(",")}}}`;
  const meta: BackupMeta = { at, docs: Object.keys(data).length, bytes: text.length };
  await env.TOKENS.put(keyOf(uid, date), text, { expirationTtl: KEEP_S, metadata: meta });
  await env.TOKENS.put(`bkp:last:${uid}`, date);
  return meta;
}

/** People with a sign-in kept on the server (Strava link or notifications). `pushKeys`: the cron's own list of "push:". */
async function accounts(env: NotifyEnv, pushKeys?: PushKey[]) {
  const uids = new Set<string>();
  for (const k of pushKeys ?? (await listPushKeys(env))) uids.add(k.name.split(":")[1]!);
  let cursor: string | undefined;
  do {
    const page: KVNamespaceListResult<unknown> = await env.TOKENS.list({ prefix: "srt:", cursor });
    for (const k of page.keys) uids.add(k.name.split(":")[1]!);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return [...uids];
}

/** Cron: on Sunday from 03:00, each account not yet copied today gets its weekly copy. A day marker makes every later
 * run that Sunday a single KV read instead of a list (lists are capped at 1,000 a day on the free plan). */
export async function runBackups(env: NotifyEnv, pushKeys?: PushKey[]) {
  const now = local(TZ);
  if (!now.sunday || now.hour < 3) return;
  const doneKey = `bkp:run:${now.date}`;
  if (await env.TOKENS.get(doneKey)) return;
  await env.TOKENS.put(doneKey, "1", { expirationTtl: 3 * 86400 });
  for (const uid of await accounts(env, pushKeys)) {
    if ((await env.TOKENS.get(`bkp:last:${uid}`)) === now.date) continue;
    // Marked first, so overlapping cron runs don't copy twice; a failure is retried next Sunday.
    await env.TOKENS.put(`bkp:last:${uid}`, now.date);
    await backupUser(env, uid, now.date).catch((e) => console.log(`backup ${uid}: ${e}`));
  }
}

/** Routes under /backup/ for a signed-in user. */
export async function backupRoute(path: string, request: Request, env: NotifyEnv, uid: string): Promise<[unknown, number] | string | null> {
  if (!path.startsWith("/backup/") || request.method !== "POST") return null;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (path === "/backup/list") {
    const page = await env.TOKENS.list<BackupMeta>({ prefix: `bkp:${uid}:` });
    const copies = page.keys
      .filter((k) => k.metadata)
      .map((k) => ({ date: k.name.split(":")[2]!, ...k.metadata! }))
      .sort((a, b) => b.date.localeCompare(a.date));
    return [{ copies }, 200];
  }
  if (path === "/backup/now") {
    return [{ copy: { date: local(TZ).date, ...(await backupUser(env, uid)) } }, 200];
  }
  if (path === "/backup/get") {
    const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
    if (!date) return [{ error: "data inválida" }, 400];
    const text = await env.TOKENS.get(keyOf(uid, date));
    if (!text) return [{ error: "cópia não encontrada" }, 404];
    // Sent as stored (a BackupFile in JSON), without parsing it here.
    return text;
  }
  return [{ error: "rota não encontrada" }, 404];
}
