import type { StravaActivity } from "./strava-types";

/**
 * Running coach. Each goal follows a published method, adapted to the 3–5 running days the person picks:
 * - Começar a correr: NHS Couch to 5K (9 weeks, three run/walk sessions a week, the NHS schedule as published).
 * - 5 km and 10 km: Jack Daniels, Daniels' Running Formula (4th ed.): VDOT paces and the four phases
 *   (I foundation with strides, II repetitions, III intervals, IV threshold), with Daniels' caps on quality
 *   volume (R ≤ 5%, I ≤ 8%, T ≤ 10% of the week), and the 80/20 split of Matt Fitzgerald's 80/20 Running.
 * - Meia maratona: Hansons Half-Marathon Method (speed, then strength, plus a tempo at half-marathon pace).
 * - Maratona: Pfitzinger & Douglas, Advanced Marathoning, 18/55 (endurance, lactate threshold, race prep, taper).
 * Weekly volume grows at most 10% a week, every 4th week is a lighter one, and race goals taper in the last two.
 * The plan is never stored: it is rebuilt from the settings (`RunPlanConfig`), so only those live in the account.
 */

export type RunGoalId = "c25k" | "5k" | "10k" | "21k" | "42k";
export type Zone = "walk" | "E" | "M" | "HM" | "T" | "I" | "R";

export const RUN_PLAN_KEY = "forma.run.plan";

export type RunPlanConfig = {
  goal: RunGoalId;
  /** Running days a week (3–5). */
  days: number;
  /** Race day (YYYY-MM-DD); without one, the plan ends with a test of the goal distance. */
  raceDate: string | null;
  /** Monday of the plan's first week. */
  start: string;
  /** Day the person chose to start (in the first week); workouts before it move to the free days left that week. */
  firstDay?: string;
  /** Daniels VDOT the paces come from (updated when the person accepts a new estimate). */
  vdot: number;
  /** Average km a week before the plan started. */
  startKm: number;
  createdAt: number;
  /** Running weekdays chosen by the person (0 = Monday), each valid from the Monday in `from`; the last day holds the long run. */
  weekdays?: { from: string; days: number[] }[];
  /** Single workouts moved to another day of their week: planned date → new date. */
  moves?: Record<string, string>;
};

export type RunGoal = {
  id: RunGoalId;
  title: string;
  method: string;
  summary: string;
  source: string;
  weeks: number;
  /** km a week the method expects in its first week; less than this adds base weeks first. */
  baseKm: number;
  /** Peak km a week with 3, 4 and 5 days. */
  peakKm: [number, number, number];
  distanceKm: number;
};

export const RUN_GOALS: RunGoal[] = [
  { id: "c25k", title: "Começar a correr", method: "Couch to 5K", summary: "Alterna corrida e caminhada até correr 30 minutos seguidos.", source: "NHS (Reino Unido), Couch to 5K", weeks: 9, baseKm: 0, peakKm: [15, 15, 15], distanceKm: 5 },
  { id: "5k", title: "5 km mais rápido", method: "Daniels + 80/20", summary: "Ritmos pela sua melhor corrida, em quatro fases até o teste de 5 km.", source: "Jack Daniels, Daniels' Running Formula; Matt Fitzgerald, 80/20 Running", weeks: 10, baseKm: 8, peakKm: [22, 28, 35], distanceKm: 5 },
  { id: "10k", title: "10 km", method: "Daniels + 80/20", summary: "Base, repetições, intervalos e limiar até correr 10 km.", source: "Jack Daniels, Daniels' Running Formula; Matt Fitzgerald, 80/20 Running", weeks: 12, baseKm: 10, peakKm: [28, 35, 42], distanceKm: 10 },
  { id: "21k", title: "Meia maratona", method: "Hansons", summary: "Velocidade, depois força, com um tempo run no ritmo da meia toda semana.", source: "Luke Humphrey e Hansons, Hansons Half-Marathon Method", weeks: 18, baseKm: 25, peakKm: [40, 48, 56], distanceKm: 21.1 },
  { id: "42k", title: "Maratona", method: "Pfitzinger 18/55", summary: "Resistência, limiar, preparação específica e polimento em 18 semanas.", source: "Pete Pfitzinger e Scott Douglas, Advanced Marathoning (18/55)", weeks: 18, baseKm: 40, peakKm: [55, 68, 88], distanceKm: 42.2 },
];
export const goalById = (id: RunGoalId) => RUN_GOALS.find((g) => g.id === id) ?? RUN_GOALS[2]!;

// ── Dates ───────────────────────────────────────────────────────────────────
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return iso(d);
};
export const mondayOf = (date: string) => {
  const d = new Date(`${date}T12:00:00`);
  return addDays(date, -((d.getDay() + 6) % 7));
};
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000);

// ── Daniels VDOT ────────────────────────────────────────────────────────────
/** VO2 cost of running at v metres per minute (Daniels & Gilbert). */
const vo2At = (v: number) => -4.6 + 0.182258 * v + 0.000104 * v * v;
/** Fraction of VO2max that can be held for t minutes. */
const fractionFor = (t: number) => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);

/** VDOT of a performance: distance in metres covered in `seconds`. */
export function vdotOf(distanceM: number, seconds: number) {
  const t = seconds / 60;
  return vo2At(distanceM / t) / fractionFor(t);
}

/** Seconds per km that cost `fraction` of the VDOT. */
const paceAt = (vdot: number, fraction: number) => {
  const target = fraction * vdot;
  const a = 0.000104, b = 0.182258, c = -4.6 - target;
  const v = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  return (1000 / v) * 60;
};

export type Paces = Record<Exclude<Zone, "walk">, number> & { easySlow: number };

/** Training paces (s/km) of Daniels' tables: E 59–74%, M ~80%, T 88%, I 98%, R 105% of VDOT; HM between M and T. */
export function pacesFor(vdot: number): Paces {
  const M = paceAt(vdot, 0.8), T = paceAt(vdot, 0.88);
  return { easySlow: paceAt(vdot, 0.59), E: paceAt(vdot, 0.74), M, HM: (M + T) / 2, T, I: paceAt(vdot, 0.98), R: paceAt(vdot, 1.05) };
}

/** Pace a segment of this zone aims at (s/km): the middle of the easy range, else the zone's pace. */
export const zonePace = (zone: Exclude<Zone, "walk">, p: Paces) => (zone === "E" ? (p.E + p.easySlow) / 2 : p[zone]);

/** VDOT whose paces put this zone at `pace` s/km (bisection; faster pace = higher VDOT). */
export function vdotForPace(zone: Exclude<Zone, "walk">, pace: number) {
  let lo = 15, hi = 85;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (zonePace(zone, pacesFor(mid)) > pace) lo = mid;
    else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 10) / 10;
}

export const formatPace = (s: number) => {
  const total = Math.round(s);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/** Runs count for the coach: road, trail and treadmill. */
export const isRun = (a: StravaActivity) => /^(Run|TrailRun|VirtualRun)$/.test(a.sport);

/**
 * VDOT estimate from recent runs: the best of the outdoor runs of at least 3 km in the last 8 weeks.
 * Runs without any elevation are left out, because treadmill runs recorded by a band without GPS carry
 * the band's distance estimate, which is often far off.
 */
export function estimateVdot(activities: StravaActivity[], todayIso: string) {
  const from = addDays(todayIso, -56);
  let best: { vdot: number; activity: StravaActivity } | null = null;
  for (const a of activities) {
    if (!isRun(a) || a.sport === "VirtualRun" || a.date < from || a.distanceM < 3000 || a.movingS < 600 || a.elevationM <= 0) continue;
    const v = vdotOf(a.distanceM, a.movingS);
    if (v > 20 && v < 85 && (!best || v > best.vdot)) best = { vdot: v, activity: a };
  }
  return best;
}

/** Average running km a week over the last 4 full weeks. */
export function recentWeeklyKm(activities: StravaActivity[], todayIso: string) {
  const end = mondayOf(todayIso), from = addDays(end, -28);
  const m = activities.filter((a) => isRun(a) && a.date >= from && a.date < end).reduce((s, a) => s + a.distanceM, 0) / 1000;
  return Math.round((m / 4) * 10) / 10;
}

// ── Plan ────────────────────────────────────────────────────────────────────
/** A step of a workout. `rep` repeats work and recovery (`workM`/`workMin`, `restM`/`restMin`) `n` times. */
export type RunStep = {
  label: string; detail?: string; zone: Zone; km?: number; min?: number;
  rep?: { n: number; workM?: number; workMin?: number; restM?: number; restMin?: number };
};
export type RunKind = "easy" | "long" | "quality" | "runwalk" | "race";
export type RunWorkout = {
  date: string;
  week: number;
  kind: RunKind;
  title: string;
  zone: Zone;
  /** Planned km (0 for time-based run/walk sessions). */
  km: number;
  minutes: number;
  steps: RunStep[];
  why: string;
  /** Date the plan gave it, when the person moved it to another day. */
  planned?: string;
};
/** `firstDay`: only in a first week started mid-week; runs before it don't count for the plan. */
export type RunWeek = { index: number; start: string; firstDay?: string; phase: string; km: number; workouts: RunWorkout[]; lighter: boolean };

/** Weekdays (0 = Monday) per number of running days; the long run is always on Sunday. */
export const RUN_DAYS: Record<number, number[]> = { 3: [1, 3, 6], 4: [1, 2, 4, 6], 5: [0, 1, 3, 4, 6] };

const round1 = (n: number) => Math.round(n * 2) / 2;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** NHS Couch to 5K, week by week: [run, walk] minutes per block, after a 5-minute brisk walk. */
const C25K: { blocks: [number, number][] }[][] = [
  [{ blocks: Array(8).fill([1, 1.5]) }],
  [{ blocks: Array(6).fill([1.5, 2]) }],
  [{ blocks: [[1.5, 1.5], [3, 3], [1.5, 1.5], [3, 3]] }],
  [{ blocks: [[3, 1.5], [5, 2.5], [3, 1.5], [5, 0]] }],
  [{ blocks: [[5, 3], [5, 3], [5, 0]] }, { blocks: [[8, 5], [8, 0]] }, { blocks: [[20, 0]] }],
  [{ blocks: [[5, 3], [8, 3], [5, 0]] }, { blocks: [[10, 3], [10, 0]] }, { blocks: [[25, 0]] }],
  [{ blocks: [[25, 0]] }],
  [{ blocks: [[28, 0]] }],
  [{ blocks: [[30, 0]] }],
];

function c25kWorkout(week: number, session: number, date: string, p: Paces): RunWorkout {
  const sessions = C25K[week]!;
  const s = sessions[Math.min(session, sessions.length - 1)]!;
  const run = s.blocks.reduce((t, [r]) => t + r, 0);
  const walk = s.blocks.reduce((t, [, w]) => t + w, 0);
  const steps: RunStep[] = [{ label: "Aquecimento", detail: "Caminhada rápida", zone: "walk", min: 5 }];
  const same = s.blocks.every(([r, w]) => r === s.blocks[0]![0] && w === s.blocks[0]![1]);
  if (same && s.blocks.length > 1) {
    const [r, w] = s.blocks[0]!;
    steps.push({ label: `${s.blocks.length} × ${mins(r)} correndo`, detail: `${mins(w)} caminhando entre eles`, zone: "E", min: (r + w) * s.blocks.length, rep: { n: s.blocks.length, workMin: r, restMin: w } });
  } else {
    for (const [r, w] of s.blocks) {
      steps.push({ label: `Correr ${mins(r)}`, detail: "Ritmo leve, dá pra conversar", zone: "E", min: r });
      if (w) steps.push({ label: `Caminhar ${mins(w)}`, zone: "walk", min: w });
    }
  }
  steps.push({ label: "Desaquecimento", detail: "Caminhada leve", zone: "walk", min: 5 });
  return {
    date, week, kind: "runwalk", zone: "E", km: 0, minutes: Math.round(run + walk + 10),
    title: run >= 20 && s.blocks.length === 1 ? `${run} min correndo` : `Corrida e caminhada, ${mins(run)} correndo`,
    steps,
    why: week < 4 ? "O Couch to 5K começa curto de propósito: tendões e articulações se adaptam mais devagar que o fôlego." : `Semana ${week + 1} do Couch to 5K. Corra devagar, perto de ${formatPace(p.easySlow)} /km ou mais lento.`,
  };
}

const mins = (m: number) => (m < 1 || m % 1 ? `${Math.round(m * 60)} s` : `${m} min`).replace("60 s", "1 min").replace("90 s", "1 min 30 s");

function easyRun(date: string, week: number, km: number, p: Paces, strides: boolean, why: string): RunWorkout {
  const steps: RunStep[] = [{ label: "Corrida leve", detail: "Dá pra conversar sem ofegar", zone: "E", km }];
  if (strides) steps.push({ label: "6 acelerações", detail: "20 s rápido e solto, 60 s andando", zone: "R", rep: { n: 6, workMin: 1 / 3, restMin: 1 } });
  return { date, week, kind: "easy", zone: "E", km, minutes: Math.round((km * (p.E + p.easySlow)) / 2 / 60 + (strides ? 8 : 0)), steps, why,
    title: strides ? `Leve ${fmtKm(km)} + acelerações` : `Leve ${fmtKm(km)}` };
}

function longRun(date: string, week: number, km: number, p: Paces, finish?: { zone: Zone; km: number }): RunWorkout {
  const steps: RunStep[] = finish
    ? [{ label: "Corrida leve", zone: "E", km: km - finish.km }, { label: `Final em ritmo ${zoneName(finish.zone).toLowerCase()}`, zone: finish.zone, km: finish.km }]
    : [{ label: "Corrida leve e contínua", detail: "Constante do começo ao fim", zone: "E", km }];
  return { date, week, kind: "long", zone: finish ? finish.zone : "E", km, minutes: Math.round((km * (p.E + p.easySlow)) / 2 / 60), steps,
    title: `Longão ${fmtKm(km)}`, why: "O longão constrói a resistência: mais capilares e mitocôndrias nas pernas, e a cabeça acostumada à distância." };
}

function quality(date: string, week: number, p: Paces, work: { zone: Zone; reps: number; m: number; recovery: string; restM?: number; restMin?: number } | { zone: Zone; km: number }, why: string): RunWorkout {
  const warm = 2, cool = 1.5;
  const steps: RunStep[] = [{ label: "Aquecimento", detail: "Corrida leve", zone: "E", km: warm }];
  let workKm: number;
  let title: string;
  if ("reps" in work) {
    workKm = (work.reps * work.m * 2) / 1000; // the recoveries roughly match the work distance
    steps.push({ label: `${work.reps} × ${distLabel(work.m)} em ritmo ${zoneName(work.zone).toLowerCase()}`, detail: work.recovery, zone: work.zone, km: workKm,
      rep: { n: work.reps, workM: work.m, ...(work.restM ? { restM: work.restM } : {}), ...(work.restMin ? { restMin: work.restMin } : {}) } });
    title = `${work.reps} × ${distLabel(work.m)}`;
  } else {
    workKm = work.km;
    steps.push({ label: `${fmtKm(work.km)} em ritmo ${zoneName(work.zone).toLowerCase()}`, detail: "Contínuo", zone: work.zone, km: work.km });
    title = `${zoneName(work.zone)} ${fmtKm(work.km)}`;
  }
  steps.push({ label: "Desaquecimento", detail: "Corrida leve", zone: "E", km: cool });
  const km = warm + workKm + cool;
  return { date, week, kind: "quality", zone: work.zone, km: round1(km), minutes: Math.round((km * p.E) / 60), steps, title, why };
}

function raceDay(date: string, week: number, goal: RunGoal, p: Paces, isRace: boolean): RunWorkout {
  const target = goal.id === "42k" ? p.M : goal.id === "21k" ? p.HM : goal.id === "10k" ? (p.T + p.I) / 2 * 1.02 : p.I * 1.01;
  return {
    date, week, kind: "race", zone: goal.distanceKm > 15 ? (goal.id === "42k" ? "M" : "HM") : "I", km: goal.distanceKm,
    minutes: Math.round((goal.distanceKm * target) / 60),
    title: isRace ? `Prova: ${fmtKm(goal.distanceKm)}` : `Teste: ${fmtKm(goal.distanceKm)}`,
    steps: [{ label: "Aquecimento", detail: "10 min leve", zone: "E", min: 10 }, { label: `${fmtKm(goal.distanceKm)} forte`, detail: `Alvo perto de ${formatPace(target)} /km`, zone: goal.distanceKm > 15 ? "M" : "T", km: goal.distanceKm }],
    why: "Fim do ciclo. O tempo de hoje recalcula seus ritmos para o próximo plano.",
  };
}

const distLabel = (m: number) => (m >= 1000 ? fmtKm(m / 1000) : `${m} m`);
export const fmtKm = (km: number) => `${km.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;

export const ZONE_LABEL: Record<Zone, string> = { walk: "Caminhada", E: "Leve", M: "Maratona", HM: "Meia", T: "Limiar", I: "Intervalado", R: "Repetição" };
const zoneName = (z: Zone) => ZONE_LABEL[z];

/** Base weeks needed to go from the current volume to the method's first week at +10% a week. */
export const baseWeeksFor = (goal: RunGoal, currentKm: number) =>
  goal.baseKm > currentKm ? Math.ceil(Math.log(goal.baseKm / Math.max(currentKm, 4)) / Math.log(1.1)) : 0;

export function planLength(config: Pick<RunPlanConfig, "goal" | "raceDate" | "start" | "startKm">) {
  const goal = goalById(config.goal);
  if (config.raceDate) return Math.max(4, Math.ceil((daysBetween(config.start, config.raceDate) + 1) / 7));
  return goal.weeks + baseWeeksFor(goal, config.startKm);
}

/** The whole plan, week by week, starting on the chosen day, with the workouts the person moved on their new days. */
export function buildPlan(config: RunPlanConfig): RunWeek[] {
  const built = buildWeeks(config);
  const first = built[0];
  const weeks = !first || !config.firstDay || config.firstDay <= first.start ? built : [startOn(first, config.firstDay), ...built.slice(1)];
  const moves = config.moves;
  if (!moves || !Object.keys(moves).length) return weeks;
  return weeks.map((week) => {
    if (!week.workouts.some((w) => moves[w.date])) return week;
    // Two workouts never share a day: a move onto a day already taken is ignored.
    const taken = new Set(week.workouts.filter((w) => !moves[w.date]).map((w) => w.date));
    const out = week.workouts.map((w) => {
      const to = moves[w.date];
      if (!to || taken.has(to) || to < week.start || to >= addDays(week.start, 7)) { taken.add(w.date); return w; }
      taken.add(to);
      return { ...w, date: to, planned: w.date };
    });
    out.sort((a, b) => a.date.localeCompare(b.date));
    return { ...week, workouts: out };
  });
}

/** Running weekdays (0 = Monday) of the week starting on `monday`: the person's choice in force then, else the default. */
export function weekdaysFor(config: Pick<RunPlanConfig, "weekdays">, monday: string, days: number) {
  const chosen = [...(config.weekdays ?? [])].filter((x) => x.from <= monday && x.days.length === days).sort((a, b) => a.from.localeCompare(b.from)).at(-1);
  return chosen ? [...chosen.days].sort((a, b) => a - b) : RUN_DAYS[days]!;
}

/** Moves a workout of a week to another day of the same week (`to` = its planned date puts it back). */
export function moveWorkout(config: RunPlanConfig, workout: RunWorkout, to: string): RunPlanConfig {
  const origin = workout.planned ?? workout.date;
  const moves = { ...(config.moves ?? {}) };
  if (to === origin) delete moves[origin];
  else moves[origin] = to;
  return { ...config, moves };
}

/** New running weekdays from the week of `from` on; single moves from then on are dropped, since the days changed. */
export function setWeekdays(config: RunPlanConfig, days: number[], from: string): RunPlanConfig {
  const monday = mondayOf(from);
  const weekdays = [...(config.weekdays ?? []).filter((x) => x.from < monday), { from: monday, days: [...days].sort((a, b) => a - b) }];
  const moves = Object.fromEntries(Object.entries(config.moves ?? {}).filter(([d]) => d < monday));
  return { ...config, weekdays, moves };
}

/**
 * First week when the plan starts mid-week: workouts dated before the first day move to the free days that remain,
 * never on the day before or after another run (a rest day between runs, as Couch to 5K asks); what doesn't fit is left out.
 */
function startOn(week: RunWeek, firstDay: string): RunWeek {
  const keep = week.workouts.filter((w) => w.date >= firstDay);
  const moved = week.workouts.filter((w) => w.date < firstDay);
  const end = addDays(week.start, 6);
  const free: string[] = [];
  for (let d = firstDay; d <= end; d = addDays(d, 1)) if (!keep.some((w) => w.date === d)) free.push(d);
  const out = [...keep];
  for (const w of moved) {
    const busy = out.map((x) => x.date);
    const spaced = free.find((d) => !busy.includes(d) && !busy.includes(addDays(d, -1)) && !busy.includes(addDays(d, 1)));
    if (spaced) out.push({ ...w, date: spaced });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return { ...week, firstDay, workouts: out, km: round1(out.reduce((s, x) => s + x.km, 0)) };
}

function buildWeeks(config: RunPlanConfig): RunWeek[] {
  const goal = goalById(config.goal);
  const p = pacesFor(config.vdot);
  const total = planLength(config);
  const days = clamp(config.days, 3, 5);
  const weeks: RunWeek[] = [];

  if (goal.id === "c25k") {
    for (let w = 0; w < total; w++) {
      const start = addDays(config.start, w * 7);
      const src = Math.max(0, Math.min(8, w - (total - 9)));
      // Couch to 5K is three sessions a week; extra days stay as rest so the joints recover.
      const workouts = weekdaysFor(config, start, 3).map((d, i) => c25kWorkout(src, i, addDays(start, d), p));
      if (w === total - 1) workouts[2] = { ...workouts[2]!, kind: "race", title: "Teste: 30 min ou 5 km", why: "Fim do Couch to 5K. Corra 30 minutos seguidos ou 5 km, o que vier primeiro." };
      weeks.push({ index: w, start, phase: "Couch to 5K", km: 0, workouts, lighter: false });
    }
    return weeks;
  }

  const methodWeeks = Math.min(goal.weeks, total);
  const base = total - methodWeeks;
  const peak = goal.peakKm[days - 3]!;
  const first = Math.max(config.startKm, base ? 6 : goal.baseKm * 0.8, 6);
  let volume = first;

  for (let w = 0; w < total; w++) {
    const start = addDays(config.start, w * 7);
    const m = w - base; // week inside the method (negative during base weeks)
    const lastWeek = w === total - 1;
    const taper = m >= methodWeeks - 2 && methodWeeks >= 8;
    const lighter = !taper && w > 0 && (w + 1) % 4 === 0;
    if (w > 0 && !lighter && !taper) volume = Math.min(peak, volume * 1.1);
    let km = lighter ? volume * 0.8 : taper ? volume * (lastWeek ? 0.55 : 0.75) : volume;
    km = round1(km);

    const phase = m < 0 ? "Base" : phaseOf(goal.id, m, methodWeeks);
    const dates = weekdaysFor(config, start, days).map((d) => addDays(start, d));
    const longCap = { c25k: 0, "5k": 12, "10k": 16, "21k": 19, "42k": 32 }[goal.id];
    let longKm = clamp(round1(km * (days === 3 ? 0.4 : 0.32)), 4, longCap);
    const workouts: RunWorkout[] = [];
    const qualities: RunWorkout[] = [];

    if (m >= 0 && phase !== "Base") qualities.push(...qualityFor(goal.id, phase, m, km, p, dates, w, days));
    // Quality never on the long-run day, and not on two days in a row: first slot and a mid-week slot.
    // 3 days: Tue; 4 days: Tue and Fri; 5 days: Tue and Fri (Monday stays easy after the long run).
    const qDates = days === 3 ? [dates[0]!] : days === 4 ? [dates[0]!, dates[2]!] : [dates[1]!, dates[3]!];
    qualities.forEach((q, i) => (q.date = qDates[i] ?? q.date));

    const raceWeek = lastWeek;
    if (raceWeek) longKm = 0;
    const easyDates = dates.filter((d) => !qualities.some((q) => q.date === d) && d !== dates.at(-1));
    const used = qualities.reduce((s, q) => s + q.km, 0) + longKm;
    const easyEach = clamp(round1((km - used) / Math.max(easyDates.length, 1)), 3, 14);

    easyDates.forEach((d, i) =>
      workouts.push(easyRun(d, w, raceWeek ? 3 : easyEach, p, (phase === "Base" || phase.startsWith("Fase I ") || phase === "Resistência") && i === easyDates.length - 1,
        "80% do seu tempo correndo é leve. É isso que deixa você aguentar distâncias maiores sem se machucar.")),
    );
    workouts.push(...qualities);
    if (raceWeek) workouts.push(raceDay(dates.at(-1)!, w, goal, p, !!config.raceDate));
    else {
      const finish = goal.id === "42k" && phase === "Preparação" ? { zone: "M" as Zone, km: Math.min(13, round1(longKm * 0.45)) }
        : goal.id === "21k" && phase === "Força" && m % 2 === 1 ? { zone: "HM" as Zone, km: Math.min(6, round1(longKm * 0.35)) } : undefined;
      workouts.push(longRun(dates.at(-1)!, w, longKm, p, finish));
    }
    workouts.sort((a, b) => a.date.localeCompare(b.date));
    weeks.push({ index: w, start, phase, km: round1(workouts.reduce((s, x) => s + x.km, 0)), workouts, lighter });
  }
  return weeks;
}

function phaseOf(goal: RunGoalId, m: number, n: number) {
  const q = m / n;
  if (goal === "5k" || goal === "10k") return q < 0.25 ? "Fase I · Base" : q < 0.5 ? "Fase II · Repetições" : q < 0.75 ? "Fase III · Intervalos" : "Fase IV · Limiar";
  if (goal === "21k") return q < 0.28 ? "Base" : q < 0.6 ? "Velocidade" : "Força";
  return q < 0.33 ? "Resistência" : q < 0.6 ? "Limiar" : q < 0.85 ? "Preparação" : "Polimento";
}

function qualityFor(goal: RunGoalId, phase: string, m: number, km: number, p: Paces, dates: string[], w: number, days: number): RunWorkout[] {
  const d = dates[0]!;
  const twoQ = days >= 4;
  const rM = km < 25 ? 200 : 400;
  const rReps = clamp(Math.floor((km * 0.05 * 1000) / rM), 4, 10);
  const iM = km < 25 ? 800 : 1000;
  const iReps = clamp(Math.floor((km * 0.08 * 1000) / iM), 3, 6);
  const tKm = clamp(round1(km * 0.1), 2, 10);
  const reps = (zone: Zone, n: number, mm: number, recovery: string, why: string, rest: { restM?: number; restMin?: number }) =>
    quality(d, w, p, { zone, reps: n, m: mm, recovery, ...rest }, why);
  const sameTime = (zone: Zone, mm: number, f = 1) => ({ restMin: Math.round(((mm / 1000) * p[zone as "I"] * f) / 6) / 10 });
  const cont = (zone: Zone, k: number, why: string) => quality(d, w, p, { zone, km: k }, why);
  const WHY = {
    R: `Repetições curtas e rápidas, perto de ${formatPace(p.R)} /km: melhoram a técnica e a economia de corrida sem cansar muito.`,
    I: `Intervalos perto de ${formatPace(p.I)} /km: o estímulo mais forte para o VO2máx.`,
    T: `Limiar perto de ${formatPace(p.T)} /km, "confortavelmente difícil": treina o corpo a segurar um ritmo forte por mais tempo.`,
    HM: `Tempo run no ritmo da meia, perto de ${formatPace(p.HM)} /km: o treino que mais define o resultado no método Hansons.`,
    M: `Ritmo de maratona, perto de ${formatPace(p.M)} /km.`,
  };
  if (goal === "5k" || goal === "10k") {
    if (phase.startsWith("Fase II ")) return [reps("R", rReps, rM, `${rM} m trotando entre elas`, WHY.R, { restM: rM })];
    if (phase.startsWith("Fase III")) return [reps("I", iReps, iM, "Trote o mesmo tempo da repetição", WHY.I, sameTime("I", iM)), ...(twoQ ? [cont("T", Math.max(2, tKm * 0.6), WHY.T)] : [])];
    if (phase.startsWith("Fase IV")) return [reps("T", clamp(Math.round(tKm), 2, 6), 1000, "1 min parado entre elas", WHY.T, { restMin: 1 }), ...(twoQ ? [reps("I", Math.max(3, iReps - 1), iM, "Trote o mesmo tempo da repetição", WHY.I, sameTime("I", iM))] : [])];
    return [];
  }
  if (goal === "21k") {
    const tempo = cont("HM", clamp(round1(5 + m * 0.4), 5, 10), WHY.HM);
    if (phase === "Velocidade") {
      const speed = reps("I", clamp(Math.floor((km * 0.08 * 1000) / 600), 4, 10), 600, "400 m trotando entre elas", WHY.I, { restM: 400 });
      return twoQ ? [speed, tempo] : [m % 2 ? tempo : speed];
    }
    if (phase === "Força") {
      const strength = reps("T", clamp(Math.round(km / 8), 3, 6), 1600, "400 m trotando entre elas", `Força no estilo Hansons: repetições longas um pouco mais rápidas que o ritmo da meia, perto de ${formatPace(p.T)} /km.`, { restM: 400 });
      return twoQ ? [strength, tempo] : [m % 2 ? tempo : strength];
    }
    return [];
  }
  // Marathon (Pfitzinger): LT tempo in the threshold phase, VO2 intervals in race prep.
  if (phase === "Limiar") return [cont("T", clamp(round1(5 + (m % 6)), 5, 11), WHY.T)];
  if (phase === "Preparação") return [reps("I", clamp(Math.floor((km * 0.08 * 1000) / 1000), 4, 6), 1000, "Trote 50 a 90% do tempo da repetição", WHY.I, sameTime("I", 1000, 0.7)), ...(twoQ ? [cont("T", 6, WHY.T)] : [])];
  if (phase === "Polimento") return [cont("M", 6, WHY.M)];
  return [];
}

// ── Matching with Strava ────────────────────────────────────────────────────
export type RunStatus = "done" | "partial" | "missed" | "today" | "planned";
export type RunMatch = { workout: RunWorkout; activity: StravaActivity | null; status: RunStatus; paceNote: string | null };

/**
 * Pairs each planned workout with a run from Strava: the run on the same day first, then a run on another day
 * of the same week goes to the closest workout still open (so moving a run to another day still counts).
 * A run on the workout's own day always counts as done (2026-12-13): on a run day the person may go out and
 * test a 5 km instead of the planned session, and that run takes the workout's place. A run from another day
 * still needs 80% of the planned distance (or time), else it is partial.
 */
export function matchWeek(week: RunWeek, activities: StravaActivity[], todayIso: string, p: Paces): RunMatch[] {
  const end = addDays(week.start, 7);
  const runs = activities.filter((a) => isRun(a) && a.date >= (week.firstDay ?? week.start) && a.date < end && a.distanceM >= 800).sort((a, b) => a.start.localeCompare(b.start));
  const taken = new Set<number>();
  const byWorkout = new Map<RunWorkout, StravaActivity>();
  for (const w of week.workouts) {
    const same = runs.filter((r) => r.date === w.date && !taken.has(r.id)).sort((a, b) => b.distanceM - a.distanceM)[0];
    if (same) { byWorkout.set(w, same); taken.add(same.id); }
  }
  for (const r of runs) {
    if (taken.has(r.id)) continue;
    const open = week.workouts.filter((w) => !byWorkout.has(w)).sort((a, b) => Math.abs(daysBetween(a.date, r.date)) - Math.abs(daysBetween(b.date, r.date)))[0];
    if (open) { byWorkout.set(open, r); taken.add(r.id); }
  }
  return week.workouts.map((w) => {
    const a = byWorkout.get(w) ?? null;
    let status: RunStatus;
    if (a) {
      const enough = a.date === w.date || (w.km ? a.distanceM / 1000 >= w.km * 0.8 : a.movingS / 60 >= (w.minutes - 10) * 0.8);
      status = enough ? "done" : "partial";
    } else status = w.date < todayIso ? "missed" : w.date === todayIso ? "today" : "planned";
    return { workout: w, activity: a, status, paceNote: a ? paceNote(w, a, p) : null };
  });
}

function paceNote(w: RunWorkout, a: StravaActivity, p: Paces) {
  if (!a.distanceM || (w.kind !== "easy" && w.kind !== "long")) return null;
  const pace = a.movingS / (a.distanceM / 1000);
  if (pace < p.E - 10) return `${formatPace(pace)} /km, mais rápido que o leve`;
  if (pace > p.easySlow + 30) return `${formatPace(pace)} /km, bem devagar`;
  return `${formatPace(pace)} /km, dentro da zona leve`;
}

/** What a Strava run says about the person: pace, the 5 km it holds and the VDOT, against the plan and earlier runs. */
export type RunPerformance = {
  km: number;
  seconds: number;
  pace: number;
  /** Time for 5 km at this run's pace, when the run covered 5 km (4.95 km or more, GPS rounding). */
  fiveK: number | null;
  /** The best earlier 5 km (same rule) of the activities given, to compare with. */
  bestFiveK: number | null;
  /** Daniels VDOT of the run (runs of 3 km or more, outdoors). */
  vdot: number | null;
  /** Planned distance it replaced, when it differs by 10% or more. */
  plannedKm: number | null;
};

const FIVE_K_MIN = 4950;
const fiveKOf = (a: StravaActivity) => (isRun(a) && a.sport !== "VirtualRun" && a.distanceM >= FIVE_K_MIN && a.movingS > 0 ? (a.movingS * 5000) / a.distanceM : null);

export function runPerformance(a: StravaActivity, w: RunWorkout | null, history: StravaActivity[]): RunPerformance {
  const km = a.distanceM / 1000;
  const fiveK = fiveKOf(a);
  let bestFiveK: number | null = null;
  for (const b of history) {
    if (b.id === a.id || b.start >= a.start) continue;
    const f = fiveKOf(b);
    if (f !== null && (bestFiveK === null || f < bestFiveK)) bestFiveK = f;
  }
  const v = a.sport !== "VirtualRun" && a.distanceM >= 3000 && a.movingS >= 600 ? vdotOf(a.distanceM, a.movingS) : null;
  return {
    km, seconds: a.movingS, pace: km ? a.movingS / km : 0, fiveK, bestFiveK,
    vdot: v !== null && v > 20 && v < 85 ? Math.round(v * 10) / 10 : null,
    plannedKm: w && w.km && Math.abs(km - w.km) / w.km >= 0.1 ? w.km : null,
  };
}

/** The workout of the day, or the next one. */
export function nextWorkout(plan: RunWeek[], todayIso: string) {
  for (const week of plan) for (const w of week.workouts) if (w.date >= todayIso) return w;
  return null;
}
export const weekOf = (plan: RunWeek[], date: string) => plan.find((w) => date >= w.start && date < addDays(w.start, 7)) ?? null;

// ── Guided run ──────────────────────────────────────────────────────────────
/** One stretch of a guided run: ends after `seconds` or after `meters` (GPS), whichever the step is measured in. */
export type RunSegment = { label: string; zone: Zone; seconds?: number; meters?: number; pace: [number, number] | null; next?: string };

/** Target pace range (s/km) of a zone: easy spans Daniels' E range, the others ±8 s around the pace. */
export function paceRange(zone: Zone, p: Paces): [number, number] | null {
  if (zone === "walk") return null;
  if (zone === "E") return [p.E, p.easySlow];
  const v = p[zone];
  return [v - 8, v + 8];
}

/** The workout as a list of segments to follow one by one. */
export function segmentsOf(w: RunWorkout, p: Paces): RunSegment[] {
  const out: RunSegment[] = [];
  const restZone: Zone = w.kind === "runwalk" ? "walk" : "E";
  for (const s of w.steps) {
    if (s.rep) {
      for (let i = 1; i <= s.rep.n; i++) {
        const work = s.rep.workM ? { meters: s.rep.workM } : { seconds: Math.round((s.rep.workMin ?? 1) * 60) };
        out.push({ label: `${w.kind === "runwalk" ? "Corra" : "Rápido"} ${i} de ${s.rep.n}`, zone: s.zone, pace: paceRange(s.zone, p), ...work });
        // No recovery after the last repetition: the next step (cool-down or easy running) takes over.
        if (i === s.rep.n) continue;
        const rest = s.rep.restM ? { meters: s.rep.restM } : { seconds: Math.round((s.rep.restMin ?? 1) * 60) };
        if (!rest.meters && !rest.seconds) continue;
        out.push({ label: restZone === "walk" || (s.zone === "R" && !s.rep.restM) ? "Caminhe" : "Recupere trotando", zone: restZone, pace: null, ...rest });
      }
      continue;
    }
    const seg: RunSegment = { label: s.label, zone: s.zone, pace: paceRange(s.zone, p) };
    if (s.min) seg.seconds = Math.round(s.min * 60);
    else if (s.km) seg.meters = Math.round(s.km * 1000);
    else seg.seconds = 600;
    out.push(seg);
  }
  return out.map((s, i) => (out[i + 1] ? { ...s, next: out[i + 1]!.label } : s));
}

/** Distance in metres between two GPS points (haversine). */
export function gpsDistance(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
