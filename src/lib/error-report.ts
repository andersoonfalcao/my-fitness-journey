import { auth } from "./firebase";
import { STRAVA_WORKER } from "./strava-types";

/**
 * Errors that happen on the person's phone go to the Worker (/errors, strava-worker/src/errors.ts), which keeps
 * them 30 days and sends the administrator a notice the first time each one shows up. Configurações → Sobre o app
 * lists them. Each distinct error is sent at most once per page load; noise (offline, ResizeObserver) is ignored.
 */
export type ErrorKind = "app" | "salvar" | "ia" | "tela";

const sent = new Set<string>();
const NOISE = /ResizeObserver loop|Failed to fetch|NetworkError|Load failed|network-request-failed|AbortError|The user aborted/i;

function describe(error: unknown) {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`.slice(0, 300), stack: (error.stack ?? "").slice(0, 2000) };
  const message = typeof error === "string" ? error : (() => { try { return JSON.stringify(error); } catch { return String(error); } })();
  return { message: String(message).slice(0, 300), stack: "" };
}

export function reportError(error: unknown, kind: ErrorKind = "app") {
  if (typeof window === "undefined") return;
  const { message, stack } = describe(error);
  if (!message || NOISE.test(message) || (typeof navigator !== "undefined" && !navigator.onLine)) return;
  const key = `${kind}|${message}`;
  if (sent.has(key) || sent.size > 20) return;
  sent.add(key);
  void (async () => {
    const token = await auth().currentUser?.getIdToken().catch(() => null);
    if (!token) return;
    await fetch(`${STRAVA_WORKER}/errors`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ kind, message, stack, route: window.location.pathname, ua: navigator.userAgent.slice(0, 160) }),
      keepalive: true,
    }).catch(() => undefined);
  })();
}

let installed = false;
/** Catches what nothing else handled (thrown in an event, a rejected promise). */
export function installErrorReporting() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (event) => reportError(event.error ?? event.message, "app"));
  window.addEventListener("unhandledrejection", (event) => reportError(event.reason, "app"));
}

export type ReportedError = { id: string; kind: ErrorKind; message: string; stack: string; route: string; ua: string; count: number; first: number; last: number; email: string };

async function call<T>(path: string): Promise<T> {
  const token = await auth().currentUser?.getIdToken();
  const res = await fetch(`${STRAVA_WORKER}${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" });
  if (!res.ok) throw new Error("Não foi possível falar com o servidor agora.");
  return (await res.json()) as T;
}
export const listErrors = () => call<{ errors: ReportedError[] }>("/errors/list").then((r) => r.errors);
export const clearErrors = () => call<{ ok: boolean }>("/errors/clear");
