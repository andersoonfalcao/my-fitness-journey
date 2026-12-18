import { useEffect, useState } from "react";

/**
 * Installing forma on Android (Chrome's "Instalar app"). Chrome fires `beforeinstallprompt` once, early, when the
 * page can be installed; it is kept here so a button can show the install sheet later. Xiaomi phones open links in
 * Mi Browser (or another non-Chrome browser) by default, where installing and notifications don't work well, so
 * those are sent to Chrome with an intent link.
 */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function captureInstallPrompt() {
  const onPrompt = (e: Event) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    notify();
  };
  const onInstalled = () => {
    deferred = null;
    notify();
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

/** Opened from the home-screen icon (no browser bar). */
export const isInstalled = () =>
  typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

/** Android browsers other than Chrome (Mi Browser, Opera, Firefox…): Chrome is the one that installs and pushes well. */
export function nonChromeAndroid() {
  if (typeof navigator === "undefined" || !/Android/i.test(navigator.userAgent)) return false;
  const ua = navigator.userAgent;
  return /MiuiBrowser|XiaoMi|HeyTapBrowser|SamsungBrowser|OPR\/|Firefox|EdgA|YaBrowser|UCBrowser|; wv\)/.test(ua) || !/Chrome\//.test(ua);
}

/** The same page, opened in Chrome. */
export const chromeIntentUrl = () =>
  `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`;

/** Whether Chrome offered to install, and the function that shows its sheet (true when accepted). */
export function useInstallPrompt() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const install = async () => {
    if (!deferred) return false;
    const event = deferred;
    await event.prompt();
    const { outcome } = await event.userChoice;
    deferred = null;
    notify();
    return outcome === "accepted";
  };
  return { canInstall: !!deferred, install };
}
