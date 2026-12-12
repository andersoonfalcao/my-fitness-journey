import { describe, expect, test } from "bun:test";
import { activeDeload, deloadDay, deloadReasons, deloadRuns, deloadSets, setsOf, stalledLifts, startDeload } from "../src/lib/deload";
import { addDays } from "../src/lib/insights";
import { buildPlan, pacesFor } from "../src/lib/running";
import type { HealthMonth } from "../src/lib/health";
import type { LoadEntry } from "../src/lib/store";

const TODAY = "2026-12-12";
const load = (exerciseId: string, daysAgo: number, kg: number): LoadEntry => ({ id: `${exerciseId}${daysAgo}`, exerciseId, date: addDays(TODAY, -daysAgo), kg });
const name = (id: string) => ({ supino: "Supino reto", agacha: "Agachamento" })[id] ?? id;
const base = { trained: [] as string[], loads: [] as LoadEntry[], planned: 4, today: TODAY, deload: null, name };

describe("semana leve", () => {
  test("sets drop to about 60%, never below 1", () => {
    expect([1, 2, 3, 4, 5].map(deloadSets)).toEqual([1, 1, 2, 2, 3]);
    const day = { name: "A", focus: "", items: [{ exId: "x", sets: 4, reps: "8", rest: 90 }, { exId: "y", sets: 3, reps: "10", rest: 60 }] };
    expect(deloadDay(day).items.map((i) => i.sets)).toEqual([2, 2]);
    expect(setsOf(day)).toBe(7);
    expect(setsOf(day, true)).toBe(4);
  });

  test("stalled lifts: best of the last 2 weeks not above the 2 weeks before", () => {
    const loads = [load("supino", 20, 60), load("supino", 10, 60), load("supino", 3, 57.5), load("agacha", 20, 80), load("agacha", 9, 82.5), load("agacha", 2, 85)];
    expect(stalledLifts(loads, TODAY)).toEqual(["supino"]);
  });

  test("one weak sign is not enough, two are", () => {
    const health: HealthMonth = {};
    for (let i = 0; i < 5; i++) health[addDays(TODAY, -i)] = { sleepMin: 340 };
    expect(deloadReasons({ ...base, health })).toBeNull();
    const loads = [load("supino", 20, 60), load("supino", 10, 60), load("supino", 3, 60), load("agacha", 20, 80), load("agacha", 9, 80), load("agacha", 2, 80)];
    const reasons = deloadReasons({ ...base, health, loads });
    expect(reasons).toHaveLength(2);
    expect(reasons![1]).toBe("Carga parada há 2 semanas no agachamento e supino reto");
  });

  test("seven days in a row of training is enough alone", () => {
    const trained = Array.from({ length: 7 }, (_, i) => addDays(TODAY, -i));
    expect(deloadReasons({ ...base, health: {}, trained })![0]).toBe("7 dias seguidos de treino, sem descanso");
  });

  test("no offer while active, 3 weeks after one, or a week after Agora não", () => {
    const trained = Array.from({ length: 7 }, (_, i) => addDays(TODAY, -i));
    const active = startDeload(["x"], addDays(TODAY, -2));
    expect(activeDeload(active, TODAY)).toBe(true);
    expect(deloadReasons({ ...base, health: {}, trained, deload: active })).toBeNull();
    expect(deloadReasons({ ...base, health: {}, trained, deload: { start: addDays(TODAY, -20), end: addDays(TODAY, -14) } })).toBeNull();
    expect(deloadReasons({ ...base, health: {}, trained, deload: { dismissedAt: addDays(TODAY, -3) } })).toBeNull();
    expect(deloadReasons({ ...base, health: {}, trained, deload: { dismissedAt: addDays(TODAY, -8) } })).not.toBeNull();
  });

  test("runs inside the light week become easy and shorter", () => {
    const paces = pacesFor(33);
    const plan = buildPlan({ goal: "10k", days: 3, raceDate: null, start: "2026-12-07", vdot: 33, startKm: 15, createdAt: 0 });
    const light = deloadRuns(plan, startDeload(["x"], "2026-12-07"), paces);
    for (const w of light[0]!.workouts) {
      expect(w.zone).toBe("E");
      expect(w.km).toBeLessThanOrEqual(Math.max(2, plan[0]!.workouts.find((x) => x.date === w.date)!.km));
    }
    expect(light[1]).toEqual(plan[1]!);
  });
});
