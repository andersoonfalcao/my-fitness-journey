import { describe, expect, test } from "bun:test";
import { filterCollections, recentContexts, type Collection } from "../src/lib/spotify";

const pl = (id: string, name: string): Collection => ({ uri: `spotify:playlist:${id}`, name, subtitle: "Anderson", image: null, kind: "playlist" });
const album = { uri: "spotify:album:A", name: "Disco", artists: [{ name: "Banda" }], images: [] };

describe("recentContexts", () => {
  test("most recent first, one per playlist or album, library playlists resolved", () => {
    const mine = [pl("1", "Treino pesado")];
    const items = [
      { played_at: "2026-12-12T10:00:00Z", context: { uri: "spotify:playlist:1", type: "playlist" }, track: { album } },
      { played_at: "2026-12-12T12:00:00Z", context: { uri: "spotify:playlist:2", type: "playlist" }, track: { album } },
      { played_at: "2026-12-12T11:00:00Z", context: null, track: { album } },
      { played_at: "2026-12-12T09:00:00Z", context: { uri: "spotify:playlist:1", type: "playlist" }, track: { album } },
    ];
    const r = recentContexts(items, mine);
    expect(r.map((x) => x.uri)).toEqual(["spotify:playlist:2", "spotify:album:A", "spotify:playlist:1"]);
    expect(r[0]!.known).toBeNull();
    expect(r[1]!.known?.name).toBe("Disco");
    expect(r[2]!.known?.name).toBe("Treino pesado");
  });
});

describe("filterCollections", () => {
  test("every word, accents and case ignored", () => {
    const list = [pl("1", "Corrida Matinal"), pl("2", "Músicas de treino"), pl("3", "Relax")];
    expect(filterCollections(list, "musicas TREINO").map((c) => c.name)).toEqual(["Músicas de treino"]);
    expect(filterCollections(list, "  ")).toHaveLength(3);
  });
});
