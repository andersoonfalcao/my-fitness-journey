import { Check, Feather, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { healthKey, type HealthMonth } from "@/lib/health";
import { addDays } from "@/lib/insights";
import { activeDeload, deloadReasons, DELOAD_KEY, DELOAD_RIR, setsOf, startDeload, type Deload } from "@/lib/deload";
import { byId } from "@/lib/exercises";
import { nextWorkoutIndex, type Plan } from "@/lib/plan";
import { KEYS, today, useLocal, type LoadEntry, type Profile } from "@/lib/store";
import { useTrainedDays } from "@/lib/trained";

const dm = (date: string) => date.slice(8, 10) + "/" + date.slice(5, 7);

/**
 * Semana leve. Offered when the signs of fatigue add up (`deloadReasons`), applied with one tap for 7 days;
 * while it runs, a banner says what changes and lets the person end it early.
 */
export function DeloadCard({ className = "", offerOnly = false }: { className?: string; offerOnly?: boolean }) {
  const date = today();
  const [profile] = useLocal<Profile | null>(KEYS.profile, null);
  const [plan] = useLocal<Plan | null>(KEYS.plan, null);
  const [done] = useLocal<string[]>(KEYS.done, []);
  const [cycleStart] = useLocal<number>(KEYS.cycle, 0);
  const [loads] = useLocal<LoadEntry[]>(KEYS.loads, []);
  const [deload, setDeload, ready] = useLocal<Deload | null>(DELOAD_KEY, null);
  const [thisMonth] = useLocal<HealthMonth>(healthKey(date), {});
  const [prevMonth] = useLocal<HealthMonth>(healthKey(addDays(date, -17)), {});
  const trained = useTrainedDays();
  if (!ready || !profile || !plan?.days.length) return null;

  if (activeDeload(deload, date)) {
    if (offerOnly) return null;
    return (
      <section className={`flex items-start gap-3 rounded-2xl bg-brand-soft p-4 ${className}`} aria-label="Semana leve">
        <Feather className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1 text-sm">
          <p><b>Semana leve até {dm(deload!.end!)}.</b> Menos séries, mesma carga: pare {DELOAD_RIR} repetições antes do limite. Corridas só leves.</p>
          <button type="button" onClick={() => { setDeload({ ...deload, end: addDays(date, -1) }); toast("Semana leve encerrada: o plano volta ao normal"); }}
            className="mt-1 min-h-11 font-semibold text-muted-foreground underline-offset-4 hover:underline">Encerrar agora</button>
        </div>
      </section>
    );
  }

  const reasons = deloadReasons({ health: { ...prevMonth, ...thisMonth }, trained, loads, planned: profile.days, today: date, deload, name: (id) => byId(id)?.name ?? id });
  if (!reasons) return null;
  const next = plan.days[nextWorkoutIndex(done.length, cycleStart, plan.days.length)] ?? plan.days[0]!;

  return (
    <section className={`rounded-2xl bg-coach p-4 text-on-coach shadow-[0_4px_0_rgb(0_0_0/0.18)] dark:border dark:border-white/5 ${className}`} aria-label="Semana leve">
      <div className="flex items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-reward text-on-reward"><Sparkles className="h-4 w-4" aria-hidden /></span>
        <span className="flex-1 text-sm font-bold">Missão do coach</span>
      </div>
      <p className="mt-2.5 font-display text-lg font-bold">Semana leve para recuperar</p>
      <ul className="mt-1 space-y-0.5 text-sm opacity-85">{reasons.map((r) => <li key={r}>{r}.</li>)}</ul>
      <div className="mt-3 rounded-xl bg-white/10 p-3 text-sm">
        <p className="text-xs font-bold uppercase tracking-wide opacity-70">O que muda por 7 dias</p>
        <ul className="mt-1.5 space-y-1">
          <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-reward" aria-hidden />Séries: {setsOf(next)} → {setsOf(next, true)} no {next.name}</li>
          <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-reward" aria-hidden />Mesma carga, {DELOAD_RIR} repetições de folga</li>
          <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-reward" aria-hidden />Corridas só leves, uns 30% mais curtas</li>
        </ul>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => { setDeload(startDeload(reasons, date)); toast.success(`Semana leve até ${dm(addDays(date, 6))}`); }}
          className="pressable inline-flex min-h-11 items-center rounded-xl bg-reward px-4 text-sm font-bold text-on-reward">Aplicar semana leve</button>
        <button type="button" onClick={() => setDeload({ ...deload, dismissedAt: date })}
          className="pressable inline-flex min-h-11 items-center rounded-xl bg-white/12 px-4 text-sm font-semibold text-on-coach hover:bg-white/20">Agora não</button>
      </div>
    </section>
  );
}
