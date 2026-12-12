// What the "forma Saúde" Shortcut sends to the Worker (strava-worker/src/health.ts): numbers, dates, durations, sleep.
import { describe, expect, mock, test } from "bun:test";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
const { keyFromHeader, parseDate, parseDuration, parseNumber, restingHrOf, sleepKind, sleepReport, totalOf } = await import("../strava-worker/src/health");

const TZ = "America/Fortaleza";

describe("parseNumber", () => {
  test("formatos do Atalhos", () => {
    expect(parseNumber("8.432")).toBe(8432);
    expect(parseNumber("420,5 kcal")).toBe(420.5);
    expect(parseNumber("1.234,5")).toBe(1234.5);
    expect(parseNumber(61)).toBe(61);
    expect(parseNumber("abc")).toBeNaN();
  });
});

describe("parseDate", () => {
  test("texto em português e barra viram o mesmo instante em Fortaleza (UTC−3)", () => {
    const a = parseDate("7 de out. de 2026 às 06:52", TZ);
    expect(new Date(a).toISOString()).toBe("2026-10-07T09:52:00.000Z");
    expect(parseDate("07/10/2026 06:52", TZ)).toBe(a);
  });
  test("ISO passa direto", () => {
    expect(parseDate("2026-10-07T09:52:00Z", TZ)).toBe(Date.parse("2026-10-07T09:52:00Z"));
  });
});

describe("parseDuration", () => {
  test("segundos, relógio e palavras", () => {
    expect(parseDuration("17460")).toBe(17460_000);
    expect(parseDuration("4:51:00")).toBe((4 * 3600 + 51 * 60) * 1000);
    expect(parseDuration("4 h 51 min")).toBe((4 * 3600 + 51 * 60) * 1000);
    expect(parseDuration("30 s")).toBe(30_000);
    expect(parseDuration("")).toBeNaN();
  });
});

describe("sono", () => {
  test("fases contam, acordado e na cama não", () => {
    expect(sleepKind("Profundo")).toBe("stage");
    expect(sleepKind("REM")).toBe("stage");
    expect(sleepKind("Acordado")).toBe("awake");
    expect(sleepKind("Na Cama")).toBe("inBed");
    expect(sleepKind(4)).toBe("stage");
  });
  test("noite com fases sobrepostas não conta minuto duas vezes", () => {
    const r = sleepReport(
      ["Essencial", "Profundo", "Acordado"],
      ["2026-12-11T23:00:00-03:00", "2026-12-12T01:00:00-03:00", "2026-12-12T03:00:00-03:00"],
      ["2026-12-12T03:00:00-03:00", "2026-12-12T02:00:00-03:00", "2026-12-12T03:30:00-03:00"],
      TZ, "2026-12-12",
    );
    expect(r.sleep?.sleepMin).toBe(240);
  });
  test("sem amostras explica o que ligar no iPhone", () => {
    expect(sleepReport([], [], [], TZ, "2026-12-12").note).toContain("Análise do Sono");
  });
});

describe("batimento e totais", () => {
  test("FC de repouso = média do décimo mais baixo", () => {
    const bpm = [...Array(50)].map((_, i) => 55 + i);
    expect(restingHrOf(bpm)).toBe(57);
    expect(restingHrOf([60, 61])).toBeNull();
  });
  test("passos contados pelo iPhone e pela pulseira valem só os da pulseira", () => {
    const r = totalOf(
      ["1000", "1200", "500"],
      ["2026-12-12T08:00:00-03:00", "2026-12-12T08:00:00-03:00", "2026-12-12T09:00:00-03:00"],
      ["2026-12-12T08:30:00-03:00", "2026-12-12T08:30:00-03:00", "2026-12-12T09:30:00-03:00"],
      ["iPhone", "Mi Fitness", "Mi Fitness"],
      TZ, "2026-12-12",
    )!;
    expect(r.total).toBe(1700);
    expect(r.sources).toEqual(["Mi Fitness"]);
  });
});

describe("chave no cabeçalho", () => {
  test("aceita o que o Atalhos faz com o texto", () => {
    expect(keyFromHeader("Bearer abc--def")).toBe("abc--def");
    expect(keyFromHeader("bearer:“abc—def”")).toBe("abc--def");
  });
});

describe("HRV", () => {
  test("média das amostras da noite (18h de ontem às 12h de hoje), em Fortaleza", async () => {
    const { hrvOf } = await import("../strava-worker/src/health");
    const v = hrvOf(["40", "60", "90"], ["2026-12-11T23:00:00-03:00", "2026-12-12T04:00:00-03:00", "2026-12-12T15:00:00-03:00"], TZ, "2026-12-12");
    expect(v).toBe(50);
  });
  test("sem horários usa todas; fora de 5–300 ms é ignorado", async () => {
    const { hrvOf } = await import("../strava-worker/src/health");
    expect(hrvOf(["50", "70", "900"], [], TZ, "2026-12-12")).toBe(60);
    expect(hrvOf([], [], TZ, "2026-12-12")).toBeNull();
  });
});
