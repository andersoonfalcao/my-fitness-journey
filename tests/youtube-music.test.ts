import { describe, expect, test } from "bun:test";
import { fromApp, parseMessage } from "../src/lib/android-bridge";
import { findPlaylist, nextNow, ytMusicUrl } from "../src/lib/youtube-music";

describe("YouTube Music pelo app Android", () => {
  test("só escuta o próprio app", () => {
    const own = "https://apptreino.web.app";
    expect(fromApp(own, own)).toBe(true);
    expect(fromApp(`android-app://${new URL(own).hostname}/app.forma`, own)).toBe(true);
    expect(fromApp("android-app://outro.site/app.forma", own)).toBe(false);
    expect(fromApp("https://outro.site", own)).toBe(false);
    expect(parseMessage('{"type":"music","playing":true,"installed":true}')).toMatchObject({ playing: true });
    for (const bad of ["", "não é json", "null", '{"type":"outra"}', 7]) expect(parseMessage(bad)).toBeNull();
  });
  test("a capa fica com a música dela", () => {
    const first = nextNow(null, { type: "music", installed: true, playing: true, title: "A", artist: "X", image: "data:1" }, 1);
    expect(nextNow(first, { type: "music", installed: true, playing: false, title: "A", artist: "X" }, 2).image).toBe("data:1");
    expect(nextNow(first, { type: "music", installed: true, playing: true, title: "B", artist: "X" }, 3).image).toBeNull();
  });
  test("acha a playlist no texto compartilhado", () => {
    expect(findPlaylist("Treino https://music.youtube.com/playlist?list=PLab_c-1&si=xyz")).toBe("https://music.youtube.com/playlist?list=PLab_c-1");
    expect(findPlaylist("https://music.youtube.com/watch?v=1&list=RDx")).toBe("https://music.youtube.com/playlist?list=RDx");
    for (const bad of ["", "https://music.youtube.com/", "https://evil.com/?list=PL1", "https://music.youtube.com/playlist?list=a;b"]) expect(findPlaylist(bad)).toBeNull();
    expect(ytMusicUrl("https://music.youtube.com/playlist?list=PL1")).toBe("intent://music.youtube.com/playlist?list=PL1#Intent;scheme=https;package=com.google.android.apps.youtube.music;end");
  });
});
