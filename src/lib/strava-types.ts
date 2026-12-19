// The shape of a synced Strava activity, kept apart from strava.ts (which talks to Firebase) so pure code, such as the
// running coach and the Worker, can use it without pulling in the browser app.
import type { CardioRecord } from "./cardio-core";

/** The app's Cloudflare Worker (strava-worker/): Strava, Health, notifications, backup and error reports. */
export const STRAVA_WORKER = "https://forma-strava.newave.workers.dev";

export type StravaActivity = {
  id: number;
  name: string;
  sport: string;
  date: string;
  start: string;
  distanceM: number;
  movingS: number;
  /** Strava's average cadence (for runs and walks, steps per minute of one foot); missing in activities synced before 2026-10-10. */
  cadence?: number | null;
  elevationM: number;
  avgHr: number | null;
  maxHr: number | null;
  kcal: number | null;
  /** "band": a workout the Mi Band recorded, read from Health Connect (Mi Fitness) instead of Strava; its id is negative. */
  source?: "band";
  /** The cardio started in the app that is this same activity (src/lib/cardio.ts): treadmill speed and incline live here. */
  app?: CardioRecord | undefined;
};

/** Strava sport types in Portuguese. */
const SPORTS: Record<string, string> = {
  Run: "Corrida", TrailRun: "Corrida em trilha", VirtualRun: "Corrida indoor", Ride: "Pedal", MountainBikeRide: "Mountain bike",
  GravelRide: "Pedal gravel", VirtualRide: "Pedal indoor", EBikeRide: "Bike elétrica", Walk: "Caminhada", Hike: "Trilha",
  Swim: "Natação", WeightTraining: "Musculação", Workout: "Treino", Yoga: "Yoga", Crossfit: "Crossfit", Elliptical: "Elíptico",
  StairStepper: "Escada", Rowing: "Remo", Soccer: "Futebol", Tennis: "Tênis", Pilates: "Pilates", HighIntensityIntervalTraining: "HIIT",
};
export const sportLabel = (sport: string) => SPORTS[sport] ?? sport;

/** Two records of one workout (Mi Fitness sends it to Strava and to Health Connect) start within this of each other. */
const SAME_WORKOUT_MS = 3 * 60_000;
const sameWorkout = (a: StravaActivity, b: StravaActivity) => Math.abs(Date.parse(a.start) - Date.parse(b.start)) <= SAME_WORKOUT_MS;

/**
 * Adds new activities to a month's list without doubling a workout: a Strava activity replaces the band's copy
 * of the same workout (Strava has more detail), and a band workout is added only when no record of it exists.
 * Returns the sorted list and how many workouts are new.
 */
export function mergeActivities(current: StravaActivity[], fresh: StravaActivity[]): { list: StravaActivity[]; added: number; changed: boolean } {
  let list = [...current];
  let added = 0;
  let changed = false;
  for (const a of fresh) {
    const same = list.find((x) => x.id === a.id);
    if (same) {
      // The band's workout sent again can bring what the first send lacked (its calories, once the band wrote them).
      if (a.source === "band" && same.source === "band" && a.kcal !== null && same.kcal === null) {
        list = list.map((x) => (x === same ? { ...a, app: same.app } : x));
        changed = true;
      }
      continue;
    }
    if (a.source === "band") {
      if (list.some((x) => sameWorkout(x, a))) continue;
      list.push(a);
      added++;
      changed = true;
      continue;
    }
    const copies = list.filter((x) => x.source === "band" && sameWorkout(x, a));
    if (copies.length) list = list.filter((x) => !copies.includes(x));
    else added++;
    changed = true;
    // A cardio from the app already joined to the band's copy stays with the workout.
    list.push(copies[0]?.app ? { ...a, app: copies[0].app } : a);
  }
  return { list: list.sort((x, y) => x.start.localeCompare(y.start)), added, changed };
}
