// Strength training maths (src/lib/workout-stats.ts): load advice, volume, plates, warm-up and per-side weights.
import { describe, expect, test } from "bun:test";
import { byId } from "@/lib/exercises";
import type { WorkoutRecord } from "@/lib/store";
import { e1rm, loadAdvice, perSideByDefault, platesPerSide, recordTotal, sideTotal, volume, warmupSets } from "@/lib/workout-stats";

type Log = WorkoutRecord["exercises"][number];
const log = (exId: string, over: Partial<Log>): Log => ({ exId, name: exId, setsDone: 3, setsPlanned: 3, reps: "10", ...over });
const rec = (date: string, ...exercises: Log[]): WorkoutRecord => ({ id: date, date, dayName: "A", finishedAt: 0, exercises });

const supino = byId("supino-reto")!;
const agacha = byId("agachamento")!;

describe("loadAdvice (progressão de carga)", () => {
  test("todas as repetições → sobe 2,5 kg", () => {
    const a = loadAdvice([rec("2026-12-01", log("supino-reto", { setKgs: [60, 60, 60], setReps: [10, 10, 10] }))], supino)!;
    expect(a.kind).toBe("subir");
    expect(a.kgFor(0)).toBe(62.5);
  });
  test("agachamento composto de pernas sobe 5 kg", () => {
    const a = loadAdvice([rec("2026-12-01", log("agachamento", { setKgs: [80, 80, 80], setReps: [10, 10, 10] }))], agacha)!;
    expect(a.kgFor(0)).toBe(85);
  });
  test("bateu o alvo mas sem sobrar fôlego (RIR 0) → mantém", () => {
    const a = loadAdvice([rec("2026-12-01", log("supino-reto", { setKgs: [60, 60, 60], setReps: [10, 10, 10], setRir: [2, 1, 0] }))], supino)!;
    expect(a.kind).toBe("manter");
    expect(a.kgFor(0)).toBe(60);
  });
  test("falhou uma vez → mantém", () => {
    const a = loadAdvice([rec("2026-12-01", log("supino-reto", { setKgs: [60, 60, 60], setReps: [10, 8, 7] }))], supino)!;
    expect(a.kind).toBe("manter");
  });
  test("falhou duas vezes seguidas → reduz ~10%", () => {
    const miss = log("supino-reto", { setKgs: [60, 60, 60], setReps: [10, 8, 7] });
    const a = loadAdvice([rec("2026-11-28", miss), rec("2026-12-01", miss)], supino)!;
    expect(a.kind).toBe("reduzir");
    expect(a.kgFor(0)).toBe(54);
  });
  test("por lado sobe 2 kg de cada lado", () => {
    const halter = byId("rosca-alternada")!;
    const a = loadAdvice([rec("2026-12-01", log("rosca-alternada", { setKgs: [24, 24, 24], setSides: [[12, 12], [12, 12], [12, 12]], setReps: [10, 10, 10] }))], halter, true)!;
    expect(a.sidesFor!(0)).toEqual([14, 14]);
    expect(a.kgFor(0)).toBe(28);
  });
  test("sem carga registrada não sugere nada", () => {
    expect(loadAdvice([], supino)).toBeNull();
  });
});

describe("volume e totais", () => {
  test("volume = Σ peso × repetições", () => {
    expect(volume([60, 60, null], [10, 8, 10], "10")).toBe(1080);
  });
  test("drop-sets entram no total do treino", () => {
    const r = rec("2026-12-01", log("supino-reto", { setKgs: [50], setReps: [10], setDrops: { 0: [{ kg: 30, reps: 8 }] } as Log["setDrops"] }));
    expect(recordTotal(r)).toBe(740);
  });
  test("sideTotal soma os lados e trata lado vazio", () => {
    expect(sideTotal([12, 10])).toBe(22);
    expect(sideTotal([12, null])).toBe(12);
    expect(sideTotal([null, null])).toBeNull();
  });
});

describe("anilhas, aquecimento e 1RM", () => {
  test("100 kg na barra de 20 = 25 + 15 de cada lado", () => {
    expect(platesPerSide(100, 20)).toEqual({ plates: [25, 15], left: 0 });
  });
  test("o que as anilhas não fecham sobra em left", () => {
    expect(platesPerSide(21, 20).left).toBe(0.5);
  });
  test("aquecimento só abaixo da carga de trabalho, sem repetir", () => {
    const sets = warmupSets(100, agacha);
    expect(sets.length).toBeGreaterThan(1);
    for (const s of sets) expect(s.kg).toBeLessThan(100);
    expect(new Set(sets.map((s) => s.kg)).size).toBe(sets.length);
    expect(warmupSets(15, agacha)).toEqual([]);
  });
  test("Epley", () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(100, 10)).toBeCloseTo(133.3, 1);
  });
  test("halteres e polias começam por lado; unilateral não", () => {
    expect(perSideByDefault({ name: "Rosca", equipment: "Halteres" })).toBe(true);
    expect(perSideByDefault({ name: "Remada unilateral", equipment: "Halteres" })).toBe(false);
    expect(perSideByDefault({ name: "Supino", equipment: "Barra e banco" })).toBe(false);
  });
});
