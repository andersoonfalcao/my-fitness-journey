import { describe, expect, test } from "bun:test";
import { dayChecks, healthConnectDays, healthConnectSummary, isHealthConnectPayload, mergeHealthDay, payloadZone } from "../strava-worker/src/health-connect";

const TZ = "America/Fortaleza"; // UTC−3

// A payload as HC Webhook sends it with "Local time" timestamps (docs/webhook.md).
const payload = {
  timestamp: "2026-12-18T07:00:05.000-03:00",
  app_version: "1.9.30",
  timezone: TZ,
  steps: [
    // Oldest day of the 48-hour window: starts at 07:00, so it is partial.
    { count: 6000, start_time: "2026-12-16T07:00:00-03:00", end_time: "2026-12-17T00:00:00-03:00" },
    { count: 9432, start_time: "2026-12-17T00:00:00-03:00", end_time: "2026-12-18T00:00:00-03:00" },
    { count: 120, start_time: "2026-12-18T00:00:00-03:00", end_time: "2026-12-18T07:00:00-03:00" },
  ],
  distance: [{ meters: 6800.4, start_time: "2026-12-17T00:00:00-03:00", end_time: "2026-12-18T00:00:00-03:00" }],
  active_calories: [{ calories: 410.6, start_time: "2026-12-17T00:00:00-03:00", end_time: "2026-12-18T00:00:00-03:00" }],
  sleep: [
    {
      session_end_time: "2026-12-18T06:10:00-03:00",
      duration_seconds: 25800,
      stages: [
        { stage: "4", start_time: "2026-12-17T23:00:00-03:00", end_time: "2026-12-18T01:00:00-03:00", duration_seconds: 7200 },
        { stage: "1", start_time: "2026-12-18T01:00:00-03:00", end_time: "2026-12-18T01:20:00-03:00", duration_seconds: 1200 },
        { stage: "5", start_time: "2026-12-18T01:20:00-03:00", end_time: "2026-12-18T03:00:00-03:00", duration_seconds: 6000 },
        { stage: "6", start_time: "2026-12-18T03:00:00-03:00", end_time: "2026-12-18T06:10:00-03:00", duration_seconds: 11400 },
      ],
      metadata: { data_origin: "com.mi.health" },
    },
    // Another app recorded the same night: Mi Fitness wins.
    { session_end_time: "2026-12-18T06:30:00-03:00", duration_seconds: 30000, stages: [], metadata: { data_origin: "com.google.android.apps.fitness" } },
  ],
  heart_rate: Array.from({ length: 60 }, (_, i) => ({ time: `2026-12-18T0${Math.floor(i / 10)}:${String((i % 10) * 5).padStart(2, "0")}:00-03:00`, avg: 50 + (i % 20), min: 48, max: 80, bpm: 50 + (i % 20) })),
  heart_rate_variability: [
    { time: "2026-12-17T23:30:00-03:00", rmssd_millis: 40 },
    { time: "2026-12-18T03:30:00-03:00", rmssd_millis: 50 },
    { time: "2026-12-17T15:00:00-03:00", rmssd_millis: 99 }, // afternoon: not part of a night
  ],
};

describe("Health Connect payload", () => {
  test("is told apart from the iPhone Shortcut", () => {
    expect(isHealthConnectPayload(payload)).toBe(true);
    expect(isHealthConnectPayload({ steps: "8432", sleepValues: [] })).toBe(false);
  });

  test("uses the phone's zone, not UTC", () => {
    expect(payloadZone(payload, "America/Sao_Paulo")).toBe(TZ);
    expect(payloadZone({ timezone: "UTC" }, TZ)).toBe(TZ);
    expect(payloadZone({ timezone: "Mars/Base" }, TZ)).toBe(TZ);
  });

  test("reads each day", () => {
    const days = healthConnectDays(payload, TZ);
    expect(days.get("2026-12-16")).toEqual({ steps: 6000, partial: ["steps"] });
    expect(days.get("2026-12-17")).toMatchObject({ steps: 9432, distanceM: 6800, activeKcal: 411 });
    expect(days.get("2026-12-17")?.partial).toBeUndefined();
    const today = days.get("2026-12-18")!;
    // 2h + 1h40 + 3h10 asleep (the 20 min awake left out), from Mi Fitness only.
    expect(today.sleepMin).toBe(410);
    expect(today.sleepStart).toBe("2026-12-18T02:00:00.000Z");
    expect(today.sleepEnd).toBe("2026-12-18T09:10:00.000Z");
    expect(today.steps).toBe(120);
    expect(today.restingHr).toBe(51); // lowest tenth of 60 readings: 50, 50, 50, 51, 51, 51
    expect(today).toMatchObject({ hrv: 45, hrvKind: "rmssd" });
  });

  test("written resting heart rate wins over the readings", () => {
    const days = healthConnectDays({ ...payload, resting_heart_rate: [{ bpm: 58, time: "2026-12-18T06:00:00-03:00" }] }, TZ);
    expect(days.get("2026-12-18")?.restingHr).toBe(58);
  });

  test("batimento só do treino não vira repouso, e o valor errado já salvo sai", () => {
    const at = (h: number, m: number) => `2026-12-26T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00-03:00`;
    const workout = Array.from({ length: 60 }, (_, m) => ({ time: at(18, m), avg: 95 + (m % 40) }));
    const cooling = Array.from({ length: 20 }, (_, m) => ({ time: at(19, m), avg: 92 }));
    const exercise = [{ type: "strength_training", start_time: at(18, 0), end_time: at(19, 0), duration_seconds: 3600 }];
    const app = { app_version: "forma 0.1", exercise };
    const only = healthConnectDays({ ...app, heart_rate: [...workout, ...cooling] }, TZ).get("2026-12-26")!;
    expect(only.restingHr).toBeUndefined();
    const saved = { steps: 100, restingHr: 95, at: 1 };
    expect(mergeHealthDay(saved, only, Date.parse(at(22, 0)))).not.toHaveProperty("restingHr");
    // HC Webhook sends pieces of the day: what was saved may come from readings that are not here.
    const piece = healthConnectDays({ ...app, app_version: "1.9.30", heart_rate: workout }, TZ).get("2026-12-26");
    expect(mergeHealthDay(saved, piece ?? {}, Date.parse(at(22, 0))).restingHr).toBe(95);
    // With the night's readings too, the rest is theirs.
    const night = Array.from({ length: 48 }, (_, i) => ({ time: at(Math.floor(i / 12), (i % 12) * 5), avg: 56 }));
    expect(healthConnectDays({ ...app, heart_rate: [...workout, ...night] }, TZ).get("2026-12-26")?.restingHr).toBe(56);
  });

  test("mostra de onde saiu a conta de cada dia", () => {
    const [d] = dayChecks({
      app_version: "forma 0.1",
      total_calories: [
        { calories: 30, start_time: "2026-12-26T10:00:00-03:00", end_time: "2026-12-26T10:30:00-03:00" },
        { calories: 60, start_time: "2026-12-26T11:00:00-03:00", end_time: "2026-12-26T11:30:00-03:00" },
        { calories: 3800, start_time: "2026-12-26T00:00:00-03:00", end_time: "2026-12-27T00:00:00-03:00" },
      ],
      heart_rate: [{ time: "2026-12-26T18:00:00-03:00", avg: 95 }, { time: "2026-12-26T18:01:00-03:00", avg: 99 }],
    }, TZ, { sex: "m", age: 32, weightKg: 82, heightCm: 178 });
    expect(d).toEqual({ day: "2026-12-26", active: null, night: 0, total: 3800, basal: 1778, pieces: 2, piecesKcal: 90, piecesMin: 60, heart: 2, heartHours: 1 });
  });

  test("takes the night's resting burn out of Mi Fitness's first active calories", () => {
    const info = { sex: "m" as const, age: 32, weightKg: 82, heightCm: 178 }; // 1.778 kcal a day at rest, 518 until 07:00
    const send = (total: number, first: number, data_origin = "com.mi.health") => ({
      app_version: "forma 0.3",
      active_calories: [{ calories: total, start_time: "2026-12-26T00:00:00-03:00", end_time: "2026-12-27T00:00:00-03:00" }],
      active_first: [{ calories: first, start_time: "2026-12-26T06:30:00-03:00", end_time: "2026-12-26T07:00:00-03:00", metadata: { data_origin } }],
    });
    const active = (...a: Parameters<typeof send>) => healthConnectDays(send(...a), TZ, info).get("2026-12-26")!.activeKcal;
    expect(active(2034, 549)).toBe(1516); // Mi Fitness itself showed 1.491
    expect(dayChecks(send(2034, 549), TZ, info)[0]).toMatchObject({ active: 2034, night: 518 });
    expect(active(1494, 9)).toBe(1494);
    expect(active(1800, 350)).toBe(1800); // an early run, no mistake
    expect(active(2034, 549, "android")).toBe(2034);
    expect(healthConnectDays(send(2034, 549), TZ).get("2026-12-26")!.activeKcal).toBe(2034); // no profile, no guess
  });

  test("merges with what was saved", () => {
    const now = Date.parse("2026-12-18T10:00:00Z");
    // A partial total never lowers the saved one; a full-day total replaces it.
    expect(mergeHealthDay({ steps: 8000, at: 1 }, { steps: 6000, partial: ["steps"] }, now).steps).toBe(8000);
    expect(mergeHealthDay({ steps: 8000, at: 1 }, { steps: 7000 }, now).steps).toBe(7000);
    // Steps alone: the band's stride stands in for the distance; a measured one replaces it.
    expect(mergeHealthDay(undefined, { steps: 10000 }, now)).toMatchObject({ distanceM: 5660, distanceEst: true });
    expect(mergeHealthDay({ steps: 10000, distanceM: 5660, distanceEst: true, at: 1 }, { distanceM: 7000 }, now)).toMatchObject({ distanceM: 7000, distanceEst: false });
    // A sleep typed in the app stays.
    expect(mergeHealthDay({ sleepMin: 400, sleepManual: true, at: 0 }, { sleepMin: 300 }, now).sleepMin).toBe(400);
    // Resting rate worked out again the same day keeps the lower one.
    expect(mergeHealthDay({ restingHr: 55, at: now - 3600_000 }, { restingHr: 61 }, now).restingHr).toBe(55);
  });

  test("answers one line per day", () => {
    const text = healthConnectSummary(healthConnectDays(payload, TZ));
    expect(text).toContain("forma recebeu 18/12: sono 6h50");
    expect(text).toContain("9.432 passos");
  });
});

describe("calorias quando a pulseira só manda o total (Mi Fitness)", () => {
  const info = { sex: "m" as const, age: 32, weightKg: 82, heightCm: 178 };
  const basal = 10 * 82 + 6.25 * 178 - 5 * 32 + 5; // 1777,5 kcal/dia

  test("dia inteiro: total menos o repouso", async () => {
    const { healthConnectDays } = await import("../strava-worker/src/health-connect");
    const days = healthConnectDays({ app_version: "x", total_calories: [{ calories: 2600, start_time: "2026-12-19T00:00:00-03:00", end_time: "2026-12-20T00:00:00-03:00" }] }, TZ, info);
    expect(days.get("2026-12-19")).toEqual({ activeKcal: Math.round(2600 - basal) });
  });

  test("hoje até agora: repouso só das horas cobertas, e não abaixa o que já foi salvo", async () => {
    const { healthConnectDays } = await import("../strava-worker/src/health-connect");
    const days = healthConnectDays({ app_version: "x", total_calories: [{ calories: 1000, start_time: "2026-12-20T00:00:00-03:00", end_time: "2026-12-20T09:00:00-03:00" }] }, TZ, info);
    expect(days.get("2026-12-20")).toEqual({ activeKcal: Math.round(1000 - basal * 9 / 24), partial: ["activeKcal"] });
  });

  test("calorias ativas da pulseira ganham do cálculo", async () => {
    const { healthConnectDays } = await import("../strava-worker/src/health-connect");
    const days = healthConnectDays({
      app_version: "x",
      active_calories: [{ calories: 500, start_time: "2026-12-19T00:00:00-03:00", end_time: "2026-12-20T00:00:00-03:00" }],
      total_calories: [{ calories: 2600, start_time: "2026-12-19T00:00:00-03:00", end_time: "2026-12-20T00:00:00-03:00" }],
    }, TZ, info);
    expect(days.get("2026-12-19")?.activeKcal).toBe(500);
  });

  test("sem perfil e sem taxa basal, não inventa", async () => {
    const { healthConnectDays } = await import("../strava-worker/src/health-connect");
    const days = healthConnectDays({ app_version: "x", total_calories: [{ calories: 2600, start_time: "2026-12-19T00:00:00-03:00", end_time: "2026-12-20T00:00:00-03:00" }] }, TZ);
    expect(days.size).toBe(0);
  });

  test("treino: pelo batimento médio quando as calorias não dão para localizar", async () => {
    const { exerciseActivities, heartRateKcal } = await import("../strava-worker/src/health-connect");
    // 60 min a 130 bpm, homem de 82 kg e 32 anos: ~10,3 kcal/min brutas menos ~1,2 de repouso.
    expect(heartRateKcal(130, 60, info, basal)).toBe(Math.round(((-55.0969 + 0.6309 * 130 + 0.1988 * 82 + 0.2017 * 32) / 4.184 - basal / 1440) * 60));
    const [w] = exerciseActivities({
      app_version: "x",
      exercise: [{ type: "81", start_time: "2026-12-19T20:00:00-03:00", end_time: "2026-12-19T21:00:00-03:00", duration_seconds: 3600, avg_heart_rate_bpm: 130 }],
      total_calories: [{ calories: 2600, start_time: "2026-12-19T00:00:00-03:00", end_time: "2026-12-20T00:00:00-03:00" }],
    }, TZ, info);
    expect(w!.kcal).toBe(heartRateKcal(130, 60, info, basal));
    // Sem perfil: sem calorias.
    expect(exerciseActivities({ app_version: "x", exercise: [{ type: "81", start_time: "2026-12-19T20:00:00-03:00", end_time: "2026-12-19T21:00:00-03:00", duration_seconds: 3600, avg_heart_rate_bpm: 130 }] }, TZ)[0]!.kcal).toBeNull();
  });
});
