// Coach notices (strava-worker/src/smart.ts): the day's times and the protein and weight checks.
import { describe, expect, mock, test } from "bun:test";
import { buildPlan, type RunPlanConfig } from "@/lib/running";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
const { planDay, proteinNotice, weightNotice } = await import("../strava-worker/src/smart");

const TZ = "America/Fortaleza";
const config: RunPlanConfig = { goal: "10k", days: 3, raceDate: null, start: "2026-11-30", vdot: 33, startKm: 12, createdAt: 0 };
const runDay = buildPlan(config)[1]!.workouts[0]!.date;

describe("planDay", () => {
  test("dia de corrida: 30 min antes do horário de sempre (mediana do Strava)", () => {
    const runs = ["18:00", "18:10", "17:50"].map((t, i) => ({ id: i, sport: "Run", date: "2026-12-01", start: `2026-12-0${i + 1}T${t}:00-03:00` }));
    const p = planDay(runDay, TZ, { "forma.run.plan": config, [`forma.strava.${runDay.slice(0, 7)}`]: runs });
    expect(p.runAt).toBe(17 * 60 + 30);
    expect(p.runTitle).toBeTruthy();
  });
  test("sem histórico de corrida: 06:30", () => {
    expect(planDay(runDay, TZ, { "forma.run.plan": config }).runAt).toBe(6 * 60 + 30);
  });
  test("dia sem corrida no plano não agenda aviso", () => {
    const free = buildPlan(config)[1]!.start; // segunda: livre com 3 dias
    expect(planDay(free, TZ, { "forma.run.plan": config }).runAt).toBeUndefined();
  });
  test("hora de dormir pela mediana do acordar (5+ noites)", () => {
    const health = Object.fromEntries(["01", "02", "03", "04", "05"].map((d) => [`2026-12-${d}`, { sleepEnd: `2026-12-${d}T06:00:00-03:00` }]));
    const p = planDay("2026-12-06", TZ, { "forma.health.2026-12": health });
    expect(p.wakeAt).toBe(360);
    expect(p.bedAt).toBe(22 * 60); // aviso às 22:00 para deitar às 22:30
  });
});

describe("proteína às 18h", () => {
  const foods = [{ date: "2026-12-12", p: 80 }, { date: "2026-12-11", p: 200 }];
  test("avisa quando falta bastante", () => {
    const m = proteinNotice(foods, "2026-12-12", 150)!;
    expect(m.title).toBe("Faltam 70 g de proteína");
  });
  test("não avisa quando falta pouco ou não há meta", () => {
    expect(proteinNotice(foods, "2026-12-12", 100)).toBeNull();
    expect(proteinNotice(foods, "2026-12-12", undefined)).toBeNull();
  });
});

describe("peso na segunda", () => {
  test("uma semana sem pesar", () => {
    expect(weightNotice([{ date: "2026-12-03", kg: 84 }], "2026-12-14", 80)!.title).toBe("Faz 11 dias sem se pesar");
  });
  test("3 semanas parado longe da meta", () => {
    const w = [["2026-11-23", 84.2], ["2026-11-30", 84.0], ["2026-12-07", 84.3], ["2026-12-13", 84.1]].map(([date, kg]) => ({ date: date as string, kg: kg as number }));
    expect(weightNotice(w, "2026-12-14", 80)!.title).toBe("Peso parado há 3 semanas");
  });
  test("descendo ou perto da meta não avisa", () => {
    const down = [["2026-11-23", 86], ["2026-11-30", 85.2], ["2026-12-07", 84.6], ["2026-12-13", 84]].map(([date, kg]) => ({ date: date as string, kg: kg as number }));
    expect(weightNotice(down, "2026-12-14", 80)).toBeNull();
    const near = [["2026-11-23", 80.2], ["2026-12-13", 80.3]].map(([date, kg]) => ({ date: date as string, kg: kg as number }));
    expect(weightNotice(near, "2026-12-14", 80)).toBeNull();
  });
});
