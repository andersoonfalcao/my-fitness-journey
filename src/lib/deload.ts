import type { HealthMonth } from "./health";
import { addDays, overreach, weekStreak } from "./insights";
import type { PlanDay } from "./plan";
import { fmtKm, type Paces, type RunStep, type RunWeek, type RunWorkout } from "./running";
import type { LoadEntry } from "./store";

/**
 * Semana leve (deload): when several signs of accumulated fatigue add up, the coach offers one lighter week.
 * Fewer sets with the same load and 2 reps in reserve; runs only easy. It ends by itself after 7 days.
 */
export const DELOAD_KEY = "forma.deload";
export type Deload = {
  /** The light week, first and last day (inclusive). */
  start?: string;
  end?: string;
  reasons?: string[];
  /** "Agora não": no new offer for a week. */
  dismissedAt?: string;
};

export const DELOAD_DAYS = 7;
/** A deload less than 3 weeks ago means the signs are not about a long block. */
const COOLDOWN_DAYS = 21;
const SNOOZE_DAYS = 7;
const POOR_NIGHT_MIN = 390;
/** Weeks in a row on plan after which a light week is due anyway (4–8 is the usual range). */
const BLOCK_WEEKS = 6;
export const DELOAD_RIR = 2;

export const deloadSets = (sets: number) => Math.max(1, Math.round(sets * 0.6));

export const activeDeload = (d: Deload | null | undefined, today: string) =>
  !!d?.start && !!d.end && today >= d.start && today <= d.end;

/** Exercises whose best load of the last 2 weeks is not above the best of the 2 weeks before. */
export function stalledLifts(loads: LoadEntry[], today: string): string[] {
  const recentFrom = addDays(today, -14), olderFrom = addDays(today, -28);
  const by = new Map<string, { recent: number[]; older: number[] }>();
  for (const l of loads) {
    if (l.date < olderFrom || l.date > today || !(l.kg > 0)) continue;
    const e = by.get(l.exerciseId) ?? { recent: [], older: [] };
    (l.date >= recentFrom ? e.recent : e.older).push(l.kg);
    by.set(l.exerciseId, e);
  }
  return [...by].filter(([, e]) => e.recent.length >= 2 && e.older.length >= 1 && Math.max(...e.recent) <= Math.max(...e.older))
    .sort((a, b) => Math.max(...b[1].recent) - Math.max(...a[1].recent))
    .map(([id]) => id);
}

const list = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : names[0] ?? "";

/**
 * Why a light week would help now, or null. One strong sign (resting heart rate high for days, a week without
 * rest) is enough; otherwise it takes two of: short sleep, HRV down, loads stalled, a long block without a break.
 */
export function deloadReasons(input: {
  health: HealthMonth; trained: Iterable<string>; loads: LoadEntry[]; planned: number; today: string;
  deload: Deload | null; name: (exId: string) => string;
}): string[] | null {
  const { health, loads, planned, today, deload, name } = input;
  const trained = [...input.trained];
  if (activeDeload(deload, today)) return null;
  if (deload?.end && addDays(deload.end, COOLDOWN_DAYS) > today) return null;
  if (deload?.dismissedAt && addDays(deload.dismissedAt, SNOOZE_DAYS) > today) return null;

  const strong: string[] = [];
  const weak: string[] = [];
  const over = overreach(health, trained, today);
  if (over?.kind === "batimento") strong.push(`Batimento em repouso ${over.above} acima do seu normal há 3 dias`);
  if (over?.kind === "sem-descanso") strong.push(`${over.days} dias seguidos de treino, sem descanso`);

  const nights = Array.from({ length: 7 }, (_, i) => health[addDays(today, -i)]?.sleepMin).filter((n): n is number => n !== undefined);
  const short = nights.filter((n) => n < POOR_NIGHT_MIN).length;
  if (short >= 4) weak.push(`Sono abaixo de 6h30 em ${short} das últimas ${nights.length} noites`);

  // Only readings on the same scale as the latest (SDNN from the iPhone, RMSSD from Android's Health Connect).
  const kind = Array.from({ length: 17 }, (_, i) => health[addDays(today, -i)]).find((d) => d?.hrv !== undefined)?.hrvKind;
  const hrv = (from: number, days: number) => Array.from({ length: days }, (_, i) => health[addDays(today, -(from + i))]).filter((d) => d?.hrv !== undefined && d.hrvKind === kind).map((d) => d!.hrv!);
  const recent = hrv(0, 3), normal = hrv(3, 14);
  if (recent.length >= 2 && normal.length >= 5) {
    const avg = (xs: number[]) => xs.reduce((s, n) => s + n, 0) / xs.length;
    const drop = Math.round((1 - avg(recent) / avg(normal)) * 100);
    if (drop >= 10) weak.push(`HRV ${drop}% abaixo do seu normal nos últimos dias`);
  }

  const stalled = stalledLifts(loads, today);
  if (stalled.length >= 2) weak.push(`Carga parada há 2 semanas no ${list(stalled.slice(0, 2).map(name).map((n) => n.toLowerCase()))}`);

  const streak = weekStreak(trained, planned, today);
  const sinceLast = deload?.end ? Math.floor((Date.parse(today) - Date.parse(deload.end)) / 86_400_000 / 7) : Infinity;
  if (streak >= BLOCK_WEEKS && sinceLast >= BLOCK_WEEKS) weak.push(`${streak} semanas seguidas de treino sem uma semana leve`);

  if (strong.length) return [...strong, ...weak];
  return weak.length >= 2 ? weak : null;
}

export const startDeload = (reasons: string[], today: string): Deload => ({ start: today, end: addDays(today, DELOAD_DAYS - 1), reasons });

/** A workout day during the light week: fewer sets, the same exercises and loads (the banner asks for 2 reps in reserve). */
export function deloadDay(day: PlanDay): PlanDay {
  return { ...day, items: day.items.map((it) => ({ ...it, sets: deloadSets(it.sets) })) };
}

/** Total sets of a day, before and during the light week (the card shows "18 → 11"). */
export const setsOf = (day: PlanDay, light = false) => day.items.reduce((s, it) => s + (light ? deloadSets(it.sets) : it.sets), 0);

/** Runs inside the light week become easy, about 70% of the distance; a race stays as it is. */
export function deloadRuns(plan: RunWeek[], deload: Deload | null, paces: Paces): RunWeek[] {
  if (!deload?.start || !deload.end) return plan;
  const { start, end } = deload;
  const easy = (w: RunWorkout): RunWorkout => {
    if (w.date < start || w.date > end || w.kind === "race" || w.kind === "runwalk") return w;
    const km = Math.max(2, Math.round(w.km * 0.7 * 2) / 2);
    const steps: RunStep[] = [{ label: "Corrida leve", detail: "Semana leve: dá pra conversar sem ofegar", zone: "E", km }];
    return { ...w, kind: "easy", zone: "E", km, steps, minutes: Math.round((km * (paces.E + paces.easySlow)) / 2 / 60),
      title: `Leve ${fmtKm(km)}`, why: "Semana leve: menos volume e nada de intensidade, para o corpo absorver o treino das últimas semanas." };
  };
  return plan.map((week) => ({ ...week, workouts: week.workouts.map(easy) }));
}
