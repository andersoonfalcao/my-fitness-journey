// Running coach maths (src/lib/running.ts): VDOT, paces, the plan and matching Strava runs to it.
import { describe, expect, test } from "bun:test";
import {
  addDays, buildPlan, estimateVdot, formatPace, matchWeek, mondayOf, runPerformance, moveWorkout, pacesFor, planLength, RUN_GOALS,
  setWeekdays, vdotForPace, vdotOf, weekdaysFor, type RunPlanConfig,
} from "@/lib/running";
import type { StravaActivity } from "@/lib/strava";

const run = (over: Partial<StravaActivity>): StravaActivity => ({
  id: Math.floor(Math.random() * 1e9), name: "Corrida", sport: "Run", date: "2026-12-01", start: "2026-12-01T06:00:00Z",
  distanceM: 5000, movingS: 1800, elevationM: 20, avgHr: null, maxHr: null, kcal: null, ...over,
});

const config = (over: Partial<RunPlanConfig> = {}): RunPlanConfig => ({
  goal: "10k", days: 3, raceDate: null, start: "2026-12-07", vdot: 33, startKm: 12, createdAt: 0, ...over,
});

describe("datas", () => {
  test("addDays atravessa mês e ano", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  test("mondayOf volta para a segunda", () => {
    expect(mondayOf("2026-12-12")).toBe("2026-12-07"); // sábado
    expect(mondayOf("2026-12-13")).toBe("2026-12-07"); // domingo
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
  });
});

describe("VDOT de Daniels", () => {
  test("5 km em 30:40 dá VDOT 30 (tabela de Daniels)", () => {
    expect(vdotOf(5000, 30 * 60 + 40)).toBeCloseTo(30, 0);
  });
  test("mais rápido dá VDOT maior", () => {
    expect(vdotOf(5000, 25 * 60)).toBeGreaterThan(vdotOf(5000, 30 * 60));
  });
  test("ritmos ficam na ordem leve > maratona > limiar > intervalado > repetição", () => {
    const p = pacesFor(40);
    expect(p.easySlow).toBeGreaterThan(p.E);
    expect(p.E).toBeGreaterThan(p.M);
    expect(p.M).toBeGreaterThan(p.HM);
    expect(p.HM).toBeGreaterThan(p.T);
    expect(p.T).toBeGreaterThan(p.I);
    expect(p.I).toBeGreaterThan(p.R);
  });
  test("vdotForPace devolve o VDOT cujo ritmo é o pedido", () => {
    const p = pacesFor(36);
    expect(vdotForPace("T", p.T)).toBeCloseTo(36, 0);
    expect(vdotForPace("I", p.I)).toBeCloseTo(36, 0);
  });
  test("formatPace", () => {
    expect(formatPace(330)).toBe("5:30");
    expect(formatPace(359.6)).toBe("6:00");
  });
});

describe("estimateVdot", () => {
  const today = "2026-12-12";
  test("usa a melhor corrida de rua de 3 km ou mais nas últimas 8 semanas", () => {
    const best = run({ date: "2026-12-01", distanceM: 5000, movingS: 28 * 60 });
    const slower = run({ date: "2026-12-05", distanceM: 5000, movingS: 31 * 60 });
    expect(estimateVdot([slower, best], today)?.activity).toBe(best);
  });
  test("ignora esteira sem elevação, corrida virtual, curtas e antigas", () => {
    const ignored = [
      run({ elevationM: 0, movingS: 20 * 60 }),
      run({ sport: "VirtualRun", movingS: 20 * 60 }),
      run({ distanceM: 2500, movingS: 10 * 60 }),
      run({ date: "2026-10-01", movingS: 20 * 60 }),
    ];
    expect(estimateVdot(ignored, today)).toBeNull();
  });
});

describe("plano", () => {
  test("cada objetivo sem prova tem a duração do método mais as semanas de base", () => {
    for (const goal of RUN_GOALS) {
      const weeks = buildPlan(config({ goal: goal.id, startKm: 60 }));
      expect(weeks.length).toBe(planLength(config({ goal: goal.id, startKm: 60 })));
      expect(weeks.length).toBe(goal.weeks);
    }
  });
  test("pouco volume acrescenta semanas de base", () => {
    expect(planLength(config({ startKm: 0 }))).toBeGreaterThan(planLength(config({ startKm: 60 })));
  });
  test("com data de prova, o plano termina na semana da prova", () => {
    const weeks = buildPlan(config({ raceDate: "2027-03-07" }));
    const last = weeks.at(-1)!;
    expect("2027-03-07" >= last.start && "2027-03-07" < addDays(last.start, 7)).toBe(true);
  });
  test("cada semana tem um treino por dia de corrida, em dias diferentes, dentro da semana", () => {
    for (const days of [3, 4, 5]) {
      for (const week of buildPlan(config({ days, startKm: 30 }))) {
        const dates = week.workouts.map((w) => w.date);
        expect(new Set(dates).size).toBe(dates.length);
        expect(dates.length).toBe(days);
        for (const d of dates) expect(d >= week.start && d < addDays(week.start, 7)).toBe(true);
      }
    }
  });
  test("o volume não sobe mais de 10% de uma semana normal para a outra (com folga de arredondamento)", () => {
    const weeks = buildPlan(config({ startKm: 20 }));
    for (let i = 1; i < weeks.length; i++) {
      const prev = weeks[i - 1]!, cur = weeks[i]!;
      if (prev.lighter || cur.lighter || !prev.km) continue;
      expect(cur.km).toBeLessThanOrEqual(prev.km * 1.1 + 1.5);
    }
  });
  test("o longão cai no último dia de corrida da semana", () => {
    for (const week of buildPlan(config({ days: 4, startKm: 30 }))) {
      const long = week.workouts.find((w) => w.kind === "long");
      if (long) expect(long.date).toBe(week.workouts.at(-1)!.date);
    }
  });
});

describe("mudar dia", () => {
  test("move um treino para um dia livre e volta ao original", () => {
    const c = config();
    const week = buildPlan(c)[0]!;
    const w = week.workouts[0]!;
    const free = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(week.start, i)).find((d) => !week.workouts.some((x) => x.date === d))!;
    const moved = moveWorkout(c, w, free);
    const after = buildPlan(moved)[0]!.workouts.find((x) => x.planned === w.date)!;
    expect(after.date).toBe(free);
    expect(buildPlan(moveWorkout(moved, after, w.date))[0]!.workouts.some((x) => x.planned)).toBe(false);
  });
  test("não põe dois treinos no mesmo dia", () => {
    const c = config();
    const week = buildPlan(c)[0]!;
    const [a, b] = week.workouts;
    const moved = buildPlan(moveWorkout(c, a!, b!.date))[0]!;
    expect(new Set(moved.workouts.map((w) => w.date)).size).toBe(moved.workouts.length);
  });
  test("setWeekdays vale da semana escolhida em diante", () => {
    const c = setWeekdays(config(), [0, 2, 5], "2026-12-16");
    expect(weekdaysFor(c, "2026-12-07", 3)).toEqual([1, 3, 6]);
    expect(weekdaysFor(c, "2026-12-14", 3)).toEqual([0, 2, 5]);
  });
});

describe("matchWeek (corridas do Strava no plano)", () => {
  const c = config({ start: "2026-11-30" });
  const week = buildPlan(c)[0]!;
  const p = pacesFor(c.vdot);
  const [w1, w2] = week.workouts;
  test("corrida no mesmo dia com 80% da distância conta como feita", () => {
    const m = matchWeek(week, [run({ date: w1!.date, distanceM: w1!.km * 1000 * 0.85, movingS: 2000 })], "2026-12-12", p);
    expect(m[0]!.status).toBe("done");
  });
  test("corrida no dia do treino conta como feita mesmo diferente do plano (teste de 5 km)", () => {
    const m = matchWeek(week, [run({ date: w1!.date, distanceM: w1!.km * 1000 * 0.5, movingS: 1200 })], "2026-12-12", p);
    expect(m[0]!.status).toBe("done");
  });
  test("corrida de outro dia com menos de 80% fica parcial", () => {
    const m = matchWeek(week, [run({ date: addDays(w2!.date, 1), distanceM: w2!.km * 1000 * 0.5, movingS: 1200 })], "2026-12-12", p);
    expect(m[1]!.status).toBe("partial");
  });
  test("corrida em outro dia vai para o treino aberto mais próximo", () => {
    const m = matchWeek(week, [run({ date: addDays(w2!.date, 1), distanceM: 20000, movingS: 7000 })], "2026-12-12", p);
    expect(m[1]!.activity).not.toBeNull();
  });
  test("sem corrida: passado é perdido, futuro é planejado", () => {
    const m = matchWeek(week, [], w2!.date, p);
    expect(m[0]!.status).toBe("missed");
    expect(m[1]!.status).toBe("today");
    expect(m.at(-1)!.status).toBe("planned");
  });
});

describe("runPerformance (desempenho da corrida do Strava)", () => {
  test("5 km: tempo, melhor anterior e VDOT", () => {
    const before = run({ id: 1, date: "2026-11-20", start: "2026-11-20T06:00:00Z", distanceM: 5010, movingS: 1694 });
    const now = run({ id: 2, date: "2026-12-13", start: "2026-12-13T06:00:00Z", distanceM: 5000, movingS: 1650 });
    const perf = runPerformance(now, null, [before, now]);
    expect(perf.fiveK).toBe(1650);
    expect(Math.round(perf.bestFiveK!)).toBe(1691);
    expect(perf.vdot).toBeGreaterThan(30);
    expect(perf.plannedKm).toBeNull();
  });
  test("corrida curta não tem 5 km e mostra a distância planejada que substituiu", () => {
    const c = config({ start: "2026-11-30" });
    const w = buildPlan(c)[0]!.workouts[0]!;
    const perf = runPerformance(run({ distanceM: 2000, movingS: 700 }), w, []);
    expect(perf.fiveK).toBeNull();
    expect(perf.plannedKm).toBe(w.km);
  });
});
