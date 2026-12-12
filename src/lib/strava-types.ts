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
