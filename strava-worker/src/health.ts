// Apple Health data (from the Mi Band through the Mi Fitness app) sent by an iPhone Shortcut. Web apps can't read
// Health, so a Shortcut reads it and posts here with a personal key made in Configurações. The day's numbers are
// saved in the user's own Firestore document `forma.health.YYYY-MM` = { "YYYY-MM-DD": HealthDay }, written with
// their own credentials so Firestore's rules still apply.
import { b64url } from "./webpush";
import { readUserDocs, userIdToken, writeUserDocs, type NotifyEnv } from "./notify";
import { mergeActivities, type StravaActivity } from "../../src/lib/strava-types";
import { dayChecks, exerciseActivities, healthConnectDays, type BodyInfo, type DayCheck, healthConnectSummary, isHealthConnectPayload, mergeHealthDay, payloadZone } from "./health-connect";

export type HealthDay = {
  steps?: number; activeKcal?: number; restingHr?: number; vo2max?: number;
  /** Last night's heart rate variability (ms): SDNN from the iPhone, RMSSD from Health Connect (hrvKind). */
  hrv?: number;
  /** "rmssd" when the HRV came from Health Connect (Android); absent for the iPhone's SDNN. */
  hrvKind?: "rmssd";
  /** Walking + running distance of the day, in metres. */
  distanceM?: number;
  /** True when distanceM is steps × the band's walking stride rather than a measured distance. */
  distanceEst?: boolean;
  /** Sleep that ended on this day: minutes asleep and the first and last moment asleep (ISO). */
  sleepMin?: number; sleepStart?: string; sleepEnd?: string;
  /** The sleep was typed in the app (bedtime and wake time); the Shortcut never overwrites it. */
  sleepManual?: boolean;
  /** When the Shortcut last sent this day (ms). */
  at: number;
};

/** Metres per step Mi Fitness uses for the day's distance: 3,70 km for 6.537 steps on its own screen (2026-10-09). */
const BAND_STRIDE_M = 0.566;

type KeyRecord ={ uid: string; refreshToken: string; createdAt: number };
const sha = async (text: string) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const KEY_FORMAT = /^[A-Za-z0-9_-]{32}$/;
const keyOfUser = (uid: string) => `hkeyof:${uid}`;

/** Routes under /health/ for a signed-in user (the app): make, check or revoke the personal key. */
export async function healthKeyRoute(path: string, request: Request, env: NotifyEnv, uid: string): Promise<[unknown, number] | null> {
  if (!path.startsWith("/health/") || path === "/health/ingest") return null;
  if (path === "/health/status") {
    const hash = await env.TOKENS.get(keyOfUser(uid));
    const record = hash ? await env.TOKENS.get<KeyRecord>(`hkey:${hash}`, "json") : null;
    return [{ hasKey: !!record, createdAt: record?.createdAt ?? null }, 200];
  }
  if (path === "/health/last") return [{ last: await env.TOKENS.get(`hlast:${uid}`, "json") }, 200];
  if (request.method !== "POST") return [{ error: "método inválido" }, 405];
  // The Android app makes its own key and the site registers it here, so the key never travels back to the phone.
  const body = (await request.json().catch(() => ({}))) as { refreshToken?: unknown; key?: unknown };
  if (path === "/health/key") {
    if (typeof body.refreshToken !== "string") return [{ error: "sessão inválida" }, 400];
    if (body.key !== undefined && (typeof body.key !== "string" || !KEY_FORMAT.test(body.key))) return [{ error: "chave inválida" }, 400];
  }
  const old = await env.TOKENS.get(keyOfUser(uid));
  if (old) await env.TOKENS.delete(`hkey:${old}`);
  if (path === "/health/revoke") {
    await env.TOKENS.delete(keyOfUser(uid));
    return [{ ok: true }, 200];
  }
  if (path === "/health/key") {
    // The key is shown once; only its hash is kept.
    const key = (body.key as string | undefined) ?? b64url(crypto.getRandomValues(new Uint8Array(24)));
    const hash = await sha(key);
    await env.TOKENS.put(`hkey:${hash}`, JSON.stringify({ uid, refreshToken: body.refreshToken as string, createdAt: Date.now() } satisfies KeyRecord));
    await env.TOKENS.put(keyOfUser(uid), hash);
    return [{ key }, 200];
  }
  return [{ error: "rota não encontrada" }, 404];
}

/** "8.432", "420,5 kcal", 61 → numbers; anything else → NaN. */
export function parseNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return NaN;
  let s = v.replace(/[^\d.,-]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return s ? Number(s) : NaN;
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : typeof v === "string" && v.includes("\n") ? v.split("\n") : v === undefined || v === null || v === "" ? [] : [v]);

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Offset of a time zone at a moment, in minutes (e.g. -180 for Fortaleza). */
function offsetMinutes(tz: string, at: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
  return (Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!) - at.getTime()) / 60000;
}

/** ISO dates, or the Brazilian text the Shortcuts app may send ("7 de out. de 2026 às 06:52", "07/10/2026 06:52"). */
export function parseDate(v: unknown, tz: string): number {
  if (typeof v !== "string" || !v.trim()) return NaN;
  const iso = Date.parse(v);
  if (!Number.isNaN(iso) && /\d{4}-\d{2}-\d{2}/.test(v)) return iso;
  let m = v.toLowerCase().match(/(\d{1,2}) de ([a-zç]{3})[a-zç.]* de (\d{4})\D+(\d{1,2}):(\d{2})/);
  let parts: number[] | null = m ? [+m[3]!, MONTHS.indexOf(m[2]!), +m[1]!, +m[4]!, +m[5]!] : null;
  // Recent dates may come as "Hoje às 06:52" / "Ontem às 23:40".
  const relative = v.toLowerCase().match(/(hoje|ontem)\D+(\d{1,2}):(\d{2})/);
  if (!parts && relative) {
    const day = new Date(Date.now() - (relative[1] === "ontem" ? 86400_000 : 0));
    const [y, mo, d] = localDate(day.getTime(), tz).split("-").map(Number) as [number, number, number];
    parts = [y, mo - 1, d, +relative[2]!, +relative[3]!];
  }
  if (!parts) {
    m = v.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\D+(\d{1,2}):(\d{2})/);
    parts = m ? [+m[3]!, +m[2]! - 1, +m[1]!, +m[4]!, +m[5]!] : null;
  }
  if (!parts || parts[1]! < 0) return Number.isNaN(iso) ? NaN : iso;
  const asUtc = Date.UTC(parts[0]!, parts[1]!, parts[2]!, parts[3]!, parts[4]!);
  return asUtc - offsetMinutes(tz, new Date(asUtc)) * 60000;
}

const localDate = (ms: number, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

/**
 * Kind of a sleep sample. The Shortcuts app sends Health's label in Portuguese ("Dormindo", "Essencial",
 * "Profundo", "REM", "Acordado", "Na Cama"), English on some iPhones, or the raw category number
 * (0 in bed, 1 asleep, 2 awake, 3 core, 4 deep, 5 REM). Only the sleep stages count; anything unknown is left out.
 */
export function sleepKind(value: unknown): "stage" | "awake" | "inBed" | "other" {
  const v = String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  if (/^\d+$/.test(v)) return v === "0" ? "inBed" : v === "2" ? "awake" : ["1", "3", "4", "5"].includes(v) ? "stage" : "other";
  if (/acordad|awake/.test(v)) return "awake";
  if (/cama|in ?bed/.test(v)) return "inBed";
  if (/dormindo|principal|essencial|profundo|\brem\b|asleep|core|deep/.test(v)) return "stage";
  return "other";
}

/** Sleep source kept when the night came from more than one app. */
const PREFERRED_SLEEP_SOURCE = /mi\s*fitness/i;

/** Minutes asleep in last night's sleep, from Health's sleep samples (value + start + end, and source when sent). */
export function sleepOf(values: unknown[], starts: unknown[], ends: unknown[], tz: string, today: string, sources: unknown[] = [], durations: unknown[] = []) {
  return sleepReport(values, starts, ends, tz, today, sources, durations).sleep;
}

/**
 * A sample's duration as the Shortcuts app sends it: seconds ("17460"), a clock ("4:51:00", "4:51"), or words
 * ("4 h 51 min", "4h51", "51 min", "30 s"). Milliseconds, NaN when unreadable.
 */
export function parseDuration(v: unknown): number {
  if (typeof v === "number") return v * 1000;
  if (typeof v !== "string" || !v.trim()) return NaN;
  const t = v.trim().toLowerCase();
  const clockMatch = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (clockMatch) return ((+clockMatch[1]! * 60 + +clockMatch[2]!) * 60 + +(clockMatch[3] ?? 0)) * 1000;
  if (/^\d+([.,]\d+)?$/.test(t)) return Number(t.replace(",", ".")) * 1000;
  const h = t.match(/(\d+(?:[.,]\d+)?)\s*h/);
  const min = t.match(/(\d+)\s*(?:min|m\b)/) ?? t.match(/h\s*(\d+)\b/);
  const sec = t.match(/(\d+)\s*s\b/);
  if (!h && !min && !sec) return NaN;
  return ((h ? Number(h[1]!.replace(",", ".")) * 3600 : 0) + (min ? +min[1]! * 60 : 0) + (sec ? +sec[1]! : 0)) * 1000;
}

/** "Dormindo"/"Asleep" without a stage: the whole night, which the stages (Essencial, Profundo, REM) break down. */
const isGenericAsleep = (value: unknown) => {
  const v = String(value ?? "").trim().toLowerCase();
  return v === "1" || (/dormindo|asleep/.test(v) && !/essencial|principal|profundo|\brem\b|core|deep/.test(v));
};

const hm = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;

/**
 * Last night's sleep. The night is the one that ended between noon yesterday and noon today in `tz`; only the sleep
 * stages count (in bed and awake are left out); with more than one source, Mi Fitness (the band's app) is kept and the others are
 * dropped; overlapping intervals are joined so no minute counts twice. Returns the sleep and a line for the
 * Shortcut's result: the total with source and times, or why there is none.
 */
export function sleepReport(values: unknown[], starts: unknown[], ends: unknown[], tz: string, today: string, sources: unknown[] = [], durations: unknown[] = []) {
  const none = (note: string) => ({ sleep: null, note });
  const arrived = values.length === 1 ? "1 amostra chegou" : `${values.length} amostras chegaram`;
  if (!values.length) return none("sono: nenhuma amostra chegou (no iPhone: Ajustes → Saúde → Acesso a Dados → Atalhos → Análise do Sono ligado, e o app da pulseira gravando Sono no Saúde)");
  if (starts.length !== values.length || ends.length !== values.length) {
    return none(`sono: as listas chegaram com tamanhos diferentes (${values.length} tipos, ${starts.length} inícios, ${ends.length} fins); confira se sleepValues, sleepStarts e sleepEnds vêm do mesmo “Encontrar Amostras de Saúde”`);
  }
  // Sources only count when they line up one to one with the samples.
  const hasSources = sources.length === values.length;
  const hasDurations = durations.length === values.length;
  const all = values.map((value, i) => ({
    kind: sleepKind(value), start: parseDate(starts[i], tz), end: parseDate(ends[i], tz),
    source: hasSources ? String(sources[i] ?? "").trim() : "",
    generic: isGenericAsleep(value), label: String(value ?? "").trim(),
    // Some band apps write the night as samples that start and end at the sync time; their length is only in Duração.
    duration: hasDurations ? parseDuration(durations[i]) : NaN,
  }));
  const hasInterval = (s: { start: number; end: number }) => s.end - s.start >= 60_000;
  const hasDuration = (s: { duration: number }) => s.duration >= 60_000 && s.duration < 16 * 3600_000;
  const dated = all.filter((s) => !Number.isNaN(s.start) && !Number.isNaN(s.end));
  if (!dated.length) return none(`sono: ${arrived}, mas as datas não foram entendidas (exemplo: “${String(ends[0] ?? "").slice(0, 40)}”)`);

  // The night: samples that end between noon yesterday and noon today, local time.
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const noonUtc = Date.UTC(y, m - 1, d, 12);
  const noonToday = noonUtc - offsetMinutes(tz, new Date(noonUtc)) * 60000;
  const night = dated.filter((s) => (hasInterval(s) || hasDuration(s)) && s.end > noonToday - 24 * 3600_000 && s.end <= noonToday);
  let stages = night.filter((s) => s.kind === "stage");
  if (!stages.length) {
    const fmtWhen = (ms: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
    if (night.length) {
      const kinds = [...new Set(night.map((s) => String(values[all.indexOf(s)] ?? "")))].slice(0, 4).join(", ");
      return none(`sono: ${night.length === 1 ? "1 amostra" : `${night.length} amostras`} desta noite, mas nenhuma fase de sono (vieram: ${kinds}); só Dormindo, Essencial, Profundo e REM contam`);
    }
    return none(`sono: ${arrived}, mas nenhuma terminou entre 12h de ontem e 12h de hoje (a mais recente termina em ${fmtWhen(Math.max(...dated.map((s) => s.end)))}); sincronize a pulseira e rode o atalho de novo`);
  }

  // More than one app recorded the night: Mi Fitness (the band's app) wins and the rest is dropped.
  const found = [...new Set(stages.map((s) => s.source).filter(Boolean))];
  let kept = found;
  let dropped: string[] = [];
  if (found.length > 1) {
    const preferred = found.filter((src) => PREFERRED_SLEEP_SOURCE.test(src));
    if (preferred.length) {
      kept = preferred;
      dropped = found.filter((src) => !preferred.includes(src));
      stages = stages.filter((s) => preferred.includes(s.source));
    }
  }

  const origin = kept.length ? kept.join(" + ") : hasSources ? "sem fonte" : "fonte não enviada";
  const droppedText = dropped.length ? ` · descartadas: ${dropped.join(", ")}` : found.length > 1 ? " · várias fontes, sem Mi Fitness: juntas sem repetir minutos" : "";

  // No stage has real start and end times, only a Duração: add the stages up (Essencial, Profundo, REM), or the
  // plain "Dormindo" when that is all there is, never both (they are the same night). No bedtime or wake time.
  if (!stages.some(hasInterval)) {
    const fine = stages.filter((s) => !s.generic && hasDuration(s));
    const counted = fine.length ? fine : stages.filter(hasDuration);
    const sleepMin = Math.round(counted.reduce((sum, s) => sum + s.duration, 0) / 60000);
    const parts = counted.map((s) => `${s.label} ${hm(Math.round(s.duration / 60000))}`).join(" + ");
    return {
      sleep: { sleepMin },
      note: `sono: ${hm(sleepMin)} dormindo (${origin} · pela duração: ${parts}${droppedText})`,
    };
  }
  stages = stages.filter(hasInterval);

  // Overlapping intervals (stages inside a block, or two apps) are joined so no minute counts twice.
  const sorted = [...stages].sort((a, b) => a.start - b.start);
  let total = 0;
  let [curStart, curEnd] = [sorted[0]!.start, sorted[0]!.end];
  for (const s of sorted.slice(1)) {
    if (s.start <= curEnd) curEnd = Math.max(curEnd, s.end);
    else { total += curEnd - curStart; [curStart, curEnd] = [s.start, s.end]; }
  }
  total += curEnd - curStart;
  const sleepMin = Math.round(total / 60000);
  const first = sorted[0]!.start;
  const last = Math.max(...sorted.map((s) => s.end));
  const clockAt = (ms: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
  return {
    sleep: { sleepMin, sleepStart: new Date(first).toISOString(), sleepEnd: new Date(last).toISOString() },
    note: `sono: ${hm(sleepMin)} dormindo (${origin} · ${clockAt(first)}–${clockAt(last)} · ${stages.length} ${stages.length === 1 ? "fase" : "fases"}${droppedText})`,
  };
}

/** Resting heart rate: the mean of the lowest tenth of the day's readings (at least five), as bands usually report it. */
/**
 * Last night's HRV (SDNN, ms): the mean of the samples that started between 18:00 yesterday and 12:00 today, when
 * they come with their times; else the mean of every sample sent. Null without readings in 5–300 ms.
 */
export function hrvOf(values: unknown[], starts: unknown[], tz: string, today: string) {
  const timed = starts.length === values.length;
  const utcNoon = Date.parse(`${today}T12:00:00Z`);
  const to = utcNoon - offsetMinutes(tz, new Date(utcNoon)) * 60000; // 12:00 local today
  const from = to - 18 * 3600_000;
  const ms = values.flatMap((v, i) => {
    const n = parseNumber(v);
    if (!(n >= 5 && n <= 300)) return [];
    if (!timed) return [n];
    const at = parseDate(starts[i], tz);
    return at >= from && at < to ? [n] : [];
  });
  return ms.length ? Math.round(ms.reduce((s, n) => s + n, 0) / ms.length) : null;
}

export function restingHrOf(values: unknown[]) {
  const bpm = values.map(parseNumber).filter((n) => n >= 30 && n <= 220).sort((a, b) => a - b);
  if (bpm.length < 10) return null;
  const low = bpm.slice(0, Math.max(5, Math.round(bpm.length / 10)));
  return Math.round(low.reduce((s, n) => s + n, 0) / low.length);
}

/**
 * Day total of a quantity (steps, active energy) recorded by more than one source, e.g. the iPhone and the band counting
 * the same walk: only the band's samples count. Without sources every sample is treated as one source (a plain sum).
 */
export function totalOf(values: unknown[], starts: unknown[], ends: unknown[], sources: unknown[], tz: string, today: string, fractional = false) {
  const HOUR = 3600_000;
  const hours = new Map<number, Map<string, number>>();
  const seen = new Set<string>();
  const perSource = new Map<string, number>();
  values.forEach((v, i) => {
    // Raw fractions come with a decimal point ("0.223" km), which parseNumber would read as the thousands in "8.432".
    const value = fractional && typeof v === "string" && !v.includes(",") ? Number(v.trim()) : parseNumber(v);
    const start = parseDate(starts[i], tz);
    if (!(value > 0) || Number.isNaN(start) || localDate(start, tz) !== today) return;
    const source = sources.length === values.length ? String(sources[i] ?? "").trim() : "";
    if (source) seen.add(source);
    perSource.set(source, (perSource.get(source) ?? 0) + value);
    const parsedEnd = parseDate(ends[i], tz);
    const end = parsedEnd > start && parsedEnd - start < 24 * HOUR ? parsedEnd : start;
    // A sample that crosses hours is split by the time spent in each.
    for (let h = Math.floor(start / HOUR); h <= Math.floor(end / HOUR); h++) {
      const share = end === start ? 1 : (Math.min(end, (h + 1) * HOUR) - Math.max(start, h * HOUR)) / (end - start);
      if (share <= 0) continue;
      const bySource = hours.get(h) ?? new Map<string, number>();
      bySource.set(source, (bySource.get(source) ?? 0) + value * share);
      hours.set(h, bySource);
    }
  });
  if (!hours.size) return null;
  // The band is worn all day and the iPhone isn't, so the day is the band's alone, exactly the total Mi Fitness shows:
  // the source, other than the iPhone itself, with records in the most hours. Only a day with no band data at all
  // falls back to the largest source of each hour.
  const hoursOf = (s: string) => [...hours.values()].filter((bySource) => bySource.has(s)).length;
  const band = [...seen].filter((s) => !/iphone/i.test(s)).sort((a, b) => hoursOf(b) - hoursOf(a))[0];
  let total = 0;
  for (const bySource of hours.values()) total += band ? (bySource.get(band) ?? 0) : Math.max(...bySource.values());
  return { total, sources: band ? [band] : [...seen], perSource };
}

/**
 * The personal key in an Authorization header, forgiving what the Shortcuts app does to it: "Bearer" with no space
 * or in another case, quotes, line breaks from copying, and "--" turned into a dash by smart punctuation.
 */
export function keyFromHeader(header: string) {
  return header
    .replace(/^\s*["'“”‘’]?\s*bearer\s*:?/i, "")
    .replace(/[“”‘’"'\s]/g, "")
    .replace(/—/g, "--").replace(/–/g, "-");
}

const text = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
const fmt = (n: number, digits = 0) => n.toLocaleString("pt-BR", { maximumFractionDigits: digits });

/** POST /health/ingest from the Shortcut, with "Authorization: Bearer <personal key>". Answers in plain text, shown on the iPhone. */
export async function ingestHealth(request: Request, env: NotifyEnv): Promise<Response> {
  if (request.method !== "POST") return text("Use POST.", 405);
  const header = request.headers.get("Authorization");
  if (!header?.trim()) return text("O envio chegou sem a chave. No atalho do iPhone (Obter Conteúdo do URL) ou no HC Webhook do Android, adicione o cabeçalho Authorization com o valor copiado em Configurações → Saúde do celular.", 401);
  const key = keyFromHeader(header);
  if (!KEY_FORMAT.test(key)) {
    return text(`A chave chegou alterada (${key.length} de 32 caracteres). Gere uma nova em Configurações → Saúde do celular, toque em Copiar no “Valor do cabeçalho” e cole inteiro no cabeçalho Authorization do atalho, sem digitar nada.`, 401);
  }
  const record = await env.TOKENS.get<KeyRecord>(`hkey:${await sha(key)}`, "json");
  if (!record) return text(`Chave não reconhecida (termina em …${key.slice(-4)}). Só a última chave gerada vale: confira se é ela que está no atalho, ou gere uma nova em Configurações → Saúde do celular e cole no atalho ou no HC Webhook.`, 401);
  const raw = await request.text();
  if (raw.length > 2_000_000) return text("Dados grandes demais.", 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return text("O atalho não mandou JSON. Confira o passo “Obter conteúdo do URL”: Corpo da requisição = JSON.", 400);
  }
  const tz = typeof body.tz === "string" && body.tz ? body.tz : "America/Fortaleza";
  if (isHealthConnectPayload(body)) return ingestHealthConnect(env, record, body, payloadZone(body, tz), raw.length);
  const now = Date.now();
  let today: string;
  try {
    today = localDate(now, tz);
  } catch {
    return text("Fuso horário inválido.", 400);
  }
  // What arrived, trimmed, kept a week for checking a new Shortcut.
  const peek = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, Array.isArray(v) ? { count: v.length, first: v.slice(0, 5) } : v]));
  await env.TOKENS.put(`hlast:${record.uid}`, JSON.stringify({ at: new Date(now).toISOString(), body: peek }), { expirationTtl: 7 * 86400 });

  const day: Partial<HealthDay> = {};
  // Samples with their source (counted once per hour), or the single number older Shortcuts send.
  const stepSamples = totalOf(list(body.stepValues), list(body.stepStarts), list(body.stepEnds), list(body.stepSources), tz, today);
  const steps = stepSamples?.total ?? parseNumber(body.steps);
  if (steps >= 0 && steps < 200_000) day.steps = Math.round(steps);
  const kcalSamples = totalOf(list(body.kcalValues), list(body.kcalStarts), list(body.kcalEnds), list(body.kcalSources), tz, today);
  const kcal = kcalSamples?.total ?? parseNumber(body.activeKcal);
  if (kcal >= 0 && kcal < 20_000) day.activeKcal = Math.round(kcal);
  const distSamples = totalOf(list(body.distValues), list(body.distStarts), list(body.distEnds), list(body.distSources), tz, today, true);
  const stepSource = stepSamples?.sources.length === 1 ? stepSamples.sources[0]! : "";
  const distFromSteps = !!distSamples && (!stepSamples || distSamples.sources.includes(stepSource));
  if (distSamples && (distFromSteps || /iphone/i.test(stepSource) || !stepSource)) {
    // Health gives the distance in km or in metres depending on the iPhone's settings; a stride (about 0,7 m) tells which.
    const inMetres = day.steps ? distSamples.total / day.steps > 0.1 : distSamples.total > 100;
    const metres = distSamples.total * (inMetres ? 1 : 1000);
    if (metres < 300_000) { day.distanceM = Math.round(metres); day.distanceEst = false; }
  } else if (stepSource && day.steps !== undefined) {
    // Mi Fitness shows a distance but sends only the steps to Health (the distance there is the iPhone's, which
    // misses the steps taken without it). Its own number is the steps times a walking stride; the app adds what a
    // run recorded on Strava covered beyond that (distanceEst tells it this is the stride estimate).
    day.distanceM = Math.round(day.steps * BAND_STRIDE_M);
    day.distanceEst = true;
  }
  const sources = [...new Set([...(stepSamples?.sources ?? []), ...(kcalSamples?.sources ?? []), ...(distFromSteps ? distSamples!.sources : [])])];
  const hrv = hrvOf(list(body.hrvValues), list(body.hrvStarts), tz, today);
  if (hrv) day.hrv = hrv;
  const resting = restingHrOf(list(body.heartRates));
  if (resting) day.restingHr = resting;
  const vo2 = parseNumber(Array.isArray(body.vo2max) ? body.vo2max.at(-1) : body.vo2max);
  if (vo2 >= 10 && vo2 <= 90) day.vo2max = Math.round(vo2 * 10) / 10;
  const sleepRead = sleepReport(list(body.sleepValues), list(body.sleepStarts), list(body.sleepEnds), tz, today, list(body.sleepSources), list(body.sleepDurations));
  if (sleepRead.sleep) Object.assign(day, sleepRead.sleep);

  const docKey = `forma.health.${today.slice(0, 7)}`;
  let idToken: string;
  try {
    idToken = await userIdToken(env, record.refreshToken);
  } catch {
    return text("Sua sessão no forma expirou. Abra Configurações → Saúde do celular, gere uma nova chave e cole no atalho.", 401);
  }
  const current = ((await readUserDocs(env, record.uid, record.refreshToken, [docKey], idToken))[docKey] ?? {}) as Record<string, HealthDay>;
  // A later send of the same day replaces what it brings and keeps the rest (e.g. sleep sent in the morning).
  // A sleep typed in the app wins over the band's: the Shortcut leaves it as it is.
  const manual = current[today]?.sleepManual ? current[today] : null;
  if (manual) for (const k of ["sleepMin", "sleepStart", "sleepEnd"] as const) delete day[k];
  current[today] = { ...current[today], ...day, at: now };
  // A sleep counted from durations has no bedtime or wake time: drop ones left from an earlier send.
  if (!manual && sleepRead.sleep && !("sleepStart" in sleepRead.sleep)) {
    delete current[today]!.sleepStart;
    delete current[today]!.sleepEnd;
  }
  const name = `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${record.uid}/data/${docKey}`;
  const res = await fetch(`https://firestore.googleapis.com/v1/${name}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { json: { stringValue: JSON.stringify(current) }, updatedAt: { timestampValue: new Date(now).toISOString() } } }),
  });
  if (!res.ok) return text(`Não foi possível salvar (${res.status}). Tente de novo mais tarde.`, 502);

  const parts = [
    day.sleepMin !== undefined && `sono ${Math.floor(day.sleepMin / 60)}h${String(day.sleepMin % 60).padStart(2, "0")}`,
    day.steps !== undefined && `${fmt(day.steps)} passos`,
    day.distanceM !== undefined && `${fmt(day.distanceM / 1000, 2)} km`,
    day.activeKcal !== undefined && `${fmt(day.activeKcal)} kcal ativas`,
    day.restingHr !== undefined && `repouso ${day.restingHr} bpm`,
    day.hrv !== undefined && `HRV ${day.hrv} ms`,
    day.vo2max !== undefined && `VO2 máx ${fmt(day.vo2max, 1)}`,
  ].filter(Boolean);
  // Named so a doubled total (samples that came without their source) is easy to spot on the iPhone.
  const from = sources.length ? ` (fontes: ${sources.join(", ")})` : stepSamples || kcalSamples || distSamples ? " (as amostras vieram sem a fonte: passos e calorias podem estar somados em dobro)" : "";
  // The sleep gets its own line: the total with source and times to check it, or why it didn't come in.
  const sleepNote = manual?.sleepMin !== undefined ? `\nsono: ${hm(manual.sleepMin)} (registrado no app, mantido)` : sleepRead.note ? `\n${sleepRead.note}` : "";
  return text(parts.length ? `forma recebeu: ${parts.join(" · ")}${from}${sleepNote}` : `forma recebeu o envio, mas sem dados de hoje. Confira as permissões do atalho no app Saúde.${sleepNote}`, 200);
}

/**
 * Health Connect (Android, HC Webhook app): the payload may bring several days (a 48-hour window), so each month
 * document touched is read, merged day by day (mergeHealthDay) and written back. Answers one line per day, which
 * HC Webhook shows in its log.
 */
async function ingestHealthConnect(env: NotifyEnv, record: KeyRecord, body: Record<string, unknown>, tz: string, size: number): Promise<Response> {
  const now = Date.now();
  // What arrived, kept a week and shown in Configurações → Saúde do celular: how many records of each type, and the
  // first two of the calorie and workout types (their times tell a day total from pieces).
  const counts = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, Array.isArray(v) ? v.length : v]));
  const strip = (r: unknown) => { const { metadata, laps, segments, ...rest } = (r ?? {}) as Record<string, unknown>; void laps; void segments; return { ...rest, origin: (metadata as Record<string, unknown> | undefined)?.data_origin }; };
  const samples = Object.fromEntries(["active_calories", "total_calories", "basal_metabolic_rate", "exercise"].filter((k) => Array.isArray(body[k])).map((k) => [k, (body[k] as unknown[]).slice(0, 2).map(strip)]));
  const saveLast = (checks?: DayCheck[]) => env.TOKENS.put(`hlast:${record.uid}`, JSON.stringify({ at: new Date(now).toISOString(), source: "health-connect", size, body: counts, samples, checks }), { expirationTtl: 7 * 86400 });
  if (!Object.values(body).some((v) => Array.isArray(v) && v.length)) {
    await saveLast();
    return text(healthConnectSummary(new Map()), 200);
  }
  let idToken: string;
  try {
    idToken = await userIdToken(env, record.refreshToken);
  } catch {
    await saveLast();
    return text("Sua sessão no forma expirou. Abra Configurações → Saúde do celular, gere uma nova chave e cole no HC Webhook.", 401);
  }
  // The profile (sex, age, weight, height) for the calorie estimates when the band sends only totals.
  const profile = (await readUserDocs(env, record.uid, record.refreshToken, ["forma.profile"], idToken))["forma.profile"] as Partial<Record<string, unknown>> | undefined;
  const info: BodyInfo | null = profile && (profile.sex === "m" || profile.sex === "f") && Number(profile.age) > 0 && Number(profile.weight) > 0 && Number(profile.height) > 0
    ? { sex: profile.sex, age: Number(profile.age), weightKg: Number(profile.weight), heightCm: Number(profile.height) } : null;
  await saveLast(dayChecks(body, tz, info));
  const days = healthConnectDays(body, tz, info);
  const workouts = exerciseActivities(body, tz, info);
  const workoutNote = workouts.length ? `\ntreinos da pulseira: ${workouts.map((w) => `${w.name} ${w.date.slice(8, 10)}/${w.date.slice(5, 7)}${w.kcal !== null ? ` ${w.kcal} kcal` : ""}`).join(", ")}` : "";
  if (!days.size && !workouts.length) return text(healthConnectSummary(days), 200);
  const months = [...new Set([...days.keys()].map((d) => `forma.health.${d.slice(0, 7)}`))];
  const docs = await readUserDocs(env, record.uid, record.refreshToken, months, idToken);
  for (const docKey of months) {
    const current = (docs[docKey] ?? {}) as Record<string, HealthDay>;
    for (const [date, add] of days) if (`forma.health.${date.slice(0, 7)}` === docKey) current[date] = mergeHealthDay(current[date], add, now);
    const name = `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${record.uid}/data/${docKey}`;
    const res = await fetch(`https://firestore.googleapis.com/v1/${name}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { json: { stringValue: JSON.stringify(current) }, updatedAt: { timestampValue: new Date(now).toISOString() } } }),
    });
    if (!res.ok) return text(`Não foi possível salvar (${res.status}). O HC Webhook tenta de novo na próxima sincronização.`, 502);
  }
  if (workouts.length) {
    // Saved with the Strava activities, so Treinos, the running coach and the day close count them; a workout
    // Strava already has (Mi Fitness also sends it there) is not added twice.
    const keys = [...new Set(workouts.map((w) => `forma.strava.${w.date.slice(0, 7)}`))];
    const saved = await readUserDocs(env, record.uid, record.refreshToken, keys, idToken);
    const changed: [string, unknown][] = [];
    for (const key of keys) {
      const current = (saved[key] as StravaActivity[] | undefined) ?? [];
      const merged = mergeActivities(current, workouts.filter((w) => `forma.strava.${w.date.slice(0, 7)}` === key));
      if (merged.changed) changed.push([key, merged.list]);
    }
    if (changed.length) await writeUserDocs(env, record.uid, idToken, changed);
  }
  return text((days.size ? healthConnectSummary(days) : "forma recebeu o envio.") + workoutNote, 200);
}
