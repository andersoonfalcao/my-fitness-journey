import { mealSlot, type FoodEntry } from "./store";
import { addDays } from "./insights";

/**
 * Jornada (2026-12-12): the level, XP and streak in the header. Everything comes from what the person already logs,
 * nothing is stored but the food XP of past months (the food log is read two months at a time).
 *
 * XP: each gym workout 50 · each day with cardio only 30 · each weigh-in 10 · each day with food logged 10 (+10 with
 * three meals or more) · each achievement won 100 · each mobility/stretching routine done 15. Every 1,000 XP is a level.
 */
export const JOURNEY_KEY = "forma.journey";
export type JourneyStore = { food: Record<string, number> };

export const XP = { workout: 50, cardio: 30, weighIn: 10, foodDay: 10, fullDay: 10, achievement: 100, mobility: 15 } as const;
export const LEVEL_XP = 1000;

/** Name of each stage of the journey, by level. */
export function levelName(level: number) {
  if (level <= 1) return "Iniciante";
  if (level === 2) return "Em ritmo";
  if (level <= 4) return "Constante";
  if (level <= 7) return "Dedicado";
  if (level <= 11) return "Atleta";
  return "Elite";
}

/** XP of the food logged in one month: per day logged, plus a bonus for the days with three meals or more. */
export function foodXp(foods: FoodEntry[]) {
  const slots = new Map<string, Set<string>>();
  for (const f of foods) {
    const set = slots.get(f.date) ?? new Set<string>();
    const slot = mealSlot(f);
    if (slot) set.add(slot);
    slots.set(f.date, set);
  }
  let xp = 0;
  for (const set of slots.values()) xp += XP.foodDay + (set.size >= 3 ? XP.fullDay : 0);
  return xp;
}

export type JourneyInput = {
  workoutDates: string[];
  trainedDates: string[];
  weighIns: number;
  /** Food XP per month ("YYYY-MM"). */
  food: Record<string, number>;
  achievementsWon: number;
  /** Mobility and stretching routines done. */
  mobility?: number;
};

export function journey(x: JourneyInput) {
  const gym = new Set(x.workoutDates);
  const cardioOnly = new Set(x.trainedDates.filter((d) => !gym.has(d))).size;
  const xp = x.workoutDates.length * XP.workout + cardioOnly * XP.cardio + x.weighIns * XP.weighIn
    + Object.values(x.food).reduce((a, b) => a + b, 0) + x.achievementsWon * XP.achievement + (x.mobility ?? 0) * XP.mobility;
  const level = Math.floor(xp / LEVEL_XP) + 1;
  return { xp, level, name: levelName(level), inLevel: xp % LEVEL_XP, toNext: LEVEL_XP - (xp % LEVEL_XP) };
}

/**
 * Days in a row with something logged (food, weight or training), counting back from today. A today with nothing yet
 * doesn't break it: the streak is the one up to yesterday until the day ends.
 */
export function streak(active: Set<string>, date: string) {
  let day = active.has(date) ? date : addDays(date, -1);
  let n = 0;
  while (active.has(day)) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}
