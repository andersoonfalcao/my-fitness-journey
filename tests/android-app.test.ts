// The Android app's link to the account: the key it makes, the site's check and the Worker's registration.
import { describe, expect, mock, test } from "bun:test";
import { keyFromHash } from "../src/lib/android-app";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
const { healthKeyRoute } = await import("../strava-worker/src/health");

const KEY = "abcdefghijklmnopqrstuvwxyz_-0123";
const store = () => {
  const m = new Map<string, string>();
  return { m, get: async (k: string, type?: string) => { const v = m.get(k); return v === undefined ? null : type === "json" ? JSON.parse(v) : v; }, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
};
const post = (TOKENS: ReturnType<typeof store>, body: unknown) =>
  healthKeyRoute("/health/key", new Request("https://w/health/key", { method: "POST", body: JSON.stringify(body) }), { TOKENS } as never, "u1");

describe("ligar o app Android", () => {
  test("a chave só é aceita no formato exato", () => {
    expect(keyFromHash(`#ligar=${KEY}`)).toBe(KEY);
    expect(keyFromHash(`#ligar=${KEY}x`)).toBeNull();
    expect(keyFromHash("#ligar=<script>")).toBeNull();
    expect(keyFromHash("#conexoes")).toBeNull();
  });
  test("o servidor registra a chave do app e desliga a anterior", async () => {
    const t = store();
    await post(t, { refreshToken: "r" });
    const before = t.m.get("hkeyof:u1");
    expect(await post(t, { refreshToken: "r", key: KEY })).toEqual([{ key: KEY }, 200]);
    expect(t.m.has(`hkey:${before}`)).toBe(false);
    expect([...t.m.keys()].filter((k) => k.startsWith("hkey:"))).toHaveLength(1);
  });
  test("uma chave inválida não derruba a que já valia", async () => {
    const t = store();
    await post(t, { refreshToken: "r" });
    const before = [...t.m];
    expect((await post(t, { refreshToken: "r", key: "curta" }))?.[1]).toBe(400);
    expect([...t.m]).toEqual(before);
  });
});
