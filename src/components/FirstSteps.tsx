import { useState, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import { Activity, ArrowLeft, Check, Dumbbell, HeartPulse, Sparkles } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { generatePlan } from "@/lib/methods";
import type { Plan } from "@/lib/plan";
import { ACT, DEFAULT, FOCUS, LEVELS } from "@/lib/profile-options";
import { startStravaConnect } from "@/lib/strava";
import { KEYS, roundKg, targets, today, useLocal, type Profile, type WeightEntry } from "@/lib/store";

const STEPS = 4;

/**
 * Where the setup is once the profile exists (steps 4 and 5). Saving the profile makes every screen stop showing
 * NeedProfile, so AppShell reads this and keeps showing the setup until the person leaves the last card.
 * Kept for the session only: a reload after step 3 simply opens the app.
 */
type Setup = { step: number; run: boolean };
const SETUP_KEY = "forma.firstSteps";
const listeners = new Set<() => void>();
let setupCache: { raw: string | null; value: Setup | null } = { raw: null, value: null };
function readSetup(): Setup | null {
  if (typeof sessionStorage === "undefined") return null;
  const raw = sessionStorage.getItem(SETUP_KEY);
  if (raw !== setupCache.raw) setupCache = { raw, value: raw ? (JSON.parse(raw) as Setup) : null };
  return setupCache.value;
}
function writeSetup(next: Setup | null) {
  if (next) sessionStorage.setItem(SETUP_KEY, JSON.stringify(next));
  else sessionStorage.removeItem(SETUP_KEY);
  listeners.forEach((l) => l());
}
/** True while the setup's last steps are on screen; AppShell then shows `<FirstSteps />` instead of the page. */
export function useSetupOpen() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => readSetup() !== null, () => false);
}
const n0 = (v: number) => Math.round(v).toLocaleString("pt-BR");

/**
 * Primeiros passos (2026-12-12): a new account answers four short screens — goal, level and days (and whether it
 * wants a running plan), body and weight goal, connections — instead of the whole profile form. The profile, the
 * first weigh-in and the workout plan are saved at step 3 (from then on AppShell keeps the setup open); step 4 is
 * optional; the end shows the first week.
 */
export function FirstSteps() {
  const { user } = useAuth();
  const [saved, setProfile] = useLocal<Profile | null>(KEYS.profile, null);
  const [plan, setPlan] = useLocal<Plan | null>(KEYS.plan, null);
  const [done] = useLocal<string[]>(KEYS.done, []);
  const [, setCycleStart] = useLocal<number>(KEYS.cycle, 0);
  const [, setWeights] = useLocal<WeightEntry[]>(KEYS.weights, []);
  const setup = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, readSetup, () => null);
  const [draft, setP] = useState<Profile>(() => ({ ...DEFAULT, name: user?.displayName?.split(" ")[0] ?? "" }));
  const [runDraft, setRun] = useState(false);
  const [localStep, setStep] = useState(1);
  // After step 3 the step and the running choice live in the session store (this component is mounted again by AppShell).
  const step = setup?.step ?? localStep;
  const run = setup?.run ?? runDraft;
  const p = setup && saved ? saved : draft;
  const go = (n: number) => (setup ? writeSetup({ ...setup, step: n }) : setStep(n));
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((o) => ({ ...o, [k]: v }));

  const saveAll = () => {
    const next = generatePlan(p);
    setWeights((w) => (w.length ? w : [{ date: today(), kg: roundKg(p.weight) }]));
    setPlan(next);
    setCycleStart(done.length);
    writeSetup({ step: 4, run: runDraft });
    setProfile(p);
  };

  const chip = (on: boolean) => `pressable min-h-12 rounded-2xl border px-4 py-2 text-left font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card"}`;
  const num = (label: string, k: "age" | "height" | "weight" | "goalWeight", unit: string, step = 1) => (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      <span className="relative mt-1 block">
        <Input type="number" inputMode="decimal" step={step} value={p[k] || ""} onChange={(e) => set(k, Number(e.target.value.replace(",", ".")))} className="h-12 pr-12 text-lg" />
        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">{unit}</span>
      </span>
    </label>
  );
  const bodyOk = p.age >= 14 && p.age <= 90 && p.height >= 120 && p.height <= 230 && p.weight >= 30 && p.weight <= 250 && p.goalWeight >= 30 && p.goalWeight <= 250;

  return (
    <div className="mx-auto max-w-lg">
      {step <= STEPS && (
        <div className="mb-5">
          <div className="flex items-center gap-2">
            {step > 1 && step < 4 && <button type="button" onClick={() => go(step - 1)} aria-label="Voltar" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-muted"><ArrowLeft className="h-5 w-5" /></button>}
            <div className="flex flex-1 gap-1.5" aria-hidden>{Array.from({ length: STEPS }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < step ? "bg-primary" : "bg-muted"}`} />)}</div>
          </div>
          <p className="type-overline mt-4 text-muted-foreground">Passo {step} de {STEPS}</p>
        </div>
      )}

      {step === 1 && (
        <section className="space-y-4">
          <h1 className="type-h1">Bem-vindo ao forma{p.name ? `, ${p.name}` : ""}! Qual é o seu objetivo?</h1>
          <label className="block"><span className="text-sm font-semibold">Como quer ser chamado</span>
            <Input value={p.name} onChange={(e) => set("name", e.target.value)} className="mt-1 h-12" autoComplete="given-name" /></label>
          <div className="grid gap-2" role="radiogroup" aria-label="Objetivo">
            {FOCUS.map((f) => (
              <button key={f.v} type="button" role="radio" aria-checked={p.focus === f.v} onClick={() => set("focus", f.v)} className={chip(p.focus === f.v)}>
                <span className="block">{f.t}</span><span className={`block text-xs font-normal ${p.focus === f.v ? "opacity-80" : "text-muted-foreground"}`}>{f.d}</span>
              </button>
            ))}
          </div>
          <Button size="lg" className="w-full" disabled={!p.name.trim()} onClick={() => setStep(2)}>Continuar</Button>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-4">
          <h1 className="type-h1">Quantos dias você treina por semana?</h1>
          <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Dias por semana">
            {[2, 3, 4, 5, 6].map((d) => (
              <button key={d} type="button" role="radio" aria-checked={p.days === d} onClick={() => set("days", d)} className={`${chip(p.days === d)} text-center text-lg`}>{d}</button>
            ))}
          </div>
          <p className="text-sm font-semibold">Há quanto tempo você treina?</p>
          <div className="grid gap-2" role="radiogroup" aria-label="Nível">
            {LEVELS.map((l) => <button key={l.v} type="button" role="radio" aria-checked={p.level === l.v} onClick={() => set("level", l.v)} className={chip(p.level === l.v)}>{l.t}</button>)}
          </div>
          <p className="text-sm font-semibold">Quanto tempo por treino?</p>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Minutos por treino">
            {[30, 45, 60, 90].map((m) => <button key={m} type="button" role="radio" aria-checked={p.minutes === m} onClick={() => set("minutes", m)} className={`${chip(p.minutes === m)} text-center`}>{m} min</button>)}
          </div>
          <button type="button" role="switch" aria-checked={run} onClick={() => setRun(!run)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl surface-card px-4 text-left">
            <Activity className="h-5 w-5 shrink-0 text-accent" aria-hidden />
            <span className="min-w-0 flex-1"><span className="block font-semibold">E corrida?</span><span className="block text-xs text-muted-foreground">Quero também um plano de corrida</span></span>
            <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${run ? "bg-primary" : "bg-muted"}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-card shadow transition-all ${run ? "left-6" : "left-1"}`} /></span>
          </button>
          <Button size="lg" className="w-full" onClick={() => setStep(3)}>Continuar</Button>
        </section>
      )}

      {step === 3 && (
        <section className="space-y-4">
          <h1 className="type-h1">Seu corpo e a sua meta</h1>
          <p className="text-sm text-muted-foreground">Com isso eu calculo as suas calorias e os macros do dia. Dá para mudar depois em Perfil.</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Sexo">
            {([["m", "Masculino"], ["f", "Feminino"]] as const).map(([v, t]) => <button key={v} type="button" role="radio" aria-checked={p.sex === v} onClick={() => set("sex", v)} className={`${chip(p.sex === v)} text-center`}>{t}</button>)}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {num("Idade", "age", "anos")}{num("Altura", "height", "cm")}
            {num("Peso de hoje", "weight", "kg", 0.1)}{num("Peso meta", "goalWeight", "kg", 0.1)}
          </div>
          <label className="block"><span className="text-sm font-semibold">No dia a dia, fora do treino</span>
            <select value={p.activity} onChange={(e) => set("activity", Number(e.target.value))} className="mt-1 h-12 w-full rounded-xl border border-input bg-card px-3">
              {ACT.map((a) => <option key={a.v} value={a.v}>{a.t}</option>)}
            </select></label>
          <Button size="lg" className="w-full" disabled={!bodyOk} onClick={saveAll}>Salvar e continuar</Button>
        </section>
      )}

      {step === 4 && (
        <section className="space-y-4">
          <h1 className="type-h1">Conecte o que você já usa</h1>
          <p className="text-sm text-muted-foreground">É opcional. Com o Strava, as corridas e os pedais entram sozinhos. Com a Saúde do celular (Health Connect no Android, Saúde no iPhone), chegam o sono, os passos e os batimentos para medir a sua recuperação.</p>
          <button type="button" onClick={() => startStravaConnect()} className="pressable flex min-h-14 w-full items-center gap-3 rounded-2xl surface-card px-4 text-left">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-strava)] text-white"><Activity className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0 flex-1"><span className="block font-semibold">Conectar o Strava</span><span className="block text-xs text-muted-foreground">Você volta para cá depois de autorizar</span></span>
          </button>
          <Link to="/configuracoes" hash="conexoes" onClick={() => writeSetup(null)} className="pressable flex min-h-14 w-full items-center gap-3 rounded-2xl surface-card px-4 text-left">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-accent"><HeartPulse className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0 flex-1"><span className="block font-semibold">Saúde do celular</span><span className="block text-xs text-muted-foreground">A Mi Band envia os dados todo dia</span></span>
          </Link>
          <Button size="lg" className="w-full" onClick={() => go(5)}>Continuar</Button>
          <button type="button" onClick={() => go(5)} className="min-h-11 w-full text-sm font-semibold text-muted-foreground">Agora não</button>
        </section>
      )}

      {step === 5 && plan && <FirstWeek profile={p} plan={plan} run={run} />}
    </div>
  );
}

/** The end of the first steps: the coach shows the first week's workouts and the day's targets. */
function FirstWeek({ profile, plan, run }: { profile: Profile; plan: Plan; run: boolean }) {
  const t = targets(profile);
  return (
    <section className="space-y-4">
      <div className="rounded-2xl bg-coach p-4 text-on-coach">
        <p className="flex items-center gap-2 text-sm font-bold"><span className="grid h-7 w-7 place-items-center rounded-lg bg-reward text-on-reward"><Sparkles className="h-4 w-4" aria-hidden /></span>Seu coach</p>
        <p className="mt-2 font-display text-xl font-bold">Pronto, {profile.name}! Esta é a sua primeira semana.</p>
        <p className="mt-1 text-sm opacity-85">{plan.method}: {plan.days.length} treinos de ~{profile.minutes} min. Meta do dia: {n0(t.kcal)} kcal e {n0(t.protein)} g de proteína.</p>
      </div>
      <ol className="space-y-2">
        {plan.days.map((d, i) => (
          <li key={d.name} className="flex items-center gap-3 rounded-2xl surface-card px-4 py-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted font-bold">{i + 1}</span>
            <span className="min-w-0 flex-1"><span className="block font-semibold">{d.name}</span><span className="block truncate text-xs text-muted-foreground">{d.focus} · {d.items.length} exercícios</span></span>
            <Dumbbell className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </li>
        ))}
      </ol>
      <Link to="/treinos" onClick={() => writeSetup(null)} className={`${buttonVariants({ size: "lg" })} w-full`}><Check />Ver o primeiro treino</Link>
      {run && <Link to="/treinos" search={{ aba: "corrida" }} onClick={() => writeSetup(null)} className={`${buttonVariants({ size: "lg", variant: "outline" })} w-full`}><Activity />Montar o plano de corrida</Link>}
    </section>
  );
}
