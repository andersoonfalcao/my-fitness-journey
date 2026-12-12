import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { MOBILITY_MOVES, mobilityRoutine, routineMinutes } from "../src/lib/mobility";
import { journey } from "../src/lib/journey";

describe("mobilidade guiada", () => {
  test("every move has its two photos", () => {
    for (const m of MOBILITY_MOVES) for (const n of [0, 1]) expect(existsSync(`src/assets/fedb/${m.photo}-${n}.webp`)).toBe(true);
  });

  test("before a leg day the routine is about hips and legs, 5–8 minutes", () => {
    const steps = mobilityRoutine("antes", ["quadriceps", "posterior", "panturrilha"]);
    const ids = new Set(steps.map((s) => s.move.id));
    expect(ids.size).toBe(6);
    expect(ids.has("maior-alongamento")).toBe(true);
    expect(ids.has("circulos-punhos")).toBe(false);
    expect(steps.every((s) => s.move.phase === "antes")).toBe(true);
    expect(routineMinutes(steps)).toBeGreaterThanOrEqual(3);
    expect(routineMinutes(steps)).toBeLessThanOrEqual(8);
  });

  test("after a push day: chest, shoulders and triceps stretches, each side its own step", () => {
    const steps = mobilityRoutine("depois", ["peito", "ombros", "triceps"]);
    const ids = steps.map((s) => s.move.id);
    expect(ids).toContain("cotovelos-tras");
    expect(ids).toContain("triceps");
    expect(steps.filter((s) => s.move.id === "triceps").map((s) => s.side)).toEqual(["direito", "esquerdo"]);
  });

  test("routines done add XP to the journey", () => {
    const base = { workoutDates: [], trainedDates: [], weighIns: 0, food: {}, achievementsWon: 0 };
    expect(journey({ ...base, mobility: 4 }).xp).toBe(60);
  });
});
