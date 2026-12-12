import { readCloudOnce, writeCloudMany } from "./cloud-store";
import { sportLabel, stravaKey, type StravaActivity } from "./strava";
import { cardioKey, cardioLabel, isCardio, joinCardio, type CardioRecord } from "./cardio-core";

export * from "./cardio-core";

/**
 * Cardio done on each date, by name ("Esteira", "Corrida"): Strava activities plus the cardio still waiting for one.
 * A day with cardio counts as a training day even with no gym workout.
 */
export function cardioByDate(strava: StravaActivity[], waiting: CardioRecord[]) {
  const days: Record<string, string[]> = {};
  for (const a of strava) if (isCardio(a)) (days[a.date] ??= []).push(a.app ? cardioLabel(a.app) : sportLabel(a.sport));
  for (const c of waiting) (days[c.date] ??= []).push(cardioLabel(c));
  return days;
}

/** Joins the month's waiting cardio with Strava activities already stored (a cardio finished after Strava arrived). */
export async function joinStoredCardio(uid: string, date: string) {
  const [cardio, strava] = await Promise.all([
    readCloudOnce<CardioRecord[]>(uid, cardioKey(date), []),
    readCloudOnce<StravaActivity[]>(uid, stravaKey(date), []),
  ]);
  const { activities, waiting, joined } = joinCardio(cardio, strava);
  if (joined) writeCloudMany(uid, [[stravaKey(date), activities], [cardioKey(date), waiting]]);
  return joined;
}

