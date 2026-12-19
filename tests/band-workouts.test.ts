import { describe, expect, test } from "bun:test";
import { exerciseActivities, exerciseSport, isHealthConnectPayload, workoutKcal } from "../strava-worker/src/health-connect";
import { mergeActivities, type StravaActivity } from "../src/lib/strava-types";

const strava = (id: number, start: string, extra: Partial<StravaActivity> = {}): StravaActivity => ({
  id, name: "Musculação ao entardecer", sport: "WeightTraining", date: start.slice(0, 10), start, distanceM: 0, movingS: 3600, elevationM: 0, avgHr: 110, maxHr: 150, kcal: 330, ...extra,
});

describe("treinos da Mi Band pelo Health Connect", () => {
  test("lê as sessões de exercício do HC Webhook", () => {
    const body = { app_version: "2.0", exercise: [
      { type: "EXERCISE_TYPE_RUNNING", start_time: "2026-12-17T09:11:51Z", end_time: "2026-12-17T09:39:41Z", duration_seconds: 1670, distance_meters: 5012.6, avg_heart_rate_bpm: 158, max_heart_rate_bpm: 181, avg_cadence_spm: 166 },
      { type: "70", start_time: "2026-12-18T23:53:00Z", end_time: "2026-12-19T01:00:00Z", duration_seconds: 4006 },
      { type: "running", start_time: "2026-12-18T10:00:00Z", end_time: "2026-12-18T10:00:30Z", duration_seconds: 30 },
    ] };
    expect(isHealthConnectPayload({ exercise: [] })).toBe(true);
    const [run, gym, ...rest] = exerciseActivities(body, "America/Fortaleza");
    expect(rest).toHaveLength(0);
    expect(run).toMatchObject({ sport: "Run", date: "2026-12-17", distanceM: 5013, movingS: 1670, avgHr: 158, maxHr: 181, cadence: 83, source: "band", name: "Corrida (Mi Fitness)" });
    expect(run!.id).toBe(-Math.floor(Date.parse("2026-12-17T09:11:51Z") / 1000));
    // 20:53 em Fortaleza ainda é o dia 18.
    expect(gym).toMatchObject({ sport: "WeightTraining", date: "2026-12-18", name: "Musculação (Mi Fitness)" });
  });

  test("tipos por número ou nome", () => {
    expect(exerciseSport(57)).toBe("VirtualRun");
    expect(exerciseSport("WALKING")).toBe("Walk");
    expect(exerciseSport("strength_training")).toBe("WeightTraining");
    expect(exerciseSport("algo novo")).toBe("Workout");
  });

  test("não duplica um treino que o Strava já tem, e o Strava substitui a cópia da pulseira", () => {
    const fromStrava = strava(21393551790, "2026-12-18T23:53:00Z");
    const band = strava(-1766102040, "2026-12-18T23:54:10Z", { source: "band", kcal: null });
    expect(mergeActivities([fromStrava], [band])).toEqual({ list: [fromStrava], added: 0, changed: false });

    const first = mergeActivities([], [band]);
    expect(first.added).toBe(1);
    const app = { kind: "esteira" } as unknown as StravaActivity["app"];
    const replaced = mergeActivities([{ ...band, app }], [fromStrava]);
    expect(replaced.added).toBe(0);
    expect(replaced.list).toEqual([{ ...fromStrava, app }]);

    // Outro treino no mesmo dia continua separado; reenviar o mesmo treino não soma de novo.
    const other = strava(21375304668, "2026-12-18T09:00:00Z", { sport: "Run" });
    expect(mergeActivities(first.list, [other, band]).added).toBe(1);
  });

  test("calorias do treino: total no horário menos o gasto em repouso", () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 18, 0, 0) + h * 3600_000).toISOString();
    // Peças de 30 min: 36 kcal em repouso (1,2/min); das 20:00 às 22:00 UTC, 150 kcal por meia hora.
    const total = Array.from({ length: 48 }, (_, i) => ({ start_time: at(i / 2), end_time: at((i + 1) / 2), calories: i >= 40 && i < 44 ? 150 : 36 }));
    const body = { total_calories: total, active_calories: [{ start_time: at(0), end_time: at(23), calories: 900 }] };
    // 20:00–22:00: 600 kcal no total, 144 de repouso → 456 ativas. O total diário de ativas (23 h) é ignorado.
    expect(workoutKcal(body, Date.parse(at(20)), Date.parse(at(22)))).toBe(456);
    // Sem peças cobrindo o horário, não inventa.
    expect(workoutKcal({ total_calories: [] }, Date.parse(at(20)), Date.parse(at(22)))).toBeNull();
    // Calorias ativas em peças valem direto.
    expect(workoutKcal({ active_calories: [{ start_time: at(20), end_time: at(21), calories: 200 }] }, Date.parse(at(20)), Date.parse(at(21)))).toBe(200);
  });

  test("reenvio do mesmo treino traz as calorias que faltavam", () => {
    const band = strava(-1766102040, "2026-12-18T23:54:00Z", { source: "band", kcal: null });
    const again = { ...band, kcal: 337 };
    const merged = mergeActivities([band], [again]);
    expect(merged).toMatchObject({ added: 0, changed: true });
    expect(merged.list[0]!.kcal).toBe(337);
    expect(mergeActivities(merged.list, [again]).changed).toBe(false);
  });
});
