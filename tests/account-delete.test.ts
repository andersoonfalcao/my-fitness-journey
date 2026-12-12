import { expect, mock, test } from "bun:test";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
const { deleteAccount } = await import("../strava-worker/src/account");

function kv() {
  const m = new Map<string, string>();
  return {
    m,
    get: async (k: string, type?: string) => { const v = m.get(k); return v === undefined ? null : type === "json" ? JSON.parse(v) : v; },
    put: async (k: string, v: string) => { m.set(k, v); },
    delete: async (k: string) => { m.delete(k); },
    list: async ({ prefix }: { prefix: string }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
  };
}

test("excluir a conta apaga tudo o que o servidor guarda da pessoa, e só dela", async () => {
  const TOKENS = kv();
  const seed: Record<string, string> = {
    u1: JSON.stringify({ access_token: "tok", athlete: { id: 42 } }), "ath:42": "u1", "srt:u1": "r",
    "bkp:u1:2026-12-06": "{}", "bkp:u1:2026-11-29": "{}", "bkp:last:u1": "2026-12-06", "err:u1:abc": "{}", "push:u1:1": "{}",
    "smart:u1": "{}", "inv:u1": "1", "hkeyof:u1": "h1", "hkey:h1": "{}", "hlast:u1": "{}",
    u2: "{}", "bkp:u2:2026-12-06": "{}", "ath:7": "u2", "push:u2:1": "{}", "admin:uid": "u2", "strava:hook": "{}",
  };
  for (const [k, v] of Object.entries(seed)) await TOKENS.put(k, v);
  const revoked: string[] = [];
  const r = await deleteAccount({ TOKENS } as never, "u1", async (t) => revoked.push(t));
  expect(revoked).toEqual(["tok"]);
  expect([...TOKENS.m.keys()].sort()).toEqual(["admin:uid", "ath:7", "bkp:u2:2026-12-06", "push:u2:1", "strava:hook", "u2"]);
  expect(r.deleted).toBe(true);
});
