import { useEffect, useState } from "react";

export function formatDuration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${String(m).padStart(2, "0")}:${s}`;
}

/** `pausedMs`: time the workout spent closed by mistake before being resumed; it does not count. */
export function WorkoutClock({ startedAt, pausedMs = 0, className }: { startedAt: number; pausedMs?: number | undefined; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return <div className={className} role="timer" aria-label="Tempo de treino">{formatDuration(now - startedAt - pausedMs)}</div>;
}
