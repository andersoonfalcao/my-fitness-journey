// Error reports (strava-worker/src/errors.ts) against an in-memory KV.
import { describe, expect, mock, test } from "bun:test";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
const { errorsRoute } = await import("../strava-worker/src/errors");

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
const req = (body: unknown) => new Request("https://w/errors", { method: "POST", body: JSON.stringify(body) });

describe("erros do app", () => {
  test("o mesmo erro soma, e cada pessoa só vê os seus; o administrador vê todos", async () => {
    const TOKENS = kv();
    const env = { TOKENS } as never;
    const ana = { uid: "a", email: "ana@x" }, bia = { uid: "b", email: "bia@x" };
    await errorsRoute("/errors", req({ kind: "ia", message: "App Check 403" }), env, ana, false);
    await errorsRoute("/errors", req({ kind: "ia", message: "App Check 403" }), env, ana, false);
    await errorsRoute("/errors", req({ kind: "app", message: "TypeError: x" }), env, bia, false);
    const mine = (await errorsRoute("/errors/list", req({}), env, ana, false))![0] as { errors: { count: number; kind: string }[] };
    expect(mine.errors).toHaveLength(1);
    expect(mine.errors[0]!.count).toBe(2);
    const all = (await errorsRoute("/errors/list", req({}), env, ana, true))![0] as { errors: unknown[] };
    expect(all.errors).toHaveLength(2);
  });
  test("mensagem vazia é recusada", async () => {
    const r = await errorsRoute("/errors", req({ message: "" }), { TOKENS: kv() } as never, { uid: "a", email: "a" }, false);
    expect(r![1]).toBe(400);
  });
});
