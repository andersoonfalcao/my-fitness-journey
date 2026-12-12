import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fmtKg, KEYS, roundKg, targets, today, useLocal, type Focus, type Level, type Profile, type WeightEntry } from "@/lib/store";
import { generatePlan, type Plan } from "@/lib/plan";
import { Activity, Beef, Bell, CalendarDays, Clock, Droplet, Dumbbell, Flame, Link2, LogOut, Moon, Pencil, RefreshCw, Settings, Target, TrendingDown, TrendingUp, Wheat } from "lucide-react";
import { ListGroup, ListRow, PageHeader, Section } from "@/components/ui/page";
import { CoachMission } from "@/components/DayJourney";
import { useThemePreference } from "@/lib/theme";
import { logout, useAuth } from "@/lib/auth";
import { MethodPicker } from "@/components/MethodPicker";
import { CalibrationCard } from "@/components/CalibrationCard";
import { AchievementsGrid, JourneyCard } from "@/components/Achievements";
import { RegenerateDialog } from "@/components/RegenerateDialog";

export const Route = createFileRoute("/perfil")({
  head: () => ({
    meta: [
      { title: "Seu perfil e objetivo — forma" },
      { name: "description", content: "Defina sua meta de peso, foco e rotina para gerar metas de calorias e um plano de treino." },
      { property: "og:title", content: "Seu perfil e objetivo — forma" },
      { property: "og:description", content: "Questionário estruturado para personalizar dieta e treinos." },
    ],
  }),
  component: PerfilPage,
});

const DEFAULT: Profile = { name: "", sex: "m", age: 30, height: 175, weight: 80, goalWeight: 75, activity: 1.55, focus: "perder", days: 4, level: "intermediario", minutes: 60 };

const FOCUS: { v: Focus; t: string; d: string }[] = [
  { v: "perder", t: "Perder gordura", d: "Déficit calórico + musculação para manter músculo" },
  { v: "massa", t: "Ganhar massa", d: "Superávit leve + volume de hipertrofia" },
  { v: "forca", t: "Ficar mais forte", d: "Cargas altas, poucas repetições" },
  { v: "condicionamento", t: "Condicionamento", d: "Mais repetições, menos descanso" },
];
const ACT = [
  { v: 1.2, t: "Sedentário (trabalho sentado)" },
  { v: 1.375, t: "Levemente ativo" },
  { v: 1.55, t: "Moderadamente ativo" },
  { v: 1.725, t: "Muito ativo" },
];
const LEVELS: { v: Level; t: string }[] = [
  { v: "iniciante", t: "Iniciante (< 6 meses)" },
  { v: "intermediario", t: "Intermediário (6 meses a 3 anos)" },
  { v: "avancado", t: "Avançado (> 3 anos)" },
];

function PerfilPage() {
  const [saved, setProfile, ready] = useLocal<Profile | null>(KEYS.profile, null);
  const [plan, setPlan] = useLocal<Plan | null>(KEYS.plan, null);
  const [doneLog] = useLocal<string[]>(KEYS.done, []);
  const [, setCycleStart] = useLocal<number>(KEYS.cycle, 0);
  const [regen, setRegen] = useState(false);
  const [weights, setWeights] = useLocal<WeightEntry[]>(KEYS.weights, []);
  const [p, setP] = useState<Profile>(DEFAULT);
  // A saved profile opens read-only, so entering the tab can't change anything by accident.
  const [editing, setEditing] = useState(false);
  const nav = useNavigate();

  const { user } = useAuth();
  useEffect(() => {
    if (ready && saved) setP(saved);
    else if (ready && user?.displayName) setP((o) => (o.name ? o : { ...o, name: user.displayName!.split(" ")[0]! }));
  }, [ready, saved, user]);

  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((o) => ({ ...o, [k]: v }));
  // The current weight is the last weighing from Corpo; the profile keeps the one the goals were calculated with.
  const sortedWeights = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const latest = sortedWeights.at(-1);
  const updateGoalsWeight = () => {
    if (!saved || !latest) return;
    setProfile({ ...saved, weight: latest.kg });
    toast.success("Metas recalculadas com o peso da última pesagem");
  };
  const showForm = editing || !saved;
  const t = targets(showForm ? p : saved);
  const dirty = !!saved && JSON.stringify(p) !== JSON.stringify(saved);

  const view = () => {
    if (dirty && !confirm("Descartar as alterações que você não salvou?")) return;
    if (saved) setP(saved);
    setEditing(false);
  };

  // Fields the workout plan depends on; changing any of them proposes a new plan instead of replacing the current one.
  const trainingChanged = !!saved && (["focus", "level", "days", "minutes", "method"] as const).some((k) => p[k] !== saved[k]);

  const save = () => {
    // Picking another activity level means the person wants the estimate again, not the measured energy.
    setProfile(saved && p.activity !== saved.activity ? { ...p, calibratedTdee: undefined } : p);
    setWeights((w) => (w.length ? w : [{ date: today(), kg: p.weight }]));
    setEditing(false);
    if (!plan) {
      setPlan(generatePlan(p));
      setCycleStart(doneLog.length);
      toast.success("Perfil salvo e plano de treino gerado!");
      nav({ to: "/treinos" });
    } else if (trainingChanged) {
      toast.success("Perfil salvo. Seu treino atual continua; veja as variações para o novo objetivo.");
      setRegen(true);
    } else toast.success("Perfil salvo");
  };

  // Weights take two decimals (78,45 kg); the other numbers are whole.
  const num = (k: keyof Profile, label: string, suffix: string, decimals = false) => (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      <div className="mt-1 flex items-center rounded-xl border border-input bg-card px-3">
        <input type="number" step={decimals ? 0.01 : 1} inputMode={decimals ? "decimal" : "numeric"} value={p[k] as number}
          onChange={(e) => set(k, (decimals ? roundKg(Number(e.target.value)) : Number(e.target.value)) as never)}
          className="w-full bg-transparent py-2.5 outline-none" />
        <span className="text-sm text-muted-foreground">{suffix}</span>
      </div>
    </label>
  );

  return (
    <div className="space-y-5">
      {showForm ? (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <PageHeader context="Questionário" title="Seu objetivo" />
          <p className="max-w-xl text-muted-foreground">Usamos a fórmula Mifflin-St Jeor para calorias e um método de divisão de treino adequado aos seus dias disponíveis.</p>
        </div>
      ) : saved && <PageHeader context="Perfil" title={saved.name || "Seu perfil"} />}

      {!showForm && saved ? <>
        {latest && Math.abs(latest.kg - saved.weight) >= 0.5 && (
          <section className="flex flex-col gap-3 rounded-2xl border border-brand-line bg-brand-soft p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="min-w-0 flex-1 text-sm">
              Sua última pesagem foi <b>{fmtKg(latest.kg)} kg</b> em {new Date(`${latest.date}T12:00:00`).toLocaleDateString("pt-BR")}. As metas de calorias e macros ainda usam <b>{fmtKg(saved.weight)} kg</b>.
            </p>
            <button type="button" onClick={updateGoalsWeight} className="min-h-11 shrink-0 self-start rounded-full bg-accent px-4 py-2 text-sm font-bold text-accent-foreground">Atualizar metas</button>
          </section>
        )}
        <ProfileSummary p={saved} current={latest?.kg ?? saved.weight} start={sortedWeights[0]} onEdit={() => setEditing(true)} />
        <CalibrationCard profile={saved} />
      </> : <>

      <section className="rounded-2xl surface-card p-6">
        <h2 className="text-xl font-bold">1. Sobre você</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="text-sm font-semibold">Sexo</span>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {(["m", "f"] as const).map((s) => (
                <button key={s} onClick={() => set("sex", s)}
                  className={`rounded-xl border py-2.5 font-semibold ${p.sex === s ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>
                  {s === "m" ? "Masculino" : "Feminino"}
                </button>
              ))}
            </div>
          </label>
          {num("age", "Idade", "anos")}
          {num("height", "Altura", "cm")}
          {num("weight", "Peso atual", "kg", true)}
          {num("goalWeight", "Meta de peso", "kg", true)}
          <label className="block">
            <span className="text-sm font-semibold">Nível de atividade</span>
            <select value={p.activity} onChange={(e) => set("activity", Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-input bg-card px-3 py-2.5">
              {ACT.map((a) => <option key={a.v} value={a.v}>{a.t}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="rounded-2xl surface-card p-6">
        <h2 className="text-xl font-bold">2. Foco principal</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {FOCUS.map((f) => (
            <button key={f.v} onClick={() => set("focus", f.v)}
              className={`rounded-2xl border-2 p-4 text-left transition ${p.focus === f.v ? "border-accent bg-accent/10" : "border-border hover:border-muted-foreground"}`}>
              <div className="font-display text-lg font-bold">{f.t}</div>
              <div className="text-sm text-muted-foreground">{f.d}</div>
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-2xl surface-card p-6">
        <h2 className="text-xl font-bold">3. Rotina de treino</h2>
        <div className="mt-4 space-y-5">
          <div>
            <span className="text-sm font-semibold">Dias por semana</span>
            <div className="mt-2 flex gap-2">
              {[2, 3, 4, 5, 6].map((d) => (
                <button key={d} onClick={() => set("days", d)}
                  className={`h-12 w-12 rounded-full border font-display text-lg font-bold ${p.days === d ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>{d}</button>
              ))}
            </div>
          </div>
          <div>
            <span className="text-sm font-semibold">Tempo por treino</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {[45, 60, 75].map((m) => (
                <button key={m} onClick={() => set("minutes", m)}
                  className={`rounded-full border px-4 py-2 font-semibold ${p.minutes === m ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>{m} min</button>
              ))}
            </div>
          </div>
          <div>
            <span className="text-sm font-semibold">Experiência</span>
            <div className="mt-2 grid gap-2 sm:flex sm:flex-wrap">
              {LEVELS.map((l) => (
                <button key={l.v} onClick={() => set("level", l.v)}
                  className={`rounded-full border px-4 py-2 font-semibold ${p.level === l.v ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>{l.t}</button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl surface-card p-6">
        <div>
          <h2 className="text-xl font-bold">4. Método de treino</h2>
          <p className="text-sm text-muted-foreground">Sugerido pelo seu foco, nível e dias por semana. Toque em outro para mudar.</p>
        </div>
        <MethodPicker profile={p} value={p.method} onChange={(method) => set("method", method)} />
      </section>
      </>}

      <Section label="Metas diárias">
        <ListGroup>
          <ListRow icon={Flame} tone="orange" label="Calorias" value={`${t.kcal.toLocaleString("pt-BR")} kcal`} />
          <ListRow icon={Beef} tone="violet" label="Proteína" value={`${t.protein} g`} />
          <ListRow icon={Wheat} tone="blue" label="Carboidratos" value={`${t.carbs} g`} />
          <ListRow icon={Droplet} tone="pink" label="Gorduras" value={`${t.fat} g`} />
        </ListGroup>
        <details className="mt-2 px-1 text-sm text-muted-foreground">
          <summary className="min-h-9 cursor-pointer py-1.5 font-semibold">Como calculamos</summary>
          <p>{(showForm ? p : saved)!.calibratedTdee ? "Gasto medido" : "Gasto estimado"}: {t.tdee.toLocaleString("pt-BR")} kcal/dia. {t.notes.join(" · ")}.</p>
        </details>
        {!showForm && saved?.macroTargets && (
          <Button type="button" variant="secondary" className="mt-2" onClick={() => {
            setProfile({ ...saved, macroTargets: undefined });
            toast.success("Metas voltaram a ser calculadas pelo app");
          }}>Usar as metas calculadas pelo app</Button>
        )}
      </Section>

      {!showForm && saved && <WeekSplit profile={saved} onChange={(weekendExtra) => {
        setProfile({ ...saved, weekendExtra: weekendExtra || undefined });
        toast.success(weekendExtra ? `Fim de semana com +${weekendExtra} kcal por dia` : "Mesma meta todos os dias");
      }} />}

      {!showForm && saved && <Section label="Sua jornada"><JourneyCard profile={saved} /></Section>}
      {!showForm && saved && <Section label="Conquistas"><AchievementsGrid profile={saved} /></Section>}
      {!showForm && <Settings2 />}

      {showForm && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button type="button" size="lg" onClick={save} className="h-14 w-full text-lg">
            {!plan ? "Salvar e gerar meu plano de treino" : trainingChanged ? "Salvar e ver opções de treino" : "Salvar"}
          </Button>
          {saved && (
            <Button type="button" size="lg" variant="outline" onClick={view} className="h-14 px-8 sm:shrink-0">
              Cancelar
            </Button>
          )}
        </div>
      )}
      {!showForm && plan && (
        <Section label="Plano de treino">
        <section className="rounded-2xl surface-card p-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <Dumbbell className="h-4 w-4 shrink-0 text-accent" aria-hidden />Plano atual
          </div>
          <div className="mt-2 font-display text-2xl font-bold leading-tight">{plan.method}</div>
          {/* The objective written for the AI has no length limit: long ones open on a tap. */}
          {plan.goal && (plan.goal.length <= 160 ? <p className="mt-1 text-sm">Objetivo: {plan.goal}</p> : (
            <details className="mt-1 text-sm">
              <summary className="cursor-pointer">Objetivo: {plan.goal.slice(0, 140).trimEnd()}…</summary>
              <p className="mt-1 whitespace-pre-line text-muted-foreground">{plan.goal}</p>
            </details>
          ))}
          <div className="mt-1 text-sm text-muted-foreground">
            {plan.days.length} treino{plan.days.length === 1 ? "" : "s"} na sequência · gerado em {new Date(plan.createdAt).toLocaleDateString("pt-BR")} · {doneLog.length} treino{doneLog.length === 1 ? "" : "s"} concluído{doneLog.length === 1 ? "" : "s"} até agora
          </div>
          <p className="mt-2 text-sm text-muted-foreground">Os treinos e os exercícios de cada um estão em <Link to="/treinos" className="font-semibold text-primary underline-offset-4 hover:underline">Treinos</Link>.</p>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-semibold">Sobre o método</summary>
            <p className="mt-2 text-muted-foreground">{plan.summary}</p>
          </details>
          <Button type="button" size="lg" onClick={() => setRegen(true)} className="mt-4 w-full">
            <RefreshCw />Novo treino
          </Button>
          <p className="mt-2 text-center text-xs text-muted-foreground">Escolha ou descreva um novo objetivo e compare variações. O treino atual só muda quando você aprovar.</p>
        </section>
        </Section>
      )}
      <RegenerateDialog open={regen} onOpenChange={setRegen} onDone={() => nav({ to: "/treinos" })} />
    </div>
  );
}

/** View mode: who, the weights from start to goal, the coach's reading of the goal, and the training answers. */
function ProfileSummary({ p, current, start, onEdit }: { p: Profile; current: number; start: WeightEntry | undefined; onEdit: () => void }) {
  const focus = FOCUS.find((f) => f.v === p.focus);
  const level = LEVELS.find((l) => l.v === p.level)?.t.replace(/ \(.*\)$/, "") ?? "—";
  const startKg = start?.kg ?? p.weight;
  const total = Math.abs(startKg - p.goalWeight);
  const done = total > 0 ? Math.min(1, Math.max(0, (startKg - current) / (startKg - p.goalWeight))) : 1;
  const left = roundKg(Math.abs(p.goalWeight - current));
  const change = roundKg(current - startKg);
  const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  const mission = p.focus === "perder" ? `Seu foco é perder gordura: déficit calórico com ${p.days} treinos de ${p.minutes} minutos por semana para manter o músculo.`
    : p.focus === "massa" ? `Seu foco é ganhar massa: um pouco acima do gasto, proteína alta e ${p.days} treinos de ${p.minutes} minutos por semana.`
    : p.focus === "forca" ? `Seu foco é força: cargas progressivas em ${p.days} treinos de ${p.minutes} minutos por semana.`
    : `Seu foco é condicionamento: ${p.days} treinos de ${p.minutes} minutos por semana com cardio no meio.`;
  return (
    <div className="space-y-5">
      <section className="flex items-center gap-4 rounded-2xl surface-card p-4">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-coach font-display text-2xl font-bold uppercase text-on-coach dark:bg-brand dark:text-on-brand">{(p.name || "?").charAt(0)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-lg font-bold leading-tight">{p.name || "Você"}</p>
          <p className="text-sm text-muted-foreground">{p.sex === "m" ? "Masculino" : "Feminino"} · {p.age} anos · {p.height} cm</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onEdit}><Pencil />Editar</Button>
      </section>

      <section className="rounded-2xl surface-card p-4">
        <dl className="grid grid-cols-3 text-center">
          {([["Início", startKg, start ? short(start.date) : "no perfil"], ["Atual", current, change === 0 ? "sem mudança" : `${change > 0 ? "+" : "−"}${fmtKg(Math.abs(change))} kg`], ["Meta", p.goalWeight, left < 0.1 ? "atingida" : `faltam ${fmtKg(left)}`]] as const).map(([label, kg, sub]) => (
            <div key={label}>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="type-number text-2xl leading-tight sm:text-3xl">{fmtKg(kg)}</dd>
              <dd className="text-sm text-muted-foreground">{sub}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${Math.round(done * 100)}% do caminho até a meta`}>
          <div className="h-full rounded-full bg-foreground" style={{ width: `${done * 100}%` }} />
        </div>
      </section>

      <CoachMission text={mission} action={{ label: "Mudar objetivo", onClick: onEdit }} />

      <Section label="Treino">
        <ListGroup>
          <ListRow icon={Target} tone="orange" label="Foco" value={focus?.t ?? "—"} onClick={onEdit} />
          <ListRow icon={CalendarDays} tone="blue" label="Frequência" value={`${p.days}× por semana`} onClick={onEdit} />
          <ListRow icon={Clock} tone="violet" label="Duração" value={`${p.minutes} min`} onClick={onEdit} />
          <ListRow icon={Dumbbell} tone="green" label="Experiência" value={level} onClick={onEdit} />
          <ListRow icon={Activity} tone="teal" label="Atividade" value={ACT.find((a) => a.v === p.activity)?.t.replace(/ \(.*\)$/, "") ?? "—"} onClick={onEdit} />
        </ListGroup>
      </Section>
    </div>
  );
}

/** Ajustes: theme, notifications, connections and the full Configurações, plus signing out. */
function Settings2() {
  const [pref, setPref] = useThemePreference();
  const next = { system: "light", light: "dark", dark: "system" } as const;
  return (
    <Section label="Ajustes" id="ajustes">
      <ListGroup>
        <ListRow icon={Moon} tone="grey" label="Tema" value={{ system: "Automático", light: "Claro", dark: "Escuro" }[pref]} onClick={() => setPref(next[pref])} />
        <ListRow icon={Bell} tone="orange" label="Notificações e lembretes" link={{ to: "/configuracoes", hash: "notificacoes" }} />
        <ListRow icon={Link2} tone="strava" label="Strava, Spotify e Saúde" link={{ to: "/configuracoes", hash: "conexoes" }} />
        <ListRow icon={Settings} tone="blue" label="Todas as configurações" link={{ to: "/configuracoes" }} />
        <ListRow icon={LogOut} tone="grey" label="Sair" onClick={() => { if (confirm("Sair da sua conta neste aparelho?")) void logout(); }} />
      </ListGroup>
    </Section>
  );
}

const WEEKEND_OPTIONS = [0, 150, 250, 400];

/**
 * Weekly distribution of the calories: eat a bit less Monday to Friday to have more on Saturday and Sunday. The
 * weekly total (and so the expected pace) stays the same; carbs take the difference.
 */
function WeekSplit({ profile, onChange }: { profile: Profile; onChange: (extra: number) => void }) {
  const current = profile.weekendExtra ?? 0;
  const base = targets(profile).weekKcal;
  return (
    <section className="rounded-2xl surface-card p-5">
      <h2 className="font-display text-lg font-bold">Calorias na semana</h2>
      <p className="mt-1 text-sm text-muted-foreground">Coma um pouco menos de segunda a sexta para ter mais no sábado e no domingo. O total da semana não muda.</p>
      <p className="mt-3 text-sm font-bold">Calorias a mais no sábado e no domingo</p>
      <div className="mt-1 grid grid-cols-4 gap-2" role="radiogroup" aria-label="Calorias a mais no sábado e no domingo">
        {WEEKEND_OPTIONS.map((extra) => (
          <button key={extra} type="button" role="radio" aria-checked={current === extra} onClick={() => extra !== current && onChange(extra)}
            className={`min-h-11 rounded-full border px-3 text-sm font-bold ${current === extra ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>
            {extra === 0 ? "Igual" : `+${extra}`}
          </button>
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3">
        <div className="flex flex-col rounded-2xl bg-muted/60 p-3">
          <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Seg a sex</dt>
          <dd className="font-display text-2xl font-extrabold tabular-nums">{base - Math.round((current * 2) / 5)}<span className="text-sm font-semibold text-muted-foreground"> kcal</span></dd>
        </div>
        <div className="flex flex-col rounded-2xl bg-muted/60 p-3">
          <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Sáb e dom</dt>
          <dd className="font-display text-2xl font-extrabold tabular-nums">{base + current}<span className="text-sm font-semibold text-muted-foreground"> kcal</span></dd>
        </div>
      </dl>
    </section>
  );
}
