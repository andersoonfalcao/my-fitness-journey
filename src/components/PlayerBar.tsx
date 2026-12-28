import { type ReactNode, useEffect, useState } from "react";
import { Music, Pause, Play, SkipBack, SkipForward } from "lucide-react";

export type PlayerAction = "play" | "pause" | "next" | "previous";
type Timed = { playing: boolean; progressMs: number; durationMs: number; at: number };

/** Progress of the song, moving each second between two readings. */
export function useProgress(now: Timed | null | undefined) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!now?.playing) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [now]);
  if (!now?.durationMs) return 0;
  const ms = now.progressMs + (now.playing ? Date.now() - now.at : 0);
  return Math.min(1, ms / now.durationMs);
}

/** The workout's mini player, the same for Spotify and YouTube Music: cover, song, previous/play/next. */
export function PlayerBar({ title, subtitle, image, playing, busy = false, controls, progress, openLabel, onOpen, onAct, className = "", children }: {
  title?: string | undefined; subtitle: string; image: string | null; playing: boolean; busy?: boolean; controls: boolean; progress: number;
  openLabel: string; onOpen: () => void; onAct: (action: PlayerAction) => void; className?: string; children?: ReactNode;
}) {
  const side = "grid h-11 w-10 place-items-center rounded-full text-muted-foreground hover:text-foreground disabled:opacity-50";
  return (
    <div className={`relative overflow-hidden rounded-2xl bg-surface-2 ${className}`}>
      <div className="flex items-center gap-2 py-1.5 pl-1.5 pr-1">
        <button type="button" onClick={onOpen} className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl text-left pressable" aria-label={openLabel}>
          {image
            ? <img src={image} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
            : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface-3 text-muted-foreground"><Music className="h-5 w-5" aria-hidden /></span>}
          <span className="min-w-0 flex-1">
            {title && <span className="block truncate text-sm font-semibold">{title}</span>}
            <span className={`block truncate text-muted-foreground ${title ? "text-xs" : "text-sm"}`}>{subtitle}</span>
          </span>
        </button>
        {controls && (
          <div className="flex shrink-0 items-center">
            <button type="button" disabled={busy} onClick={() => onAct("previous")} aria-label="Música anterior" className={side}><SkipBack className="h-5 w-5" /></button>
            <button type="button" disabled={busy} onClick={() => onAct(playing ? "pause" : "play")} aria-label={playing ? "Pausar" : "Tocar"}
              className="grid h-11 w-11 place-items-center rounded-full bg-foreground text-background disabled:opacity-50">{playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-px" />}</button>
            <button type="button" disabled={busy} onClick={() => onAct("next")} aria-label="Próxima música" className={side}><SkipForward className="h-5 w-5" /></button>
          </div>
        )}
      </div>
      {progress > 0 && <div className="absolute inset-x-0 bottom-0 h-0.5 bg-surface-3" aria-hidden><div className="h-full bg-brand transition-[width] duration-1000 ease-linear" style={{ width: `${progress * 100}%` }} /></div>}
      {children}
    </div>
  );
}
