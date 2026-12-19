import { describe, expect, test } from "bun:test";
import { exerciseActivities, exerciseSport, isHealthConnectPayload } from "../strava-worker/src/health-connect";
import { mergeActivities, type StravaActivity } from "../src/lib/strava-types";

const strava = (id: number, start: string, extra: Partial<StravaActivity> = {}): StravaActivity => ({
  id, name: "Musculação ao entardecer", sport: "WeightTraining", date: start.slice(0, 10), start, distanceM: 0, movingS: 3600, elevationM: 0, avgHr: 110, maxHr: 150, kcal: 330, ...extra,
});

describe("treinos da Mi Band pelo Health Connect", () => {
  test("lê as sessões de exercício do HC Webhook", () => {
    const body = { app_version: "2.0", exercise: [
      { type: "EXERCISE_TYPE_RUNNING", start_time: "2026-12-17T09:11:51Z", end_time: "2026-12-17T09:39:41Z", duration_seconds: 1670, distance_meters: 5012.6, avg_heart_rate_bpm: 158, max_heart_rate_bpm: 181, avg_cadence_spm: 166 },
      { type: "70", start_time: "2026-12-18T23:53:00Z", end_time: "2026-12-19T01:00:00Z", duration_seconds: 4006, avg_cadence_spm: 5 },
      { type: "running", start_time: "2026-12-18T10:00:00Z", end_time: "2026-12-18T10:00:30Z", duration_seconds: 30 },
    ] };
    expect(isHealthConnectPayload({ exercise: [] })).toBe(true);
    const [run, gym, ...rest] = exerciseActivities(body, "America/Fortaleza");
    expect(rest).toHaveLength(0);
    expect(run).toMatchObject({ sport: "Run", date: "2026-12-17", distanceM: 5013, movingS: 1670, avgHr: 158, maxHr: 181, cadence: 83, source: "band", name: "Corrida (Mi Fitness)" });
    expect(run!.id).toBe(-Math.floor(Date.parse("2026-12-17T09:11:51Z") / 1000));
    // 20:53 em Fortaleza ainda é o dia 18.
    expect(gym).toMatchObject({ sport: "WeightTraining", date: "2026-12-18", name: "Musculação (Mi Fitness)", cadence: null });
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
    expect(mergeActivities([fromStrava], [band])).toEqual({ list: [fromStrava], added: 0 });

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
});
