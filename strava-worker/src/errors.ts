// Errors reported by the app (src/lib/error-report.ts): one KV entry per distinct error and account
// (`err:{uid}:{hash}`, 30 days), counted on each report. The first report of an error (or the first in a day) sends
// the administrator a notice. The administrator lists them all; anyone else only their own.
import { pushUser, type NotifyEnv } from "./notify";

export type ReportedError = { kind: string; message: string; stack: string; route: string; ua: string; count: number; first: number; last: number; email: string };
const KEEP_S = 30 * 86400;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

async function hash(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function errorsRoute(path: string, request: Request, env: NotifyEnv, caller: { uid: string; email: string }, isAdmin: boolean): Promise<[unknown, number] | null> {
  if (!path.startsWith("/errors") || request.method !== "POST") return null;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (path === "/errors") {
    const kind = ["app", "salvar", "ia", "tela"].includes(body.kind as string) ? (body.kind as string) : "app";
    const message = str(body.message, 300);
    if (!message) return [{ error: "vazio" }, 400];
    // Rough guard against a loop flooding the store: at most 30 reports a minute per account.
    const rate = `errrate:${caller.uid}:${Math.floor(Date.now() / 60000)}`;
    const n = Number((await env.TOKENS.get(rate)) ?? 0);
    if (n >= 30) return [{ ok: false }, 429];
    await env.TOKENS.put(rate, String(n + 1), { expirationTtl: 120 });
    const key = `err:${caller.uid}:${await hash(`${kind}|${message}`)}`;
    const now = Date.now();
    const old = await env.TOKENS.get<ReportedError>(key, "json");
    const entry: ReportedError = {
      kind, message, stack: str(body.stack, 2000) || old?.stack || "", route: str(body.route, 120), ua: str(body.ua, 160),
      count: (old?.count ?? 0) + 1, first: old?.first ?? now, last: now, email: caller.email,
    };
    await env.TOKENS.put(key, JSON.stringify(entry), { expirationTtl: KEEP_S, metadata: { last: now } });
    const admin = await env.TOKENS.get("admin:uid");
    if (admin && (!old || now - old.last > 86400_000)) {
      await pushUser(env, admin, { title: `Erro no forma${kind === "ia" ? " (IA)" : kind === "salvar" ? " ao salvar" : ""}`, body: `${message.slice(0, 120)} · ${entry.route}`, tag: `forma-erro-${key.slice(-16)}`, url: "/configuracoes#erros" }).catch(() => 0);
    }
    return [{ ok: true }, 200];
  }
  const prefix = isAdmin ? "err:" : `err:${caller.uid}:`;
  if (path === "/errors/list") {
    const errors: (ReportedError & { id: string })[] = [];
    let cursor: string | undefined;
    do {
      const page: KVNamespaceListResult<unknown> = await env.TOKENS.list({ prefix, cursor });
      for (const k of page.keys) {
        const e = await env.TOKENS.get<ReportedError>(k.name, "json");
        if (e) errors.push({ id: k.name, ...e });
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor && errors.length < 200);
    errors.sort((a, b) => b.last - a.last);
    return [{ errors }, 200];
  }
  if (path === "/errors/clear") {
    const page = await env.TOKENS.list({ prefix });
    for (const k of page.keys) await env.TOKENS.delete(k.name);
    return [{ ok: true }, 200];
  }
  return [{ error: "rota não encontrada" }, 404];
}
