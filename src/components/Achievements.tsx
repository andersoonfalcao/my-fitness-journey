import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarCheck, ChefHat, Dumbbell, Flag, Footprints, HeartPulse, Hourglass, Lock, Ruler, Scale, Trophy, Utensils, Weight, X } from "lucide-react";
import { foodsKey, KEYS, today, useHistory, useLocal, type FoodEntry, type MeasureEntry, type Profile, type WeightEntry } from "@/lib/store";
import { healthKey, STEPS_GOAL_KEY, type HealthMonth } from "@/lib/health";
import { useTrainedDays } from "@/lib/trained";
import { addDays } from "@/lib/insights";
import { achievements, ACHIEVEMENTS_KEY, type Achievement } from "@/lib/achievements";
import type { FastRecord } from "@/lib/fasting";
import type { Recipe } from "@/lib/recipes";
import { MOBILITY_KEY, type MobilityLog } from "@/lib/mobility";
import { foodXp, journey, JOURNEY_KEY, LEVEL_XP, streak, XP, type JourneyStore } from "@/lib/journey";

const ICON: Record<string, typeof Trophy> = {
  treinos: Dumbbell, semanas: CalendarCheck, recordes: Trophy, tonelada: Weight, cardio: HeartPulse, jejum: Hourglass,
  alimentacao: Utensils, passos: Footprints, pesagens: Scale, medidas: Ruler, receitas: ChefHat, meta: Flag,
};
const monthBefore = (date: string) => { const d = new Date(`${date.slice(0, 7)}-01T12:00:00`); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; };

/** Every medal with its progress, the date each was first seen won, and whether the data has loaded. */
function useAchievements(profile: Profile | null) {
  const date = today();
  const [history, , historyReady] = useHistory();
  const trained = useTrainedDays();
  const [fasts] = useLocal<FastRecord[]>(KEYS.fasts, []);
  const [weights, , weightsReady] = useLocal<WeightEntry[]>(KEYS.weights, []);
  const [measures] = useLocal<MeasureEntry[]>(KEYS.measures, []);
  const [recipes] = useLocal<Recipe[]>(KEYS.recipes, []);
  const [foodsNow, , foodsNowReady] = useLocal<FoodEntry[]>(foodsKey(date), []);
  const [foodsBefore, , foodsBeforeReady] = useLocal<FoodEntry[]>(foodsKey(monthBefore(date)), []);
  const [healthNow] = useLocal<HealthMonth>(healthKey(date), {});
  const [healthBefore] = useLocal<HealthMonth>(healthKey(monthBefore(date)), {});
  const [stepsGoal] = useLocal<number>(STEPS_GOAL_KEY, 8000);
  const [won, setWon, wonReady] = useLocal<Record<string, string>>(ACHIEVEMENTS_KEY, {});
  const last = [...weights].sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.kg;
  const start = [...weights].sort((a, b) => a.date.localeCompare(b.date))[0]?.kg ?? profile?.weight ?? 0;
  const goal = profile?.goalWeight ?? 0;
  const goalReached = !!profile && last !== undefined && (start > goal ? last <= goal : start < goal ? last >= goal : false);
  const list = achievements({
    history, trained, plannedDays: profile?.days ?? 3, fasts, weighIns: weights.length, measures: measures.length, recipes: recipes.length,
    foods: [...foodsBefore, ...foodsNow], health: { ...healthBefore, ...healthNow }, stepsGoal, goalReached, today: date,
  });
  return {
    list, won, setWon, ready: historyReady && weightsReady && wonReady,
    history, trained, weights, foodsNow, foodsBefore, foodsReady: foodsNowReady && foodsBeforeReady,
  };
}

/**
 * Header: level, XP and streak of the journey (src/lib/journey.ts). The food XP of last month is kept in the account
 * when it grows, so it still counts once that month leaves the two months read here.
 */
export function useJourney(profile: Profile | null) {
  const a = useAchievements(profile);
  const [store, setStore, storeReady] = useLocal<JourneyStore>(JOURNEY_KEY, { food: {} });
  const [mobility] = useLocal<MobilityLog>(MOBILITY_KEY, {});
  const date = today();
  const month = date.slice(0, 7);
  const before = monthBefore(date).slice(0, 7);
  const xpNow = foodXp(a.foodsNow);
  const xpBefore = Math.max(foodXp(a.foodsBefore), store.food[before] ?? 0);
  useEffect(() => {
    if (!storeReady || !a.foodsReady || xpBefore <= (store.food[before] ?? 0)) return;
    setStore((prev) => ({ ...prev, food: { ...prev.food, [before]: Math.max(xpBefore, prev.food?.[before] ?? 0) } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeReady, a.foodsReady, before, xpBefore]);
  const level = journey({
    workoutDates: a.history.map((r) => r.date),
    trainedDates: a.trained,
    weighIns: a.weights.length,
    food: { ...store.food, [before]: xpBefore, [month]: xpNow },
    achievementsWon: a.list.filter((x) => isWon(x, a.won)).length,
    mobility: Object.values(mobility).reduce((n, phases) => n + phases.length, 0),
  });
  const active = new Set([...a.foodsNow, ...a.foodsBefore].map((f) => f.date).concat(a.weights.map((w) => w.date), a.trained));
  return { ...level, streak: streak(active, date), ready: a.ready && a.foodsReady };
}

const isWon = (a: Achievement, won: Record<string, string>) => !!won[a.id] || a.have >= a.need;

/**
 * Hoje: keeps the won medals saved (so a streak that breaks keeps its medal) and shows the ones won in the last
 * three days. The first time it runs, what was already won is saved quietly instead of announced all at once.
 */
export function AchievementWatcher({ profile }: { profile: Profile }) {
  const { list, won, setWon, ready } = useAchievements(profile);
  // The cardio days arrive a moment after the rest; waiting a little keeps them from looking new.
  const [settled, setSettled] = useState(false);
  useEffect(() => { if (!ready) return; const id = setTimeout(() => setSettled(true), 3000); return () => clearTimeout(id); }, [ready]);
  const fresh = list.filter((a) => a.have >= a.need && !won[a.id]);
  useEffect(() => {
    if (!settled || fresh.length === 0) return;
    const first = Object.keys(won).length === 0;
    const stamp = first ? "antes" : today();
    setWon((prev) => ({ ...prev, ...Object.fromEntries(fresh.map((a) => [a.id, prev[a.id] ?? stamp])) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, fresh.map((a) => a.id).join()]);
  const [hidden, setHidden] = useState(false);
  const recent = list.filter((a) => won[a.id] && won[a.id] !== "antes" && won[a.id]! >= addDays(today(), -2));
  if (hidden || recent.length === 0) return null;
  return (
    <section className="flex items-start gap-3 rounded-2xl border border-success/40 bg-success/10 p-4">
      <Trophy className="mt-0.5 h-6 w-6 shrink-0 text-success-text" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-bold">{recent.length === 1 ? `Conquista nova: ${recent[0]!.title}` : `${recent.length} conquistas novas`}</p>
        <p className="text-sm text-muted-foreground">{recent.length === 1 ? recent[0]!.how : recent.map((a) => a.title).join(" · ")}</p>
        <Link to="/perfil" hash="conquistas" className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-primary underline underline-offset-4">Ver todas as conquistas</Link>
      </div>
      <button type="button" aria-label="Fechar" onClick={() => setHidden(true)} className="-m-2.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground"><X className="h-5 w-5" /></button>
    </section>
  );
}

/**
 * Perfil: the medals won, lit, and the closest one still to win with its progress. The ones not started stay folded
 * under "Ver todas" (19 grey locks used to fill the screen).
 */
export function AchievementsGrid({ profile }: { profile: Profile }) {
  const { list, won } = useAchievements(profile);
  const [open, setOpen] = useState<Achievement | null>(null);
  const [all, setAll] = useState(false);
  const wonList = list.filter((a) => isWon(a, won));
  const next = list.filter((a) => !isWon(a, won)).sort((a, b) => b.have / b.need - a.have / a.need)[0];
  const shown = all ? list : wonList;
  const fmt = (n: number) => n.toLocaleString("pt-BR");
  return (
    <section id="conquistas" className="scroll-mt-24 rounded-2xl surface-card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-bold">Minhas conquistas</h2>
        <span className="text-sm tabular-nums text-muted-foreground">{wonList.length} de {list.length}</span>
      </div>
      {next && (
        <div className="mt-3 flex items-center gap-3 rounded-2xl bg-muted p-3">
          {(() => { const Icon = ICON[next.group] ?? Trophy; return <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-card text-foreground"><Icon className="h-6 w-6" aria-hidden /></span>; })()}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Próxima conquista</p>
            <p className="font-bold leading-tight">{next.title}</p>
            <p className="text-sm text-muted-foreground">{next.how}</p>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-card"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (next.have / next.need) * 100)}%` }} /></div>
              <span className="text-sm font-semibold tabular-nums">{fmt(Math.min(next.have, next.need))}/{fmt(next.need)}</span>
            </div>
          </div>
        </div>
      )}
      {shown.length > 0 && (
        <ul className="mt-4 grid grid-cols-4 gap-3">
          {shown.map((a) => {
            const on = isWon(a, won);
            const Icon = on ? ICON[a.group] ?? Trophy : Lock;
            return (
              <li key={a.id}>
                <button type="button" onClick={() => setOpen(open?.id === a.id ? null : a)} aria-pressed={open?.id === a.id} aria-label={`${a.title}: ${on ? "conquistada" : "falta"}`}
                  className="flex w-full flex-col items-center gap-1 text-center">
                  <span className={`grid h-14 w-14 place-items-center rounded-2xl ${on ? "bg-reward text-on-reward" : "border border-dashed border-line-strong text-muted-foreground"} ${open?.id === a.id ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : ""}`}>
                    <Icon className="h-6 w-6" aria-hidden />
                  </span>
                  <span className={`text-xs font-semibold leading-tight ${on ? "" : "text-muted-foreground"}`}>{a.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open && (
        <div className="mt-4 rounded-2xl bg-muted/60 p-3 text-sm" aria-live="polite">
          <p className="font-bold">{open.title}</p>
          <p className="text-muted-foreground">{open.how}.</p>
          {isWon(open, won) ? (
            <p className="mt-1 font-semibold text-success-text">Conquistada{won[open.id] && won[open.id] !== "antes" ? ` em ${new Date(`${won[open.id]}T12:00:00`).toLocaleDateString("pt-BR")}` : ""}.</p>
          ) : (
            <>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-card"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (open.have / open.need) * 100)}%` }} /></div>
              <p className="mt-1 tabular-nums text-muted-foreground">{fmt(Math.min(open.have, open.need))} de {fmt(open.need)}</p>
            </>
          )}
        </div>
      )}
      {wonList.length < list.length && (
        <button type="button" onClick={() => { setAll(!all); setOpen(null); }} aria-expanded={all}
          className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-foreground underline underline-offset-4">
          {all ? "Mostrar só as conquistadas" : `Ver todas as ${list.length} conquistas`}
        </button>
      )}
    </section>
  );
}

/** Perfil: the journey explained — level, XP to the next one, and what earns XP. */
export function JourneyCard({ profile }: { profile: Profile }) {
  const j = useJourney(profile);
  const rows: [string, number][] = [
    ["Treino de musculação", XP.workout], ["Dia de cardio", XP.cardio], ["Comida registrada no dia", XP.foodDay],
    ["Dia com 3 refeições ou mais", XP.foodDay + XP.fullDay], ["Pesagem", XP.weighIn], ["Mobilidade ou alongamento", XP.mobility], ["Conquista", XP.achievement],
  ];
  return (
    <section id="jornada" className="scroll-mt-24 rounded-2xl surface-card p-5">
      <div className="flex items-center gap-4">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-reward font-display text-3xl font-extrabold text-on-reward">{j.level}</span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sua jornada</p>
          <h2 className="text-lg font-bold leading-tight">Nível {j.level} · {j.name}</h2>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-foreground" style={{ width: `${(j.inLevel / LEVEL_XP) * 100}%` }} /></div>
          <p className="mt-1 text-sm tabular-nums text-muted-foreground">{j.xp.toLocaleString("pt-BR")} XP no total · faltam {j.toNext.toLocaleString("pt-BR")} para o nível {j.level + 1}</p>
        </div>
      </div>
      {j.streak > 0 && <p className="mt-3 text-sm"><b className="text-warning-text">{j.streak} {j.streak === 1 ? "dia" : "dias"} seguidos</b> registrando alguma coisa. Registre algo hoje para não perder a sequência.</p>}
      <details className="mt-3 rounded-2xl bg-muted/60 px-3 py-2 text-sm">
        <summary className="min-h-9 cursor-pointer py-1.5 font-semibold">Como ganhar XP</summary>
        <ul className="mt-1 divide-y divide-border">
          {rows.map(([label, xp]) => (
            <li key={label} className="flex items-center justify-between py-2"><span>{label}</span><span className="rounded-md bg-reward px-1.5 py-0.5 text-xs font-bold text-on-reward">+{xp} XP</span></li>
          ))}
        </ul>
      </details>
    </section>
  );
}
