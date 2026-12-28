import { useEffect, useState, useSyncExternalStore } from "react";
import { useAndroidApp } from "./android-app";
import { type AppMessage, onAppMessage, sendToApp } from "./android-bridge";
import { useLocal } from "./store";

/**
 * YouTube Music in the workout, only inside forma's Android app: Google has no way for a site to control it, so the
 * app does it like a headset would (android/app/…/Music.java). Its library can't be listed either: the playlists
 * here are links the person saved.
 */
export const MUSIC_APP_KEY = "forma.music.app";
export const YT_PLAYLISTS_KEY = "forma.ytmusic.playlists";
export type MusicApp = "spotify" | "youtube";
export type YtPlaylist = { url: string; name: string };
export type YtNow = { installed: boolean; playing: boolean; title: string; artist: string; image: string | null; progressMs: number; durationMs: number; at: number };

/** The music app the workout controls; YouTube Music only counts inside the Android app. */
export function useMusicApp() {
  const inside = useAndroidApp();
  const [chosen, setChosen] = useLocal<MusicApp>(MUSIC_APP_KEY, "spotify");
  return { app: inside && chosen === "youtube" ? ("youtube" as const) : ("spotify" as const), inside, setChosen };
}

/** What the app says is playing; the cover only comes when the song changes, so the last one stays with its song. */
export function nextNow(before: YtNow | null, m: Extract<AppMessage, { type: "music" }>, at: number): YtNow {
  const title = m.title ?? "";
  const sameSong = !!before && before.title === title && before.artist === (m.artist ?? "");
  return {
    installed: m.installed, playing: m.playing, title, artist: m.artist ?? "",
    image: m.image !== undefined ? m.image : sameSong ? before.image : null,
    progressMs: m.progressMs ?? 0, durationMs: m.durationMs ?? 0, at,
  };
}

let now: YtNow | null = null;
const watchers = new Set<() => void>();
const set = (next: YtNow | null) => { now = next; watchers.forEach((w) => w()); };
const subscribe = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
const current = () => now;
let stop: (() => void) | null = null;

/** What YouTube Music is playing, or null while the app hasn't answered (an app before 0.3 never does). */
export function useYtNow() {
  useEffect(() => {
    stop ??= onAppMessage((m) => {
      if (m.type === "app") sendToApp({ type: "music", do: "start" });
      else set(nextNow(now, m, Date.now()));
    });
    sendToApp({ type: "music", do: "start" });
    // The app tells when the song changes if YouTube Music lets it; this covers when it doesn't.
    const ask = () => { if (document.visibilityState === "visible") sendToApp({ type: "music", do: "state" }); };
    const timer = setInterval(ask, 5000);
    document.addEventListener("visibilitychange", ask);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", ask); };
  }, []);
  return useSyncExternalStore(subscribe, current, () => null);
}

export function controlYt(action: "play" | "pause" | "next" | "previous") {
  if (now && (action === "play" || action === "pause")) set({ ...now, playing: action === "play", progressMs: now.progressMs + (now.playing ? Date.now() - now.at : 0), at: Date.now() });
  return sendToApp({ type: "music", do: action });
}

/** The app version, null until it answers. */
export function useAppAnswered() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    const off = onAppMessage((m) => { if (m.type === "app") setVersion(m.version); });
    sendToApp({ type: "hello" });
    return off;
  }, []);
  return version;
}

const YTM = "com.google.android.apps.youtube.music";
/** Opens YouTube Music on a playlist, or where it was. */
export const ytMusicUrl = (playlist?: string) =>
  `intent://${(playlist ?? "https://music.youtube.com/").replace("https://", "")}#Intent;scheme=https;package=${YTM};end`;

/** The YouTube Music address in a pasted text (YouTube Music shares "name + link"); null when there is none. */
export function findPlaylist(text: string): string | null {
  for (const found of text.match(/https:\/\/[^\s#]+/g) ?? []) {
    try {
      const url = new URL(found);
      if (!["music.youtube.com", "www.youtube.com", "youtube.com"].includes(url.hostname)) continue;
      const list = url.searchParams.get("list");
      if (list && /^[\w-]+$/.test(list)) return `https://music.youtube.com/playlist?list=${list}`;
    } catch {
      // Not an address: try the next one.
    }
  }
  return null;
}
