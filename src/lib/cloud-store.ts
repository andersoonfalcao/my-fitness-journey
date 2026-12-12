import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, writeBatch } from "firebase/firestore";
import { toast } from "sonner";
import { db } from "./firebase";
import { reportError } from "./error-report";

// Each key of the old localStorage store is one Firestore document: users/{uid}/data/{key} = { json }.
// Values are stored as a JSON string so any shape (nested arrays, undefined fields) round-trips unchanged.

type Entry = { value: unknown; ready: boolean; subs: Set<() => void>; stop?: () => void };
const entries = new Map<string, Entry>();

const ref = (uid: string, key: string) => doc(db(), "users", uid, "data", key);
const id = (uid: string, key: string) => `${uid}/${key}`;

function entry(uid: string, key: string): Entry {
  let e = entries.get(id(uid, key));
  if (!e) {
    e = { value: undefined, ready: false, subs: new Set() };
    entries.set(id(uid, key), e);
  }
  return e;
}

/** Subscribes to a key; the first subscriber opens the Firestore listener, the last one closes it. */
export function subscribeCloud(uid: string, key: string, onChange: () => void) {
  const e = entry(uid, key);
  e.subs.add(onChange);
  e.stop ??= onSnapshot(
    ref(uid, key),
    (snap) => {
      const json = snap.exists() ? (snap.data()["json"] as string | undefined) : undefined;
      e.value = json === undefined ? undefined : JSON.parse(json);
      e.ready = true;
      e.subs.forEach((fn) => fn());
    },
    () => {
      e.ready = true;
      e.subs.forEach((fn) => fn());
    },
  );
  return () => {
    e.subs.delete(onChange);
    if (e.subs.size === 0) {
      e.stop?.();
      entries.delete(id(uid, key));
    }
  };
}

export function readCloud<T>(uid: string, key: string, fallback: T): { value: T; ready: boolean } {
  const e = entries.get(id(uid, key));
  return { value: e?.value === undefined ? fallback : (e.value as T), ready: !!e?.ready };
}

// A Firestore document holds at most 1 MB; warn well before a growing key gets there.
const WARN_CHARS = 800_000;
let lastSaveError = 0;

/**
 * Offline writes are queued and don't fail; a rejected write (document too large, access revoked) would
 * otherwise vanish silently while the screen still shows the value, so it is reported (at most every 10 s).
 */
function reportSaveError(error: unknown) {
  console.error("forma: falha ao salvar", error);
  reportError(error, "salvar");
  if (Date.now() - lastSaveError < 10_000) return;
  lastSaveError = Date.now();
  toast.error("Não foi possível salvar na nuvem", { description: "O último registro pode não ter sido guardado. Recarregue o app e confira." });
}

function serialize(key: string, value: unknown) {
  const json = JSON.stringify(value);
  if (json.length > WARN_CHARS) console.warn(`forma: ${key} tem ${Math.round(json.length / 1000)} mil caracteres (limite do documento: 1 MB)`);
  return { json, updatedAt: serverTimestamp() };
}

function setCache(uid: string, key: string, value: unknown) {
  const e = entry(uid, key);
  e.value = value;
  e.subs.forEach((fn) => fn());
}

/** Updates the cache immediately (every screen sees it) and saves to Firestore, which queues it while offline. */
export function writeCloud<T>(uid: string, key: string, value: T) {
  setCache(uid, key, value);
  setDoc(ref(uid, key), serialize(key, value)).catch(reportSaveError);
}

/** Saves several keys all-or-nothing (e.g. moving records between documents without losing or doubling any). */
export function writeCloudMany(uid: string, values: [key: string, value: unknown][]) {
  const batch = writeBatch(db());
  for (const [key, value] of values) {
    setCache(uid, key, value);
    batch.set(ref(uid, key), serialize(key, value));
  }
  batch.commit().catch(reportSaveError);
}

const LOCAL_KEYS = ["forma.profile", "forma.weights", "forma.loads", "forma.plan", "forma.done", "forma.session", "forma.history"];

/**
 * First login on a device that already has data from before accounts existed: copy it to that account,
 * unless the account already has a profile (then the cloud wins and nothing is overwritten).
 * Only the first account signed in on the device gets it, so a second person on a shared phone doesn't.
 */
export async function migrateLocalData(uid: string) {
  const marker = "forma.migrated";
  if (typeof window === "undefined" || localStorage.getItem(marker)) return;
  const raw = (key: string) => localStorage.getItem(key);
  const foods = JSON.parse(raw("forma.foods") ?? "[]") as { date: string }[];
  if (!LOCAL_KEYS.some(raw) && foods.length === 0) {
    localStorage.setItem(marker, "nada");
    return;
  }
  if ((await getDoc(ref(uid, "forma.profile"))).exists()) {
    localStorage.setItem(marker, "conta-ja-tinha-dados");
    return;
  }
  const batch = writeBatch(db());
  for (const key of LOCAL_KEYS) {
    const value = raw(key);
    if (value !== null) batch.set(ref(uid, key), { json: value, updatedAt: serverTimestamp() });
  }
  const byMonth = new Map<string, unknown[]>();
  for (const food of foods) byMonth.set(foodsKey(food.date), [...(byMonth.get(foodsKey(food.date)) ?? []), food]);
  for (const [key, list] of byMonth) batch.set(ref(uid, key), { json: JSON.stringify(list), updatedAt: serverTimestamp() });
  await batch.commit();
  localStorage.setItem(marker, `${uid} ${new Date().toISOString()}`);
  // The account now holds this data; remove the device copy so nobody else can pick it up.
  [...LOCAL_KEYS, "forma.foods"].forEach((key) => localStorage.removeItem(key));
}

/** Food entries are kept one document per month (a document holds at most 1 MB). */
export const foodsKey = (date: string) => `forma.foods.${date.slice(0, 7)}`;
/** Water intake per month: { "YYYY-MM-DD": ml }. */
export const waterKey = (date: string) => `forma.water.${date.slice(0, 7)}`;
/** Finished workouts per month; `historyMonthsKey` lists the months that have a document. */
export const historyKey = (month: string) => `forma.history.${month}`;
export const historyMonthsKey = "forma.history.months";
/** Closed days (summary + AI review) per month. */
export const daysKey = (date: string) => `forma.days.${date.slice(0, 7)}`;

/** One-off read of a key (for summaries that look at past months without subscribing). */
export async function readCloudOnce<T>(uid: string, key: string, fallback: T): Promise<T> {
  const cached = entries.get(id(uid, key));
  if (cached?.ready && cached.value !== undefined) return cached.value as T;
  const snap = await getDoc(ref(uid, key));
  const json = snap.exists() ? (snap.data()["json"] as string | undefined) : undefined;
  return json === undefined ? fallback : (JSON.parse(json) as T);
}

/** Drops cached values when the user signs out, so the next account never sees them. */
export function resetCloudCache() {
  entries.forEach((e) => e.stop?.());
  entries.clear();
}

/**
 * Writes many documents and waits for them (restoring a backup): batches of up to 400 documents and about 4 MB,
 * under Firestore's limits for one commit. The open screens see the new values at once.
 */
export async function restoreCloud(uid: string, values: [key: string, value: unknown][], onProgress?: (done: number) => void) {
  let batch = writeBatch(db());
  let count = 0, bytes = 0, done = 0;
  const commit = async () => {
    if (!count) return;
    await batch.commit();
    done += count;
    onProgress?.(done);
    batch = writeBatch(db());
    count = 0;
    bytes = 0;
  };
  for (const [key, value] of values) {
    const data = serialize(key, value);
    const size = JSON.stringify(value ?? null).length;
    if (count >= 400 || (count && bytes + size > 4_000_000)) await commit();
    batch.set(ref(uid, key), data);
    setCache(uid, key, value);
    count++;
    bytes += size;
  }
  await commit();
}
