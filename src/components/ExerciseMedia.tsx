import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Pause, Play, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PHOTO_CREDIT, photosFor } from "@/lib/exercise-photos";
import { VIDEO_CREDIT, VIDEO_PREF_KEY, videoFor } from "@/lib/exercise-videos";
import type { Exercise } from "@/lib/exercises";
import { cn } from "@/lib/utils";

type ExerciseMediaProps = {
  exercise: Exercise;
  compact?: boolean;
  className?: string;
  /** Makes the media open the exercise details (kept as a sibling of the play button, never wrapping it). */
  onOpen?: () => void;
  /** Fills its box edge to edge (focus mode's header picture): cropped, credits moved to the top left. */
  fill?: boolean;
};

export function ExerciseMedia({ exercise, compact = false, className, onOpen, fill = false }: ExerciseMediaProps) {
  const photos = photosFor(exercise.id);
  const video = compact ? undefined : videoFor(exercise.id);
  const [wantVideo, setWantVideo] = useState(() => { try { return localStorage.getItem(VIDEO_PREF_KEY) === "1"; } catch { return false; } });
  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (photos && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercise.id]);

  // Start and end photos alternate like a slow repetition.
  useEffect(() => {
    if (!photos || !playing) return;
    const id = setInterval(() => setFrame((f) => 1 - f), 1300);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercise.id, playing]);

  const openButton = onOpen && (
    <button type="button" onClick={onOpen} aria-label={`Ver detalhes de ${exercise.name}`} className="absolute inset-0 rounded-[inherit]" />
  );

  const chooseVideo = (on: boolean) => {
    setWantVideo(on);
    try { localStorage.setItem(VIDEO_PREF_KEY, on ? "1" : "0"); } catch { /* private mode */ }
  };

  if (video && wantVideo) return <ExerciseVideo src={video} name={exercise.name} className={className} fill={fill} onPhotos={photos ? () => chooseVideo(false) : undefined} />;

  if (!photos) {
    return (
      <div className={cn("relative overflow-hidden", className)}>
        <img src={exercise.img} alt={exercise.name} loading="lazy" width={816} height={816} className="h-full w-full object-cover" />
        {openButton}
      </div>
    );
  }

  return (
    <div className={cn("relative overflow-hidden bg-white", className)}>
      {photos.map((src, i) => (
        <img
          key={src}
          src={src}
          alt={i === 0 ? `Execução de ${exercise.name}` : ""}
          loading="lazy"
          width={640}
          height={427}
          // Photos are landscape: the small card crops to fill, the details view shows the whole frame.
          className={cn("absolute inset-0 h-full w-full transition-opacity duration-500", compact || fill ? "object-cover" : "object-contain", frame === i ? "opacity-100" : "opacity-0")}
        />
      ))}
      {!compact && <span className={cn("absolute left-2 rounded bg-white/80 px-1.5 text-xs text-muted-foreground", fill ? "top-2" : "bottom-2")}>{PHOTO_CREDIT}</span>}
      {openButton}
      {video && (
        <button type="button" onClick={() => chooseVideo(true)} className="absolute right-2 top-2 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-black/70 px-3 text-xs font-bold text-white">
          <Video className="h-4 w-4" aria-hidden />Ver vídeo
        </button>
      )}
      <Button
        type="button"
        variant="secondary"
        size="icon"
        aria-label={playing ? `Pausar demonstração de ${exercise.name}` : `Reproduzir demonstração de ${exercise.name}`}
        title={playing ? "Pausar demonstração" : "Reproduzir demonstração"}
        onClick={() => setPlaying((p) => !p)}
        className={cn("absolute bottom-2 right-2 rounded-full shadow-md", compact ? "h-8 w-8" : "h-9 w-9")}
      >
        {playing ? <Pause /> : <Play />}
      </Button>
    </div>
  );
}

/**
 * The wger clip, looped and muted; tap pauses, 0,5× slows it down. Streamed only when shown (`preload="metadata"`
 * until it plays), since each clip is several megabytes.
 */
function ExerciseVideo({ src, name, className, onPhotos, fill = false }: { src: string; name: string; className?: string | undefined; onPhotos?: (() => void) | undefined; fill?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [slow, setSlow] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => { if (ref.current) ref.current.playbackRate = slow ? 0.5 : 1; }, [slow, src]);
  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) void v.play(); else v.pause();
  };
  const chip = "inline-flex min-h-9 items-center gap-1.5 rounded-full bg-black/70 px-3 text-xs font-bold text-white";
  return (
    <div className={cn("relative overflow-hidden bg-black", className)}>
      <video ref={ref} key={src} src={src} autoPlay muted loop playsInline preload="metadata" aria-label={`Vídeo de execução de ${name}`}
        onPlay={() => setPaused(false)} onPause={() => setPaused(true)} onClick={toggle} className={cn("h-full w-full", fill ? "object-cover" : "object-contain")} />
      {paused && <span className="pointer-events-none absolute inset-0 grid place-items-center"><span className="grid h-14 w-14 place-items-center rounded-full bg-black/60 text-white"><Play className="h-7 w-7 translate-x-0.5" /></span></span>}
      <div className="absolute right-2 top-2 flex gap-1.5">
        <button type="button" onClick={() => setSlow((s) => !s)} aria-pressed={slow} className={cn(chip, slow && "bg-reward text-on-reward")}>0,5×</button>
        {onPhotos && <button type="button" onClick={onPhotos} className={chip}><ImageIcon className="h-4 w-4" aria-hidden />Fotos</button>}
      </div>
      <span className={cn("absolute left-2 rounded bg-black/60 px-1.5 text-[0.6875rem] text-white/85", fill ? "top-2" : "bottom-2")}>{VIDEO_CREDIT}</span>
    </div>
  );
}
