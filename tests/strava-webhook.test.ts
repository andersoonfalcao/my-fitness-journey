// Strava webhook (strava-worker/src/strava-webhook.ts): the activity shape and the notice a new activity sends.
import { describe, expect, mock, test } from "bun:test";
import { buildPlan, type RunPlanConfig } from "@/lib/running";

mock.module("cloudflare:workers", () => ({ DurableObject: class {} }));
const { noticeFor, toAppActivity } = await import("../strava-worker/src/strava-webhook");

const plan: RunPlanConfig = { goal: "10k", days: 3, raceDate: null, start: "2026-11-30", vdot: 33, startKm: 12, createdAt: 0 };
const first = buildPlan(plan)[0]!.workouts[0]!;

const api = (over: Record<string, unknown> = {}) => ({
  id: 1, name: "Corrida matinal", sport_type: "Run", start_date: `${first.date}T09:00:00Z`, start_date_local: `${first.date}T06:00:00Z`,
  distance: first.km * 1000, moving_time: 1800, total_elevation_gain: 12, average_heartrate: 151.4, ...over,
});

describe("toAppActivity", () => {
  test("usa a data local e arredonda", () => {
    const a = toAppActivity(api({ distance: 5241.7, calories: 0, kilojoules: 312.6 }));
    expect(a.date).toBe(first.date);
    expect(a.distanceM).toBe(5242);
    expect(a.avgHr).toBe(151);
    expect(a.kcal).toBe(313);
  });
});

describe("noticeFor", () => {
  test("corrida que completa o treino do plano diz qual foi", () => {
    const a = toAppActivity(api());
    const m = noticeFor(a, plan, [a], first.date)!;
    expect(m.title).toBe("Corrida registrada pelo Strava");
    expect(m.body).toContain(`${first.title}: feito`);
    expect(m.url).toBe("/treinos?aba=corrida");
  });
  test("corrida diferente no dia do treino também conta como feita", () => {
    const a = toAppActivity(api({ distance: first.km * 400 }));
    expect(noticeFor(a, plan, [a], first.date)!.body).toContain(`${first.title}: feito`);
  });
  test("5 km no dia do treino diz o tempo dos 5 km", () => {
    const a = toAppActivity(api({ distance: 5000, moving_time: 1650 }));
    expect(noticeFor(a, plan, [a], first.date)!.body).toContain("5 km em 27:30.");
  });
  test("sem plano de corrida só diz a distância e o ritmo", () => {
    const a = toAppActivity(api({ distance: 5000, moving_time: 1800 }));
    expect(noticeFor(a, null, [a], first.date)!.body).toBe("5,00 km em 30:00 a 6:00/km. Já está no forma.");
  });
  test("outro esporte usa o nome em português", () => {
    const a = toAppActivity(api({ sport_type: "Ride", distance: 20000, moving_time: 3600 }));
    expect(noticeFor(a, plan, [a], first.date)!.title).toBe("Pedal registrado pelo Strava");
  });
  test("musculação da pulseira não gera aviso", () => {
    expect(noticeFor(toAppActivity(api({ sport_type: "WeightTraining" })), plan, [], first.date)).toBeNull();
  });
});
