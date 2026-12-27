import { useEffect, useState } from "react";

/**
 * forma's own Android app (android/) shows this site full screen in Chrome, with the same account and storage. What
 * only the phone can do (read Health Connect) lives in screens of that app, opened from here with a link.
 */
const FLAG = "forma.android";
const PACKAGE = "app.forma";

/** Opened by the app: it adds ?app=android, and Chrome names it as the referrer. Kept for this session only, so Chrome's own tabs don't count. */
export function detectAndroidApp() {
  try {
    if (document.referrer.startsWith(`android-app://${PACKAGE}`) || new URLSearchParams(location.search).get("app") === "android") sessionStorage.setItem(FLAG, "1");
  } catch {
    // Storage blocked: the site just behaves as in the browser.
  }
}

export function useAndroidApp() {
  const [inside, setInside] = useState(false);
  useEffect(() => {
    detectAndroidApp();
    try { setInside(sessionStorage.getItem(FLAG) === "1"); } catch { /* as above */ }
  }, []);
  return inside;
}

/** A link to one of the app's own screens; it only opens in forma's app, never in another one. */
export const appUrl = (screen: "saude") => `intent://${screen}#Intent;scheme=forma;package=${PACKAGE};end`;

/** The key the app made, in the address it opened (`#ligar=…`); null when there is none or it isn't one. */
export const keyFromHash = (hash: string) => /^#ligar=([A-Za-z0-9_-]{32})$/.exec(hash)?.[1] ?? null;
