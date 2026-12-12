// Readiness (src/lib/health.ts) with HRV.
import { describe, expect, test } from "bun:test";
import { hrvChange, readiness, readinessScore, type HealthDay } from "@/lib/health";

const normal = (hrv: number): HealthDay => ({ sleepMin: 450, restingHr: 58, hrv, at: 0 });
const before = Array.from({ length: 7 }, () => normal(60));

describe("prontidão com HRV", () => {
  test("HRV 20% abaixo do normal baixa a prontidão", () => {
    const day = normal(48);
    expect(hrvChange(day, before)).toBeCloseTo(-0.2, 5);
    const r = readiness(day, before)!;
    expect(r.level).toBe("baixo");
    expect(r.detail).toContain("HRV");
    expect(readinessScore(day, before, r, 0).score).toBeLessThan(60);
  });
  test("HRV no normal mantém recuperado", () => {
    const day = normal(62);
    const r = readiness(day, before)!;
    expect(r.level).toBe("bom");
    expect(readinessScore(day, before, r, 0).score).toBeGreaterThanOrEqual(70);
  });
  test("sem histórico de HRV não muda nada", () => {
    const old = before.map(({ hrv: _, ...d }) => d);
    expect(hrvChange(normal(30), old)).toBeNull();
    expect(readiness(normal(30), old)!.level).toBe("bom");
  });
});
