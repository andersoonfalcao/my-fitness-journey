import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarClock, Check, ChevronDown, Minus, Music, Pause, Play, Plus, SkipForward, Target, TrendingUp, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout, Card, Eyebrow } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressBar } from "@/components/ui/meter";
import { useAuth } from "@/lib/auth";
import type { Group } from "@/lib/exercises";
import { deloadRuns, DELOAD_KEY, type Deload } from "@/lib/deload";
import {
  addDays, baseWeeksFor, buildPlan, estimateVdot, fmtKm, formatPace, goalById, gpsDistance, isRun, matchWeek, mondayOf, moveWorkout, nextWorkout, pacesFor, runPerformance,
  planLength, recentWeeklyKm, RUN_GOALS, RUN_PLAN_KEY, segmentsOf, setWeekdays, vdotForPace, vdotOf, weekdaysFor, weekOf, ZONE_LABEL, zonePace,
  type Paces, type RunGoalId, type RunMatch, type RunPlanConfig, type RunSegment, type RunWeek, type RunWorkout, type Zone,
} from "@/lib/running";
import { MobilityButton } from "@/components/MobilityPlayer";
import { AutoPlaylistRow, startWorkoutMusic } from "@/components/SpotifyPlayer";
import { MusicBar } from "@/components/YouTubeMusic";
import { StravaActivityDialog } from "@/components/StravaActivityDialog";
import { SPOTIFY_KEY, type SpotifyAuth } from "@/lib/spotify";
import { useMusicApp } from "@/lib/youtube-music";
import { stravaKey, syncStrava, type StravaActivity } from "@/lib/strava";
import { today, useLocal } from "@/lib/store";
import { speak, unlockVoice } from "@/lib/voice";
import { useWakeLock } from "@/lib/workout-device";
import { cancelRunPush, scheduleRunPush, type RunPushStep } from "@/lib/push";
import { clearLive, LIVE_KEY, readLive, type LiveRun } from "@/lib/run-live";

const monthBefore = (date: string, n: number) => {
  const d = new Date(`${date.slice(0, 7)}-01T12:00:00`);
  d.setMonth(d.getMonth() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};

const WEEKDAY = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const dayName = (date: string) => WEEKDAY[new Date(`${date}T12:00:00`).getDay()]!;
const dayNum = (date: string) => Number(date.slice(8));
const longDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "short" });

/** Zone colours from the design tokens: easy is emerald, threshold amber, fast work red, walking neutral. */
const ZONE_COLOR: Record<Zone, string> = { walk: "var(--line-strong)", E: "var(--accent-base)", M: "var(--info)", HM: "var(--info)", T: "var(--warning)", I: "var(--danger)", R: "var(--danger)" };
const ZONE_BADGE: Record<Zone, "secondary" | "default" | "info" | "warning" | "destructive"> = { walk: "secondary", E: "default", M: "info", HM: "info", T: "warning", I: "destructive", R: "destructive" };

/** Strava runs of the last three months, synced like the rest of the app (at most every 15 minutes). */
function useRuns() {
  const uid = useAuth().user?.uid;
  const t = today();
  const [m0] = useLocal<StravaActivity[]>(stravaKey(t), []);
  const [m1] = useLocal<StravaActivity[]>(stravaKey(monthBefore(t, 1)), []);
  const [m2] = useLocal<StravaActivity[]>(stravaKey(monthBefore(t, 2)), []);
  useEffect(() => {
    if (uid) void syncStrava(uid).catch(() => undefined);
  }, [uid]);
  return useMemo(() => [...m2, ...m1, ...m0].filter(isRun), [m0, m1, m2]);
}

export function RunCoach() {
  const [config, setConfig, ready] = useLocal<RunPlanConfig | null>(RUN_PLAN_KEY, null);
  const runs = useRuns();
  const [view, setView] = useState<"hoje" | "semana" | "plano" | "progresso">("hoje");
  const [picking, setPicking] = useState(false);
  const [guided, setGuided] = useState<RunWorkout | null>(null);
  const [resume, setResume] = useState<LiveRun | null>(null);
  const [moving, setMoving] = useState<RunWorkout | null>(null);
  const [finishedRuns, setFinishedRuns] = useLocal<Record<string, GuidedFinish>>(RUN_FINISHED_KEY, {});
  const t = today();

  const paces = useMemo(() => pacesFor(config?.vdot ?? 33), [config?.vdot]);
  // Semana leve: the runs inside it become easy and shorter.
  const [deload] = useLocal<Deload | null>(DELOAD_KEY, null);
  const plan = useMemo(() => (config ? deloadRuns(buildPlan(config), deload, paces) : []), [config, deload, paces]);

  // A guided run the phone closed in the background opens again where it was.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !plan.length) return;
    resumed.current = true;
    const live = readLive();
    const w = live && (live.workout ?? plan.flatMap((x) => x.workouts).find((x) => x.date === live.workoutDate) ?? plan.flatMap((x) => x.workouts).find((x) => x.date === t));
    if (live && w) { setResume(live); setGuided(w); }
  }, [plan, t]);

  if (!ready) return null;
  if (!config || picking) {
    return <GoalPicker runs={runs} current={config} onCancel={config ? () => setPicking(false) : null}
      onSave={(c) => { setConfig(c); setPicking(false); setView("hoje"); toast.success("Plano de corrida criado"); }} />;
  }

  const goal = goalById(config.goal);
  const week = weekOf(plan, t);
  const finished = plan.length > 0 && t > plan.at(-1)!.workouts.at(-1)!.date;
  const estimate = estimateVdot(runs, t);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Eyebrow>{goal.method}</Eyebrow>
          <h2 className="type-h2">{goal.title}</h2>
          <p className="text-sm text-muted-foreground">
            {week ? `Semana ${week.index + 1} de ${plan.length} · ${week.phase}` : finished ? "Plano concluído" : `Começa ${longDate(config.firstDay ?? config.start)}`}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setPicking(true)}><Target /> Objetivo</Button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="tablist" aria-label="Corrida">
        {([["hoje", "Hoje"], ["semana", "Semana"], ["plano", "Plano"], ["progresso", "Progresso"]] as const).map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={`pressable shrink-0 rounded-full border px-4 py-2 text-sm font-semibold ${view === v ? "border-brand-line bg-brand-soft text-accent" : "border-border bg-card text-muted-foreground"}`}>
            {label}
          </button>
        ))}
      </div>

      {estimate && estimate.vdot >= config.vdot + 1 && (
        <Callout tone="brand" icon={TrendingUp}>
          <div className="space-y-2 text-sm">
            <p><b>Você ficou mais rápido.</b> A corrida de {fmtKm(estimate.activity.distanceM / 1000)} em {formatPace(estimate.activity.movingS / (estimate.activity.distanceM / 1000))} /km indica VDOT {Math.round(estimate.vdot)} (hoje o plano usa {Math.round(config.vdot)}).</p>
            <Button size="sm" onClick={() => { setConfig({ ...config, vdot: Math.round(estimate.vdot * 10) / 10 }); toast.success("Ritmos atualizados"); }}>Atualizar meus ritmos</Button>
          </div>
        </Callout>
      )}

      {view === "hoje" && <TodayView plan={plan} runs={runs} paces={paces} onStart={setGuided} onMove={setMoving} finished={finished} onNew={() => setPicking(true)} guidedToday={finishedRuns[t] ?? null}
        vdot={config.vdot} onUseVdot={(vdot) => { setConfig({ ...config, vdot }); toast.success("Ritmos atualizados pela sua corrida"); }} />}
      {view === "semana" && <WeekView week={week ?? plan[0] ?? null} runs={runs} paces={paces} onStart={setGuided} onMove={setMoving} guidedToday={finishedRuns[t] ?? null} />}
      {view === "plano" && <PlanView plan={plan} runs={runs} paces={paces} config={config} />}
      {view === "progresso" && <ProgressView plan={plan} runs={runs} paces={paces} config={config} />}

      {moving && <MoveDay workout={moving} plan={plan} config={config} onClose={() => setMoving(null)}
        onSave={(c, label) => { setConfig(c); setMoving(null); toast.success(label); }} />}

      {guided && <GuidedRun workout={guided} paces={paces} vdot={config.vdot} initial={resume} onClose={() => { setGuided(null); setResume(null); }}
        onPaces={(vdot) => setConfig((prev) => (prev ? { ...prev, vdot } : prev))}
        onFinish={(r) => setFinishedRuns((prev) => Object.fromEntries([...Object.entries(prev ?? {}).filter(([d]) => d >= addDays(t, -13)), [r.date, r]]))} />}
    </div>
  );
}

// ── Goal picker ─────────────────────────────────────────────────────────────
function GoalPicker({ runs, current, onSave, onCancel }: { runs: StravaActivity[]; current: RunPlanConfig | null; onSave: (c: RunPlanConfig) => void; onCancel: (() => void) | null }) {
  const t = today();
  const estimate = estimateVdot(runs, t);
  const weekly = recentWeeklyKm(runs, t);
  const recommended: RunGoalId = weekly < 5 && !estimate ? "c25k" : weekly < 20 ? "10k" : weekly < 35 ? "21k" : "42k";
  const [goal, setGoal] = useState<RunGoalId>(current?.goal ?? recommended);
  const [days, setDays] = useState(current?.days ?? 3);
  const [raceDate, setRaceDate] = useState(current?.raceDate ?? "");
  const [manual, setManual] = useState<{ km: string; time: string }>({ km: "5", time: "" });
  const [useManual, setUseManual] = useState(!estimate);

  const manualVdot = (() => {
    const km = Number(manual.km.replace(",", "."));
    const parts = manual.time.split(":").map(Number);
    if (!km || parts.some((n) => Number.isNaN(n)) || parts.length < 2) return null;
    const s = parts.length === 3 ? parts[0]! * 3600 + parts[1]! * 60 + parts[2]! : parts[0]! * 60 + parts[1]!;
    const v = vdotOf(km * 1000, s);
    return v > 15 && v < 85 ? v : null;
  })();
  const vdot = (useManual ? manualVdot : estimate?.vdot) ?? current?.vdot ?? 30;
  // The person picks the first day (default: today on a Monday, else the next Monday); weeks still run Monday to Sunday.
  const nextMonday = mondayOf(t) === t ? t : addDays(mondayOf(t), 7);
  const [firstDay, setFirstDay] = useState(() => (current?.firstDay ?? current?.start ?? "") >= t ? (current?.firstDay ?? current!.start) : nextMonday);
  const start = mondayOf(firstDay);
  const g = goalById(goal);
  const firstWeek = buildPlan({ goal, days: goal === "c25k" ? 3 : days, raceDate: null, start, firstDay, vdot: 33, startKm: weekly, createdAt: 0 })[0];
  const fullWeek = goal === "c25k" ? 3 : days;
  const draft = { goal, raceDate: raceDate || null, start, startKm: weekly };
  const weeks = planLength(draft);
  const base = baseWeeksFor(g, weekly);
  const short = !!raceDate && weeks < g.weeks;
  const p = pacesFor(vdot);

  return (
    <div className="space-y-5">
      <div>
        <Eyebrow>Plano de corrida</Eyebrow>
        <h2 className="type-h2">Qual é o seu objetivo?</h2>
        <p className="text-sm text-muted-foreground">Cada objetivo segue um método publicado e usado por treinadores. Você pode trocar quando quiser.</p>
      </div>

      <div className="space-y-2" role="radiogroup" aria-label="Objetivo">
        {RUN_GOALS.map((o) => {
          const needsBase = baseWeeksFor(o, weekly) > 0;
          return (
            <button key={o.id} type="button" role="radio" aria-checked={goal === o.id} onClick={() => setGoal(o.id)}
              className={`pressable w-full rounded-2xl border p-4 text-left ${goal === o.id ? "border-brand bg-brand-soft ring-1 ring-brand" : "border-border bg-card"}`}>
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold">{o.title}</span>
                {o.id === recommended ? <Badge>Recomendado</Badge> : needsBase ? <Badge variant="warning">Pede base</Badge> : null}
              </span>
              <span className="mt-0.5 block text-sm text-muted-foreground"><b className="font-semibold text-foreground">{o.method}.</b> {o.summary}</span>
            </button>
          );
        })}
      </div>

      <Card padding="sm" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-semibold">Dias de corrida por semana</span>
          <div className="flex gap-1.5">
            {[3, 4, 5].map((n) => (
              <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}
                className={`pressable h-10 w-11 rounded-xl border font-display text-base font-semibold ${days === n ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}>{n}</button>
            ))}
          </div>
        </div>
        {goal === "c25k" && days > 3 && <p className="text-sm text-muted-foreground">O Couch to 5K usa 3 sessões por semana. Os outros dias ficam para descanso.</p>}
        <label className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-semibold">Começar em</span>
          <input id="run-first-day" type="date" min={t} value={firstDay} onChange={(e) => e.target.value && setFirstDay(e.target.value < t ? t : e.target.value)}
            className="rounded-xl border border-input bg-muted px-3 py-2 text-sm" />
        </label>
        <p className="-mt-2 text-sm text-muted-foreground">
          {longDate(firstDay).replace(/^./, (c) => c.toUpperCase()).replace(/\.?$/, ".")}{" "}
          {firstWeek && firstWeek.workouts.length < fullWeek
            ? `Começando no meio da semana, a primeira fica com ${firstWeek.workouts.length} ${firstWeek.workouts.length === 1 ? "treino" : "treinos"} (sempre com um dia de descanso entre eles). Depois são ${fullWeek} por semana.`
            : `A primeira semana já tem os ${fullWeek} treinos.`}
        </p>
        <label className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-semibold">Data da prova <span className="text-sm font-normal text-muted-foreground">(opcional)</span></span>
          <input id="run-race-date" type="date" min={addDays(start, 27)} value={raceDate} onChange={(e) => setRaceDate(e.target.value)}
            className="rounded-xl border border-input bg-muted px-3 py-2 text-sm" />
        </label>
      </Card>

      {goal !== "c25k" && (
        <Card padding="sm" className="space-y-3">
          <p className="font-semibold">Seu ritmo hoje</p>
          {estimate && !useManual ? (
            <p className="text-sm text-muted-foreground">
              Pela sua corrida de {longDate(estimate.activity.date)} no Strava ({fmtKm(estimate.activity.distanceM / 1000)} a {formatPace(estimate.activity.movingS / (estimate.activity.distanceM / 1000))} /km), seu VDOT é <b className="text-foreground">{Math.round(estimate.vdot)}</b> e o ritmo leve fica entre {formatPace(p.E)} e {formatPace(p.easySlow)} /km.{" "}
              <button type="button" className="font-semibold text-accent underline underline-offset-4" onClick={() => setUseManual(true)}>Usar outro tempo</button>
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Informe uma prova ou um treino forte recente. Os ritmos vêm da tabela VDOT do Jack Daniels.</p>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <input id="run-test-km" inputMode="decimal" value={manual.km} onChange={(e) => setManual({ ...manual, km: e.target.value })} aria-label="Distância em km" className="w-16 rounded-xl border border-input bg-muted px-3 py-2" />
                <span>km em</span>
                <input id="run-test-time" inputMode="numeric" placeholder="28:14" value={manual.time} onChange={(e) => setManual({ ...manual, time: e.target.value })} aria-label="Tempo (mm:ss ou h:mm:ss)" className="w-24 rounded-xl border border-input bg-muted px-3 py-2" />
                {manualVdot && <span className="text-muted-foreground">VDOT {Math.round(manualVdot)}</span>}
              </div>
              {estimate && <button type="button" className="text-sm font-semibold text-accent underline underline-offset-4" onClick={() => setUseManual(false)}>Usar minha corrida do Strava</button>}
            </div>
          )}
        </Card>
      )}

      <Card variant="highlight" padding="sm">
        <Eyebrow>Seu plano</Eyebrow>
        <p className="type-h3">{g.title}</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Stat value={`${weeks} sem`} label="duração" />
          <Stat value={`${goal === "c25k" ? 3 : days}×`} label="por semana" />
          <Stat value={goal === "c25k" ? "30 min" : `${g.peakKm[days - 3]} km`} label={goal === "c25k" ? "no final" : "pico semanal"} />
        </div>
        {base > 0 && !raceDate && (
          <Callout tone="warning" className="mt-3 p-3 text-sm">
            <span><b>Começa com {base} semanas de base.</b> Hoje você corre cerca de {fmtKm(weekly)} por semana e o {g.method} começa com {g.baseKm} km. O volume sobe até 10% por semana até chegar lá.</span>
          </Callout>
        )}
        {short && (
          <Callout tone="warning" className="mt-3 p-3 text-sm">
            <span><b>Prazo curto.</b> O método pede {g.weeks} semanas e até a prova são {weeks}. O plano começa já numa fase mais avançada.</span>
          </Callout>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Método: {g.source}.</p>
      </Card>

      <div className="flex gap-2">
        {onCancel && <Button variant="outline" className="flex-1" onClick={onCancel}>Cancelar</Button>}
        <Button className="flex-1" disabled={goal !== "c25k" && useManual && !manualVdot && !current}
          onClick={() => onSave({ goal, days: goal === "c25k" ? 3 : days, raceDate: raceDate || null, start, firstDay, vdot: Math.round(vdot * 10) / 10, startKm: weekly, createdAt: Date.now() })}>
          {current ? "Trocar plano" : "Criar meu plano"}
        </Button>
      </div>
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return <div><p className="type-number text-xl">{value}</p><p className="type-caption">{label}</p></div>;
}

// ── Today ───────────────────────────────────────────────────────────────────
function TodayView({ plan, runs, paces, onStart, onMove, finished, onNew, guidedToday, vdot, onUseVdot }: { plan: RunWeek[]; runs: StravaActivity[]; paces: Paces; onStart: (w: RunWorkout) => void; onMove: (w: RunWorkout) => void; finished: boolean; onNew: () => void; guidedToday: GuidedFinish | null; vdot: number; onUseVdot: (vdot: number) => void }) {
  const t = today();
  if (finished) {
    return <EmptyState icon={Check} title="Plano concluído" action={<Button onClick={onNew}>Escolher o próximo objetivo</Button>}>Seu último treino foi o teste. Escolha um novo objetivo e os ritmos partem do seu tempo atual.</EmptyState>;
  }
  const week = weekOf(plan, t);
  const matches = week ? matchWeek(week, runs, t, paces) : [];
  const todays = matches.find((m) => m.workout.date === t);
  const next = nextWorkout(plan, t);
  const lastDone = [...matches].reverse().find((m) => m.activity && m.workout.date <= t);
  // Today's workout is closed once Strava has the run, or once the guided run reached its last step (Strava can take a while).
  const todayDone = !!todays && (todays.status === "done" || todays.status === "partial" || !!guidedToday);
  const shown = todays ? (todayDone ? null : todays.workout) : next;
  const after = nextWorkout(plan, addDays(t, 1));

  return (
    <div className="space-y-4">
      {todayDone && (
        <Card variant="highlight" padding="sm">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-soft text-accent"><Check className="h-5 w-5" /></span>
            <div className="min-w-0">
              <p className="font-semibold">Treino concluído</p>
              <p className="text-sm text-muted-foreground">{todays!.workout.title}</p>
            </div>
          </div>
          {guidedToday && !todays!.activity && (
            <p className="mt-3 text-sm text-muted-foreground">
              Guiado pelo Forma: {clock(guidedToday.seconds)}{guidedToday.meters > 50 ? ` · ${fmtKm(Math.round(guidedToday.meters / 100) / 10)} pelo GPS` : guidedToday.treadmill ? " na esteira" : ""}. Quando a corrida chegar do Strava, a distância e o ritmo aparecem aqui.
            </p>
          )}
          <p className="mt-3 rounded-2xl bg-muted px-3 py-2.5 text-sm text-muted-foreground">
            {after ? `Próximo treino: ${longDate(after.date)}, ${after.title.toLowerCase()}.` : "Esse era o último treino do plano."} Hoje é descanso: beba água e durma bem.
          </p>
        </Card>
      )}
      {todays?.activity && <DoneCard match={todays} runs={runs} vdot={vdot} onUseVdot={onUseVdot} />}
      {shown && <WorkoutCard workout={shown} paces={paces} isToday={shown.date === t} onStart={() => onStart(shown)} onMove={() => onMove(shown)} />}
      {!todays?.activity && lastDone && <DoneCard match={lastDone} runs={runs} vdot={vdot} onUseVdot={onUseVdot} />}
      {shown && shown.date !== t && <p className="text-sm text-muted-foreground">Hoje não tem corrida no plano. Se correr mesmo assim, o Forma encaixa a corrida no treino mais próximo da semana.</p>}
    </div>
  );
}

const RUN_GROUPS: Group[] = ["cardio", "panturrilha", "posterior"];

function WorkoutCard({ workout, paces, isToday, onStart, onMove }: { workout: RunWorkout; paces: Paces; isToday: boolean; onStart: () => void; onMove: () => void }) {
  const range = workout.zone === "E" ? `${formatPace(paces.E)}–${formatPace(paces.easySlow)}` : workout.zone === "walk" ? "—" : formatPace(paces[workout.zone]);
  return (
    <Card variant="highlight" padding="sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={ZONE_BADGE[workout.zone]}>Zona {ZONE_LABEL[workout.zone].toLowerCase()}</Badge>
        <Badge variant="outline">{isToday ? "Hoje" : longDate(workout.date)}</Badge>
        {workout.planned && <Badge variant="secondary">Mudado de {dayName(workout.planned).toLowerCase()}</Badge>}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={onMove}><CalendarClock /> Mudar dia</Button>
      </div>
      <h3 className="type-h3 mt-2">{workout.title}</h3>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Stat value={workout.km ? fmtKm(workout.km) : `${workout.minutes} min`} label={workout.km ? "distância" : "duração"} />
        <Stat value={`~${workout.minutes} min`} label="tempo total" />
        <Stat value={range} label="ritmo /km" />
      </div>
      <ol className="mt-3 divide-y divide-border">
        {workout.steps.map((s, i) => (
          <li key={i} className="grid grid-cols-[6px_1fr_auto] items-center gap-3 py-2.5">
            <span className="h-8 w-1.5 rounded-full" style={{ background: ZONE_COLOR[s.zone] }} aria-hidden />
            <span className="min-w-0"><span className="block text-sm font-semibold">{s.label}</span>{s.detail && <span className="block text-xs text-muted-foreground">{s.detail}</span>}</span>
            <span className="text-right text-sm font-medium tabular-nums">{s.km ? fmtKm(s.km) : s.min ? `${Math.round(s.min)} min` : ""}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 rounded-2xl bg-muted px-3 py-2.5 text-sm text-muted-foreground"><b className="text-foreground">Por quê:</b> {workout.why}</p>
      {isToday && <MobilityButton phase="antes" groups={RUN_GROUPS} className="mt-3" />}
      {isToday && <AutoPlaylistRow kind="run" compact className="mt-2" />}
      {isToday && <Button className="mt-3 w-full" size="lg" onClick={onStart}><Play /> Correr agora</Button>}
      {!isToday && <Button variant="outline" className="mt-3 w-full" onClick={onMove}><CalendarClock /> Correr em outro dia</Button>}
    </Card>
  );
}

/** The Strava run that closed a workout, with what it says about the person: time, pace, heart rate, the 5 km and its VDOT. */
function DoneCard({ match, runs, vdot, onUseVdot }: { match: RunMatch; runs: StravaActivity[]; vdot: number; onUseVdot: (vdot: number) => void }) {
  const a = match.activity!;
  const perf = runPerformance(a, match.workout, runs);
  const record = perf.fiveK !== null && (perf.bestFiveK === null || perf.fiveK < perf.bestFiveK - 1);
  // Offer the run's VDOT for the plan when it is clearly faster than the one in use (a slower day is not a test result).
  // From +1 the "Você ficou mais rápido" callout above already offers it (it reads the same outdoor runs).
  const faster = perf.vdot !== null && perf.vdot >= vdot + 0.5 && perf.vdot < vdot + 1 && a.elevationM > 0;
  return (
    <Card padding="sm">
      <div className="flex items-center justify-between gap-3">
        <Eyebrow tone="muted">{match.workout.date === today() ? "Hoje" : longDate(match.workout.date)} · seu desempenho</Eyebrow>
        <StatusBadge status={match.status} />
      </div>
      <p className="mt-1 font-semibold">{a.name || match.workout.title}</p>
      <p className="text-sm text-muted-foreground">
        {perf.plannedKm !== null ? `No lugar do treino do plano: ${match.workout.title.toLowerCase()}` : match.workout.title}
        {match.paceNote && perf.plannedKm === null ? ` · ${match.paceNote.split(", ")[1]}` : ""}
      </p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Stat value={`${perf.km.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} km`} label="distância" />
        <Stat value={clock(Math.round(perf.seconds))} label="tempo" />
        <Stat value={perf.pace ? formatPace(perf.pace) : "—"} label="ritmo /km" />
        {a.avgHr ? <Stat value={`${Math.round(a.avgHr)} bpm`} label="FC média" /> : null}
        {a.cadence ? <Stat value={`${Math.round(a.cadence * 2)} ppm`} label="cadência" /> : null}
        {a.elevationM > 0 ? <Stat value={`${Math.round(a.elevationM)} m`} label="subida" /> : null}
      </div>
      {perf.fiveK !== null && (
        <div className="mt-3 rounded-2xl bg-muted px-3 py-2.5 text-sm">
          <p>
            <b>5 km em {clock(Math.round(perf.fiveK))}</b>
            {record ? (perf.bestFiveK !== null ? `: seu melhor 5 km, ${clock(Math.round(perf.bestFiveK - perf.fiveK))} mais rápido que o anterior (${clock(Math.round(perf.bestFiveK))}).` : ": seu primeiro 5 km registrado.")
              : perf.bestFiveK !== null ? `. Seu melhor segue ${clock(Math.round(perf.bestFiveK))}.` : "."}
          </p>
          {perf.vdot !== null && <p className="text-muted-foreground">Equivale a VDOT {Math.round(perf.vdot)} (o plano usa {Math.round(vdot)}).</p>}
        </div>
      )}
      {faster && (
        <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => onUseVdot(perf.vdot!)}>
          <TrendingUp /> Usar essa corrida nos meus ritmos
        </Button>
      )}
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><span className="h-3 w-3 rounded-sm bg-strava" aria-hidden />Marcado pela corrida do Strava{a.date !== match.workout.date ? ` de ${longDate(a.date)}` : ""}</p>
    </Card>
  );
}

function StatusBadge({ status }: { status: RunMatch["status"] }) {
  if (status === "done") return <Badge variant="success"><Check /> Feito</Badge>;
  if (status === "partial") return <Badge variant="warning">Parcial</Badge>;
  if (status === "missed") return <Badge variant="secondary">Não feito</Badge>;
  if (status === "today") return <Badge variant="solid">Hoje</Badge>;
  return <Badge variant="outline">No plano</Badge>;
}

// ── Week ────────────────────────────────────────────────────────────────────
function WeekView({ week, runs, paces, onStart, onMove, guidedToday }: { week: RunWeek | null; runs: StravaActivity[]; paces: Paces; onStart: (w: RunWorkout) => void; onMove: (w: RunWorkout) => void; guidedToday: GuidedFinish | null }) {
  const t = today();
  if (!week) return null;
  const matches = matchWeek(week, runs, t, paces);
  const doneKm = matches.reduce((s, m) => s + (m.activity ? m.activity.distanceM / 1000 : 0), 0);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week.start, i));
  return (
    <div className="space-y-3">
      <Card padding="sm">
        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat value={fmtKm(Math.round(doneKm * 10) / 10)} label="feitos" />
          <Stat value={week.km ? fmtKm(week.km) : "—"} label="no plano" />
          <Stat value={`${matches.filter((m) => m.activity).length} de ${matches.length}`} label="corridas" />
        </div>
        <ProgressBar className="mt-3" value={matches.filter((m) => m.status === "done").length} max={matches.length} label="Corridas feitas na semana" />
        {week.lighter && <p className="mt-2 text-xs text-muted-foreground">Semana mais leve: a cada 4 semanas o volume baixa para o corpo assimilar o treino.</p>}
      </Card>
      {days.map((d) => {
        const m = matches.find((x) => x.workout.date === d);
        if (!m) {
          return (
            <div key={d} className="grid grid-cols-[40px_1fr] items-center gap-3 rounded-2xl border border-dashed border-line-strong px-4 py-3">
              <DayLabel date={d} /><span className="text-sm text-muted-foreground">Sem corrida</span>
            </div>
          );
        }
        const movable = !m.activity && !(m.status === "today" && guidedToday);
        return (
          <div key={d} className={`grid grid-cols-[40px_1fr_auto] items-center gap-3 rounded-2xl border bg-card px-4 py-3 ${d === t ? "border-brand ring-1 ring-brand" : "border-border"}`}>
            <DayLabel date={d} />
            <div className="min-w-0">
              <p className="text-sm font-semibold">{m.workout.title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {m.activity ? `Strava: ${fmtKm(m.activity.distanceM / 1000)} · ${formatPace(m.activity.movingS / (m.activity.distanceM / 1000))} /km` : m.workout.steps.map((s) => s.label).slice(0, 2).join(" · ")}
              </p>
              {movable && (
                <button type="button" onClick={() => onMove(m.workout)} className="mt-1 inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-accent">
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden /> {m.workout.planned ? `Mudado de ${dayName(m.workout.planned).toLowerCase()} · mudar` : "Mudar dia"}
                </button>
              )}
            </div>
            {m.status === "today" && guidedToday ? <Badge variant="success"><Check /> Concluído</Badge>
              : m.status === "today" ? <Button size="sm" onClick={() => onStart(m.workout)}><Play /> Correr</Button> : <StatusBadge status={m.status} />}
          </div>
        );
      })}
    </div>
  );
}

function DayLabel({ date }: { date: string }) {
  return <span className="text-center text-xs font-semibold uppercase leading-tight text-muted-foreground">{dayName(date)}<b className="block font-display text-xl text-foreground">{dayNum(date)}</b></span>;
}

// ── Whole plan ──────────────────────────────────────────────────────────────
function PlanView({ plan, runs, paces, config }: { plan: RunWeek[]; runs: StravaActivity[]; paces: Paces; config: RunPlanConfig }) {
  const t = today();
  const [open, setOpen] = useState<number | null>(weekOf(plan, t)?.index ?? 0);
  const goal = goalById(config.goal);
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">{goal.source}. Volume sobe no máximo 10% por semana, com uma semana mais leve a cada 4.</p>
      {plan.map((w) => {
        const isOpen = open === w.index;
        const matches = matchWeek(w, runs, t, paces);
        const done = matches.filter((m) => m.status === "done" || m.status === "partial").length;
        const current = t >= w.start && t < addDays(w.start, 7);
        return (
          <div key={w.index} className={`rounded-2xl border bg-card ${current ? "border-brand" : "border-border"}`}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : w.index)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
              <span className="type-number w-8 text-lg text-muted-foreground">{w.index + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{w.phase}{w.lighter ? " · leve" : ""}</span>
                <span className="block text-xs text-muted-foreground">{new Date(`${w.start}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "short" })} · {w.km ? fmtKm(w.km) : `${w.workouts.length} sessões`}{w.start <= t ? ` · ${done} de ${w.workouts.length} feitos` : ""}</span>
              </span>
              <ChevronDown className={`h-5 w-5 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden />
            </button>
            {isOpen && (
              <ul className="divide-y divide-border border-t border-border px-4">
                {matches.map((m) => (
                  <li key={m.workout.date} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0 text-sm"><b className="font-semibold">{dayName(m.workout.date)} {dayNum(m.workout.date)}</b> · {m.workout.title}</span>
                    <StatusBadge status={m.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Progress ────────────────────────────────────────────────────────────────
function ProgressView({ plan, runs, paces, config }: { plan: RunWeek[]; runs: StravaActivity[]; paces: Paces; config: RunPlanConfig }) {
  const t = today();
  const thisWeek = mondayOf(t);
  // Six weeks of runs before this one, this week, then up to three weeks of the plan.
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<StravaActivity | null>(null);
  const bars: { start: string; label: string; km: number; planned: boolean }[] = [];
  for (let i = -6; i <= 3; i++) {
    const start = addDays(thisWeek, i * 7);
    const label = `${dayNum(start)}/${Number(start.slice(5, 7))}`;
    if (i <= 0) {
      const km = runs.filter((a) => a.date >= start && a.date < addDays(start, 7)).reduce((s, a) => s + a.distanceM, 0) / 1000;
      bars.push({ start, label, km: Math.round(km * 10) / 10, planned: false });
    } else {
      const w = plan.find((x) => x.start === start);
      if (w) bars.push({ start, label, km: w.km, planned: true });
    }
  }
  const max = Math.max(5, ...bars.map((b) => b.km));
  const top = Math.ceil(max / 5) * 5;
  const done = plan.flatMap((w) => (w.start <= t ? matchWeek(w, runs, t, paces) : [])).filter((m) => m.workout.date < t || m.activity);
  const kept = done.filter((m) => m.status === "done").length;
  const easy = done.filter((m) => m.activity && m.paceNote && (m.workout.kind === "easy" || m.workout.kind === "long"));
  const tooFast = easy.filter((m) => m.paceNote!.includes("mais rápido")).length;

  return (
    <div className="space-y-4">
      <Card padding="sm">
        <Eyebrow tone="muted">Km por semana</Eyebrow>
        <div className="mt-3 flex h-44 items-end gap-1">
          {bars.map((b) => (
            <button key={b.start} type="button" aria-pressed={selected === b.start} onClick={() => setSelected(selected === b.start ? null : b.start)}
              aria-label={`Semana de ${b.label}: ${b.km.toLocaleString("pt-BR")} km${b.planned ? " no plano" : ""}`}
              className={`flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-lg px-0.5 pb-0.5 transition-colors ${selected === b.start ? "bg-brand-soft" : "hover:bg-muted"}`}>
              <span className="text-[10px] font-semibold tabular-nums">{b.km ? b.km.toLocaleString("pt-BR") : ""}</span>
              <span className={`block w-full rounded-md ${selected && selected !== b.start ? "opacity-50" : ""}`} style={{ height: `${(b.km / top) * 110}px`, minHeight: 2, background: b.planned ? "var(--line-strong)" : "var(--accent-base)" }} />
              <span className={`text-[10px] ${selected === b.start ? "font-semibold text-accent" : "text-muted-foreground"}`}>{b.label}</span>
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent-base)]" />Feito (Strava)</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--line-strong)]" />No plano</span>
        </div>
        {!selected && <p className="mt-2 text-xs text-muted-foreground">Toque numa semana para ver as corridas.</p>}
      </Card>

      {selected && <WeekDetail start={selected} plan={plan} runs={runs} paces={paces} onOpen={setOpen} onClose={() => setSelected(null)} />}
      <StravaActivityDialog activity={open} onClose={() => setOpen(null)} />

      {done.length > 0 && (
        <Card padding="sm" className="grid grid-cols-2 gap-3">
          <Stat value={`${kept} de ${done.length}`} label="treinos cumpridos" />
          <Stat value={easy.length ? `${Math.round(((easy.length - tooFast) / easy.length) * 100)}%` : "—"} label="leves no ritmo certo" />
        </Card>
      )}

      <Card padding="sm">
        <Eyebrow tone="muted">Seus ritmos · VDOT {Math.round(config.vdot)}</Eyebrow>
        <table className="mt-2 w-full text-sm">
          <tbody className="divide-y divide-border">
            {([["E", "Leve e longão", `${formatPace(paces.E)} – ${formatPace(paces.easySlow)}`], ["M", "Maratona", formatPace(paces.M)], ["HM", "Meia maratona", formatPace(paces.HM)], ["T", "Limiar", formatPace(paces.T)], ["I", "Intervalado", formatPace(paces.I)], ["R", "Repetição", formatPace(paces.R)]] as const).map(([z, label, v]) => (
              <tr key={z}><td className="py-2"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: ZONE_COLOR[z] }} />{label}</td><td className="py-2 text-right font-semibold tabular-nums">{v} /km</td></tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">Tabela VDOT do Jack Daniels. Quando uma corrida sua indicar um VDOT maior, o Forma oferece atualizar os ritmos.</p>
      </Card>
    </div>
  );
}

/** One week of the chart: its Strava runs (each opens the activity's details) and, when the plan covers it, its workouts. */
function WeekDetail({ start, plan, runs, paces, onOpen, onClose }: { start: string; plan: RunWeek[]; runs: StravaActivity[]; paces: Paces; onOpen: (a: StravaActivity) => void; onClose: () => void }) {
  const t = today();
  const end = addDays(start, 7);
  const week = plan.find((w) => w.start === start) ?? null;
  const matches = week ? matchWeek(week, runs, t, paces) : [];
  const list = runs.filter((a) => a.date >= start && a.date < end).sort((a, b) => a.start.localeCompare(b.start));
  const km = list.reduce((s, a) => s + a.distanceM, 0) / 1000;
  const secs = list.reduce((s, a) => s + a.movingS, 0);
  const range = `${dayNum(start)}/${Number(start.slice(5, 7))} a ${dayNum(addDays(start, 6))}/${Number(addDays(start, 6).slice(5, 7))}`;
  return (
    <Card padding="sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Eyebrow>Semana de {range}</Eyebrow>
          <p className="type-h3">{list.length ? `${list.length} ${list.length === 1 ? "corrida" : "corridas"} · ${fmtKm(Math.round(km * 10) / 10)}` : week && start > t ? "Semana do plano" : "Sem corridas"}</p>
          {list.length > 0 && <p className="text-sm text-muted-foreground">{clock(secs)} correndo · média {formatPace(secs / km)} /km</p>}
          {week && <p className="text-sm text-muted-foreground">Plano: {week.phase}{week.km ? ` · ${fmtKm(week.km)}` : ""}</p>}
        </div>
        <Button variant="ghost" size="icon" aria-label="Fechar semana" onClick={onClose}><X /></Button>
      </div>
      {list.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {list.map((a) => {
            const m = matches.find((x) => x.activity?.id === a.id);
            return (
              <li key={a.id}>
                <button type="button" onClick={() => onOpen(a)} className="pressable grid w-full grid-cols-[40px_1fr_auto] items-center gap-3 py-2.5 text-left">
                  <DayLabel date={a.date} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{m ? m.workout.title : a.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {fmtKm(Math.round(a.distanceM / 100) / 10)} · {formatPace(a.movingS / (a.distanceM / 1000))} /km · {clock(a.movingS)}{a.avgHr ? ` · ${Math.round(a.avgHr)} bpm` : ""}
                    </span>
                  </span>
                  {m ? <StatusBadge status={m.status} /> : <ChevronDown className="-rotate-90 h-4 w-4 text-muted-foreground" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {week && matches.some((m) => !m.activity) && (
        <ul className="mt-2 divide-y divide-border border-t border-border">
          {matches.filter((m) => !m.activity).map((m) => (
            <li key={m.workout.date} className="grid grid-cols-[40px_1fr_auto] items-center gap-3 py-2.5">
              <DayLabel date={m.workout.date} />
              <span className="min-w-0 text-sm"><b className="block font-semibold">{m.workout.title}</b><span className="text-xs text-muted-foreground">{m.workout.km ? fmtKm(m.workout.km) : `${m.workout.minutes} min`}</span></span>
              <StatusBadge status={m.status} />
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Toque numa corrida para ver mapa, parciais por km e frequência cardíaca.</p>}
    </Card>
  );
}

// ── Move a workout ──────────────────────────────────────────────────────────
const WEEKDAY_FULL = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const weekdayIndex = (date: string) => (new Date(`${date}T12:00:00`).getDay() + 6) % 7;

/**
 * Moves one workout to another free day of its week (from today on). Optionally the new weekday replaces the old
 * one in the following weeks too, so the plan keeps the person's routine.
 */
function MoveDay({ workout, plan, config, onSave, onClose }: { workout: RunWorkout; plan: RunWeek[]; config: RunPlanConfig; onSave: (c: RunPlanConfig, label: string) => void; onClose: () => void }) {
  const t = today();
  const week = weekOf(plan, workout.date);
  const [to, setTo] = useState(workout.date);
  const [repeat, setRepeat] = useState(false);
  if (!week) return null;
  const others = week.workouts.filter((w) => w !== workout && w.date !== workout.date).map((w) => w.date);
  const firstOpen = [t, week.firstDay ?? week.start].sort().at(-1)!;
  const days = Array.from({ length: 7 }, (_, i) => addDays(week.start, i));
  const origin = workout.planned ?? workout.date;
  // The routine changes from next week: the weekday this workout had in the plan gives way to the new one.
  const nextMonday = addDays(week.start, 7);
  const count = config.goal === "c25k" ? 3 : config.days;
  const pattern = weekdaysFor(config, nextMonday, count);
  const canRepeat = plan.some((w) => w.start === nextMonday) && pattern.includes(weekdayIndex(origin)) && !pattern.includes(weekdayIndex(to));
  const besideRun = others.some((d) => d === addDays(to, -1) || d === addDays(to, 1));
  const isLong = workout.kind === "long" || (workout.kind === "race" && week.workouts.at(-1) === workout);

  function save() {
    let c = config;
    if (repeat && canRepeat) c = setWeekdays(c, pattern.map((d) => (d === weekdayIndex(origin) ? weekdayIndex(to) : d)), nextMonday);
    c = moveWorkout(c, workout, to);
    onSave(c, repeat && canRepeat ? `Treino de ${WEEKDAY_FULL[weekdayIndex(origin)]} passa para ${WEEKDAY_FULL[weekdayIndex(to)]}, nesta e nas próximas semanas` : `Treino mudado para ${longDate(to)}`);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mudar o dia</DialogTitle>
          <DialogDescription>{workout.title}. Escolha outro dia desta semana.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-7 gap-1.5" role="radiogroup" aria-label="Novo dia">
          {days.map((d) => {
            const busy = others.includes(d);
            const past = d < firstOpen;
            const selected = d === to;
            return (
              <button key={d} type="button" role="radio" aria-checked={selected} disabled={(busy || past) && !selected}
                onClick={() => setTo(d)}
                className={`pressable flex flex-col items-center rounded-2xl border py-2 text-xs font-semibold uppercase disabled:opacity-35 ${selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground"}`}>
                {dayName(d)}<b className={`font-display text-lg ${selected ? "" : "text-foreground"}`}>{dayNum(d)}</b>
                <span className="text-[10px] font-medium normal-case">{busy ? "corrida" : d === t ? "hoje" : d === origin && workout.planned ? "plano" : ""}</span>
              </button>
            );
          })}
        </div>
        {besideRun && <Callout tone="warning" className="p-3 text-sm"><span>Fica colado em outra corrida. Se der, deixe um dia de descanso entre elas{isLong ? ", ainda mais antes ou depois do longão" : ""}.</span></Callout>}
        {canRepeat && to !== workout.date && (
          <label className="flex items-start gap-3 rounded-2xl bg-muted p-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--accent-strong)]" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
            <span>Correr de <b>{WEEKDAY_FULL[weekdayIndex(to)]}</b> em vez de {WEEKDAY_FULL[weekdayIndex(origin)]} nas próximas semanas também</span>
          </label>
        )}
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button className="flex-1" disabled={to === workout.date} onClick={save}>Mudar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Guided run ──────────────────────────────────────────────────────────────
type Fix = { lat: number; lng: number; t: number };

/**
 * Follows the workout segment by segment: a countdown (time segments) or the distance left (GPS), the target pace
 * and the live pace, with a spoken cue at each change. GPS only runs while the screen is on, so the screen is kept on.
 * Nothing is saved here: the run recorded on Strava is what marks the workout as done.
 */
function GuidedRun({ workout, paces, vdot, initial, onClose, onFinish, onPaces }: { workout: RunWorkout; paces: Paces; vdot: number; initial: LiveRun | null; onClose: () => void; onFinish: (r: GuidedFinish) => void; onPaces: (vdot: number) => void }) {
  const uid = useAuth().user?.uid;
  // Treadmill: no GPS, so distance steps become time at the target pace, and the target is shown as belt speed.
  const [treadmill, setTreadmill] = useState(() => { if (initial) return initial.treadmill; try { return localStorage.getItem(TREADMILL_KEY) === "1"; } catch { return false; } });
  // Paces the person set during the run, per zone (s/km): they replace the plan's target for every step of that zone.
  const [adj, setAdj] = useState<Partial<Record<Zone, number>>>(initial?.adj ?? {});
  // The plan's paces when the run started: a recalibration at the end must not move the targets on screen.
  const [base] = useState(paces);
  const segments = useMemo(() => {
    const list = segmentsOf(workout, base).map((s): RunSegment => {
      const own = s.pace ? adj[s.zone] : undefined;
      if (!own || !s.pace) return s;
      const shift = own - segmentPace(s, base);
      return { ...s, pace: [s.pace[0] + shift, s.pace[1] + shift] };
    });
    return treadmill
      ? list.map((s): RunSegment => {
          if (!s.meters) return s;
          const { meters, ...rest } = s;
          return { ...rest, seconds: Math.round((meters / 1000) * segmentPace(s, base)) };
        })
      : list;
  }, [workout, base, treadmill, adj]);
  const zoneTime = useRef<Partial<Record<Zone, number>>>(initial?.zoneTime ?? {});
  const [recal, setRecal] = useState<{ from: number; to: number } | null>(null);
  const [index, setIndex] = useState(initial?.index ?? 0);
  // The clock follows the wall clock, not a ticking counter: a phone freezes a page whose screen is off, and on the
  // way back the time that passed is counted and the steps that ended meanwhile are skipped over.
  const [banked, setBanked] = useState(initial?.banked ?? 0); // ms run before the last start/resume
  const [resumedAt, setResumedAt] = useState<number | null>(initial?.resumedAt ?? null);
  const [now, setNow] = useState(() => Date.now());
  const running = resumedAt !== null;
  const total = Math.floor((banked + (resumedAt !== null ? Math.max(0, now - resumedAt) : 0)) / 1000);
  const [segStart, setSegStart] = useState(initial?.segStart ?? 0); // total seconds when the current step began
  const elapsed = Math.max(0, total - segStart);
  const [meters, setMeters] = useState(0); // metres in the current segment
  const [totalM, setTotalM] = useState(initial?.totalM ?? 0);
  const warned = useRef(-1);
  const [pace, setPace] = useState<number | null>(null);
  const [gps, setGps] = useState<"off" | "waiting" | "ok" | "denied">("off");
  const fixes = useRef<Fix[]>([]);
  const last = useRef<Fix | null>(null);
  const lastPaceCue = useRef(0);
  useWakeLock(running);

  const [spotify] = useLocal<SpotifyAuth | null>(SPOTIFY_KEY, null);
  const { app: musicApp } = useMusicApp();
  const seg: RunSegment | undefined = segments[index];
  // All steps run; the workout itself only ends when the person taps "Concluir treino".
  const done = index >= segments.length;
  const [concluded, setConcluded] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);

  /**
   * "Concluir treino" is the only way out once the run started (no close button, a reload reopens it): it closes
   * today's workout, so it can't be started again the same day, and recalibrates the paces from what was run.
   */
  function conclude() {
    if (running) pause();
    setConcluded(true);
    setConfirmEnd(false);
    clearLive();
    if (pushed.current) { cancelRunPush(); pushed.current = false; }
    onFinish({ date: today(), title: workout.title, seconds: total, meters: Math.round(totalM), treadmill });
    applyRecalibration();
    speak("Treino concluído. Bom trabalho! Salve a corrida no Strava.");
  }

  // The run survives the page being closed by the phone: its state is kept on the device until it is concluded.
  useEffect(() => {
    if (concluded || total === 0 && !running) return;
    const live: LiveRun = { date: today(), workoutDate: workout.date, workout, banked, resumedAt, index, segStart, adj, treadmill, totalM: Math.round(totalM), zoneTime: zoneTime.current };
    try { localStorage.setItem(LIVE_KEY, JSON.stringify(live)); } catch { /* private mode */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [banked, resumedAt, index, segStart, adj, treadmill, Math.round(totalM / 50), concluded]);

  // Notifications with the screen off: the server sends one at the end of each step (times known in advance:
  // every time step from the current one until the first distance step). Sent again on start, pause, skip or new pace.
  const pushed = useRef(false);
  useEffect(() => {
    if (!running || done || !seg) {
      if (pushed.current) { cancelRunPush(); pushed.current = false; }
      return;
    }
    const nowMs = Date.now();
    const ranMs = banked + (nowMs - (resumedAt ?? nowMs));
    const steps: RunPushStep[] = [];
    let at = nowMs - ranMs + segStart * 1000; // wall time the current step began
    for (let i = index; i < segments.length; i++) {
      const s = segments[i]!;
      if (!s.seconds) break;
      at += s.seconds * 1000;
      const next = segments[i + 1];
      steps.push(next ? { at, title: next.label, body: describe(next) } : { at, title: "Última etapa feita ✅", body: "Abra o forma e toque em Concluir treino." });
    }
    scheduleRunPush(steps.filter((x) => x.at > nowMs));
    pushed.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, done, index, segStart, segments]);

  /** One line for a step's notification: belt speed or pace, and how long or how far. */
  function describe(s: RunSegment) {
    const amount = s.seconds ? (s.seconds >= 60 ? `${Math.round(s.seconds / 60)} min` : `${s.seconds} s`) : s.meters ? distLabelM(s.meters) : "";
    const target = !s.pace ? (s.zone === "walk" ? "Caminhando" : "Trote leve") : treadmill ? `Esteira a ${speedOf(segmentPace(s, base)).replace(".", ",")} km/h` : `Ritmo ${s.zone === "E" ? `${formatPace(s.pace[0])}–${formatPace(s.pace[1])}` : formatPace(segmentPace(s, base))} /km`;
    return [target, amount].filter(Boolean).join(" · ");
  }

  /**
   * The next workouts follow what the person ran: each zone whose pace was changed and held for 3 minutes or more
   * gives the VDOT whose table puts that zone at the new pace; the zones are averaged by time.
   */
  function recalibrated() {
    let sum = 0, weight = 0;
    for (const [zone, pace] of Object.entries(adj) as [Exclude<Zone, "walk">, number][]) {
      const secs = (zoneTime.current[zone] ?? 0) + (seg?.pace && seg.zone === zone ? elapsed : 0);
      if (secs < 180) continue;
      sum += vdotForPace(zone, pace) * secs;
      weight += secs;
    }
    if (!weight) return null;
    const next = Math.round((sum / weight) * 10) / 10;
    return Math.abs(next - vdot) >= 0.3 ? next : null;
  }
  function applyRecalibration() {
    const next = recalibrated();
    if (next === null) return null;
    setRecal({ from: vdot, to: next });
    onPaces(next);
    return next;
  }

  /** Faster or slower for this zone: 0.5 km/h steps on the treadmill (8,1 → 8,5 → 9), 5 s/km on the road. */
  function nudge(dir: 1 | -1) {
    if (!seg?.pace) return;
    const current = segmentPace(seg, base);
    const next = treadmill ? 3600 / Math.max(3, Math.round((Number(speedOf(current)) + dir * 0.5) * 2) / 2) : Math.max(150, current - dir * 5);
    setAdj((a) => ({ ...a, [seg.zone]: next }));
    speak(treadmill ? `Esteira a ${speedOf(next).replace(".", ",")} quilômetros por hora.` : `Ritmo ${formatPace(next).replace(":", " e ")} por quilômetro.`);
  }

  // Clock: redraws every second, and at once when the app comes back to the screen.
  useEffect(() => {
    if (!running || done) return;
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); window.removeEventListener("pageshow", tick); };
  }, [running, done]);

  // GPS: distance from fixes better than 25 m, pace over the last ~30 s.
  useEffect(() => {
    if (!running || done || treadmill || typeof navigator === "undefined" || !navigator.geolocation) return;
    setGps((g) => (g === "ok" ? g : "waiting"));
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        if (pos.coords.accuracy > 25) return;
        const fix = { lat: pos.coords.latitude, lng: pos.coords.longitude, t: pos.timestamp };
        setGps("ok");
        if (last.current) {
          const d = gpsDistance(last.current, fix);
          const dt = (fix.t - last.current.t) / 1000;
          if (d < 1 || dt <= 0 || d / dt > 10) { if (d / dt > 10) last.current = fix; return; } // ignore jitter and jumps
          setMeters((m) => m + d);
          setTotalM((m) => m + d);
        }
        last.current = fix;
        fixes.current = [...fixes.current.filter((f) => fix.t - f.t <= 30000), fix];
        const first = fixes.current[0]!;
        const span = fixes.current.reduce((s, f, i, a) => (i ? s + gpsDistance(a[i - 1]!, f) : 0), 0);
        if (fix.t - first.t >= 10000 && span > 15) setPace((fix.t - first.t) / 1000 / (span / 1000));
      },
      (err) => setGps(err.code === err.PERMISSION_DENIED ? "denied" : "waiting"),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [running, done, treadmill]);

  // Step end: by time, or by GPS distance. After the page was frozen, every time step that ended meanwhile is passed.
  useEffect(() => {
    if (!seg || !running) return;
    let i = index, st = segStart;
    while (segments[i]) {
      const s = segments[i]!;
      const over = s.seconds ? total - st >= s.seconds : s.meters ? i === index && meters >= s.meters : false;
      if (!over) break;
      const used = s.seconds ?? total - st;
      if (s.pace) zoneTime.current[s.zone] = (zoneTime.current[s.zone] ?? 0) + used;
      st += used;
      i++;
    }
    if (i !== index) goTo(i, st);
    else if (seg.seconds && seg.seconds >= 30 && seg.seconds - elapsed <= 10 && seg.seconds - elapsed > 7 && warned.current !== index) {
      warned.current = index;
      speak(`Faltam 10 segundos. Depois: ${segments[index + 1]?.label ?? "fim"}.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, meters]);

  // Spoken pace check at most once a minute, when clearly off the target.
  useEffect(() => {
    if (!seg?.pace || pace === null || !running || total - lastPaceCue.current < 60 || elapsed < 30) return;
    if (pace < seg.pace[0] - 5) { speak("Mais devagar. Você está acima do ritmo."); lastPaceCue.current = total; }
    else if (pace > seg.pace[1] + 10 && seg.zone !== "E") { speak("Acelere um pouco."); lastPaceCue.current = total; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pace]);

  function cue(s: RunSegment | undefined) {
    if (!s) { speak("Todas as etapas feitas. Toque em concluir treino."); return; }
    const amount = s.seconds ? (s.seconds >= 60 ? `${Math.round(s.seconds / 60)} minutos` : `${s.seconds} segundos`) : s.meters ? (s.meters >= 1000 ? `${(s.meters / 1000).toLocaleString("pt-BR")} quilômetros` : `${s.meters} metros`) : "";
    const target = treadmill
      ? `, esteira a ${speedOf(segmentPace(s, base)).replace(".", ",")} quilômetros por hora`
      : s.pace ? (s.zone === "E" ? ", ritmo leve" : `, ritmo ${formatPace((s.pace[0] + s.pace[1]) / 2).replace(":", " e ")} por quilômetro`) : "";
    speak(`${s.label}. ${amount}${target}.`);
  }

  function goTo(next: number, startedAt: number) {
    setIndex(next);
    setSegStart(startedAt);
    setMeters(0);
    cue(segments[next]);
    if (next >= segments.length) pause();
  }

  /**
   * "Pular etapa" (for when something forces it): the step counts as done as planned, at its pace and for its time.
   * What was left of it is added to the clock (and, for a distance step, to the distance).
   */
  function advance() {
    if (!seg) return;
    const pace = segmentPace(seg, base);
    const leftS = seg.seconds ? Math.max(0, seg.seconds - elapsed) : seg.meters ? Math.round((Math.max(0, seg.meters - meters) / 1000) * pace) : 0;
    const leftM = seg.meters ? Math.max(0, seg.meters - meters) : 0;
    if (seg.pace) zoneTime.current[seg.zone] = (zoneTime.current[seg.zone] ?? 0) + elapsed + leftS;
    setBanked((b) => b + leftS * 1000);
    if (leftM) setTotalM((m) => m + leftM);
    goTo(index + 1, total + leftS);
  }

  function pause() {
    const at = Date.now();
    setBanked((b) => b + (resumedAt !== null ? Math.max(0, at - resumedAt) : 0));
    setResumedAt(null);
    setNow(at);
  }

  function start() {
    unlockVoice();
    const at = Date.now();
    setResumedAt(at);
    setNow(at);
    if (total === 0) { cue(seg); if (musicApp === "spotify") startWorkoutMusic(uid, "run"); }
  }

  const remaining = seg ? (seg.seconds ? `${clock(Math.max(0, seg.seconds - elapsed))}` : seg.meters ? distanceLeft(seg.meters - meters) : "") : "";
  const progress = seg ? (seg.seconds ? elapsed / seg.seconds : seg.meters ? meters / seg.meters : 0) : 1;
  const paceState = seg?.pace && pace !== null ? (pace < seg.pace[0] - 5 ? "fast" : pace > seg.pace[1] + 10 ? "slow" : "ok") : null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]" role="dialog" aria-modal aria-label="Correr agora">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0"><Eyebrow>Correr agora</Eyebrow><p className="truncate font-semibold">{workout.title}</p></div>
        {total > 0 && !concluded && <span className="type-number shrink-0 text-lg tabular-nums">{clock(total)}</span>}
      </div>
      {/* Music: the same Spotify remote as the gym workout (plays in the Spotify app); a link to connect it otherwise. */}
      {spotify?.refresh || musicApp === "youtube" ? (
        <MusicBar className="mx-4" />
      ) : (
        <Link to="/configuracoes" className="mx-4 flex min-h-11 items-center gap-2 rounded-2xl bg-muted px-3 text-sm text-muted-foreground">
          <Music className="h-4 w-4 shrink-0" aria-hidden /> Conecte o Spotify em Configurações para controlar a música aqui
        </Link>
      )}

      <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
        {concluded ? (
          <>
            <span className="grid h-16 w-16 place-items-center rounded-full bg-brand-soft text-accent"><Check className="h-8 w-8" /></span>
            <p className="type-h1">Treino concluído</p>
            <p className="text-muted-foreground">{clock(total)}{totalM > 50 ? ` · ${fmtKm(Math.round(totalM / 100) / 10)}` : ""}. Salve a corrida no Strava e ela marca o treino como feito aqui.</p>
            {recal && <Recalibrated recal={recal} treadmill={treadmill} onUndo={() => { onPaces(recal.from); setRecal(null); toast("Ritmos de antes mantidos"); }} />}
          </>
        ) : done ? (
          <>
            <span className="grid h-16 w-16 place-items-center rounded-full bg-brand-soft text-accent"><Check className="h-8 w-8" /></span>
            <p className="type-h1">Todas as etapas feitas</p>
            <p className="text-muted-foreground">{clock(total)}{totalM > 50 ? ` · ${fmtKm(Math.round(totalM / 100) / 10)}` : ""}. Toque em Concluir treino para fechar o treino de hoje.</p>
          </>
        ) : seg && (
          <>
            <div className="space-y-1">
              <Badge variant={ZONE_BADGE[seg.zone]}>{ZONE_LABEL[seg.zone]}</Badge>
              <p className="type-h1">{seg.label}</p>
              <p className="text-sm text-muted-foreground">Etapa {index + 1} de {segments.length}</p>
            </div>
            <p className="type-display text-7xl" aria-live="off">{remaining}</p>
            <ProgressBar className="w-full max-w-xs" value={progress * 100} max={100} size="lg" label="Etapa" />
            <div className="grid w-full max-w-xs grid-cols-2 gap-3">
              {treadmill ? (<>
                <Card padding="sm"><p className="type-caption">Velocidade</p><p className="type-number text-2xl">{speedOf(segmentPace(seg, base)).replace(".", ",")} km/h</p><p className="text-xs text-muted-foreground">inclinação 1%</p></Card>
                <Card padding="sm"><p className="type-caption">Ritmo</p><p className="type-number text-2xl">{seg.pace ? formatPace(segmentPace(seg, base)) : "Caminhar"}</p><p className="text-xs text-muted-foreground">por km</p></Card>
              </>) : (<>
              <Card padding="sm"><p className="type-caption">Ritmo-alvo</p><p className="type-number text-2xl">{seg.pace ? (seg.zone === "E" ? `${formatPace(seg.pace[0])}–${formatPace(seg.pace[1])}` : formatPace((seg.pace[0] + seg.pace[1]) / 2)) : "Caminhar"}</p></Card>
              <Card padding="sm" className={paceState === "fast" ? "border-warning" : paceState === "slow" ? "border-info" : ""}>
                <p className="type-caption">Seu ritmo</p>
                <p className="type-number text-2xl">{pace !== null ? formatPace(pace) : "—"}</p>
                {paceState && <p className={`text-xs font-semibold ${paceState === "ok" ? "text-success-text" : paceState === "fast" ? "text-warning-text" : "text-info-text"}`}>{paceState === "ok" ? "No alvo" : paceState === "fast" ? "Rápido demais" : "Lento"}</p>}
              </Card>
              </>)}
            </div>
            {seg.pace && (
              <div className="flex w-full max-w-xs items-center gap-2">
                <Button variant="outline" size="icon" className="h-12 w-12 shrink-0" aria-label={treadmill ? "Diminuir 0,5 km/h" : "Ritmo 5 s mais lento"} onClick={() => nudge(-1)}><Minus /></Button>
                <p className="flex-1 text-xs text-muted-foreground">
                  {adj[seg.zone] ? <><b className="text-foreground">Ajustado por você.</b> Os próximos treinos seguem esse ritmo.</> : treadmill ? "Muito leve ou pesado? Ajuste a velocidade." : "Muito leve ou pesado? Ajuste o ritmo."}
                </p>
                <Button variant="outline" size="icon" className="h-12 w-12 shrink-0" aria-label={treadmill ? "Aumentar 0,5 km/h" : "Ritmo 5 s mais rápido"} onClick={() => nudge(1)}><Plus /></Button>
              </div>
            )}
            {total === 0 && !running && (
              <div className="grid w-full max-w-xs grid-cols-2 gap-1 rounded-full bg-muted p-1" role="radiogroup" aria-label="Onde você vai correr">
                {([[false, "Rua"], [true, "Esteira"]] as const).map(([v, label]) => (
                  <button key={label} type="button" role="radio" aria-checked={treadmill === v}
                    onClick={() => { setTreadmill(v); try { localStorage.setItem(TREADMILL_KEY, v ? "1" : "0"); } catch { /* private mode */ } }}
                    className={`rounded-full py-2 text-sm font-bold ${treadmill === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>{label}</button>
                ))}
              </div>
            )}
            {seg.next && <p className="text-sm text-muted-foreground">Depois: <b className="text-foreground">{seg.next}</b></p>}
            {gps === "denied" && <p className="text-xs text-warning-text">Sem acesso à localização: as etapas por distância avançam no botão.</p>}
            {gps === "waiting" && running && <p className="text-xs text-muted-foreground">Procurando o GPS…</p>}
          </>
        )}
      </div>

      {!done && !concluded && !confirmEnd && (
        <div className="flex items-center justify-center gap-3 px-6 pb-3">
          <Button variant="outline" size="lg" className="flex-1" disabled={total === 0 && !running} onClick={advance}><SkipForward /> Pular etapa</Button>
          <Button size="lg" className="flex-1" onClick={() => (running ? pause() : start())}>{running ? <><Pause /> Pausar</> : <><Play /> {total ? "Continuar" : "Começar"}</>}</Button>
        </div>
      )}
      {!concluded && (total > 0 || running) && (
        confirmEnd ? (
          <div className="mx-6 mb-6 space-y-3 rounded-2xl border border-border bg-card p-4 text-center">
            <p className="text-sm"><b>Concluir com {segments.length - index} {segments.length - index === 1 ? "etapa faltando" : "etapas faltando"}?</b> O treino de hoje fecha com o que você fez até aqui.</p>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setConfirmEnd(false)}>Continuar treino</Button>
              <Button className="flex-1" onClick={conclude}>Concluir</Button>
            </div>
          </div>
        ) : (
          <div className="px-6 pb-6">
            <Button size="lg" variant={done ? "default" : "ghost"} className="w-full" onClick={() => (done ? conclude() : setConfirmEnd(true))}><Check /> Concluir treino</Button>
          </div>
        )
      )}
      {!concluded && total === 0 && !running && <div className="px-6 pb-6"><Button variant="ghost" className="w-full" onClick={onClose}>Agora não</Button></div>}
      {concluded && <div className="px-6 pb-6"><Button size="lg" className="w-full" onClick={onClose}>Fechar</Button></div>}
      <p className="px-6 pb-3 text-center text-xs text-muted-foreground">
        {treadmill ? "Na esteira, as etapas são por tempo. Grave a corrida no relógio ou na pulseira como esteira para ela chegar ao Strava." : "Mantenha a tela ligada: o GPS do navegador para quando o celular bloqueia."}
      </p>
    </div>
  );
}

/** What the run changed in the next workouts: the easy target before and after, with a way back. */
function Recalibrated({ recal, treadmill, onUndo }: { recal: { from: number; to: number }; treadmill: boolean; onUndo: () => void }) {
  const before = zonePace("E", pacesFor(recal.from)), after = zonePace("E", pacesFor(recal.to));
  const show = (p: number) => (treadmill ? `${speedOf(p).replace(".", ",")} km/h` : `${formatPace(p)} /km`);
  return (
    <Callout tone="brand" icon={TrendingUp} className="w-full max-w-sm text-left">
      <div className="space-y-2 text-sm">
        <p><b>Próximos treinos ajustados.</b> {after < before ? "Você correu mais rápido que o plano" : "Você correu mais devagar que o plano"}, então o leve passa de {show(before)} para {show(after)} e os outros ritmos acompanham (VDOT {Math.round(recal.from)} → {Math.round(recal.to)}).</p>
        <Button size="sm" variant="outline" onClick={onUndo}>Manter os ritmos de antes</Button>
      </div>
    </Callout>
  );
}

const TREADMILL_KEY = "forma.run.treadmill";
const distLabelM = (m: number) => (m >= 1000 ? fmtKm(m / 1000) : `${m} m`);
/** Guided runs that reached their last step, by day (kept two weeks), so today's workout shows as done before Strava syncs. */
const RUN_FINISHED_KEY = "forma.run.finished";
type GuidedFinish = { date: string; title: string; seconds: number; meters: number; treadmill: boolean };

/** Pace to hold on a segment (s/km): the middle of its range, or an easy jog/walk for recoveries. */
const segmentPace = (s: RunSegment, p: Paces) => (s.pace ? (s.pace[0] + s.pace[1]) / 2 : s.zone === "walk" ? 600 : p.easySlow * 1.1);
/** Treadmill belt speed for a pace, km/h to one decimal (Jones & Doust 1996: 1% incline matches outdoor effort). */
const speedOf = (secondsPerKm: number) => (3600 / secondsPerKm).toFixed(1);

const distanceLeft = (m: number) => (m >= 1000 ? `${(Math.max(0, m) / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km` : `${Math.max(0, Math.round(m))} m`);

const clock = (s: number) => {
  const m = Math.floor(s / 60), r = s % 60;
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};

