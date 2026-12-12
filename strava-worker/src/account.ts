import type { NotifyEnv } from "./notify";

/**
 * "Excluir minha conta": everything the Worker keeps for a person goes. Strava is revoked first (with the stored
 * token), then every KV key of theirs: Strava tokens and athlete link, Firebase refresh token, backups, errors,
 * push subscriptions, coach-notice state, Health key and its last reading, invite cache. The app deletes the
 * Firestore documents and the sign-in itself.
 */
type Env = NotifyEnv;
type StravaStored = { access_token: string; athlete?: { id?: number } };

const PREFIXES = (uid: string) => [`bkp:${uid}:`, `err:${uid}:`, `push:${uid}:`];
const SINGLE = (uid: string) => [uid, `srt:${uid}`, `bkp:last:${uid}`, `smart:${uid}`, `inv:${uid}`, `hlast:${uid}`, `hkeyof:${uid}`];

async function deletePrefix(env: Env, prefix: string) {
  let cursor: string | undefined;
  let n = 0;
  do {
    const page = await env.TOKENS.list({ prefix, ...(cursor ? { cursor } : {}) });
    await Promise.all(page.keys.map((k) => env.TOKENS.delete(k.name)));
    n += page.keys.length;
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return n;
}

export async function deleteAccount(env: Env, uid: string, revoke: (accessToken: string) => Promise<unknown> = (t) =>
  fetch("https://www.strava.com/oauth/deauthorize", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `access_token=${encodeURIComponent(t)}` })) {
  const strava = await env.TOKENS.get<StravaStored>(uid, "json");
  if (strava?.access_token) await revoke(strava.access_token).catch(() => undefined);
  if (strava?.athlete?.id && (await env.TOKENS.get(`ath:${strava.athlete.id}`)) === uid) await env.TOKENS.delete(`ath:${strava.athlete.id}`);
  const healthHash = await env.TOKENS.get(`hkeyof:${uid}`);
  if (healthHash) await env.TOKENS.delete(`hkey:${healthHash}`);
  let removed = 0;
  for (const p of PREFIXES(uid)) removed += await deletePrefix(env, p);
  await Promise.all(SINGLE(uid).map((k) => env.TOKENS.delete(k)));
  return { deleted: true, removed };
}

export async function accountRoute(path: string, request: Request, env: Env, uid: string): Promise<[unknown, number] | null> {
  if (path !== "/account/delete" || request.method !== "POST") return null;
  return [await deleteAccount(env, uid), 200];
}
