import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Pause, Play, StretchHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/meter";
import { fedbPhotos, PHOTO_CREDIT } from "@/lib/exercise-photos";
import type { Group } from "@/lib/exercises";
import { XP } from "@/lib/journey";
import { MOBILITY_KEY, mobilityRoutine, routineMinutes, type MobilityLog, type MobilityPhase, type MobilityStep } from "@/lib/mobility";
import { today, useLocal } from "@/lib/store";
import { speak, unlockVoice } from "@/lib/voice";

const TITLE: Record<MobilityPhase, string> = { antes: "Mobilidade", depois: "Alongamento" };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;
const stepName = (st: MobilityStep) => st.side ? `${st.move.name}, lado ${st.side}` : st.move.name;

/** Whether today's routine of this phase is done (for the tick on the button). */
export function useMobilityDone(phase: MobilityPhase) {
  const [log] = useLocal<MobilityLog>(MOBILITY_KEY, {});
  return !!log[today()]?.includes(phase);
}

/** The button that opens the routine: "Mobilidade · 6 min" before the workout, "Alongamento · 5 min" after. */
export function MobilityButton({ phase, groups, className = "" }: { phase: MobilityPhase; groups: Group[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const done = useMobilityDone(phase);
  const steps = useMemo(() => mobilityRoutine(phase, groups), [phase, groups]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className={`pressable flex min-h-12 w-full items-center gap-3 rounded-2xl border border-input bg-card px-4 py-2 text-left ${className}`}>
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${done ? "bg-brand-soft text-accent" : "bg-muted text-foreground"}`}>
          {done ? <Check className="h-5 w-5" aria-hidden /> : <StretchHorizontal className="h-5 w-5" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{TITLE[phase]} {phase === "antes" ? "antes" : "depois"} · {routineMinutes(steps)} min</span>
          <span className="block truncate text-xs text-muted-foreground">{done ? "Feita hoje" : `${new Set(steps.map((s) => s.move.id)).size} posições, com cronômetro e voz · +${XP.mobility} XP`}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open && <MobilityPlayer phase={phase} steps={steps} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Full-screen routine: photo of the position, name, cue and a countdown per step (each side its own step);
 * the voice says each one. It advances by itself; Voltar/Próximo move by hand. Done = saved for the XP.
 */
export function MobilityPlayer({ phase, steps, onClose }: { phase: MobilityPhase; steps: MobilityStep[]; onClose: () => void }) {
  const [log, setLog] = useLocal<MobilityLog>(MOBILITY_KEY, {});
  const [index, setIndex] = useState(0);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [left, setLeft] = useState(steps[0]?.seconds ?? 0);
  const [frame, setFrame] = useState(0);
  const [finished, setFinished] = useState(false);
  const saved = useRef(false);
  const step = steps[index];
  const photos = step ? fedbPhotos(step.move.photo) : undefined;

  const go = (i: number, run: boolean) => {
    if (i >= steps.length) { finish(); return; }
    const next = steps[Math.max(0, i)]!;
    setIndex(Math.max(0, i));
    setLeft(next.seconds);
    setEndsAt(run ? Date.now() + next.seconds * 1000 : null);
    if (run) speak(`${stepName(next)}. ${next.seconds} segundos.`);
  };

  function finish() {
    setEndsAt(null);
    setFinished(true);
    speak(phase === "antes" ? "Mobilidade feita. Bom treino!" : "Alongamento feito. Bom descanso!");
    if (saved.current) return;
    saved.current = true;
    const date = today();
    if (!log[date]?.includes(phase)) {
      setLog((all) => ({ ...all, [date]: [...(all[date] ?? []).filter((p) => p !== phase), phase] }));
      toast.success(`+${XP.mobility} XP`);
    }
  }

  // The clock is wall time, so a phone that freezes the page loses nothing.
  useEffect(() => {
    if (endsAt === null) return;
    const id = setInterval(() => {
      const s = Math.ceil((endsAt - Date.now()) / 1000);
      setLeft(Math.max(0, s));
      if (s === 3 && step?.side === "direito") speak("Prepare o outro lado");
      if (s <= 0) go(index + 1, true);
    }, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt, index]);

  useEffect(() => {
    if (!photos || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setFrame((f) => 1 - f), 1500);
    return () => clearInterval(id);
  }, [photos]);

  const toggle = () => {
    unlockVoice();
    if (endsAt !== null) { setEndsAt(null); return; }
    setEndsAt(Date.now() + left * 1000);
    if (left === step?.seconds) speak(`${stepName(step)}. ${step.seconds} segundos.`);
  };

  return (
    <div className="dark fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-foreground" role="dialog" aria-modal aria-label={TITLE[phase]}>
      <div className="flex items-center gap-3 px-4 py-3">
        <p className="type-h2 min-w-0 flex-1 truncate">{TITLE[phase]} · {routineMinutes(steps)} min</p>
        {!finished && <span className="shrink-0 rounded-full bg-reward px-3 py-1 text-sm font-bold text-on-reward">{index + 1} de {steps.length}</span>}
        <button type="button" onClick={onClose} aria-label="Fechar" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-muted"><X className="h-5 w-5" /></button>
      </div>
      <ProgressBar className="mx-4" size="sm" value={finished ? steps.length : index} max={steps.length} label="Progresso" />

      {finished ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-brand-soft text-accent"><Check className="h-8 w-8" /></span>
          <p className="type-h1">{phase === "antes" ? "Corpo pronto" : "Alongamento feito"}</p>
          <p className="text-muted-foreground">{phase === "antes" ? "Articulações aquecidas. Agora é o treino." : "Bom trabalho hoje. Beba água e descanse."}</p>
          <Button size="lg" className="w-full max-w-xs" onClick={onClose}>Fechar</Button>
        </div>
      ) : step && (
        <>
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-5 py-4 text-center">
            <div className="relative aspect-[3/2] w-full max-w-md overflow-hidden rounded-2xl bg-white">
              {photos?.map((src, i) => (
                <img key={src} src={src} alt={i === 0 ? step.move.name : ""} width={640} height={427}
                  className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-500 ${frame === i ? "opacity-100" : "opacity-0"}`} />
              ))}
            </div>
            <div>
              <p className="font-display text-xl font-bold">{step.move.name}</p>
              {step.side && <p className="text-sm font-semibold text-accent">Lado {step.side}</p>}
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{step.move.cue}</p>
            </div>
            <p className="type-display text-6xl tabular-nums" aria-live="off">{clock(left)}</p>
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 pb-4">
            <Button variant="outline" size="lg" disabled={index === 0} onClick={() => go(index - 1, endsAt !== null)}><ChevronLeft />Voltar</Button>
            <button type="button" onClick={toggle} aria-label={endsAt !== null ? "Pausar" : "Começar"}
              className="grid h-16 w-16 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_4px_0_var(--accent-step)]">
              {endsAt !== null ? <Pause className="h-7 w-7" /> : <Play className="h-7 w-7 translate-x-0.5" />}
            </button>
            <Button variant="outline" size="lg" onClick={() => go(index + 1, endsAt !== null)}>{index === steps.length - 1 ? "Concluir" : "Próximo"}<ChevronRight /></Button>
          </div>
          <p className="pb-2 text-center text-[0.6875rem] text-muted-foreground">{PHOTO_CREDIT}</p>
        </>
      )}
    </div>
  );
}
