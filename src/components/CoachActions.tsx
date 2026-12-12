import { useState } from "react";
import { Check, Dumbbell, Droplet, Feather, Scale, Undo2, Utensils } from "lucide-react";
import { toast } from "sonner";
import { foodsKey, waterKey } from "@/lib/cloud-store";
import type { ActionState, CoachAction } from "@/lib/coach";
import { DELOAD_KEY, startDeload, type Deload } from "@/lib/deload";
import { nextWorkoutIndex, type Plan } from "@/lib/plan";
import { fmtKg, KEYS, roundKg, today, uid as newId, useLocal, type FoodEntry, type WaterLog, type WeightEntry, type WorkoutSession } from "@/lib/store";

const MEAL_LABEL = { cafe: "café da manhã", almoco: "almoço", lanche: "lanche", jantar: "jantar" } as const;
const n0 = (v: number) => Math.round(v).toLocaleString("pt-BR");

/** The app data the coach can change, and how to do and undo each action. */
export function useCoachActions() {
  const date = today();
  const [, setFoods] = useLocal<FoodEntry[]>(foodsKey(date), []);
  const [water, setWater] = useLocal<WaterLog>(waterKey(date), {});
  const [weights, setWeights] = useLocal<WeightEntry[]>(KEYS.weights, []);
  const [plan] = useLocal<Plan | null>(KEYS.plan, null);
  const [done] = useLocal<string[]>(KEYS.done, []);
  const [cycleStart, setCycleStart] = useLocal<number>(KEYS.cycle, 0);
  const [session] = useLocal<WorkoutSession | null>(KEYS.session, null);
  const [deload, setDeload] = useLocal<Deload | null>(DELOAD_KEY, null);

  const nextIdx = plan?.days.length ? nextWorkoutIndex(done.length, cycleStart, plan.days.length) : -1;
  const dayName = (i: number) => plan?.days[((i % (plan?.days.length ?? 1)) + (plan?.days.length ?? 1)) % (plan?.days.length ?? 1)]?.name ?? "";

  /** The lines of "Vai mudar", or why it can't be done now. */
  const preview = (a: CoachAction & ActionState): { lines: string[]; blocked?: string } => {
    switch (a.type) {
      case "comida": {
        const foods = a.foods ?? [];
        const kcal = foods.reduce((s, f) => s + f.kcal, 0), p = foods.reduce((s, f) => s + f.p, 0);
        return { lines: [...foods.map((f) => `${f.name} · ${n0(f.grams)} g · ${n0(f.kcal)} kcal`), `No ${MEAL_LABEL[a.meal]} de hoje: ${n0(kcal)} kcal, ${n0(p)} g de proteína`] };
      }
      case "agua": return { lines: [`Água de hoje: ${n0(water[date] ?? 0)} → ${n0((water[date] ?? 0) + a.ml)} ml`] };
      case "peso": {
        const before = weights.find((w) => w.date === date);
        return { lines: [before ? `Peso de hoje: ${fmtKg(before.kg)} → ${fmtKg(a.kg)} kg` : `Peso de hoje: ${fmtKg(a.kg)} kg`] };
      }
      case "pular_treino":
        if (nextIdx < 0) return { lines: [], blocked: "Você ainda não tem um plano de treino." };
        if (session) return { lines: [], blocked: "Há um treino em andamento: conclua ele primeiro." };
        return { lines: [`Próximo treino: ${dayName(nextIdx)} → ${dayName(nextIdx + 1)}`, `O ${dayName(nextIdx)} volta na próxima rodada. Nada vai para o histórico.`] };
      case "semana_leve":
        if (deload?.start && deload.end && date >= deload.start && date <= deload.end) return { lines: [], blocked: "A semana leve já está valendo." };
        return { lines: ["7 dias com ~60% das séries, mesma carga, 2 repetições de folga", "Corridas só leves, uns 30% mais curtas"] };
    }
  };

  /** Applies the action; returns what undoing it needs. */
  const apply = (a: CoachAction & ActionState): NonNullable<ActionState["undo"]> => {
    switch (a.type) {
      case "comida": {
        const entries: FoodEntry[] = (a.foods ?? []).map((f) => ({ id: newId(), date, meal: a.meal, name: f.name, grams: Math.round(f.grams), kcal: f.kcal, p: f.p, c: f.c, f: f.f, fiber: f.fiber }));
        setFoods((all) => [...all, ...entries]);
        return { ids: entries.map((e) => e.id) };
      }
      case "agua": {
        const before = water[date] ?? 0;
        setWater((w) => ({ ...w, [date]: (w[date] ?? 0) + a.ml }));
        return { before };
      }
      case "peso": {
        const before = weights.find((w) => w.date === date)?.kg ?? null;
        setWeights((ws) => [...ws.filter((w) => w.date !== date), { date, kg: roundKg(a.kg) }]);
        return { before };
      }
      case "pular_treino":
        setCycleStart((c) => c - 1);
        return {};
      case "semana_leve":
        setDeload(startDeload(["Pedido no coach"], date));
        return { deload };
    }
  };

  const undo = (a: CoachAction & ActionState) => {
    const u = a.undo ?? {};
    switch (a.type) {
      case "comida": setFoods((all) => all.filter((f) => !u.ids?.includes(f.id))); break;
      case "agua": setWater((w) => ({ ...w, [date]: Math.max(0, (w[date] ?? 0) - a.ml) })); break;
      case "peso": setWeights((ws) => [...ws.filter((w) => w.date !== date), ...(u.before != null ? [{ date, kg: u.before }] : [])]); break;
      case "pular_treino": setCycleStart((c) => c + 1); break;
      case "semana_leve": setDeload((u.deload as Deload | null | undefined) ?? null); break;
    }
  };

  return { preview, apply, undo };
}

const ICON = { comida: Utensils, agua: Droplet, peso: Scale, pular_treino: Dumbbell, semana_leve: Feather } as const;
const TITLE = { comida: "Registrar comida", agua: "Registrar água", peso: "Registrar peso", pular_treino: "Pular o próximo treino", semana_leve: "Semana leve" } as const;

/** The card under the coach's answer: what will change, Confirmar / Cancelar, then Desfazer. */
export function ActionCard({ action, doer, onChange }: { action: CoachAction & ActionState; doer: ReturnType<typeof useCoachActions>; onChange: (patch: Partial<ActionState>) => void }) {
  const [busy, setBusy] = useState(false);
  const Icon = ICON[action.type];
  const { lines, blocked } = doer.preview(action);
  const status = action.status;
  // Records the result on the card before the toast: the conversation is saved, so a reload shows the same state.
  const confirm = () => {
    setBusy(true);
    try {
      onChange({ status: "feita", undo: doer.apply(action) });
      toast.success("Feito");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="w-[85%] rounded-2xl border border-border bg-card p-3 text-sm" aria-label={TITLE[action.type]}>
      <p className="flex items-center gap-2 font-bold"><Icon className="h-4 w-4 text-accent" aria-hidden />{TITLE[action.type]}</p>
      {status === "pendente" && (
        <>
          {blocked ? <p className="mt-1.5 text-muted-foreground">{blocked}</p> : (
            <>
              <p className="type-overline mt-2 text-muted-foreground">Vai mudar</p>
              <ul className="mt-1 space-y-0.5">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
            </>
          )}
          <div className="mt-3 flex gap-2">
            {!blocked && <button type="button" disabled={busy} onClick={confirm} className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-4 font-bold text-primary-foreground shadow-[0_3px_0_var(--accent-step)]"><Check className="h-4 w-4" />Confirmar</button>}
            <button type="button" onClick={() => onChange({ status: "cancelada" })} className="inline-flex min-h-11 items-center rounded-xl bg-muted px-4 font-semibold">{blocked ? "Ok" : "Cancelar"}</button>
          </div>
        </>
      )}
      {status === "feita" && (
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-semibold text-success-text"><Check className="h-4 w-4" />Feito</p>
          <button type="button" onClick={() => { doer.undo(action); onChange({ status: "desfeita" }); toast("Desfeito"); }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 font-semibold text-muted-foreground"><Undo2 className="h-4 w-4" />Desfazer</button>
        </div>
      )}
      {status === "cancelada" && <p className="mt-1.5 text-muted-foreground">Nada foi mudado.</p>}
      {status === "desfeita" && <p className="mt-1.5 text-muted-foreground">Desfeito: voltou como estava.</p>}
    </section>
  );
}
