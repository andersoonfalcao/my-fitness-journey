// Coach notices that follow the person's day (Configurações → Notificações → "Avisos do coach"), sent by the cron:
// - corrida: on a day with a run in the plan, 30 minutes before the hour they usually run (from Strava), 06:30 without history;
// - proteína: at 18:00, when today's protein is well short of the target the app sent;
// - peso: on Monday at 08:00, after a week with no weigh-in, or when the weight hasn't moved in 3 weeks away from the goal;
// - sono: 30 minutes before the bedtime that gives 7h30 of sleep before their usual wake time (from the band).
// Once a day, after 05:00 local, the day's times are worked out from their documents and kept in KV (`smart:{uid}`).
import { buildPlan, weekOf, type RunPlanConfig } from "../../src/lib/running";
import type { StravaActivity } from "../../src/lib/strava-types";
import { localNow, push, readUserDocs, type Message, type Meta, type NotifyEnv, type Smart, type Stored } from "./notify";

type Plan = { date: string; runAt?: number; runTitle?: string; runKm?: number; bedAt?: number; wakeAt?: number; sent: string[] };

const SLEEP_GOAL_MIN = 450;
const PROTEIN_AT = 18 * 60;
const WEIGHT_AT = 8 * 60;
const hm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : null;
};
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const monthKeys = (prefix: string, date: string) => [`${prefix}.${date.slice(0, 7)}`, `${prefix}.${addDays(`${date.slice(0, 7)}-01`, -1).slice(0, 7)}`];
/** Minutes after midnight of an instant in the zone. */
const minutesIn = (iso: string, tz: string) => {
  const n = localNow(tz, new Date(iso));
  return n.minutes;
};

/** The person's usual run start (median of the last 8 weeks of runs), in local minutes. */
export function usualRunStart(runs: StravaActivity[], tz: string, today: string) {
  const from = addDays(today, -56);
  return median(runs.filter((a) => /^(Run|TrailRun|VirtualRun)$/.test(a.sport) && a.date >= from).map((a) => minutesIn(a.start, tz)));
}

/** Usual wake time (median of the last 14 nights the band recorded with times), in local minutes; null under 5 nights. */
export function usualWake(health: Record<string, { sleepEnd?: string }>, tz: string) {
  const ends = Object.values(health).map((d) => d.sleepEnd).filter((x): x is string => !!x).slice(-14);
  return ends.length >= 5 ? median(ends.map((e) => minutesIn(e, tz))) : null;
}

/** Works out today's times from the documents (run of the plan, usual run hour, usual wake time). */
export function planDay(today: string, tz: string, docs: Record<string, unknown>): Plan {
  const plan: Plan = { date: today, sent: [] };
  const config = docs["forma.run.plan"] as RunPlanConfig | null | undefined;
  const runs = monthKeys("forma.strava", today).flatMap((k) => (docs[k] as StravaActivity[] | undefined) ?? []);
  if (config) {
    const workout = weekOf(buildPlan(config), today)?.workouts.find((w) => w.date === today);
    if (workout) {
      plan.runAt = Math.max(5 * 60, (usualRunStart(runs, tz, today) ?? 7 * 60) - 30);
      plan.runTitle = workout.title;
      plan.runKm = workout.km;
    }
  }
  const health = Object.assign({}, ...monthKeys("forma.health", today).reverse().map((k) => (docs[k] as object | undefined) ?? {})) as Record<string, { sleepEnd?: string }>;
  const wake = usualWake(health, tz);
  if (wake !== null) {
    plan.wakeAt = wake;
    plan.bedAt = (wake - SLEEP_GOAL_MIN - 30 + 1440) % 1440;
  }
  return plan;
}

type Food = { date: string; p: number };
type Weight = { date: string; kg: number };

/** Protein short of the target at 18:00 (at least 25 g and a quarter of it): the notice, else null. */
export function proteinNotice(foods: Food[], today: string, target: number | undefined): Message | null {
  if (!target) return null;
  const eaten = foods.filter((f) => f.date === today).reduce((s, f) => s + (f.p ?? 0), 0);
  const left = Math.round(target - eaten);
  if (left < 25 || left < target / 4) return null;
  // ~31 g of protein in 100 g of cooked chicken breast (TACO).
  const chicken = Math.round((left / 31) * 100 / 10) * 10;
  return { title: `Faltam ${left} g de proteína`, body: `Você está em ${Math.round(eaten)} de ${Math.round(target)} g hoje. Um jantar com ${chicken} g de frango resolve.`, tag: "forma-proteina", url: "/alimentacao" };
}

/** Monday: a week without weighing, or 3 weeks with the weight still (within 0.3 kg) while away from the goal. */
export function weightNotice(weights: Weight[], today: string, goal: number | undefined): Message | null {
  const sorted = [...weights].filter((w) => w.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const last = sorted.at(-1);
  if (!last) return null;
  const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${last.date}T12:00:00Z`)) / 86400000);
  if (days >= 7) return { title: `Faz ${days} dias sem se pesar`, body: "Suba na balança hoje de manhã, em jejum: a tendência do peso precisa de uma pesagem por semana.", tag: "forma-peso", url: "/corpo" };
  const recent = sorted.filter((w) => w.date >= addDays(today, -21));
  if (!goal || recent.length < 3 || Math.abs(last.kg - goal) < 1 || recent[0]!.date > addDays(today, -17)) return null;
  const kgs = recent.map((w) => w.kg);
  if (Math.max(...kgs) - Math.min(...kgs) > 0.6) return null;
  const change = last.kg - recent[0]!.kg;
  if (Math.abs(change) > 0.3) return null;
  const toward = goal < last.kg ? "perder" : "ganhar";
  return { title: "Peso parado há 3 semanas", body: `Para voltar a ${toward}, revise as calorias com o coach ou ajuste a meta em Perfil.`, tag: "forma-peso", url: "/evolucao" };
}

/** Cron: each device with coach notices on gets those due in this run (each once a day, within an hour of its time). */
export async function runSmart(env: NotifyEnv) {
  const byUser = new Map<string, { key: string; meta: Meta; stored: Stored }[]>();
  let cursor: string | undefined;
  do {
    const page: KVNamespaceListResult<Meta> = await env.TOKENS.list<Meta>({ prefix: "push:", cursor });
    for (const k of page.keys) {
      if (!k.metadata?.smart) continue;
      const stored = await env.TOKENS.get<Stored>(k.name, "json");
      if (!stored?.smart) continue;
      const uid = k.name.split(":")[1]!;
      byUser.set(uid, [...(byUser.get(uid) ?? []), { key: k.name, meta: k.metadata, stored }]);
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  for (const [uid, devices] of byUser) {
    await smartFor(env, uid, devices).catch((e) => console.log(`smart ${uid}: ${e}`));
  }
}

async function smartFor(env: NotifyEnv, uid: string, devices: { key: string; meta: Meta; stored: Stored }[]) {
  const { tz } = devices[0]!.meta;
  const now = localNow(tz);
  if (now.minutes < 5 * 60) return;
  const want = devices.reduce<Smart>((acc, d) => ({ corrida: acc.corrida || d.stored.smart!.corrida, proteina: acc.proteina || d.stored.smart!.proteina, peso: acc.peso || d.stored.smart!.peso, sono: acc.sono || d.stored.smart!.sono }), { corrida: false, proteina: false, peso: false, sono: false });
  const context = devices.find((d) => d.stored.context)?.stored.context ?? {};
  const refreshToken = devices[0]!.stored.refreshToken;
  const stateKey = `smart:${uid}`;
  let plan = await env.TOKENS.get<Plan>(stateKey, "json");
  if (plan?.date !== now.date) {
    const docs = await readUserDocs(env, uid, refreshToken, ["forma.run.plan", ...monthKeys("forma.strava", now.date), ...monthKeys("forma.health", now.date)]);
    plan = planDay(now.date, tz, docs);
    await env.TOKENS.put(stateKey, JSON.stringify(plan), { expirationTtl: 3 * 86400 });
  }
  const due = (id: string, at: number | undefined) => at !== undefined && !plan!.sent.includes(id) && now.minutes >= at && now.minutes - at < 60;
  const out: [string, Message][] = [];

  if (want.corrida && due("corrida", plan.runAt)) {
    const at = hm(plan.runAt! + 30);
    out.push(["corrida", { title: `Corrida hoje às ${at}`, body: `${plan.runTitle}${plan.runKm ? ` · ${plan.runKm.toLocaleString("pt-BR")} km` : ""}. Toque para ver as etapas.`, tag: "forma-corrida-hoje", url: "/treinos?aba=corrida" }]);
  }
  if (want.sono && due("sono", plan.bedAt) && plan.wakeAt !== undefined) {
    out.push(["sono", { title: "Hora de desacelerar", body: `Para dormir 7h30 e acordar às ${hm(plan.wakeAt)}, deite até ${hm(plan.bedAt! + 30)}.`, tag: "forma-sono", url: "/" }]);
  }
  if (want.proteina && due("proteina", PROTEIN_AT)) {
    const docs = await readUserDocs(env, uid, refreshToken, [`forma.foods.${now.date.slice(0, 7)}`]);
    const m = proteinNotice((docs[`forma.foods.${now.date.slice(0, 7)}`] as Food[] | undefined) ?? [], now.date, context.proteinTarget);
    if (m) out.push(["proteina", m]);
    else plan.sent.push("proteina");
  }
  if (want.peso && now.weekday === 1 && due("peso", WEIGHT_AT)) {
    const docs = await readUserDocs(env, uid, refreshToken, ["forma.weights"]);
    const m = weightNotice((docs["forma.weights"] as Weight[] | undefined) ?? [], now.date, context.goalWeight);
    if (m) out.push(["peso", m]);
    else plan.sent.push("peso");
  }
  if (!out.length && !plan.sent.length) return;
  // Marked as sent before sending, so overlapping cron runs never send twice.
  plan.sent = [...new Set([...plan.sent, ...out.map(([id]) => id)])];
  await env.TOKENS.put(stateKey, JSON.stringify(plan), { expirationTtl: 3 * 86400 });
  for (const [id, message] of out) {
    for (const d of devices) if (d.stored.smart?.[id as keyof Smart]) await push(env, d.key, message, 3600).catch(() => 0);
  }
}
