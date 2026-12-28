/**
 * Messages between this site and forma's Android app (its side is android/app/…/Bridge.java). The app opens a channel
 * on each page load and hands this page one end of it; nothing arrives in a browser, or in an app before 0.3.
 */
export type AppMessage =
  | { type: "app"; version: string }
  | { type: "music"; installed: boolean; playing: boolean; title?: string; artist?: string; image?: string | null; progressMs?: number; durationMs?: number };
export type ToApp = { type: "hello" } | { type: "music"; do: "start" | "state" | "play" | "pause" | "next" | "previous" };

let port: MessagePort | null = null;
const listeners = new Set<(message: AppMessage) => void>();

/**
 * Another site that opened this one could also post a port, so only this site's own origin and the app's count. Chrome
 * writes the app's as android-app://<this site>/app.forma (seen in version 133), after checking the site names the app.
 */
export const fromApp = (origin: string, own: string) => origin === own || origin === `android-app://${new URL(own).hostname}/app.forma` || origin === "android-app://app.forma";

export function parseMessage(data: unknown): AppMessage | null {
  if (typeof data !== "string") return null;
  try {
    const m = JSON.parse(data) as { type?: unknown };
    return m && (m.type === "app" || m.type === "music") ? (m as AppMessage) : null;
  } catch {
    return null;
  }
}

/** Runs once, as soon as the page's code loads: the app sends the channel right after the page finishes loading. */
export function listenToApp() {
  if (typeof window === "undefined") return;
  window.addEventListener("message", (event) => {
    const received = event.ports[0];
    if (!received || !fromApp(event.origin, location.origin)) return;
    port = received;
    received.onmessage = (e: MessageEvent<unknown>) => {
      const message = parseMessage(e.data);
      if (message) listeners.forEach((l) => l(message));
    };
    sendToApp({ type: "hello" });
  });
}

/** False when there is no app listening. */
export function sendToApp(message: ToApp) {
  if (!port) return false;
  port.postMessage(JSON.stringify(message));
  return true;
}

export function onAppMessage(listener: (message: AppMessage) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
