import { useCallback, useEffect, useState } from "react";
import { useAuth } from "./auth";
import { historyKey, historyMonthsKey, readCloud, subscribeCloud, writeCloud, writeCloudMany } from "./cloud-store";

export { daysKey, foodsKey, waterKey } from "./cloud-store";

/**
 * State of one key in the signed-in user's account (Firestore, cached on the device), shared across components.
 * Kept the old name and shape so screens didn't change when storage moved from localStorage to the cloud.
 */
export function useLocal<T>(key: string, fallback: T) {
  const userId = useAuth().user?.uid;
  const [, rerender] = useState(0);

  useEffect(() => {
    if (!userId) return;
    return subscribeCloud(userId, key, () => rerender((n) => n + 1));
  }, [userId, key]);

  const { value, ready } = userId ? readCloud(userId, key, fallback) : { value: fallback, ready: false };

  const update = useCallback(
    (next: T | ((prev: T) => T)) => {
      if (!userId) return;
      const prev = readCloud(userId, key, fallback).value;
      writeCloud(userId, key, typeof next === "function" ? (next as (p: T) => T)(prev) : next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, key],
  );

  return [value, update, ready] as const;
}

/** Writes any key of the account (for documents created on the fly, like one per progress photo). */
export function useWriteKey() {
  const userId = useAuth().user?.uid;
  return useCallback((key: string, value: unknown) => {
    if (userId) writeCloud(userId, key, value);
  }, [userId]);
}

const byMonth = (records: WorkoutRecord[]) => {
  const months = new Map<string, WorkoutRecord[]>();
  for (const r of records) months.set(r.date.slice(0, 7), [...(months.get(r.date.slice(0, 7)) ?? []), r]);
  return months;
};

/**
 * Finished workouts, oldest first. One document per month (`forma.history.YYYY-MM`) so the log never reaches
 * Firestore's 1 MB document limit. The old single document `forma.history` works as an inbox: whatever is in
 * it (everything on the first run, or a workout saved by an outdated copy of the app) is moved into the
 * months and the inbox is emptied, in one all-or-nothing write.
 */
export function useHistory() {
  const userId = useAuth().user?.uid;
  const [months, , monthsReady] = useLocal<string[]>(historyMonthsKey, []);
  const [inbox, , inboxReady] = useLocal<WorkoutRecord[]>(KEYS.history, []);
  const [, rerender] = useState(0);

  useEffect(() => {
    if (!userId) return;
    const stops = months.map((m) => subscribeCloud(userId, historyKey(m), () => rerender((n) => n + 1)));
    return () => stops.forEach((stop) => stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, months.join()]);

  // The month list is saved sorted, so concatenating the months keeps the records oldest first.
  const monthly = userId ? months.map((m) => readCloud<WorkoutRecord[]>(userId, historyKey(m), [])) : [];
  const ready = monthsReady && inboxReady && monthly.every((m) => m.ready);
  const stored = monthly.flatMap((m) => m.value);
  // Until the inbox is moved, its records are shown too (ids keep a record from appearing twice).
  const ids = new Set(stored.map((r) => r.id));
  const records = inbox.length ? [...stored, ...inbox.filter((r) => !ids.has(r.id))] : stored;

  const save = useCallback(
    (next: WorkoutRecord[], current: string[]) => {
      if (!userId) return;
      const grouped = byMonth(next);
      const writes: [string, unknown][] = [];
      for (const m of new Set([...current, ...grouped.keys()])) {
        const list = grouped.get(m) ?? [];
        if (JSON.stringify(list) !== JSON.stringify(readCloud(userId, historyKey(m), []).value)) writes.push([historyKey(m), list]);
      }
      const nextMonths = [...grouped.keys()].sort();
      if (nextMonths.join() !== current.join()) writes.push([historyMonthsKey, nextMonths]);
      if (readCloud<WorkoutRecord[]>(userId, KEYS.history, []).value.length) writes.push([KEYS.history, []]);
      if (writes.length) writeCloudMany(userId, writes);
    },
    [userId],
  );

  useEffect(() => {
    if (ready && inbox.length) save(records, months);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, inbox.length]);

  const update = useCallback(
    (next: (prev: WorkoutRecord[]) => WorkoutRecord[]) => {
      if (!userId) return;
      const current = readCloud<string[]>(userId, historyMonthsKey, []).value;
      const prev = current.flatMap((m) => readCloud<WorkoutRecord[]>(userId, historyKey(m), []).value);
      const prevIds = new Set(prev.map((r) => r.id));
      const pending = readCloud<WorkoutRecord[]>(userId, KEYS.history, []).value.filter((r) => !prevIds.has(r.id));
      save(next([...prev, ...pending]), current);
    },
    [userId, save],
  );

  return [records, update, ready] as const;
}

export type Sex = "m" | "f";
export type Focus = "perder" | "massa" | "forca" | "condicionamento";
export type Level = "iniciante" | "intermediario" | "avancado";

export type Profile = {
  name: string;
  sex: Sex;
  age: number;
  height: number;
  weight: number;
  goalWeight: number;
  activity: number; // multiplier
  focus: Focus;
  days: number;
  level: Level;
  minutes: number;
  /** Training method chosen by the person; missing = the one recommended for goal, level and days. */
  method?: import("./methods").MethodId | undefined;
  /** Daily energy measured from the person's logs (src/lib/calibration.ts), used instead of the formula once accepted. */
  calibratedTdee?: { kcal: number; date: string } | undefined;
  /** Goal reached and the person chose to hold the weight: no deficit while the goal weight stays this one. */
  maintain?: { goalWeight: number } | undefined;
  /** Calories moved to Saturday and Sunday (each), taken evenly from Monday–Friday; the weekly total stays the same. */
  weekendExtra?: number | undefined;
  /**
   * Body composition from a bioimpedance the person chose to use for the daily goals: the basal energy and the
   * protein follow the lean mass instead of the whole body weight (see `targets`).
   */
  composition?: { date: string; leanKg: number; fatPct: number } | undefined;
  /**
   * Daily targets the person gave themselves (in "Novo treino" with the AI): each one given replaces the calculated
   * value in `targets`; the ones left out keep being calculated. `date` is when they were set.
   */
  macroTargets?: (MacroTargets & { date: string }) | undefined;
};

/** Daily targets in kcal and grams; a missing one is left to the calculation. */
export type MacroTargets = { kcal?: number | undefined; protein?: number | undefined; carbs?: number | undefined; fat?: number | undefined };

/** Lean mass and body fat of a bioimpedance reading (lean mass derived from weight and fat % when missing); null without enough data. */
export function compositionFrom(entry: BodyEntry, fallbackWeight: number): Profile["composition"] | null {
  const weight = entry.weightKg ?? fallbackWeight;
  const fatPct = entry.fatPct ?? (entry.leanKg ? (1 - entry.leanKg / weight) * 100 : undefined);
  const leanKg = entry.leanKg ?? (entry.fatPct !== undefined ? weight * (1 - entry.fatPct / 100) : undefined);
  if (!leanKg || fatPct === undefined || leanKg <= 20 || leanKg >= weight || fatPct <= 2 || fatPct >= 70) return null;
  return { date: entry.date, leanKg: Math.round(leanKg * 10) / 10, fatPct: Math.round(fatPct * 10) / 10 };
}

/** "suplementos" holds supplements taken (src/lib/supplements.ts); it is not counted as a meal. */
export type MealType = "cafe" | "almoco" | "lanche" | "jantar" | "suplementos";
export type FoodEntry = {
  id: string;
  date: string;
  meal: MealType;
  name: string;
  grams: number;
  kcal: number;
  p: number;
  c: number;
  f: number;
  /** Fibre in grams; missing in entries logged before 2026-10-12 and when the source has no value. */
  fiber?: number | undefined;
  /** Routine supplement this entry marks as taken. */
  suppId?: string | undefined;
  /** Dose shown instead of grams for supplements ("5 g", "1 cápsula(s)"). */
  dose?: string | undefined;
  /** A supplement that stands in for a meal (the whey at snack time): it fills that meal; its macros count once, as always. */
  countsAs?: Exclude<MealType, "suplementos"> | undefined;
};

/** The meal an entry fills: its own, or the one a supplement stands in for; undefined = a supplement only. */
export const mealSlot = (f: Pick<FoodEntry, "meal" | "countsAs">) => (f.meal === "suplementos" ? f.countsAs : f.meal);
export type WeightEntry = { date: string; kg: number };
/** Body weight is shown and kept with two decimals (78,45 kg). */
export const fmtKg = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const roundKg = (v: number) => Math.round(v * 100) / 100;
/** One bioimpedance reading; every measure is optional because scales report different sets. */
export type BodyEntry = {
  date: string;
  weightKg?: number | undefined;
  fatPct?: number | undefined;
  muscleKg?: number | undefined;
  leanKg?: number | undefined;
  waterPct?: number | undefined;
  visceral?: number | undefined;
  boneKg?: number | undefined;
  bmrKcal?: number | undefined;
  metabolicAge?: number | undefined;
  /** The AI's reading of these numbers: where each stands, the target and what to do (src/lib/ai-body.ts). */
  analysis?: BodyAnalysis | undefined;
};
export type BodyAnalysis = {
  createdAt: string;
  summary: string;
  items: { metric: string; status: "bom" | "atencao" | "melhorar"; current: string; target: string; how: string }[];
  actions: string[];
  timeline: string;
  measuring: string;
  /** Other numbers of the report that have no field (subcutaneous fat, segments…). */
  extras?: string[] | undefined;
};
/** Tape measurements in cm, all optional (each person measures a different set). */
export type MeasureEntry = {
  date: string;
  neck?: number | undefined;
  shoulders?: number | undefined;
  chest?: number | undefined;
  waist?: number | undefined;
  abdomen?: number | undefined;
  hips?: number | undefined;
  armR?: number | undefined;
  armL?: number | undefined;
  forearmR?: number | undefined;
  forearmL?: number | undefined;
  thighR?: number | undefined;
  thighL?: number | undefined;
  calfR?: number | undefined;
  calfL?: number | undefined;
};
export type LoadEntry = {
  id: string;
  exerciseId: string;
  date: string;
  kg: number;
  /** Left and right weight of that set, when the exercise is logged per side (`kg` is then their sum). */
  sides?: SidesKg | undefined;
  createdAt?: number;
};

/**
 * Weight on each side of a set, [esquerdo, direito], for exercises with a load on each side (two dumbbells, two
 * cable handles). The set's weight in `kgs`/`setKgs` is their sum, so volume and records count what was lifted.
 */
export type SidesKg = [number | null, number | null];

export type WorkoutSession = {
  dayName: string;
  startedAt: number;
  /** Time spent finished by mistake before "Retomar treino": the clock and the saved duration leave it out. */
  pausedMs?: number | undefined;
  /** Completed sets per plan item index of this day. */
  sets?: Record<number, number>;
  /** Weight of each completed set per plan item index (null = no weight, e.g. bodyweight). */
  kgs?: Record<number, (number | null)[]>;
  /** Left/right weight of each set per plan item index, when logged per side (null = that set was not); `kgs` holds the sum. */
  sides?: Record<number, (SidesKg | null)[]> | undefined;
  /** Reps actually done in each set (null = time-based work); defaults to the plan target when not typed. */
  repsDone?: Record<number, (number | null)[]>;
  /** Reps the person says were still left in each set (0 = to failure, 3 = three or more); null = not told. */
  rir?: Record<number, (number | null)[]>;
  /** Rest after a set; `item` is the plan item index whose card shows the countdown. */
  /** `say`: what the voice cue says when the rest ends (Configurações → "Voz no treino"). */
  rest?: { item: number; endsAt: number; next: string; say?: string | undefined } | undefined;
  /** Plan item indexes left for later (machine busy), in the order they were left: they come back after the others. */
  later?: number[] | undefined;
  /** Drop sets done right after a set, per plan item index and then per set index (0 = first set). */
  drops?: Record<number, Record<number, DropSet[]>> | undefined;
};

/** Weight lowered right after a set, going on until failure: one entry per drop. */
export type DropSet = { kg: number | null; reps: number };

/** How the workout felt, told when it ends: 1 = no energy … 5 = excellent. */
export type WorkoutFeel = 1 | 2 | 3 | 4 | 5;
export const FEEL_LABEL: Record<WorkoutFeel, string> = { 1: "Sem energia", 2: "Pesado", 3: "Normal", 4: "Bom", 5: "Excelente" };

/** Snapshot of a finished workout; names are copied so the log survives plan changes. */
export type WorkoutRecord = {
  id: string;
  date: string;
  dayName: string;
  startedAt?: number | undefined;
  finishedAt: number;
  durationMs?: number | undefined;
  exercises: {
    exId: string;
    name: string;
    setsDone: number;
    setsPlanned: number;
    reps: string;
    kg?: number | undefined;
    setKgs?: (number | null)[] | undefined;
    /** Left/right weight of each set when logged per side (`setKgs` holds the sum); missing = one weight per set. */
    setSides?: (SidesKg | null)[] | undefined;
    /** Missing in records saved before per-set reps; then every set counts the target `reps`. */
    setReps?: (number | null)[] | undefined;
    /** Reps left in each set as told by the person (0 = to failure, 3 = three or more); missing = not told. */
    setRir?: (number | null)[] | undefined;
    /** Drop sets by set index; missing = none. */
    setDrops?: Record<number, DropSet[]> | undefined;
    /** Left for later during the workout and not finished. */
    skipped?: true | undefined;
  }[];
  /** How it felt, told at the end (missing = not told, or saved before 2026-10-15). */
  feel?: WorkoutFeel | undefined;
};

/** Water drunk per day in a month document: { "YYYY-MM-DD": ml }. */
export type WaterLog = Record<string, number>;

/** A closed day: the day's numbers, the numbers since the start, and the AI review written from them. */
export type DayRecord = {
  date: string;
  closedAt: number;
  day: {
    kcal: number; protein: number; carbs: number; fat: number; waterMl: number; meals: number;
    targets: { kcal: number; protein: number; carbs: number; fat: number; waterMl: number };
    workout: {
      name: string; minutes: number | null; setsDone: number; setsPlanned: number; volumeKg: number; volumeDiffKg: number | null;
      /** What was trained (exercise and muscle); missing in older records. */
      exercises?: { name: string; muscle: string }[] | undefined;
      /** How it felt (1 to 5), when told. */
      feel?: number | undefined;
    } | null;
    weightKg: number | null;
    /** Strava activities of the day (missing in records closed before the integration). */
    strava?: {
      sport: string; km: number; minutes: number; kcal: number | null; avgHr: number | null;
      /** Added 2026-10-05 for the AI review; missing in older records. */
      name?: string | undefined; maxHr?: number | null | undefined; elevationM?: number | undefined; pace?: string | null | undefined; kmh?: number | null | undefined;
      /** Strava relative effort (suffer score), from the activity detail. */
      effort?: number | null | undefined;
    }[] | undefined;
    /** Daily routine supplements (taken or not) plus any other taken that day; missing in older records. */
    supplements?: { name: string; dose: string; taken: boolean; daily: boolean }[] | undefined;
    /** From the iPhone's Health app (Mi Band): last night's sleep and the day's steps, active energy, resting HR. */
    health?: { sleepMin: number | null; steps: number | null; activeKcal: number | null; restingHr: number | null; vo2max: number | null } | null | undefined;
  };
  sinceStart: {
    startDate: string; days: number;
    weightStart: number; weightNow: number; weightGoal: number;
    workouts: number; workoutsLast7Days: number;
    daysLogged: number; avgKcal: number; avgProtein: number; daysOnCalories: number; daysOnProtein: number;
    volumeTrend: { name: string; firstKg: number; lastKg: number }[];
    stravaActivities?: number | undefined;
    stravaKm?: number | undefined;
  };
  ai: { overview: string; goingWell: string[]; improve: string[]; sinceStart: string; tomorrow: string };
};

export const KEYS = {
  profile: "forma.profile",
  foods: "forma.foods",
  weights: "forma.weights",
  body: "forma.body",
  /** Weekdays chosen for training, 0 = Monday … 6 = Sunday; missing = the default for profile.days. */
  schedule: "forma.schedule",
  /** Body measurements with a tape (MeasureEntry[]). */
  measures: "forma.measures",
  loads: "forma.loads",
  plan: "forma.plan",
  done: "forma.done",
  session: "forma.session",
  history: "forma.history",
  /** Workouts done when the sequence was last restarted from the first workout. */
  cycle: "forma.cycle",
  /** Rest between sets and the daily reminder (src/lib/push.ts). */
  settings: "forma.settings",
  /** Fixed note per exercise ("banco no furo 4"): { [exerciseId]: text }. */
  exNotes: "forma.exnotes",
  /** Exercises logged with a weight per side (true) or a single weight (false), overriding `perSideByDefault()`. */
  perSide: "forma.perside",
  /** Home recipes (Recipe in src/lib/recipes.ts): ingredients and the cooked weight they yield. */
  recipes: "forma.recipes",
  /** The fast in progress (src/lib/fasting.ts) and the finished ones. */
  fast: "forma.fast",
  fasts: "forma.fasts",
  /** Guided max tests per exercise ({ [exerciseId]: MaxTest }, src/lib/program.ts). */
  maxTests: "forma.maxtests",
};

/** Food planned for a day and not eaten yet, one document per month like the food log. */
export const plannedKey = (date: string) => `forma.planned.${date.slice(0, 7)}`;

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** A `?dia=` from the URL (YYYY-MM-DD, not after today), used to open a screen on a past day from the Calendário. */
export const searchDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today() ? v : undefined);

/** A `?refeicao=` from the URL: the meal the add sheet opens on (the Jornada's "registrar" on Café, Almoço...). */
export const searchMeal = (v: unknown): MealType | undefined =>
  v === "cafe" || v === "almoco" || v === "lanche" || v === "jantar" ? v : undefined;
/** The meal of the moment, for an add sheet opened without one: café until 10h, almoço until 15h, lanche until 19h, then jantar. */
export const mealNow = (hour = new Date().getHours()): MealType => (hour < 10 ? "cafe" : hour < 15 ? "almoco" : hour < 19 ? "lanche" : "jantar");

export const uid = () => Math.random().toString(36).slice(2, 10);

// ~7700 kcal per kg of body weight change; dividing by 7 gives the daily balance for a weekly rate.
const KCAL_PER_KG_DAY = 7700 / 7;

/**
 * Daily targets. Energy: Mifflin-St Jeor × activity. Rates and macros follow
 * Helms et al. 2014 (cut: lose 0.5–1% of body weight/week, fat 15–30% of kcal),
 * Iraki et al. 2019 (bulk: +10–20% for novices/intermediates, less when advanced; protein 1.6–2.2 g/kg)
 * and the ISSN protein position stand (1.4–2.0 g/kg for exercising people, more in a deficit).
 */
export function targets(p: Profile, date?: string) {
  // With a bioimpedance in use, the basal energy follows the lean mass (Katch-McArdle), which the body weight alone
  // overestimates with more fat and underestimates with more muscle; otherwise Mifflin-St Jeor.
  const lean = p.composition?.leanKg;
  const bmr = lean ? 370 + 21.6 * lean : 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === "m" ? 5 : -161);
  // Once the person accepts the energy measured from their own logs, it replaces the activity estimate.
  const tdee = p.calibratedTdee?.kcal ?? bmr * p.activity;
  const losing = p.goalWeight < p.weight - 0.5;
  const gaining = p.goalWeight > p.weight + 0.5;
  const deficitFor = (weeklyRate: number) => Math.min(p.weight * weeklyRate * KCAL_PER_KG_DAY, tdee * 0.25);

  let kcal: number;
  let energyNote: string;
  if (p.maintain?.goalWeight === p.goalWeight) {
    kcal = tdee;
    energyNote = "manutenção: meta de peso atingida";
  } else if (p.focus === "perder") {
    kcal = tdee - deficitFor(0.0075);
    energyNote = "déficit para perder ~0,75% do peso por semana";
  } else if (p.focus === "massa") {
    const surplus = p.level === "iniciante" ? 0.15 : p.level === "intermediario" ? 0.1 : 0.05;
    kcal = tdee * (1 + surplus);
    energyNote = `superávit de ${surplus * 100}% para ganho de massa`;
  } else if (losing) {
    kcal = tdee - deficitFor(0.005);
    energyNote = "déficit leve (~0,5% do peso por semana) rumo à meta";
  } else if (gaining) {
    kcal = tdee * 1.05;
    energyNote = "superávit leve de 5% rumo à meta";
  } else {
    kcal = tdee;
    energyNote = "manutenção do peso";
  }
  kcal = Math.round(Math.max(kcal, p.sex === "m" ? 1500 : 1200));
  // Weekly distribution: the date's share moves between weekdays and the weekend; carbs absorb it.
  const shift = date ? weekdayShift(p, date) : 0;

  // In a deficit, protein follows the goal weight so overweight profiles aren't overestimated.
  // With the lean mass known, protein follows it (Helms et al. 2014: 2.3–3.1 g/kg of lean mass in a deficit).
  const proteinWeight = lean ?? (p.focus === "perder" || losing ? Math.min(p.weight, p.goalWeight) : p.weight);
  const proteinPerKg = lean
    ? p.focus === "perder" || losing ? 2.6 : p.focus === "massa" ? 2.4 : p.focus === "forca" ? 2.2 : 2
    : p.focus === "perder" ? 2.2 : p.focus === "massa" ? 2 : p.focus === "forca" ? 1.8 : 1.6;
  // Targets the person set replace the calculated ones. Calories they didn't give follow from the three macros
  // when all three are set; otherwise carbs keep completing the calories, as in the calculation.
  const own = p.macroTargets;
  const protein = own?.protein ?? Math.round(proteinWeight * proteinPerKg);
  const fatCalc = Math.round(Math.max((kcal * 0.25) / 9, p.weight * 0.6));
  if (own?.kcal) kcal = own.kcal;
  else if (own?.protein && own.carbs && own.fat) kcal = Math.round(own.protein * 4 + own.carbs * 4 + own.fat * 9);
  const fat = own?.fat ?? fatCalc;
  const carbs = own?.carbs ?? Math.max(0, Math.round((kcal + shift - protein * 4 - fat * 9) / 4));
  // With carbs fixed, the weekly distribution moves calories that no macro absorbs: it is left out.
  const dayShift = own?.carbs ? 0 : shift;

  // ~35 ml per kg of body weight is the usual practical guide for active adults; kept within 1.5–4 L.
  const waterMl = Math.round(Math.min(4000, Math.max(1500, p.weight * 35)) / 50) * 50;

  const ownNames = own ? (["kcal", "protein", "carbs", "fat"] as const).filter((k) => own[k]).map((k) => ({ kcal: "calorias", protein: "proteína", carbs: "carboidratos", fat: "gordura" })[k]) : [];
  const notes = [
    ...(ownNames.length ? [`${ownNames.join(", ")} definidas por você em ${new Date(`${own!.date}T12:00:00`).toLocaleDateString("pt-BR")}`] : []),
    ...(p.composition ? [`metabolismo basal pela massa magra da bioimpedância de ${new Date(`${p.composition.date}T12:00:00`).toLocaleDateString("pt-BR")} (${p.composition.leanKg.toLocaleString("pt-BR")} kg, Katch-McArdle)`] : []),
    ...(p.calibratedTdee ? [`gasto calibrado pelos seus registros em ${new Date(`${p.calibratedTdee.date}T12:00:00`).toLocaleDateString("pt-BR")}`] : []),
    ...(own?.kcal || (own?.protein && own.carbs && own.fat) ? [] : [energyNote]),
    ...(own?.protein ? [] : [`proteína ${proteinPerKg.toLocaleString("pt-BR")} g/kg${lean ? " de massa magra" : proteinWeight !== p.weight ? " do peso-meta" : ""}`]),
    ...(own?.fat ? [] : ["gordura ~25% das calorias"]),
    ...(own?.carbs ? [] : ["carboidratos completam o restante"]),
    "água ~35 ml/kg",
    ...(p.weekendExtra && !own?.carbs ? [`+${p.weekendExtra} kcal no sábado e no domingo e −${Math.round((p.weekendExtra * 2) / 5)} de segunda a sexta (a média da semana não muda)`] : []),
  ];
  // `kcal` is the given date's share; `weekKcal` the plain daily average the week adds up to.
  return { kcal: kcal + dayShift, weekKcal: kcal, protein, carbs, fat, waterMl, tdee: Math.round(tdee), notes };
}

/** Calories a date gains (weekend) or gives (weekday) under the weekly distribution; 0 without it. */
export function weekdayShift(p: Profile, date: string) {
  const extra = p.weekendExtra ?? 0;
  if (!extra) return 0;
  return [0, 6].includes(new Date(`${date}T12:00:00`).getDay()) ? extra : -Math.round((extra * 2) / 5);
}
