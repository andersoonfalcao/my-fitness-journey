import { Link } from "@tanstack/react-router";
import { CalendarDays, Check, ChevronRight, Droplets, MessageCircle, Plus, Scale, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { fmtKg, mealSlot, today, type FoodEntry, type MealType, type WeightEntry } from "@/lib/store";
import { addDays, weekStart } from "@/lib/week";
import { XP } from "@/lib/journey";
import { OPEN_COACH } from "@/components/AppShell";
import { ProgressBar } from "@/components/ui/meter";

/**
 * Hoje in the "Jornada + Agenda com Coach" look (2026-12-12): the week as a strip of days, the coach's mission for
 * now, the day's numbers and the day as a timeline with the empty slots still to fill.
 */

const WEEKDAY = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];

/** Monday to Sunday of this week: today filled, days with something logged ticked, training days dotted. */
export function DayStrip({ active, trainingDays, selected, onPick, calendarLink = true, extra }: {
  active: Set<string>; trainingDays: number[];
  /** With onPick the days are buttons that choose the day shown (Comida); without it they open the Calendário. */
  selected?: string; onPick?: (day: string) => void; calendarLink?: boolean;
  /** Shown at the left of the Calendário link row (Hoje puts the refresh button there on phones). */
  extra?: ReactNode;
}) {
  const date = today();
  const monday = weekStart(selected ?? date);
  return (
    <section aria-label="Sua semana">
      <ol className="grid grid-cols-7 gap-1">
        {WEEKDAY.map((label, i) => {
          const day = addDays(monday, i);
          const isToday = day === (selected ?? date);
          const done = day < date && active.has(day);
          const planned = trainingDays.includes(i);
          const body = (
            <>
              <span className={`text-[0.6875rem] font-semibold leading-none ${isToday ? "" : "text-muted-foreground"}`}>{label}</span>
              <span className="font-display text-lg font-bold leading-none tabular-nums">{day.slice(8)}</span>
              <span className="grid h-2 place-items-center" aria-hidden>
                {done ? <Check className="h-3 w-3" strokeWidth={3.5} /> : planned ? <span className={`h-1.5 w-1.5 rounded-full ${isToday ? "bg-current" : "bg-chart-3"}`} /> : null}
              </span>
            </>
          );
          const cls = `flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl py-2 ${isToday ? "bg-primary text-primary-foreground shadow-[0_3px_0_var(--accent-step)]" : done ? "bg-brand-soft" : ""}`;
          return (
            <li key={day}>
              {day <= date && onPick
                ? <button type="button" onClick={() => onPick(day)} aria-pressed={isToday} aria-label={`${label} ${day.slice(8)}${done ? ", com registro" : ""}`} className={`pressable w-full ${cls}`}>{body}</button>
                : day <= date
                ? <Link to="/calendario" search={{ dia: day }} aria-label={`${label} ${day.slice(8)}${isToday ? ", hoje" : ""}${done ? ", com registro" : ""}${planned ? ", dia de treino" : ""}`} className={`pressable ${cls}`}>{body}</Link>
                : <div className={cls} aria-label={`${label} ${day.slice(8)}${planned ? ", dia de treino" : ""}`}>{body}</div>}
            </li>
          );
        })}
      </ol>
      {calendarLink && <div className="mt-2 flex items-center justify-end">{extra && <div className="mr-auto">{extra}</div>}
        <Link to="/calendario" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <CalendarDays className="h-4 w-4" aria-hidden />Calendário<ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>}
    </section>
  );
}

export type MissionAction = { label: string; to?: "/treinos" | "/alimentacao" | "/corpo"; hash?: string; onClick?: () => void };

/** The coach's card: one thing to do now, what it earns, and a way to ask anything. */
export function CoachMission({ text, xp, action, secondary }: { text: ReactNode; xp?: number | undefined; action?: MissionAction | undefined; secondary?: MissionAction | undefined }) {
  const chip = "pressable inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold";
  return (
    <section className="rounded-2xl bg-coach p-4 text-on-coach shadow-[0_4px_0_rgb(0_0_0/0.18)] dark:border dark:border-white/5" aria-label="Missão do coach">
      <div className="flex items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-reward text-on-reward"><Sparkles className="h-4 w-4" aria-hidden /></span>
        <span className="flex-1 text-sm font-bold">Missão do coach</span>
        {xp ? <span className="rounded-md bg-reward px-2 py-0.5 text-xs font-bold text-on-reward">+{xp} XP</span> : null}
      </div>
      <p className="mt-2.5 text-[0.9375rem] leading-relaxed">{text}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {action && (action.to
          ? <Link to={action.to} {...(action.hash ? { hash: action.hash } : {})} className={`${chip} bg-reward text-on-reward`}>{action.label}</Link>
          : <button type="button" onClick={action.onClick} className={`${chip} bg-reward text-on-reward`}>{action.label}</button>)}
        {secondary && (secondary.to
          ? <Link to={secondary.to} {...(secondary.hash ? { hash: secondary.hash } : {})} className={`${chip} bg-white/12 text-on-coach hover:bg-white/20`}>{secondary.label}</Link>
          : <button type="button" onClick={secondary.onClick} className={`${chip} bg-white/12 text-on-coach hover:bg-white/20`}>{secondary.label}</button>)}
        <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN_COACH))} className={`${chip} bg-white/12 text-on-coach hover:bg-white/20`}>
          <MessageCircle className="h-4 w-4" aria-hidden />Perguntar
        </button>
      </div>
    </section>
  );
}

/** Calories in large type with the bar, then protein, carbs, fat and water as four small bars. */
export function DayNumbers({ kcal, kcalTarget, bars, children }: {
  kcal: number; kcalTarget: number;
  bars: { label: string; value: number; max: number; unit: string; color: string; digits?: number }[];
  children?: ReactNode;
}) {
  const left = kcalTarget - Math.round(kcal);
  const n = (v: number, d = 0) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });
  return (
    <section className="rounded-2xl surface-card p-4" aria-label="Números do dia">
      <div className="flex items-baseline justify-between gap-3">
        <p className="type-number text-3xl leading-none">{n(kcal)}<span className="text-sm font-medium text-muted-foreground"> / {n(kcalTarget)} kcal</span></p>
        <p className={`shrink-0 text-sm font-semibold ${left < 0 ? "text-warning-text" : ""}`}>{left >= 0 ? `faltam ${n(left)}` : `${n(-left)} acima`}</p>
      </div>
      <ProgressBar className="mt-3" value={kcal} max={kcalTarget} color={left < 0 ? "var(--warning)" : "var(--data-kcal)"} label="Calorias" />
      <dl className="mt-4 grid grid-cols-4 gap-3">
        {bars.map((b) => (
          <div key={b.label} className="min-w-0">
            <dt className="truncate text-xs font-semibold text-muted-foreground">{b.label}</dt>
            <ProgressBar className="mt-1.5" size="sm" value={b.value} max={b.max} color={b.color} label={b.label} />
            <dd className="mt-1 truncate text-xs font-semibold tabular-nums">{n(b.value, b.digits)}/{n(b.max, b.digits)} {b.unit}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

const MEALS: { slot: MealType; label: string }[] = [
  { slot: "cafe", label: "Café da manhã" },
  { slot: "almoco", label: "Almoço" },
  { slot: "lanche", label: "Lanche" },
  { slot: "jantar", label: "Jantar" },
];

/** The day as a timeline: weight, the four meals and water, each filled in or a dashed slot to fill (with its XP). */
export function DayTimeline({ foods, weights, waterMl, waterTarget, onWater }: {
  foods: FoodEntry[]; weights: WeightEntry[]; waterMl: number; waterTarget: number; onWater: () => void;
}) {
  const date = today();
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const weighIn = sorted.filter((w) => w.date === date).at(-1);
  const before = sorted.filter((w) => w.date < date).at(-1);
  const diff = weighIn && before ? weighIn.kg - before.kg : null;
  const meals = MEALS.map((m) => {
    const items = foods.filter((f) => f.date === date && mealSlot(f) === m.slot);
    return { ...m, items, kcal: Math.round(items.reduce((s, f) => s + f.kcal, 0)) };
  });
  const firstEmpty = meals.find((m) => m.items.length === 0)?.slot;
  return (
    <section aria-labelledby="seu-dia">
      <h2 id="seu-dia" className="type-h3 mb-3">Seu dia</h2>
      <ol className="relative space-y-2.5 before:absolute before:bottom-4 before:left-[0.6875rem] before:top-4 before:w-0.5 before:bg-line">
        <Row done={!!weighIn} icon={<Scale className="h-3 w-3" aria-hidden />}>
          {weighIn ? (
            <Box to="/corpo" hash="evolucao" title="Peso" value={`${fmtKg(weighIn.kg)} kg`} sub={diff === null ? "registrado hoje" : `${diff > 0 ? "+" : diff < 0 ? "−" : ""}${fmtKg(Math.abs(diff))} kg desde a última`} />
          ) : (
            <Slot to="/corpo" hash="pesagem" title="Peso" xp={XP.weighIn} />
          )}
        </Row>
        {meals.map((m) => (
          <Row key={m.slot} done={m.items.length > 0} next={m.slot === firstEmpty}>
            {m.items.length > 0 ? (
              <Box to="/alimentacao" hash="refeicoes" title={m.label} value={`${m.kcal.toLocaleString("pt-BR")} kcal`} sub={m.items.map((f) => f.name).join(", ")} />
            ) : (
              <Slot to="/alimentacao" hash="registrar" meal={m.slot} title={m.label} xp={m.slot === firstEmpty ? XP.foodDay : undefined} />
            )}
          </Row>
        ))}
        <Row done={waterMl >= waterTarget} icon={<Droplets className="h-3 w-3" aria-hidden />}>
          <div className="flex min-h-14 items-center gap-3 rounded-2xl surface-card px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-tight">Água</p>
              <p className="text-sm tabular-nums text-muted-foreground">{(waterMl / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} de {(waterTarget / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L</p>
            </div>
            <button type="button" onClick={onWater} aria-label="Adicionar 250 ml de água"
              className="pressable inline-flex min-h-10 items-center gap-1 rounded-xl bg-muted px-3 text-sm font-semibold hover:bg-surface-3">
              <Plus className="h-4 w-4" aria-hidden />250 ml
            </button>
          </div>
        </Row>
      </ol>
    </section>
  );
}

function Row({ done, next = false, icon, children }: { done: boolean; next?: boolean; icon?: ReactNode; children: ReactNode }) {
  return (
    <li className="relative flex items-start gap-3">
      <span className={`relative z-10 mt-4 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${done ? "border-foreground bg-foreground text-background" : next ? "border-foreground bg-background text-foreground" : "border-line-strong bg-background text-muted-foreground"}`} aria-hidden>
        {done ? <Check className="h-3 w-3" strokeWidth={3.5} /> : icon}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

function Box({ to, hash, title, value, sub }: { to: "/corpo" | "/alimentacao"; hash: string; title: string; value: string; sub: string }) {
  return (
    <Link to={to} hash={hash} className="pressable block min-h-14 rounded-2xl surface-card px-4 py-2.5 hover:border-line-strong">
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-semibold leading-tight">{title}</span>
        <span className="shrink-0 font-display font-bold tabular-nums">{value}</span>
      </span>
      <span className="mt-0.5 block truncate text-sm text-muted-foreground">{sub}</span>
    </Link>
  );
}

function Slot({ to, hash, meal, title, xp }: { to: "/corpo" | "/alimentacao"; hash: string; meal?: MealType; title: string; xp?: number | undefined }) {
  return (
    <Link to={to} hash={hash} {...(meal ? { search: { refeicao: meal } } : {})} className="pressable flex min-h-14 items-center gap-2 rounded-2xl border-2 border-dashed border-line-strong px-4 py-2.5 hover:border-foreground">
      <span className="flex-1 font-semibold leading-tight">{title}</span>
      <span className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground"><Plus className="h-4 w-4" aria-hidden />registrar</span>
      {xp ? <span className="rounded-md bg-reward px-1.5 py-0.5 text-xs font-bold text-on-reward">+{xp} XP</span> : null}
    </Link>
  );
}
