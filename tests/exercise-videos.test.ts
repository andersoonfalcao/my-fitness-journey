import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { VIDEO_COUNT, videoFor } from "../src/lib/exercise-videos";

test("every video points to an exercise of the library, as a wger clip", () => {
  const source = readFileSync("src/lib/exercise-videos.ts", "utf8");
  const ids = [...source.matchAll(/^ {2}"([a-z0-9-]+)":/gm)].map((m) => m[1]!);
  const library = readFileSync("src/lib/exercises.ts", "utf8");
  expect(ids.length).toBe(VIDEO_COUNT);
  for (const id of ids) {
    expect(library.includes(`id: "${id}"`)).toBe(true);
    expect(videoFor(id)).toMatch(/^https:\/\/wger\.de\/media\/exercise-video\/\d+\/[0-9a-f-]+\.mp4$/i);
  }
  expect(videoFor("supino-reto")).toBeDefined();
  expect(videoFor("prancha")).toBeUndefined();
});
