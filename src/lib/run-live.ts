import type { RunWorkout, Zone } from "./running";
import { today } from "./store";

/**
 * The guided run in progress, on this device only: it survives a reload or the phone closing the page, and only
 * "Concluir treino" removes it. Kept apart from RunCoach so the app shell can bring the person back to it.
 */
export const LIVE_KEY = "forma.run.live";
export type LiveRun = {
  date: string; workoutDate: string; banked: number; resumedAt: number | null; index: number; segStart: number;
  adj: Partial<Record<Zone, number>>; treadmill: boolean; totalM: number; zoneTime: Partial<Record<Zone, number>>;
  /** The workout as it was when started, so a plan edited meanwhile doesn't lose the run. */
  workout?: RunWorkout;
};
export const clearLive = () => { try { localStorage.removeItem(LIVE_KEY); } catch { /* private mode */ } };
/** The run of today, if one was started and not concluded. A run from an earlier day is no longer resumed. */
export function readLive(): LiveRun | null {
  try {
    const live = JSON.parse(localStorage.getItem(LIVE_KEY) ?? "null") as LiveRun | null;
    return live && live.date === today() ? live : null;
  } catch { return null; }
}
