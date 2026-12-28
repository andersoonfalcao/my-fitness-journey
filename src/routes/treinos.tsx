import { Badge } from "@/components/ui/badge";
import { ProgressBar } from "@/components/ui/meter";
import { EmptyState } from "@/components/ui/empty-state";
import { ScreenSkeleton } from "@/components/ui/skeleton";
import { createFileRoute, Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Minimize2, Maximize2, ChevronLeft, ArrowLeftRight, Check, CheckCheck, ChevronDown, ChevronRight, Dumbbell, Flame, Info, Link2, ListChecks, Mic, Minus, Pencil, Play, Plus, RotateCcw, Share2, SkipForward, StickyNote, Timer, Trash2, TrendingDown, X, TrendingUp, Volume2, VolumeX, Youtube } from "lucide-react";
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { activeDeload, deloadDay, DELOAD_KEY, type Deload } from "@/lib/deload";
import { FEEL_LABEL, KEYS, today, uid, useHistory, useLocal, type DropSet, type LoadEntry, type Profile, type SidesKg, type WorkoutFeel, type WorkoutRecord, type WorkoutSession } from "@/lib/store";
import { generatePlan, holdSeconds, nextWorkoutIndex, normalizePlan, prescribeFor, repsCount, repsFor, withSmallMuscles, comboName, comboOf, tidyCombos, type Plan, type PlanDay, type PlanItem } from "@/lib/plan";
import { alternatives, byId, EXERCISES, GROUP_LABEL, PPL_SECTIONS, youtubeSearchUrl, type Exercise, type Group } from "@/lib/exercises";
import { NeedProfile } from "@/components/AppShell";
import { defaultTrainingDays, musclesOf, WeekPlan } from "@/components/WeekPlan";
import { BodyMap, RecoveryMap } from "@/components/BodyMap";
import { ExerciseMedia } from "@/components/ExerciseMedia";
import { photosFor } from "@/lib/exercise-photos";
import { StravaActivities } from "@/components/StravaActivities";
import { CardioPanel } from "@/components/Cardio";
import { RunCoach } from "@/components/RunCoach";
import { CARDIO_SESSION_KEY, cardioByDate, cardioKey, cardioLabel, type CardioRecord, type CardioSession } from "@/lib/cardio";
import { stravaKey, type StravaActivity } from "@/lib/strava";
import { ShareDialog, type ShareRequest } from "@/components/ShareDialog";
import { formatDuration, WorkoutClock } from "@/components/WorkoutClock";
import { DeloadCard } from "@/components/DeloadCard";
import { MobilityButton } from "@/components/MobilityPlayer";
import { AutoPlaylistRow, startWorkoutMusic } from "@/components/SpotifyPlayer";
import { MusicBar } from "@/components/YouTubeMusic";
import { useMusicApp } from "@/lib/youtube-music";
import { CYCLE_WEEKS, PROGRAM_WEEKS, programAt, referenceMax, rirText, weekLoad, type MaxTest } from "@/lib/program";
import { workoutCard } from "@/lib/share-card";
import { PageHeader } from "@/components/ui/page";
import { CoachMission } from "@/components/DayJourney";
import { barKg, dropVolume, lastRecordBefore, loadAdvice, muscleRecovery, perSideByDefault, personalRecords, platesPerSide, recordTotal, repsOfSet, setsByGroup, sideTotal, sidesOfSet, sidesText, strengthHistory, sumKg, volume, warmupSets, weekStart, type PersonalRecord, type SetValues } from "@/lib/workout-stats";
import { askRestNotifications, notifyRestOver, useWakeLock } from "@/lib/workout-device";
import { cancelRestPush, deviceId, scheduleRestPush, useSettings } from "@/lib/push";
import { nextSetSpeech, speak, unlockVoice } from "@/lib/voice";

export const Route = createFileRoute("/treinos")({
  head: () => ({
    meta: [
      { title: "Plano de treino — forma" },
      { name: "description", content: "Plano de treino gerado pelo seu objetivo, com ilustrações, instruções de postura e troca de exercícios." },
      { property: "og:title", content: "Plano de treino — forma" },
      { property: "og:description", content: "Treinos personalizados com ilustração, registro e evolução de carga por exercício." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // ?aba=historico opens the history tab (used by the "Fechar o dia" shortcuts); ?aba=cardio, the cardio tab; ?aba=corrida, the running coach.
  validateSearch: (search: Record<string, unknown>): { aba?: "historico" | "cardio" | "corrida" } =>
    search["aba"] === "historico" || search["aba"] === "cardio" || search["aba"] === "corrida" ? { aba: search["aba"] } : {},
  component: TreinosPage,
});

function TreinosPage() {
  const authUid = useAuth().user?.uid;
  const { app: musicApp } = useMusicApp();
  const tab = Route.useSearch().aba ?? "treino";
  const [profile, , ready] = useLocal<Profile | null>(KEYS.profile, null);
  const [plan, setPlan, planReady] = useLocal<Plan | null>(KEYS.plan, null);
  // Semana leve: the days are shown and done with fewer sets; the stored plan keeps its own.
  const [deload] = useLocal<Deload | null>(DELOAD_KEY, null);
  const light = activeDeload(deload, today());
  const shown = (d: PlanDay): PlanDay => (light ? deloadDay(d) : d);
  const [doneLog, setDone] = useLocal<string[]>(KEYS.done, []);
  const [cycleStart, setCycleStart] = useLocal<number>(KEYS.cycle, 0);
  const [loads, setLoads] = useLocal<LoadEntry[]>(KEYS.loads, []);
  const [session, setSession, sessionReady] = useLocal<WorkoutSession | null>(KEYS.session, null);
  const [history, setHistory] = useHistory();
  const [share, setShare] = useState<ShareRequest | null>(null);
  // What is typed or open during a workout but not saved in a set yet survives a reload (this device, this workout).
  const [ui] = useState(readWorkoutUi);
  const uiChecked = useRef(false);
  const [loadInputs, setLoadInputs] = useState<Record<string, string>>(ui?.loadInputs ?? {});
  // Weight typed on each side, per exercise logged per side; the right side follows the left until it is typed.
  const [sideInputs, setSideInputs] = useState<Record<string, { l?: string; r?: string }>>(ui?.sideInputs ?? {});
  const [perSidePref, setPerSidePref] = useLocal<Record<string, boolean>>(KEYS.perSide, {});
  const isPerSide = (ex: Exercise) => perSidePref[ex.id] ?? perSideByDefault(ex);
  const [repsInputs, setRepsInputs] = useState<Record<string, string>>(ui?.repsInputs ?? {});
  // Reps left after the set (optional), per exercise; it stays chosen for the next sets like the weight does.
  const [rirInputs, setRirInputs] = useState<Record<string, number | null>>(ui?.rirInputs ?? {});
  const [notes, setNotes] = useLocal<Record<string, string>>(KEYS.exNotes, {});
  const [maxTests, setMaxTests] = useLocal<Record<string, MaxTest>>(KEYS.maxTests, {});
  const [testing, setTesting] = useState<Exercise | null>(null);
  const [methodOpen, setMethodOpen] = useState(false);
  // Time-based sets (plank): the time chosen for each exercise, and the countdown that is running (one at a time).
  const [holdTimes, setHoldTimes] = useState<Record<string, number>>(ui?.holdTimes ?? {});
  const [hold, setHold] = useState<{ item: number; endsAt: number } | null>(ui?.hold ?? null);
  const [dayIdx, setDayIdx] = useState<number | null>(null);
  // Exercises are collapsed cards; one opens at a time to show its sets, reps and loads.
  const [openItem, setOpenItem] = useState<number | null>(ui?.openItem ?? null);
  // Focus mode: during a workout, one exercise at a time in full screen (kept per device).
  const [focusPref, setFocusPref] = useState(() => { try { return localStorage.getItem(FOCUS_KEY) === "1"; } catch { return false; } });
  const touchX = useRef<number | null>(null);
  const toggleFocus = (on: boolean) => {
    setFocusPref(on);
    try { localStorage.setItem(FOCUS_KEY, on ? "1" : "0"); } catch { /* private mode */ }
  };
  const [viewRecords, setViewRecords] = useState<WorkoutRecord[] | null>(null);
  const [detail, setDetail] = useState<Exercise | null>(null);
  const [swap, setSwap] = useState<{ d: number; i: number } | null>(null);
  // Adding an extra exercise: the day it goes to and, once chosen, the muscle (first step of the dialog).
  const [adding, setAdding] = useState<{ d: number; group: Group | null } | null>(null);
  // Combining exercises (bi-set, tri-set): the day and the exercises ticked so far.
  const [combining, setCombining] = useState<{ d: number; picked: number[] } | null>(null);
  const [smallDismissed, setSmallDismissed] = useState(() => typeof window !== "undefined" && window.localStorage?.getItem("forma.small-muscles.dismissed") === "1");
  const [confirmFinish, setConfirmFinish] = useState(false);
  // A drop set being typed: the exercise (plan item index) and the fields.
  const [dropForm, setDropForm] = useState<{ item: number; kg: string; reps: string } | null>(null);
  // The workout just saved, waiting for "how did it feel?" before the share card opens.
  const [feelAsk, setFeelAsk] = useState<{ id: string; dayName: string; share: ShareRequest; summary: FinishSummary } | null>(null);
  const [confirmAll, setConfirmAll] = useState<{ name: string; count: number; detail: string; run: () => void } | null>(null);
  const [settings, updateSettings] = useSettings();
  const say = (text: string) => { if (settings.voice) speak(text); };
  const [schedule, setSchedule] = useLocal<number[] | null>(KEYS.schedule, null);
  // Cardio has its own tab, so it never sits in the middle of the gym workout; a day with cardio counts as trained.
  const [cardio] = useLocal<CardioSession | null>(CARDIO_SESSION_KEY, null);
  const [stravaMonth] = useLocal<StravaActivity[]>(stravaKey(weekStart(today())), []);
  const [stravaNow] = useLocal<StravaActivity[]>(stravaKey(today()), []);
  const [cardioMonth] = useLocal<CardioRecord[]>(cardioKey(weekStart(today())), []);
  const [cardioNow] = useLocal<CardioRecord[]>(cardioKey(today()), []);

  useWakeLock(!!session);

  // Saved with the workout's start time: inputs of another (or no) workout are dropped once the account has loaded.
  useEffect(() => {
    if (!sessionReady) return;
    if (!session) { clearWorkoutUi(); uiChecked.current = true; return; }
    if (ui && ui.startedAt !== session.startedAt && !uiChecked.current) {
      setLoadInputs({}); setSideInputs({}); setRepsInputs({}); setRirInputs({}); setHoldTimes({}); setHold(null); setOpenItem(null);
    }
    uiChecked.current = true;
    writeWorkoutUi({ startedAt: session.startedAt, loadInputs, sideInputs, repsInputs, rirInputs, holdTimes, hold, openItem });
  }, [sessionReady, session?.startedAt, loadInputs, sideInputs, repsInputs, rirInputs, holdTimes, hold, openItem]); // eslint-disable-line react-hooks/exhaustive-deps

  // Plans saved before single rep targets still carry ranges like "6–10"; convert them once.
  useEffect(() => {
    if (plan && normalizePlan(plan) !== plan) setPlan(normalizePlan(plan));
  }, [plan, setPlan]);

  // /treinos#exercicio-atual (tapping the "rest is over" notice): opens the exercise being done and scrolls to it —
  // the one the rest counts down on, else the open one if it still has sets, else the next in line.
  const { hash } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (hash !== "exercicio-atual" || !ready || !planReady || !sessionReady) return;
    void navigate({ to: "/treinos", search: {}, hash: "", replace: true });
    const d = session && plan ? plan.days.findIndex((x) => x.name === session.dayName) : -1;
    if (!session || !plan || d < 0) return;
    const dayItems = shown(plan.days[d]!).items;
    const pending = dayItems.map((_, j) => j).filter((j) => (session.sets?.[j] ?? 0) < dayItems[j]!.sets);
    const current = session.rest?.item ?? (openItem !== null && pending.includes(openItem) ? openItem : nextInLine(pending, session.later, -1));
    if (current === undefined) return;
    setDayIdx(null);
    setOpenItem(current);
    setTimeout(() => document.getElementById(`exercicio-${current}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  }, [hash, ready, planReady, sessionReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // In focus mode there is always an exercise on screen: the one resting, else the next one in line.
  useEffect(() => {
    if (!focusPref || !session || !plan || openItem !== null) return;
    const d = plan.days.findIndex((x) => x.name === session.dayName);
    if (d < 0 || (dayIdx !== null && dayIdx !== d)) return;
    const dayItems = shown(plan.days[d]!).items;
    const pending = dayItems.map((_, j) => j).filter((j) => (session.sets?.[j] ?? 0) < dayItems[j]!.sets);
    const current = session.rest?.item ?? nextInLine(pending, session.later, -1);
    if (current !== undefined) setOpenItem(current);
  }, [focusPref, session, plan, openItem, dayIdx]);

  if (!ready) return <ScreenSkeleton />;
  if (!profile) return <NeedProfile />;
  if (!plan) {
    return (
      <EmptyState icon={Dumbbell} title="Seu plano de treino começa aqui"
        action={<Button size="lg" onClick={() => setPlan(generatePlan(profile))}>Gerar plano</Button>}>
        Monto os treinos da semana a partir do seu perfil: meta, nível, dias e tempo disponível.
      </EmptyState>
    );
  }

  const trainingDays = schedule?.length ? schedule : defaultTrainingDays(profile.days);
  const sameMonth = weekStart(today()).slice(0, 7) === today().slice(0, 7);
  const cardioDays = cardioByDate(sameMonth ? stravaNow : [...stravaMonth, ...stravaNow], sameMonth ? cardioNow : [...cardioMonth, ...cardioNow]);
  // A plan made before calves, traps and forearms entered the split can take them in without being generated again.
  // An AI plan follows the objective the person wrote, so it is left as approved.
  const completed = plan.ai ? plan : withSmallMuscles(profile, plan);
  const nextIdx = nextWorkoutIndex(doneLog.length, cycleStart, plan.days.length);
  const sessionIdx = session ? plan.days.findIndex((d) => d.name === session.dayName) : -1;
  // One gym workout a day: once it is finished, today keeps showing it as done and the next of the sequence waits
  // for tomorrow (it can be looked at, not started). Cardio stays free.
  const doneTodayName = session ? undefined : doneLog.filter((d) => d.startsWith(`${today()}|`)).at(-1)?.slice(11);
  const lockedToday = doneTodayName !== undefined;
  const doneTodayIdx = lockedToday ? plan.days.findIndex((d) => d.name === doneTodayName) : -1;
  const active = dayIdx ?? (sessionIdx >= 0 ? sessionIdx : doneTodayIdx >= 0 ? doneTodayIdx : nextIdx);
  const day = shown(plan.days[active] ?? plan.days[0]!);
  const finishDay = plan.days[sessionIdx] ? shown(plan.days[sessionIdx]!) : day;
  const groupsOf = (d: PlanDay | undefined) => [...new Set((d?.items ?? []).map((it) => byId(it.exId)?.group).filter((g): g is Group => !!g))];
  const dayGroups = groupsOf(day);
  const viewingDone = lockedToday && active === doneTodayIdx;
  // What was done today in the workout on screen, and the time before it (the comparison baseline).
  const doneRecord = viewingDone ? [...history].reverse().find((r) => r.date === today() && r.dayName === day.name) : undefined;
  // The workout finished today is shown as it was done: its own exercises, sets and reps, even when the plan
  // changed afterwards (a swap, a regenerated plan). Exercises no longer in the library are left out.
  const doneList = doneRecord?.exercises.filter((e) => EXERCISES.some((x) => x.id === e.exId)) ?? [];
  const items: PlanItem[] = doneRecord ? doneList.map((e) => ({ exId: e.exId, sets: e.setsPlanned, reps: e.reps, rest: 0 })) : day.items;
  /**
   * Fixes an exercise of the finished workout that was done but not marked set by set: the missing sets are added
   * with the given weight and reps (the sets already marked keep theirs).
   */
  const completeRecorded = (target: WorkoutRecord["exercises"][number], kg: number | null, reps: number | null) => {
    const index = doneRecord?.exercises.indexOf(target) ?? -1;
    if (!doneRecord || index < 0) return;
    const missing = Math.max(0, target.setsPlanned - target.setsDone);
    setHistory((records) => records.map((r) => r.id !== doneRecord.id ? r : {
      ...r,
      exercises: r.exercises.map((e, j) => {
        if (j !== index) return e;
        const setKgs = [...(e.setKgs ?? []).slice(0, e.setsDone), ...Array.from({ length: missing }, () => kg)];
        const setReps = [...(e.setReps ?? []).slice(0, e.setsDone), ...Array.from({ length: missing }, () => reps)];
        const top = Math.max(0, ...setKgs.map((v) => v ?? 0));
        const { skipped: _skipped, ...rest } = e;
        return { ...rest, setsDone: e.setsPlanned, setKgs, setReps, kg: top || e.kg };
      }),
    }));
    toast.success(`${target.name}: ${missing === 1 ? "1 série marcada" : `${missing} séries marcadas`} no treino de hoje`);
  };
  const beforeDone = doneRecord ? lastRecordBefore(history.filter((r) => r !== doneRecord), day.name) : undefined;
  // Set tracking belongs to the day being trained; other tabs are view-only while a session runs.
  // The sequence decides which workout is trained: earlier ones of this round are done and later ones wait their turn,
  // so only the next one can be started (going back takes "Recomeçar"). Other tabs are view-only.
  const tracksSets = session ? sessionIdx === active || sessionIdx < 0 : active === nextIdx && !lockedToday;
  const focusing = focusPref && !!session && sessionIdx === active && openItem !== null && openItem < day.items.length;
  const goTo = (j: number) => {
    if (j < 0 || j >= day.items.length) return;
    setOpenItem(j);
    document.getElementById(`exercicio-${j}`)?.scrollTo({ top: 0 });
  };
  // A sideways swipe on the focused exercise goes to the next or the previous one.
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => { touchX.current = e.touches[0]?.clientX ?? null; },
    onTouchEnd: (e: React.TouchEvent) => {
      const start = touchX.current;
      touchX.current = null;
      const end = e.changedTouches[0]?.clientX;
      if (start === null || end === undefined || openItem === null || Math.abs(end - start) < 70) return;
      goTo(openItem + (end < start ? 1 : -1));
    },
  };
  // Week of the six-week cycle: its intensity sets the effort and the suggested load.
  const week = programAt(plan, today());
  // Inside the exercise cards `history` is the load list of that exercise; the workouts go by this name there.
  const workouts = history;

  /**
   * The load history (evolution chart, "Última") fills itself: each session keeps one entry per exercise with its
   * heaviest set, so raising the weight in a set updates it, and undoing sets brings it back down.
   */
  const syncLoad = (exerciseId: string, startedAt: number, setKgs: (number | null)[], setSides?: (SidesKg | null)[]) => {
    const top = Math.max(0, ...setKgs.map((kg) => kg ?? 0));
    // A set logged per side keeps its sides with the load, so "Última" can show them.
    const sides = setSides?.[setKgs.findIndex((kg) => (kg ?? 0) === top)] ?? undefined;
    setLoads((entries) => {
      const current = entries.find((l) => l.exerciseId === exerciseId && (l.createdAt ?? 0) >= startedAt);
      if (!top) return current ? entries.filter((l) => l !== current) : entries;
      if (current) {
        if (current.kg === top && String(current.sides) === String(sides)) return entries;
        const { sides: _old, ...rest } = current;
        return entries.map((l) => (l === current ? { ...rest, kg: top, ...(sides ? { sides } : {}) } : l));
      }
      return [...entries, { id: uid(), exerciseId, date: today(), kg: top, ...(sides ? { sides } : {}), createdAt: Date.now() }];
    });
  };

  /** Marks `count` sets of item `i` with the same weight and reps; rests only between sets of the same exercise. */
  const completeSets = (i: number, kg: number | null, reps: number | null, count: number, rirLeft: number | null = null, side: SidesKg | null = null) => {
    const item = day.items[i]!;
    unlockAudio();
    if (settings.voice) unlockVoice();
    setHold(null);
    const started = session ?? { dayName: day.name, startedAt: Date.now() };
    // Doing a set of an exercise left for later brings it back into the order.
    const base = started.later?.includes(i) ? { ...started, later: started.later.filter((j) => j !== i) } : started;
    const before = base.sets?.[i] ?? 0;
    const done = Math.min(item.sets, before + count);
    if (done === before) return;
    const added = done - before;
    const sets = { ...base.sets, [i]: done };
    const kgs = { ...base.kgs, [i]: [...(base.kgs?.[i] ?? []), ...Array<number | null>(added).fill(kg)] };
    const repsDone = { ...base.repsDone, [i]: [...(base.repsDone?.[i] ?? []), ...Array<number | null>(added).fill(reps)] };
    // Sides line up with the sets like the weights do; sets logged with a single weight hold null.
    const sidesBefore = base.sides?.[i] ?? [];
    const itemSides = [...sidesBefore.slice(0, before), ...Array<SidesKg | null>(Math.max(0, before - sidesBefore.length)).fill(null), ...Array<SidesKg | null>(added).fill(side)];
    const sides = itemSides.some(Boolean) || base.sides?.[i] ? { ...base.sides, [i]: itemSides } : base.sides;
    // Sets marked before effort was asked keep a null in its place, so each value stays at its set's index.
    const rirBefore = base.rir?.[i] ?? [];
    const rir = { ...base.rir, [i]: [...rirBefore, ...Array<number | null>(before - rirBefore.length).fill(null), ...Array<number | null>(added).fill(rirLeft)] };
    syncLoad(item.exId, base.startedAt, kgs[i]!, sides?.[i]);
    cancelRestPush();
    const pending = day.items.map((it, j) => j).filter((j) => (sets[j] ?? 0) < day.items[j]!.sets);
    // The last set of the workout finishes it: nothing is left to do but save it.
    if (pending.length === 0) {
      setOpenItem(null);
      say("Treino concluído. Bom trabalho!");
      finishWorkout({ ...base, sets, kgs, sides, repsDone, rir, rest: undefined });
      return;
    }
    // Combined exercises (bi-set, tri-set): straight on to the next one of the block, with no rest; the rest comes
    // when the round ends, and then the block starts over from its first exercise that still has sets to do.
    const block = !plan.circuit && count === 1 ? comboOf(day.items, i) : null;
    if (block) {
      const open = block.members.filter((j) => (sets[j] ?? 0) < day.items[j]!.sets);
      const goTo = (j: number) => {
        setOpenItem(j);
        setTimeout(() => document.getElementById(`exercicio-${j}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      };
      const nextJ = open.find((j) => j > i);
      if (nextJ !== undefined) {
        setSession({ ...base, sets, kgs, sides, repsDone, rir, rest: undefined });
        toast(`Sem descanso: ${byId(day.items[nextJ]!.exId).name}`);
        say(`Sem descanso. Agora, ${byId(day.items[nextJ]!.exId).name}.`);
        goTo(nextJ);
        return;
      }
      if (open.length > 0) {
        const firstJ = open[0]!;
        const firstItem = day.items[firstJ]!;
        const next = `Série ${(sets[firstJ] ?? 0) + 1} de ${firstItem.sets} · ${byId(firstItem.exId).name}`;
        const endsAt = Date.now() + settings.restSeconds * 1000;
        // The countdown shows on the exercise the next round starts with.
        const speech = nextSetSpeech(byId(firstItem.exId).name, (sets[firstJ] ?? 0) + 1, firstItem.sets, kgs[firstJ]?.at(-1));
        setSession({ ...base, sets, kgs, sides, repsDone, rir, rest: { item: firstJ, endsAt, next: `Fim da rodada · ${next}`, say: speech } });
        scheduleRestPush(endsAt, next);
        goTo(firstJ);
        return;
      }
    }
    // Circuit: straight on to the next exercise of the round; the rest comes only when the round wraps around.
    if (plan.circuit && count === 1) {
      const nextJ = pending.find((j) => j > i) ?? pending[0]!;
      const nextItem = day.items[nextJ]!;
      const next = `Série ${(sets[nextJ] ?? 0) + 1} de ${nextItem.sets} · ${byId(nextItem.exId).name}`;
      if (nextJ > i) {
        setSession({ ...base, sets, kgs, sides, repsDone, rir, rest: undefined });
        setOpenItem(nextJ);
        toast(`Próximo: ${byId(nextItem.exId).name}`);
        say(`Próximo: ${byId(nextItem.exId).name}.`);
        document.getElementById(`exercicio-${nextJ}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      const endsAt = Date.now() + settings.restSeconds * 1000;
      setSession({ ...base, sets, kgs, sides, repsDone, rir, rest: { item: i, endsAt, next: `Fim da volta · ${next}`, say: nextSetSpeech(byId(nextItem.exId).name, (sets[nextJ] ?? 0) + 1, nextItem.sets, kgs[nextJ]?.at(-1)) } });
      scheduleRestPush(endsAt, next);
      return;
    }
    // After the exercise's last set there is no countdown: moving to the next machine is the rest,
    // so its card closes and the next pending one opens.
    if (done >= item.sets) {
      setSession({ ...base, sets, kgs, sides, repsDone, rir, rest: undefined });
      const nextJ = nextInLine(pending, base.later, i)!;
      say(`Próximo exercício: ${byId(day.items[nextJ]!.exId).name}.`);
      setOpenItem(nextJ);
      setTimeout(() => document.getElementById(`exercicio-${nextJ}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      return;
    }
    const next = `Série ${done + 1} de ${item.sets} · ${byId(item.exId).name}`;
    const endsAt = Date.now() + settings.restSeconds * 1000;
    setSession({ ...base, sets, kgs, sides, repsDone, rir, rest: { item: i, endsAt, next, say: nextSetSpeech(byId(item.exId).name, done + 1, item.sets, kg) } });
    scheduleRestPush(endsAt, next);
  };

  // Comparison baseline: the last time this same workout (by name) was finished.
  const lastRecordOf = (dayName: string) => lastRecordBefore(history, dayName);
  const adviceFor = (ex: Exercise) => loadAdvice(history, ex, isPerSide(ex));
  const previousOf = (record: WorkoutRecord | undefined, i: number, exId: string) =>
    record?.exercises[i]?.exId === exId ? record.exercises[i] : record?.exercises.find((e) => e.exId === exId);

  const sessionNow = session;
  const finishSets = (session && sessionIdx >= 0 ? session.sets : undefined) ?? {};
  const finishKgs = (session && sessionIdx >= 0 ? session.kgs : undefined) ?? {};
  const finishReps = (session && sessionIdx >= 0 ? session.repsDone : undefined) ?? {};
  const finishDrops = (session && sessionIdx >= 0 ? session.drops : undefined) ?? {};
  const todayTotal = finishDay.items.reduce((sum, it, i) => sum + volume(finishKgs[i], finishReps[i], it.reps) + dropVolume(finishDrops[i]), 0);
  const lastFinishTotal = recordTotal(lastRecordOf(finishDay.name));
  const pendingItems = finishDay.items
    .map((it, i) => ({ it, i, done: finishSets[i] ?? 0 }))
    .filter(({ it, done }) => done < it.sets);

  // The class being trained is numbered after every workout finished so far; other days are just for reference.
  const isCurrentClass = tracksSets;
  const classesDone = Math.max(doneLog.length, history.length);
  const classNumber = classesDone + 1;

  /** Saves the workout. `final` is the session with the set just marked, when that set is what finishes it. */
  const finishWorkout = (final: WorkoutSession | null = session) => {
    const finishedAt = Date.now();
    const session = final;
    // A saved session of a workout that is no longer in the plan has no sets that belong to this one.
    const tracked = final && (sessionIdx >= 0 || final !== sessionNow) ? final : null;
    const finishSets = tracked?.sets ?? {};
    const finishKgs = tracked?.kgs ?? {};
    const finishReps = tracked?.repsDone ?? {};
    const todayTotal = finishDay.items.reduce((sum, it, i) => sum + volume(finishKgs[i], finishReps[i], it.reps) + dropVolume(tracked?.drops?.[i]), 0);
    const record: WorkoutRecord = {
      id: uid(),
      date: today(),
      dayName: finishDay.name,
      startedAt: session?.startedAt,
      finishedAt,
      durationMs: session ? finishedAt - session.startedAt - (session.pausedMs ?? 0) : undefined,
      exercises: finishDay.items.map((it, i) => {
        const ex = byId(it.exId);
        // Only loads logged during this session belong to this workout.
        // That is the heaviest set of this session (what syncLoad keeps); the saved loads may not have the last set yet.
        const top = Math.max(0, ...(finishKgs[i] ?? []).map((value) => value ?? 0));
        const kg = top || (session ? loads.filter((l) => l.exerciseId === ex.id && (l.createdAt ?? 0) >= session.startedAt).at(-1)?.kg : undefined);
        const setRir = tracked?.rir?.[i];
        const setSides = tracked?.sides?.[i]?.slice(0, finishSets[i] ?? 0);
        const setDrops = tracked?.drops?.[i];
        const skipped = !!tracked?.later?.includes(i) && (finishSets[i] ?? 0) < it.sets;
        return {
          exId: ex.id, name: ex.name, setsDone: finishSets[i] ?? 0, setsPlanned: it.sets, reps: it.reps, kg, setKgs: finishKgs[i] ?? [], setReps: finishReps[i] ?? [],
          ...(setRir?.some((r) => r !== null) ? { setRir } : {}),
          ...(setSides?.some(Boolean) ? { setSides } : {}),
          ...(setDrops && Object.keys(setDrops).length > 0 ? { setDrops } : {}),
          ...(skipped ? { skipped: true as const } : {}),
        };
      }),
    };
    setHistory((records) => [...records, record]);
    const records = personalRecords(history, record);
    // The finish screen: the numbers of the workout, its records, "how did it feel?" and sharing.
    setFeelAsk({
      id: record.id, dayName: record.dayName, share: workoutShare(record, lastRecordBefore(history, record.dayName)),
      summary: {
        durationMs: record.durationMs ?? null,
        setsDone: record.exercises.reduce((n, e) => n + e.setsDone, 0),
        setsPlanned: record.exercises.reduce((n, e) => n + e.setsPlanned, 0),
        total: todayTotal, lastTotal: lastFinishTotal, records: records.map(recordText),
      },
    });
    setDropForm(null);
    setDone((d) => [...d, `${today()}|${finishDay.name}`]);
    setDayIdx(null);
    setConfirmFinish(false);
    setLoadInputs({});
    setRepsInputs({});
    setRirInputs({});
    setSession(null);
  };

  /**
   * "Retomar treino": a workout finished by mistake goes back to being the one in progress, with the sets, weights and
   * reps it had. Its record and its "done today" mark are taken off, and the clock carries on from the time it showed
   * when it was finished: the minutes it spent closed do not count.
   */
  const resumeWorkout = (record: WorkoutRecord) => {
    const d = plan.days.findIndex((x) => x.name === record.dayName);
    if (d < 0 || session) return;
    const items = shown(plan.days[d]!).items;
    const sets: Record<number, number> = {}, kgs: Record<number, (number | null)[]> = {}, repsDone: Record<number, (number | null)[]> = {};
    const rir: Record<number, (number | null)[]> = {}, sides: Record<number, (SidesKg | null)[]> = {}, drops: Record<number, Record<number, DropSet[]>> = {};
    const later: number[] = [];
    const used = new Set<number>();
    items.forEach((it, i) => {
      // Same place in the list first; a plan edited since then still finds the exercise by its id.
      const k = record.exercises[i]?.exId === it.exId && !used.has(i) ? i : record.exercises.findIndex((e, j) => e.exId === it.exId && !used.has(j));
      if (k < 0) return;
      used.add(k);
      const e = record.exercises[k]!;
      const n = Math.min(e.setsDone, it.sets);
      if (n > 0) {
        sets[i] = n;
        kgs[i] = (e.setKgs ?? []).slice(0, n);
        repsDone[i] = (e.setReps ?? []).slice(0, n);
        if (e.setRir) rir[i] = e.setRir.slice(0, n);
        if (e.setSides) sides[i] = e.setSides.slice(0, n);
        if (e.setDrops) drops[i] = e.setDrops;
      }
      if (e.skipped) later.push(i);
    });
    const now = Date.now();
    const startedAt = record.startedAt ?? record.finishedAt;
    const ranMs = record.durationMs ?? 0;
    setHistory((records) => records.filter((r) => r.id !== record.id));
    // Only the last "done" mark of this workout today goes, so the sequence stays where it was.
    setDone((list) => {
      const key = `${record.date}|${record.dayName}`;
      const at = list.lastIndexOf(key);
      return at < 0 ? list : [...list.slice(0, at), ...list.slice(at + 1)];
    });
    setSession({
      dayName: record.dayName, startedAt, pausedMs: Math.max(0, now - startedAt - ranMs), sets, kgs, repsDone, rir,
      ...(Object.keys(sides).length ? { sides } : {}),
      ...(Object.keys(drops).length ? { drops } : {}),
      ...(later.length ? { later } : {}),
    });
    setFeelAsk(null);
    setDayIdx(null);
    const nextJ = items.findIndex((it, i) => (sets[i] ?? 0) < it.sets && !later.includes(i));
    setOpenItem(nextJ >= 0 ? nextJ : null);
    toast.success(`${record.dayName} retomado: o tempo continua de ${formatDuration(ranMs)}`);
  };

  const undoSet = (i: number) => {
    if (!session) return;
    cancelRestPush();
    setHold(null);
    const keep = Math.max(0, (session.sets?.[i] ?? 0) - 1);
    syncLoad(day.items[i]!.exId, session.startedAt, (session.kgs?.[i] ?? []).slice(0, -1), session.sides?.[i]?.slice(0, keep));
    // The drops of the set being undone go with it.
    const { [(session.sets?.[i] ?? 0) - 1]: _undone, ...dropsKept } = session.drops?.[i] ?? {};
    setDropForm(null);
    setSession({
      ...session,
      drops: { ...session.drops, [i]: dropsKept },
      sets: { ...session.sets, [i]: Math.max(0, (session.sets?.[i] ?? 0) - 1) },
      kgs: { ...session.kgs, [i]: (session.kgs?.[i] ?? []).slice(0, -1) },
      ...(session.sides?.[i] ? { sides: { ...session.sides, [i]: session.sides[i]!.slice(0, keep) } } : {}),
      repsDone: { ...session.repsDone, [i]: (session.repsDone?.[i] ?? []).slice(0, -1) },
      rir: { ...session.rir, [i]: (session.rir?.[i] ?? []).slice(0, Math.max(0, (session.sets?.[i] ?? 0) - 1)) },
      rest: undefined,
    });
  };

  const doSwap = (newId: string) => {
    if (!swap) return;
    const days = plan.days.map((d, di) => di !== swap.d ? d : { ...d, items: d.items.map((it, ii) => ii === swap.i ? { ...it, exId: newId, reps: repsFor(profile, byId(newId), plan) } : it) });
    setPlan({ ...plan, days });
    toast.success(`Trocado por ${byId(newId).name}`);
    setSwap(null);
  };

  /** The extra exercise goes to the end of the workout with the sets, reps and rest of the plan's method. */
  const addExtra = (exId: string) => {
    if (!adding) return;
    const ex = byId(exId);
    const item = { exId, ...prescribeFor(profile, ex, plan), extra: true };
    const index = plan.days[adding.d]!.items.length;
    setPlan({ ...plan, days: plan.days.map((d, di) => (di === adding.d ? { ...d, items: [...d.items, item] } : d)) });
    toast.success(`${ex.name} adicionado`, { description: `${item.sets}x${item.reps}, pelo método do plano` });
    setAdding(null);
    if (adding.d === active) {
      setOpenItem(index);
      setTimeout(() => document.getElementById(`exercicio-${index}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    }
  };

  /** Saves a day's exercises in a new order (`order[k]` = old position of the one now at `k`); a running session follows. */
  const saveDayItems = (d: number, items: PlanItem[], order: number[]) => {
    const moved = order.some((from, to) => from !== to);
    if (moved && session && sessionIdx === d) {
      const follow = <T,>(byItem: Record<number, T> | undefined) =>
        Object.fromEntries(order.flatMap((from, to) => (byItem?.[from] === undefined ? [] : [[to, byItem[from]]]))) as Record<number, T>;
      cancelRestPush();
      setSession({ ...session, sets: follow(session.sets), kgs: follow(session.kgs), sides: follow(session.sides), repsDone: follow(session.repsDone), rir: follow(session.rir), drops: follow(session.drops), later: session.later?.map((from) => order.indexOf(from)), rest: undefined });
    }
    setHold(null);
    setDropForm(null);
    if (moved) setOpenItem(null);
    setPlan({ ...plan, days: plan.days.map((day, di) => (di === d ? { ...day, items: tidyCombos(items) } : day)) });
  };

  /** Joins the ticked exercises in one block, in the order they were ticked, from where the first of them (in the day) was. */
  const combine = () => {
    if (!combining || combining.picked.length < 2) return;
    const items = plan.days[combining.d]!.items;
    const picked = combining.picked;
    const start = Math.min(...picked);
    const id = uid();
    const others = items.map((_, j) => j).filter((j) => !picked.includes(j));
    const order = [...others.filter((j) => j < start), ...picked, ...others.filter((j) => j > start)];
    saveDayItems(combining.d, order.map((j) => (picked.includes(j) ? { ...items[j]!, combo: id } : items[j]!)), order);
    toast.success(`${comboName(picked.length)} criado`, { description: "Faça um depois do outro, sem descanso. O descanso vem no fim da rodada." });
    setCombining(null);
  };

  /** Changes the order inside a block: exercise `i` trades places with the member before it (or after, when it is the first). */
  const reorderCombo = (i: number) => {
    const block = comboOf(day.items, i);
    if (!block) return;
    const k = block.position - 1;
    const other = block.members[k > 0 ? k - 1 : k + 1]!;
    const order = day.items.map((_, j) => (j === i ? other : j === other ? i : j));
    saveDayItems(active, order.map((j) => day.items[j]!), order);
    setOpenItem(order.indexOf(i));
    toast.success(k > 0 ? `${byId(day.items[i]!.exId).name} vem antes agora` : `${byId(day.items[i]!.exId).name} vem depois agora`);
  };

  const splitCombo = (comboId: string) => {
    const items = plan.days[active]!.items;
    saveDayItems(active, items.map((it) => (it.combo === comboId ? { ...it, combo: undefined } : it)), items.map((_, j) => j));
    toast.success("Exercícios separados");
  };

  /** Takes an extra exercise out; sets already marked in a running session follow the exercises that move up. */
  const removeExtra = (i: number) => {
    const shift = <T,>(byItem: Record<number, T> | undefined) =>
      Object.fromEntries(Object.entries(byItem ?? {}).flatMap(([k, v]) => (Number(k) === i ? [] : [[Number(k) > i ? Number(k) - 1 : Number(k), v]]))) as Record<number, T>;
    setHold(null);
    if (session && sessionIdx === active) {
      cancelRestPush();
      setSession({ ...session, sets: shift(session.sets), kgs: shift(session.kgs), sides: shift(session.sides), repsDone: shift(session.repsDone), rir: shift(session.rir), drops: shift(session.drops), later: session.later?.filter((j) => j !== i).map((j) => (j > i ? j - 1 : j)), rest: undefined });
    }
    setPlan({ ...plan, days: plan.days.map((d, di) => (di === active ? { ...d, items: tidyCombos(d.items.filter((_, ii) => ii !== i)) } : d)) });
    setOpenItem(null);
    toast.success(`${byId(day.items[i]!.exId).name} removido do treino`);
  };

  /** Machine busy: the exercise goes to the end of the line and the next one in order opens. */
  const leaveForLater = (i: number) => {
    if (!session) return;
    const later = [...(session.later ?? []).filter((j) => j !== i), i];
    const pending = day.items.map((_, j) => j).filter((j) => (session.sets?.[j] ?? 0) < day.items[j]!.sets);
    const nextJ = nextInLine(pending, later, i);
    if (session.rest) cancelRestPush();
    setHold(null);
    setDropForm(null);
    setSession({ ...session, later, rest: undefined });
    toast(`${byId(day.items[i]!.exId).name} ficou para o fim`, nextJ !== undefined && nextJ !== i ? { description: `Agora: ${byId(day.items[nextJ]!.exId).name}` } : undefined);
    if (nextJ !== undefined && nextJ !== i) {
      setOpenItem(nextJ);
      setTimeout(() => document.getElementById(`exercicio-${nextJ}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    }
  };

  /** A drop set goes with the last set marked of the exercise, and its kg × reps add to the session total. */
  const saveDrop = () => {
    if (!dropForm || !session) return;
    const i = dropForm.item;
    const setIdx = (session.sets?.[i] ?? 0) - 1;
    const kgText = dropForm.kg.trim().replace(",", ".");
    const kg = kgText ? Number(kgText) : null;
    const reps = Number(dropForm.reps.trim());
    if (setIdx < 0) return;
    if (kg !== null && (!Number.isFinite(kg) || kg < 0)) return void toast.error("Digite um peso válido em kg");
    if (!Number.isInteger(reps) || reps < 1 || reps > 100) return void toast.error("Digite as repetições do drop (1 a 100)");
    const drop: DropSet = { kg, reps };
    setSession({ ...session, drops: { ...session.drops, [i]: { ...session.drops?.[i], [setIdx]: [...(session.drops?.[i]?.[setIdx] ?? []), drop] } } });
    setDropForm(null);
    toast.success(`Drop salvo: ${kg !== null ? formatKg(kg) : "sem peso"} × ${reps}`);
  };

  const undoDrop = (i: number, setIdx: number) => {
    if (!session) return;
    const list = (session.drops?.[i]?.[setIdx] ?? []).slice(0, -1);
    const { [setIdx]: _old, ...others } = session.drops?.[i] ?? {};
    setSession({ ...session, drops: { ...session.drops, [i]: list.length ? { ...others, [setIdx]: list } : others } });
  };

  const historyFor = (exerciseId: string) =>
    loads
      .filter((entry) => entry.exerciseId === exerciseId)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? 0) - (b.createdAt ?? 0));

  // The coach's mission for the workout shown: the load to try on the first lift that is ready to go up.
  const heroItems = day.items;
  const setsTotal = heroItems.reduce((n, it) => n + it.sets, 0);
  const setsDoneNow = session && sessionIdx === active ? heroItems.reduce((n, _it, k) => n + (session.sets?.[k] ?? 0), 0) : 0;
  const upgrade = heroItems.map((it) => byId(it.exId)).map((ex) => ({ ex, advice: adviceFor(ex) })).find((x) => x.advice?.kind === "subir");
  const upKg = upgrade?.advice?.kgFor(0);
  const workoutMission = session && sessionIdx === active
    ? `${setsDoneNow} de ${setsTotal} séries feitas. ${upgrade && upKg ? `No ${upgrade.ex.name.toLowerCase()}, tente ${formatKg(upKg)} hoje.` : "Descanse entre as séries e mantenha a carga."}`
    : viewingDone ? `${day.name} feito hoje. O próximo da sequência, ${plan.days[nextIdx]!.name}, libera amanhã.`
    : upgrade && upKg ? `${day.name}: ${upgrade.advice!.reason.replace(/\.$/, "")}. No ${upgrade.ex.name.toLowerCase()}, tente ${formatKg(upKg)}.`
    : `${day.name} tem ${heroItems.length} exercícios e ${setsTotal} séries, uns ${profile.minutes} minutos.`;

  return (
    <div className="space-y-5">

      <PageHeader context={tab === "corrida" ? "Plano de corrida" : tab === "cardio" ? "Cardio" : tab === "historico" ? `${history.length} ${history.length === 1 ? "treino feito" : "treinos feitos"}` : plan.method} title="Treinos" />

      {/* The gym screen stays short: what was done (history, Strava, weekly sets) lives in its own tab. */}
      {/* Each tab takes the width of its name, so "Histórico" and its count are never cut on a narrow phone. */}
      <div className="flex gap-1 rounded-2xl bg-muted p-1" role="tablist" aria-label="Treinos">
        {([["treino", "Treino", {}], ["corrida", "Corrida", { aba: "corrida" }], ["cardio", "Cardio", { aba: "cardio" }], ["historico", "Histórico", { aba: "historico" }]] as const).map(([value, label, search]) => (
          <Link key={value} to="/treinos" search={search} replace role="tab" aria-selected={tab === value}
            className={`inline-flex min-w-0 flex-auto items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2 py-2 text-center text-sm font-bold ${tab === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
            {label}
            {value === "historico" && history.length > 0 && <span className="text-xs font-semibold tabular-nums opacity-70">{history.length}</span>}
          </Link>
        ))}
      </div>

      {tab !== "cardio" && cardio && (
        <Link to="/treinos" search={{ aba: "cardio" }} replace className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border-2 border-primary bg-card px-5 py-2">
          <span className="flex min-w-0 items-center gap-2 text-sm font-bold"><Timer className="h-5 w-5 shrink-0 text-accent" /><span className="truncate">{cardioLabel(cardio)}</span><WorkoutClock startedAt={cardio.startedAt} className="tabular-nums" /></span>
          <span className="shrink-0 text-sm font-semibold underline underline-offset-4">Abrir cardio</span>
        </Link>
      )}

      {tab === "corrida" && <RunCoach />}

      {tab === "cardio" && (<>
        <CardioPanel />
        <StravaActivities waitingOnly />
        <Link to="/treinos" search={{ aba: "historico" }} hash="strava" replace className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline">Ver o cardio já feito no Histórico</Link>
      </>)}

      {tab === "treino" && (<>
      <DeloadCard />
      <WeekPlan
        cardio={cardioDays}
        plan={plan}
        history={history}
        nextIdx={nextIdx}
        trainingDays={trainingDays}
        activeIdx={viewingDone ? -1 : active}
        todaySelected={viewingDone}
        profileDays={profile.days}
        onSelect={(i) => { setDayIdx(i); setOpenItem(null); }}
        onChangeDays={setSchedule}
        onOpenDone={setViewRecords}
      />
      {!session && plan.days.length > 1 && (
        <div className="-my-3 flex flex-wrap gap-x-5">
          {nextIdx !== 0 && (
            <button
              onClick={() => {
                if (!confirm(`Recomeçar a sequência? O próximo treino passa a ser o ${plan.days[0]!.name}. Seu histórico não muda.`)) return;
                setCycleStart(doneLog.length);
                setDayIdx(null);
                toast.success(`Sequência recomeçada: próximo é o ${plan.days[0]!.name}`);
              }}
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              <RotateCcw className="h-4 w-4" />Recomeçar do {plan.days[0]!.name}
            </button>
          )}
          {/* Skipping moves the sequence one step ahead without recording a workout: the skipped one waits for the next round. */}
          <button
            onClick={() => {
              const skipped = plan.days[nextIdx]!.name;
              const after = plan.days[(nextIdx + 1) % plan.days.length]!.name;
              if (!confirm(`Pular o ${skipped}? O próximo treino passa a ser o ${after}. Nada é gravado no histórico.`)) return;
              setCycleStart(cycleStart - 1);
              setDayIdx(null);
              setOpenItem(null);
              toast.success(`${skipped} pulado: próximo é o ${after}`);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            <SkipForward className="h-4 w-4" />Pular o {plan.days[nextIdx]!.name}
          </button>
        </div>
      )}

      <CoachMission text={workoutMission} action={!session && !viewingDone && active === nextIdx && !lockedToday ? { label: "Ver exercícios", onClick: () => document.getElementById("exercicio-0")?.scrollIntoView({ behavior: "smooth", block: "start" }) } : undefined} />

      <section className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="type-overline text-muted-foreground">
            {viewingDone ? "Concluído hoje" : isCurrentClass ? `Aula ${classNumber}` : lockedToday && active === nextIdx ? "Próximo treino" : active < nextIdx ? "Já feito nesta sequência" : "Próximos treinos"} · treino {active + 1} de {plan.days.length}
          </p>
          <h2 className="type-h2 mt-0.5">{day.name}</h2>
          <p className="mt-1 text-sm leading-snug text-muted-foreground">{musclesOf(items.map((it) => it.exId))} · {items.length} exercícios · ~{profile.minutes} min</p>
          <button type="button" onClick={() => setMethodOpen(true)} className="mt-1 inline-flex min-h-9 items-center gap-1 text-left text-sm font-semibold underline-offset-4 hover:underline">{plan.method}<Info className="h-4 w-4" aria-label="Como o forma monta seu treino" /></button>
        </div>
        <BodyMap exIds={items.map((it) => it.exId)} focus={openItem !== null ? items[openItem]?.exId : null} size="sm" className="shrink-0 rounded-2xl bg-muted px-2 py-2 text-foreground" />
      </section>

      {session ? (
        <div className="sticky top-[calc(3.75rem+env(safe-area-inset-top))] z-20 rounded-2xl border border-brand-line bg-card/90 py-2 pl-4 pr-1.5 shadow-lg backdrop-blur-xl">
          <div className="flex items-center gap-2">
            {/* The name gives way when space is short (a clock past one hour, the rest on screen); the clock never wraps. */}
            <div className="min-w-0 flex-1">
              <div className="type-overline truncate text-muted-foreground">{session.dayName} em andamento</div>
              <WorkoutClock startedAt={session.startedAt} pausedMs={session.pausedMs} className="type-number whitespace-nowrap text-2xl leading-tight" />
            </div>
            {session.rest && <RestChip endsAt={session.rest.endsAt} item={session.rest.item} />}
            {sessionIdx === active && (
              <button type="button" onClick={() => toggleFocus(true)} aria-label="Modo foco: um exercício por vez em tela cheia"
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground"><Maximize2 className="h-4 w-4" />Modo foco</button>
            )}
          </div>
          <MusicBar className="mb-0.5 mr-1.5 mt-1.5" />
        </div>
      ) : viewingDone ? (
        <section className="rounded-2xl border border-success/40 bg-success/10 p-4">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-success text-on-brand"><CheckCheck className="h-6 w-6" aria-hidden /></span>
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-success-text">Treino de hoje · concluído</div>
              <h2 className="font-display text-xl font-extrabold leading-tight">{day.name}</h2>
            </div>
          </div>
          {doneRecord && (
            <dl className="mt-3 grid grid-cols-2 gap-3">
              <div className="flex flex-col rounded-2xl bg-card/70 p-3">
                <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Tempo</dt>
                <dd className="font-display text-2xl font-extrabold leading-tight tabular-nums">{doneRecord.durationMs !== undefined ? formatDuration(doneRecord.durationMs) : "—"}</dd>
              </div>
              <div className="flex flex-col rounded-2xl bg-card/70 p-3">
                <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Exercícios</dt>
                <dd className="font-display text-2xl font-extrabold leading-tight tabular-nums">
                  {doneRecord.exercises.filter((e) => e.setsDone >= e.setsPlanned).length}<span className="text-base font-bold text-muted-foreground"> de {doneRecord.exercises.length}</span>
                </dd>
              </div>
            </dl>
          )}
          <p className="mt-3 text-sm text-muted-foreground">
            Musculação de hoje está feita. O próximo da sequência, <b className="text-foreground">{plan.days[nextIdx]!.name}</b>, libera amanhã. O cardio continua liberado.
          </p>
          {doneRecord && doneRecord.date === today() && (
            <button type="button" onClick={() => { if (confirm(`Retomar o ${doneRecord.dayName}? Ele volta a ficar em andamento com as séries que você já fez, e o tempo continua de ${doneRecord.durationMs !== undefined ? formatDuration(doneRecord.durationMs) : "onde parou"}.`)) resumeWorkout(doneRecord); }}
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-input bg-card px-3 py-2 text-sm font-bold">
              <RotateCcw className="h-4 w-4" />Concluí sem querer · Retomar treino
            </button>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { setDayIdx(nextIdx); setOpenItem(null); }} className="min-h-11 rounded-full border border-input bg-card px-3 py-2 text-sm font-bold">Ver o próximo</button>
            <Link to="/treinos" search={{ aba: "cardio" }} replace className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-3 py-2 text-sm font-bold text-primary-foreground">Fazer cardio</Link>
          </div>
        </section>
      ) : lockedToday ? (
        <div className="rounded-2xl border border-border bg-muted/60 px-5 py-4">
          <p className="text-sm">
            <b>{active === nextIdx ? `${day.name} é o próximo treino e libera amanhã.` : `${day.name}: só para consulta.`}</b>{" "}
            Hoje você já concluiu o {doneTodayName}, e a musculação é um treino por dia. O cardio continua liberado.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {doneTodayIdx >= 0 && (
              <button type="button" onClick={() => { setDayIdx(null); setOpenItem(null); }} className="min-h-11 rounded-full border border-input bg-card px-3 py-2 text-sm font-bold">Voltar ao de hoje</button>
            )}
            <Link to="/treinos" search={{ aba: "cardio" }} replace className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-3 py-2 text-sm font-bold text-primary-foreground">Fazer cardio</Link>
          </div>
        </div>
      ) : active === nextIdx ? (
        <div className="space-y-2">
          <MobilityButton phase="antes" groups={dayGroups} />
          <AutoPlaylistRow kind="strength" compact />
          <button onClick={() => { toggleFocus(false); askRestNotifications(); setSession({ dayName: day.name, startedAt: Date.now() }); if (musicApp === "spotify") startWorkoutMusic(authUid, "strength"); }}
            className="pressable inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-4 font-display text-lg font-bold text-primary-foreground shadow-[0_4px_0_var(--accent-step)]">
            <Play className="h-5 w-5 fill-current" />Iniciar {day.name}
          </button>
          {/* Same start, straight into focus mode (one exercise at a time on the whole screen); the choice is kept. */}
          <button onClick={() => { toggleFocus(true); askRestNotifications(); setSession({ dayName: day.name, startedAt: Date.now() }); if (musicApp === "spotify") startWorkoutMusic(authUid, "strength"); }}
            className="pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-foreground bg-card py-3 font-display text-base font-bold">
            <Maximize2 className="h-5 w-5" />Iniciar no modo foco
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-muted/60 px-5 py-4">
          <p className="text-sm">
            {active < nextIdx
              ? <><b>{day.name} já foi feito nesta sequência.</b> Aqui é só para consulta.</>
              : <><b>{day.name} vem depois.</b> A sequência segue pelo {plan.days[nextIdx]!.name}.</>}
          </p>
          <button onClick={() => setDayIdx(nextIdx)} className="min-h-11 inline-flex shrink-0 items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground">
            <Play className="h-4 w-4" />Ir para o {plan.days[nextIdx]!.name}
          </button>
        </div>
      )}

      {completed !== plan && !smallDismissed && (
        <div role="status" className="rounded-2xl border border-accent/40 bg-accent/10 p-4">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-bold">Panturrilha, trapézio e antebraço entraram na divisão</p>
            <button type="button" aria-label="Dispensar" onClick={() => { setSmallDismissed(true); try { localStorage.setItem("forma.small-muscles.dismissed", "1"); } catch { /* private mode */ } }}
              className="-m-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"><X className="h-5 w-5" /></button>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">Seu plano foi criado antes disso. Dá para incluir sem regerar: suas trocas continuam e os exercícios entram no fim dos treinos certos.</p>
          <Button type="button" onClick={() => { setPlan(completed); toast.success("Panturrilha, trapézio e antebraço incluídos no plano"); }}
            className="mt-3 min-h-11 w-full rounded-full bg-accent text-accent-foreground hover:bg-accent/90">
            <Plus />Incluir no plano atual
          </Button>
        </div>
      )}

      <div className="space-y-3">
        {items.map((it, i) => {
          const ex = byId(it.exId);
          const history = historyFor(ex.id);
          const latest = history.at(-1);
          const previous = history.at(-2);
          const variation = latest && previous ? latest.kg - previous.kg : null;
          // The workout finished today shows what was done in it, read-only.
          const doneEx = doneRecord ? doneList[i] : undefined;
          const setsDone = tracksSets ? session?.sets?.[i] ?? 0 : Math.min(doneEx?.setsDone ?? 0, it.sets);
          const kgsToday = tracksSets ? session?.kgs?.[i] ?? [] : doneEx?.setKgs ?? [];
          const prev = previousOf(doneRecord ? beforeDone : lastRecordOf(day.name), i, ex.id);
          // The fields come filled with the last weight and reps used (this session, else the same set last time),
          // and what is typed stays for the next sets. The progression advice is a tap away on its badge.
          const advice = adviceFor(ex);
          const showAdvice = advice && advice.kind !== "manter" && kgsToday.length === 0;
          const advisedKg = showAdvice ? advice.kgFor(setsDone) : undefined;
          const advisedSides = showAdvice ? advice.sidesFor?.(setsDone) : undefined;
          const lastKg = kgsToday.at(-1) ?? prev?.setKgs?.[setsDone] ?? latest?.kg;
          // Per side (two dumbbells, two cables): a weight for each side, and the set counts their sum.
          const perSide = isPerSide(ex);
          const sidesToday = tracksSets ? session?.sides?.[i] ?? [] : doneEx?.setSides ?? [];
          const lastSides: SidesKg | undefined = !perSide ? undefined
            : sidesToday.at(-1) ?? (prev ? sidesOfSet(prev, setsDone) : undefined) ?? latest?.sides ?? (latest ? [latest.kg, latest.kg] : undefined);
          const typedSides = sideInputs[ex.id] ?? {};
          const leftText = (typedSides.l ?? (lastSides?.[0] != null ? kgInput(lastSides[0]) : "")).trim();
          const rightText = (typedSides.r ?? (typedSides.l !== undefined ? typedSides.l : lastSides?.[1] != null ? kgInput(lastSides[1]) : "")).trim();
          const parseKg = (text: string) => (text ? Number(text.replace(",", ".")) : null);
          const setSide: SidesKg | null = perSide ? [parseKg(leftText), parseKg(rightText)] : null;
          const kgText = (loadInputs[ex.id] ?? (lastKg != null ? kgInput(lastKg) : "")).trim();
          const setKg = setSide ? sideTotal(setSide) : kgText ? Number(kgText.replace(",", ".")) : null;
          const setKgLabel = setKg === null || !Number.isFinite(setKg) ? null : setSide ? `${sidesText(setSide)} kg` : formatKg(setKg);
          // Empty reps means the plan target. Time-based work (plank) has no reps.
          const targetReps = repsCount(it.reps);
          const repsToday = tracksSets ? session?.repsDone?.[i] ?? [] : doneEx?.setReps ?? [];
          const lastReps = repsToday.at(-1) ?? prev?.setReps?.[setsDone] ?? targetReps;
          const repsText = (repsInputs[ex.id] ?? (lastReps != null ? String(lastReps) : "")).trim();
          const typedReps = repsText ? Number(repsText) : undefined;
          const setReps = typedReps ?? targetReps;
          const onComplete = (count: number) => {
            if (setSide?.some((kg) => kg !== null && (!Number.isFinite(kg) || kg < 0))) {
              toast.error("Digite um peso válido em kg em cada lado");
              return;
            }
            if (setKg !== null && (!Number.isFinite(setKg) || setKg < 0)) {
              toast.error("Digite um peso válido em kg");
              return;
            }
            if (typedReps !== undefined && (!Number.isInteger(typedReps) || typedReps < 1 || typedReps > 100)) {
              toast.error("Digite um número de repetições entre 1 e 100");
              return;
            }
            const reps = targetReps === null ? null : setReps;
            const rirLeft = targetReps === null ? null : rirInputs[ex.id] ?? null;
            const side = setKg !== null ? setSide : null;
            if (count === 1) return completeSets(i, setKg, reps, 1, rirLeft, side);
            // Marking several sets at once is easy to tap by mistake, so it asks first.
            const detail = [setKgLabel ?? "sem peso", reps !== null && reps !== undefined ? `${reps} repetições` : it.reps].join(" × ");
            setConfirmAll({ name: ex.name, count, detail, run: () => completeSets(i, setKg, reps, count, rirLeft, side) });
          };
          const setsLeft = it.sets - setsDone;
          const suggestedHold = holdSeconds(it.reps);
          const holdTime = holdTimes[ex.id] ?? suggestedHold;
          const holding = hold?.item === i ? hold : null;
          const finished = (tracksSets || !!doneEx) && setsDone >= it.sets;
          const combo = plan.circuit || doneRecord ? null : comboOf(day.items, i);
          const open = openItem === i;
          const dropsToday = (tracksSets ? session?.drops?.[i] : doneEx?.setDrops) ?? {};
          const exTotal = volume(kgsToday, repsToday, it.reps) + dropVolume(dropsToday);
          const isLater = tracksSets && !!session?.later?.includes(i);
          // Leaving for later needs another exercise still to do in order; blocks and circuits keep their own sequence.
          const canLeave = tracksSets && !!session && setsLeft > 0 && !isLater && !combo && !plan.circuit
            && day.items.some((other, j) => j !== i && !session.later?.includes(j) && (session.sets?.[j] ?? 0) < other.sets);
          const lastSetKg = kgsToday[setsDone - 1] ?? null;
          if (focusing && open) {
            const pendingIdx = day.items.map((_, j) => j).filter((j) => j !== i && (session?.sets?.[j] ?? 0) < day.items[j]!.sets);
            const nextJ = pendingIdx.length ? nextInLine(pendingIdx, session?.later, i) : undefined;
            const nextIt = nextJ !== undefined ? day.items[nextJ] : undefined;
            const kgTip = showAdvice && (advisedSides || advisedKg != null)
              ? advice.kind === "subir"
                ? `Da última vez você fechou todas: hoje tente ${advisedSides ? `${sidesText(advisedSides)} kg` : formatKg(advisedKg!)}.`
                : `Hoje baixe para ${advisedSides ? `${sidesText(advisedSides)} kg` : formatKg(advisedKg!)} e faça todas bem feitas.`
              : setsDone === 0 && latest ? `Da última vez: ${latest.sides ? `${sidesText(latest.sides)} kg` : formatKg(latest.kg)}.` : "";
            const cue = ex.steps.length ? ex.steps[setsDone % ex.steps.length] : "";
            const resting = session?.rest?.item === i;
            const tip = [resting ? "Respira." : setsDone >= it.sets ? "Exercício feito." : kgTip, cue].filter(Boolean).join(" ");
            return (
              <FocusExercise key={`foco-${i}`} ex={ex} index={i} count={day.items.length}
                segments={day.items.map((other, j) => ((session?.sets?.[j] ?? 0) >= other.sets ? "done" : j === i ? "now" : "todo"))}
                startedAt={session!.startedAt} pausedMs={session!.pausedMs}
                setsDone={setsDone} total={it.sets} perSide={perSide}
                kg={loadInputs[ex.id] ?? (lastKg != null ? kgInput(lastKg) : "")}
                sides={{ l: sideInputs[ex.id]?.l ?? leftText, r: sideInputs[ex.id]?.r ?? rightText }}
                reps={targetReps === null ? null : repsInputs[ex.id] ?? (lastReps != null ? String(lastReps) : "")}
                onKg={(text) => setLoadInputs((inputs) => ({ ...inputs, [ex.id]: text }))}
                onSide={(side, text) => setSideInputs((inputs) => ({ ...inputs, [ex.id]: { l: inputs[ex.id]?.l ?? leftText, r: inputs[ex.id]?.r ?? rightText, [side]: text } }))}
                onReps={(text) => setRepsInputs((inputs) => ({ ...inputs, [ex.id]: text }))}
                kgStep={perSide ? 1 : barKg(ex) !== null ? 2.5 : 1}
                onPerSide={setsLeft > 0 ? (value) => setPerSidePref((all) => ({ ...all, [ex.id]: value })) : undefined}
                tip={tip}
                rest={resting ? session!.rest : undefined}
                restTotal={settings.restSeconds * 1000}
                voice={settings.voice}
                onVoice={(on) => { if (on) unlockVoice(); updateSettings({ voice: on }); toast(on ? "Voz ligada: o coach fala as dicas e o fim do descanso." : "Voz desligada."); }}
                onAdd={(seconds) => {
                  const rest = session!.rest!;
                  scheduleRestPush(rest.endsAt + seconds * 1000, rest.next);
                  setSession((s) => s?.rest ? { ...s, rest: { ...s.rest, endsAt: s.rest.endsAt + seconds * 1000 } } : s);
                }}
                onSkip={() => { cancelRestPush(); setSession((s) => s && { ...s, rest: undefined }); }}
                onRestDone={() => setSession((s) => s && { ...s, rest: undefined })}
                onComplete={setsLeft > 0 && !holding ? () => onComplete(1) : undefined}
                completeHint={[setKgLabel, targetReps !== null && setReps !== undefined && Number.isFinite(setReps) ? `${setReps} reps` : null].filter(Boolean).join(" × ")}
                onPrev={i > 0 ? () => goTo(i - 1) : undefined}
                onNext={i < day.items.length - 1 ? () => goTo(i + 1) : undefined}
                onFinish={i === day.items.length - 1 || nextJ === undefined ? () => (pendingItems.length > 0 ? setConfirmFinish(true) : finishWorkout()) : undefined}
                next={nextIt && nextJ !== undefined ? { name: byId(nextIt.exId).name, detail: `${nextIt.sets} × ${nextIt.reps}`, go: () => goTo(nextJ) } : undefined}
                onExit={() => toggleFocus(false)}
                onDetails={() => setDetail(ex)}
                onSwap={setsDone === 0 ? () => setSwap({ d: active, i }) : undefined}
                onUndo={setsDone > 0 ? () => undoSet(i) : undefined}
                onLater={canLeave && !holding ? () => leaveForLater(i) : undefined}
                swipe={swipe}
                extra={setsLeft > 0 && holdTime != null && suggestedHold != null && !resting ? (
                  <HoldTimer key={setsDone} label={`Série ${setsDone + 1} de ${it.sets}`} seconds={holdTime} suggested={suggestedHold}
                    endsAt={holding?.endsAt ?? null}
                    onChange={(seconds) => setHoldTimes((times) => ({ ...times, [ex.id]: seconds }))}
                    onStart={() => { unlockAudio(); setHold({ item: i, endsAt: Date.now() + holdTime * 1000 }); }}
                    onCancel={() => setHold(null)}
                    onFinish={() => { setHold(null); onComplete(1); }} />
                ) : undefined} />
            );
          }
          return (
            <article key={i} id={`exercicio-${i}`}
              className={`scroll-mt-36 overflow-hidden rounded-2xl border transition-[border-color,box-shadow] duration-200 ${finished ? "border-success/40 bg-success/5" : open ? "border-brand-line bg-card shadow-md ring-1 ring-brand-line" : "surface-card"}`}>
              <button type="button" onClick={() => setOpenItem(open ? null : i)} aria-expanded={open} aria-controls={`exercicio-${i}-corpo`}
                className="flex w-full items-center gap-3 p-3 text-left sm:p-4">
                {/* Numbered like the agenda: the position in the workout, ticked once done. */}
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border-2 font-display text-base font-bold ${finished ? "border-transparent bg-reward text-on-reward" : open ? "border-foreground bg-foreground text-background" : "border-line-strong"}`} aria-hidden>
                  {finished ? <Check className="h-5 w-5" strokeWidth={3} /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  {(isLater || combo) && (
                    <span className="block truncate text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {isLater && <span>Para depois · </span>}{combo && <span>{combo.label} · {combo.position}/{combo.members.length}</span>}
                    </span>
                  )}
                  <span className="block font-display text-base font-bold leading-tight">
                    {ex.name}
                    {it.extra && <Badge variant="info" className="ml-1.5 align-middle font-sans" title="Você adicionou este exercício ao treino"><Plus aria-hidden />Adicionado</Badge>}
                  </span>
                  <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                    {GROUP_LABEL[ex.group]} · {ex.equipment} · {it.sets} × {it.reps}{repsCount(it.reps) ? "" : " por série"}
                  </span>
                  {finished ? (
                    <span className="mt-1 block text-sm font-semibold text-success-text">Peso total: {exTotal > 0 ? formatKg(exTotal) : "sem carga"}</span>
                  ) : (
                    <span className="mt-1.5 flex flex-wrap items-center gap-1" aria-label={`${setsDone} de ${it.sets} séries feitas`}>
                      {Array.from({ length: it.sets }, (_, k) => (
                        <span key={k} className={`min-w-7 rounded-md px-1.5 py-0.5 text-center text-xs font-bold tabular-nums ${k < setsDone ? "bg-foreground text-background" : "bg-brand-soft text-foreground"}`}>{repsToday[k] ?? it.reps}</span>
                      ))}
                      {lastKg != null && lastKg > 0 && <span className="ml-1 text-xs text-muted-foreground">última: {formatKg(lastKg)}</span>}
                    </span>
                  )}
                </span>
                {finished ? (
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-success text-on-brand animate-pop"><Check className="h-5 w-5" strokeWidth={3} aria-label="Exercício concluído" /></span>
                ) : tracksSets && session ? (
                  <SetsRing total={it.sets} done={setsDone} />
                ) : (
                  <ChevronRight className={`h-6 w-6 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
                )}
              </button>
              {open && (
              <div id={`exercicio-${i}-corpo`} className="border-t border-border p-3 sm:p-4">
                <div className="flex gap-3">
                  <ExerciseMedia exercise={ex} compact onOpen={() => setDetail(ex)} className="h-24 w-24 shrink-0 rounded-2xl border border-border sm:h-28 sm:w-28" />
                  <div className="flex min-w-0 flex-1 flex-wrap content-start gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={() => setDetail(ex)} className="rounded-full"><Info />Detalhes</Button>
                    {!doneRecord && (
                      <Button type="button" variant="secondary" size="sm" onClick={() => setSwap({ d: active, i })} className="rounded-full"><ArrowLeftRight />Trocar</Button>
                    )}
                    {it.extra && !doneRecord && (
                      <Button type="button" variant="secondary" size="sm" onClick={() => removeExtra(i)} className="rounded-full"><Trash2 />Remover</Button>
                    )}
                    <Button asChild variant="secondary" size="sm" className="rounded-full">
                      <a href={youtubeSearchUrl(ex)} target="_blank" rel="noopener noreferrer" aria-label={`Ver execução de ${ex.name} no YouTube (abre em nova aba)`}>
                        <Youtube />YouTube
                      </a>
                    </Button>
                  </div>
                  <BodyMap exIds={[ex.id]} size="sm" className="shrink-0" />
                </div>
                <ExerciseNote text={notes[ex.id] ?? ""} onSave={(text) => setNotes((all) => {
                  const { [ex.id]: _old, ...rest } = all;
                  return text ? { ...rest, [ex.id]: text } : rest;
                })} />
                <p className="mt-3 text-sm text-muted-foreground">
                  <b className="font-display text-foreground">{it.sets}x{it.reps}</b>{repsCount(it.reps) ? "" : " por série"} · descanso <b className="text-foreground">{formatRest(settings.restSeconds)}</b> {combo ? "no fim da rodada" : "entre séries"}
                </p>
                {it.note && <p className="mt-1 text-sm font-semibold text-accent">{it.note}</p>}
                {combo && (
                  <div className="mt-2 flex items-center gap-3 rounded-2xl bg-accent/10 px-3 py-2">
                    <Link2 className="h-4 w-4 shrink-0 text-accent" aria-hidden />
                    <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                      <b className="text-foreground">{combo.label}</b> com {combo.members.filter((j) => j !== i).map((j) => byId(day.items[j]!.exId).name).join(" e ")}: um depois do outro, sem descanso.
                    </p>
                    <button type="button" onClick={() => reorderCombo(i)} className="-my-2 min-h-11 shrink-0 px-1 text-xs font-semibold text-primary underline-offset-4 hover:underline">
                      {combo.members.length === 2 ? "Inverter ordem" : combo.position > 1 ? "Fazer antes" : "Fazer depois"}
                    </button>
                    <button type="button" onClick={() => splitCombo(combo.id)} className="-my-2 min-h-11 shrink-0 px-1 text-xs font-semibold text-primary underline-offset-4 hover:underline">Separar</button>
                  </div>
                )}

                {/* On every card: today's workout (also before it starts), the one finished today (its sets done)
                    and the ones only to look at (just the number of sets). */}
                <SetsAndRest
                    total={it.sets}
                    done={setsDone}
                    onComplete={tracksSets && setsLeft > 0 && !holding ? () => onComplete(1) : undefined}
                    completeHint={[setKgLabel, targetReps !== null && setReps !== undefined && Number.isFinite(setReps) ? `${setReps} reps` : null].filter(Boolean).join(" × ")}
                    labels={Array.from({ length: it.sets }, (_, s) => {
                      if (targetReps === null) return it.reps;
                      if (s < setsDone) {
                        const kg = kgsToday[s];
                        const reps = repsOfSet(repsToday, s, it.reps);
                        const sides = sidesToday[s];
                        return sides ? `${sidesText(sides)} × ${reps}` : kg != null ? `${kgNumber(kg)} × ${reps}` : `${reps} reps`;
                      }
                      const lastKg = prev?.setKgs?.[s];
                      const lastSidesOf = prev?.setSides?.[s];
                      return lastKg != null ? `últ. ${lastSidesOf ? sidesText(lastSidesOf) : kgNumber(lastKg)} × ${repsOfSet(prev?.setReps, s, prev?.reps ?? it.reps)}` : `${targetReps} reps`;
                    })}
                    caption={tracksSets ? undefined : doneEx ? `${setsDone} de ${it.sets} séries feitas` : `${it.sets} séries de ${it.reps}`}
                    rest={tracksSets && session?.rest?.item === i ? session.rest : undefined}
                    restTotal={settings.restSeconds * 1000}
                    voice={settings.voice}
                    onVoice={(on) => { if (on) unlockVoice(); updateSettings({ voice: on }); toast(on ? "Voz ligada: fala o fim do descanso e a próxima série." : "Voz desligada."); }}
                    onAdd={(seconds) => {
                      const rest = session!.rest!;
                      scheduleRestPush(rest.endsAt + seconds * 1000, rest.next);
                      setSession((s) => s?.rest ? { ...s, rest: { ...s.rest, endsAt: s.rest.endsAt + seconds * 1000 } } : s);
                    }}
                    onSkip={() => { cancelRestPush(); setSession((s) => s && { ...s, rest: undefined }); }}
                    onDone={() => setSession((s) => s && { ...s, rest: undefined })}
                  />
                {doneEx && setsDone < it.sets && (
                  <div className="mt-3 rounded-2xl border border-accent/40 bg-accent/10 p-3">
                    <p className="text-sm font-bold">Fez todas as séries?</p>
                    <p className="text-xs text-muted-foreground">
                      O treino guardou {setsDone} de {it.sets}: só entram as séries marcadas em "Concluir série". Se fez as outras, marque aqui.
                      {setKg === null ? " Sem carga no campo abaixo, elas ficam sem peso." : ""}
                    </p>
                    <Button type="button" onClick={() => completeRecorded(doneEx, setKg !== null && Number.isFinite(setKg) ? setKg : null, targetReps)}
                      className="mt-2 h-auto min-h-11 w-full whitespace-normal rounded-full py-2">
                      <Check />Marcar {it.sets - setsDone === 1 ? "a série que falta" : `as ${it.sets - setsDone} séries que faltam`}
                      {setKg !== null && Number.isFinite(setKg) ? ` · ${formatKg(setKg)}` : ""}{targetReps !== null ? ` × ${targetReps}` : ""}
                    </Button>
                  </div>
                )}
                <div className="mt-3 border-t border-border pt-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="inline-flex flex-wrap items-center gap-2 font-bold text-muted-foreground">
                      <span className="whitespace-nowrap">Carga usada</span>
                      {showAdvice && (
                        <button
                          type="button"
                          disabled={advisedKg == null}
                          onClick={() => {
                            if (advisedSides) setSideInputs((inputs) => ({ ...inputs, [ex.id]: { l: advisedSides[0] == null ? "" : kgInput(advisedSides[0]), r: advisedSides[1] == null ? "" : kgInput(advisedSides[1]) } }));
                            else if (advisedKg != null) setLoadInputs((inputs) => ({ ...inputs, [ex.id]: kgInput(advisedKg) }));
                          }}
                          aria-label={advisedSides ? `Usar ${sidesText(advisedSides)} kg sugeridos` : advisedKg != null ? `Usar ${formatKg(advisedKg)} sugeridos` : undefined}
                          className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-bold ${advice.kind === "subir" ? "bg-accent/15 text-accent" : "bg-destructive/10 text-destructive"}`}
                        >
                          {advice.kind === "subir" ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                          {advice.kind === "subir" ? "subir carga" : "reduzir carga"}
                          {advisedSides ? ` → ${sidesText(advisedSides)} kg` : advisedKg != null && ` → ${formatKg(advisedKg)}`}
                        </button>
                      )}
                      {tracksSets && setsLeft > 0 && (
                        <span role="group" aria-label="Como registrar a carga" className="inline-flex rounded-full bg-muted p-0.5 font-semibold">
                          {([[false, "Único"], [true, "Por lado"]] as const).map(([value, label]) => (
                            <button key={label} type="button" aria-pressed={perSide === value}
                              onClick={() => setPerSidePref((all) => ({ ...all, [ex.id]: value }))}
                              className={`min-h-7 rounded-full px-2.5 ${perSide === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
                              {label}
                            </button>
                          ))}
                        </span>
                      )}
                    </span>
                    {latest && (
                      <button type="button" onClick={() => setDetail(ex)} className="inline-flex items-center gap-1 font-semibold text-primary">
                        Última: {latest.sides ? `${sidesText(latest.sides)} kg` : formatKg(latest.kg)}
                        {variation !== null && variation !== 0 && (
                          <span className={variation > 0 ? "text-accent" : "text-destructive"}>
                            {variation > 0 ? <TrendingUp className="inline h-3.5 w-3.5" /> : <TrendingDown className="inline h-3.5 w-3.5" />} {variation > 0 ? "+" : ""}{variation.toLocaleString("pt-BR")} kg
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                  <div className={perSide ? "grid grid-cols-3 gap-2 sm:flex" : "flex flex-wrap gap-2"}>
                    {perSide ? ([["l", "Esq.", "esquerdo", leftText], ["r", "Dir.", "direito", rightText]] as const).map(([side, short, long, text]) => (
                      <div key={side} className="relative sm:w-28">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">{short}</span>
                        <Input
                          aria-label={`Carga do lado ${long} de ${ex.name} em kg`}
                          inputMode="decimal"
                          placeholder="12"
                          value={sideInputs[ex.id]?.[side] ?? (side === "r" ? rightText : text)}
                          onChange={(event) => setSideInputs((inputs) => ({ ...inputs, [ex.id]: { ...inputs[ex.id], [side]: event.target.value } }))}
                          onKeyDown={(event) => event.key === "Enter" && tracksSets && setsLeft > 0 && onComplete(1)}
                          onFocus={(event) => event.target.select()}
                          className="pl-11 pr-8"
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">kg</span>
                      </div>
                    )) : (
                    <div className="relative w-[calc(50%-0.25rem)] sm:w-28">
                      <Input
                        aria-label={`Carga de ${ex.name} em kg`}
                        inputMode="decimal"
                        placeholder="Ex: 40"
                        value={loadInputs[ex.id] ?? (lastKg != null ? kgInput(lastKg) : "")}
                        onChange={(event) => setLoadInputs((inputs) => ({ ...inputs, [ex.id]: event.target.value }))}
                        onKeyDown={(event) => event.key === "Enter" && tracksSets && setsLeft > 0 && onComplete(1)}
                        onFocus={(event) => event.target.select()}
                        className="pr-9"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">kg</span>
                    </div>
                    )}
                    {tracksSets && setsLeft > 0 && targetReps !== null && (
                      <div className={perSide ? "relative sm:w-24" : "relative w-[calc(50%-0.25rem)] sm:w-24"}>
                        <Input
                          aria-label={`Repetições na série ${setsDone + 1} de ${ex.name}`}
                          inputMode="numeric"
                          placeholder={String(targetReps)}
                          value={repsInputs[ex.id] ?? (lastReps != null ? String(lastReps) : "")}
                          onChange={(event) => setRepsInputs((inputs) => ({ ...inputs, [ex.id]: event.target.value }))}
                          onKeyDown={(event) => event.key === "Enter" && onComplete(1)}
                          onFocus={(event) => event.target.select()}
                          className="pr-11"
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">reps</span>
                      </div>
                    )}
                  </div>
                  {setKg !== null && Number.isFinite(setKg) && (perSide
                    ? <p className="mt-1.5 text-xs text-muted-foreground">Carga da série: <b className="tabular-nums text-foreground">{formatKg(setKg)}</b> (esquerdo + direito, é o que entra no volume)</p>
                    : <PlatesLine ex={ex} kg={setKg} />)}
                  {showAdvice && <p className="mt-1.5 text-xs text-muted-foreground">{advice.reason}</p>}
                  {tracksSets && setsLeft > 0 && targetReps !== null && (() => {
                    const points = strengthHistory(workouts, ex.id);
                    const ref = referenceMax(points, maxTests[ex.id], today());
                    // What was done last time (the progression badge) leads; the computed load is for an exercise
                    // without history, or right after a test newer than the last workout with it.
                    const test = maxTests[ex.id];
                    const fresh = !advice || (!!test && test.date >= (points.at(-1)?.date ?? ""));
                    const kg = ref && fresh ? weekLoad(ref.kg, targetReps, week.rir, barKg(ex) !== null) : null;
                    return (
                      <div className="mt-2 rounded-2xl bg-muted/60 px-3 py-2 text-xs">
                        <span className="font-bold">Semana {week.week} · {week.pct}%:</span> {rirText(week.rir)}.
                        {advice && !fresh ? null : kg ? (
                          <> Para {targetReps} repetições, cerca de{" "}
                            <button type="button" onClick={() => perSide
                                ? setSideInputs((inputs) => ({ ...inputs, [ex.id]: { l: kgInput(kg / 2), r: kgInput(kg / 2) } }))
                                : setLoadInputs((inputs) => ({ ...inputs, [ex.id]: kgInput(kg) }))}
                              className="-my-2 inline-flex min-h-9 items-center font-bold text-primary underline underline-offset-4">{formatKg(kg)}{perSide ? ` (${sidesText([kg / 2, kg / 2])} kg)` : ""}</button>
                            {ref?.fromTest ? " (pelo seu teste)" : ""}.</>
                        ) : <> Faça um treino com carga (ou o teste em Detalhes) para o app sugerir o peso.</>}
                      </div>
                    );
                  })()}
                  {tracksSets && setsLeft > 0 && holdTime != null && suggestedHold != null && session?.rest?.item !== i && (
                    <HoldTimer
                      key={setsDone}
                      label={`Série ${setsDone + 1} de ${it.sets}`}
                      seconds={holdTime}
                      suggested={suggestedHold}
                      endsAt={holding?.endsAt ?? null}
                      onChange={(seconds) => setHoldTimes((times) => ({ ...times, [ex.id]: seconds }))}
                      onStart={() => { unlockAudio(); setHold({ item: i, endsAt: Date.now() + holdTime * 1000 }); }}
                      onCancel={() => setHold(null)}
                      onFinish={() => { setHold(null); onComplete(1); }}
                    />
                  )}
                  {/* "Concluir" for one set is in the middle of the circle; marking all that are left stays here. */}
                  {tracksSets && setsLeft > 1 && !holding && !session?.rest && (
                    <button type="button" onClick={() => onComplete(setsLeft)}
                      className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
                      <ListChecks className="h-4 w-4" />{setsDone === 0 ? `Concluir as ${setsLeft} séries de uma vez` : `Concluir as ${setsLeft} restantes de uma vez`}
                    </button>
                  )}
                  {canLeave && !holding && (
                    <button type="button" onClick={() => leaveForLater(i)}
                      className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
                      <SkipForward className="h-4 w-4" />Aparelho ocupado? Deixar para depois
                    </button>
                  )}
                  {isLater && (
                    <p className="mt-2 text-xs text-muted-foreground">Este exercício ficou para o fim. Quando os outros acabarem, ele abre sozinho; se não der para fazer, conclua o treino e ele fica registrado como pulado.</p>
                  )}
                </div>
                <div className="mt-3 border-t border-border">
                  {tracksSets && setsDone === 0 && setKg !== null && Number.isFinite(setKg) && <Warmup ex={ex} workKg={setKg} />}
                  {tracksSets && (
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                      {!session && <SetDots total={it.sets} done={setsDone} />}
                      {setsDone < it.sets ? (
                        <span className="text-sm font-semibold text-muted-foreground">Série {setsDone + 1} de {it.sets}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-sm font-bold text-success-text"><CheckCheck className="h-4 w-4" />Exercício concluído</span>
                      )}
                      {setsDone > 0 && (
                        <button type="button" onClick={() => undoSet(i)} className="px-1 py-2 text-sm font-semibold text-muted-foreground underline-offset-4 hover:underline">Desfazer</button>
                      )}
                      {session && setsDone > 0 && targetReps !== null && dropForm?.item !== i && (
                        <button type="button" onClick={() => setDropForm({ item: i, kg: lastSetKg ? kgInput(dropKg(lastSetKg)) : "", reps: "" })}
                          className="inline-flex min-h-11 items-center gap-1 px-1 text-sm font-semibold text-accent underline-offset-4 hover:underline"><Plus className="h-4 w-4" />Drop na série {setsDone}</button>
                      )}
                    </div>
                  )}
                  {tracksSets && dropForm?.item === i && (
                    <div className="mt-2 rounded-2xl border border-accent/40 bg-accent/10 p-3">
                      <p className="text-sm font-bold">Drop na série {setsDone}</p>
                      <p className="text-xs text-muted-foreground">Baixou o peso logo depois da série e continuou: anote o peso e quantas repetições saíram.</p>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <div className="relative">
                          <Input aria-label="Peso do drop em kg" inputMode="decimal" placeholder="kg" value={dropForm.kg} onFocus={(event) => event.target.select()}
                            onChange={(event) => setDropForm((f) => f && { ...f, kg: event.target.value })} className="pr-9" />
                          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">kg</span>
                        </div>
                        <div className="relative">
                          <Input aria-label="Repetições do drop" inputMode="numeric" placeholder="Ex: 8" value={dropForm.reps} autoFocus
                            onChange={(event) => setDropForm((f) => f && { ...f, reps: event.target.value })} onKeyDown={(event) => event.key === "Enter" && saveDrop()} className="pr-11" />
                          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">reps</span>
                        </div>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <Button type="button" variant="secondary" onClick={() => setDropForm(null)} className="min-h-11 rounded-full">Cancelar</Button>
                        <Button type="button" onClick={saveDrop} className="min-h-11 rounded-full bg-accent text-accent-foreground hover:bg-accent/90"><Check />Salvar drop</Button>
                      </div>
                    </div>
                  )}
                  {Object.keys(dropsToday).length > 0 && (
                    <ul className="mt-2 space-y-1 text-sm">
                      {Object.entries(dropsToday).sort(([a], [b]) => Number(a) - Number(b)).map(([setIdx, list]) => (
                        <li key={setIdx} className="flex items-center justify-between gap-2 rounded-2xl bg-accent/10 px-3 py-1.5">
                          <span className="min-w-0"><b>Drop · série {Number(setIdx) + 1}:</b> {list.map((d) => `${d.kg !== null ? kgNumber(d.kg) : "—"} kg × ${d.reps}`).join(" · ")}</span>
                          {tracksSets && session && (
                            <button type="button" onClick={() => undoDrop(i, Number(setIdx))} className="-my-1.5 min-h-11 shrink-0 px-1 text-xs font-semibold text-muted-foreground underline-offset-4 hover:underline">Desfazer</button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              )}
            </article>
          );
        })}
        {/* The finished workout is a record: adding or combining would change the plan, not what was done. */}
        {!doneRecord && (
          <button type="button" onClick={() => setAdding({ d: active, group: null })}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border px-4 py-3 text-sm font-bold text-muted-foreground hover:border-accent hover:text-foreground">
            <Plus className="h-5 w-5" />Adicionar exercício
          </button>
        )}
        {!doneRecord && !plan.circuit && day.items.length > 1 && (
          <button type="button" onClick={() => setCombining({ d: active, picked: [] })}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border px-4 py-3 text-sm font-bold text-muted-foreground hover:border-accent hover:text-foreground">
            <Link2 className="h-5 w-5" />Combinar exercícios (bi-set)
          </button>
        )}
      </div>

      {doneRecord && <SessionCompare finished previous={beforeDone} previousTotal={recordTotal(beforeDone)} currentTotal={recordTotal(doneRecord)} dayName={day.name} />}
      {(session || (active === nextIdx && !lockedToday)) && (<>
        <SessionCompare previous={lastRecordOf(finishDay.name)} previousTotal={lastFinishTotal} currentTotal={todayTotal} dayName={finishDay.name} />
        <button onClick={() => (pendingItems.length > 0 ? setConfirmFinish(true) : finishWorkout())}
          className="pressable inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-4 font-display text-lg font-bold text-primary-foreground shadow-[0_4px_0_var(--accent-step)]">
          <Check className="h-5 w-5" />Concluir {finishDay.name}
        </button>
      </>)}
      {/* The program and recovery read after the workout, so the start button is on the first screen. */}
      <ProgramCard plan={plan} history={history} days={profile.days} nextIdx={nextIdx} lockedToday={lockedToday} />
      <RecoveryCard records={history} dayGroups={[...new Set(day.items.map((it) => byId(it.exId).group))]} dayName={day.name} />
      </>)}

      <AlertDialog open={!!confirmAll} onOpenChange={(open) => !open && setConfirmAll(null)}>
        <AlertDialogContent className="w-[calc(100%-2rem)] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl">Concluir {confirmAll?.count} séries?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAll && <>Todas as {confirmAll.count} séries de <b>{confirmAll.name}</b> serão marcadas como feitas com <b>{confirmAll.detail}</b>, sem descanso entre elas. Se alguma foi diferente, use Desfazer e conclua uma a uma.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="rounded-full">Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { confirmAll?.run(); setConfirmAll(null); }} className="min-h-11 rounded-full bg-accent text-accent-foreground hover:bg-accent/90">Confirmar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmFinish} onOpenChange={setConfirmFinish}>
        <AlertDialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl">Ainda falta exercício</AlertDialogTitle>
            <AlertDialogDescription>
              {finishDay.items.every((_, i) => !finishSets[i])
                ? `Nenhuma série do ${finishDay.name} foi marcada. Quer concluir mesmo assim?`
                : `Você ainda não terminou ${pendingItems.length} exercício(s) do ${finishDay.name}:`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="divide-y divide-border rounded-2xl border border-border text-sm">
            {pendingItems.map(({ it, i, done }) => (
              <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0">{byId(it.exId).name}</span>
                <span className="shrink-0 text-right font-semibold tabular-nums text-accent">faltam {it.sets - done} de {it.sets}{session?.later?.includes(i) && <span className="block text-xs font-normal text-muted-foreground">deixado para depois</span>}</span>
              </li>
            ))}
          </ul>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="rounded-full">Voltar ao treino</AlertDialogCancel>
            <AlertDialogAction onClick={() => finishWorkout()} className="min-h-11 rounded-full bg-accent text-accent-foreground hover:bg-accent/90">Concluir mesmo assim</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {tab === "historico" && (<>
        {session && (
          <Link to="/treinos" search={{}} replace className="pressable flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-brand-line bg-brand-soft px-5 py-3">
            <span className="flex items-center gap-2 text-sm font-bold"><Timer className="h-5 w-5 text-accent" />{session.dayName} em andamento</span>
            <span className="text-sm font-semibold text-accent">Voltar ao treino</span>
          </Link>
        )}
        <WorkoutHistory records={history} onDelete={(id) => setHistory((records) => records.filter((r) => r.id !== id))} onShare={setShare} />
        <WeeklyVolume records={history} />
        <StravaActivities />
      </>)}
      <WorkoutComplete ask={feelAsk} groups={groupsOf(plan.days.find((d) => d.name === feelAsk?.dayName))}
        onResume={() => { const r = feelAsk && history.find((x) => x.id === feelAsk.id); if (r) resumeWorkout(r); }}
        onClose={(feel, share) => {
          if (!feelAsk) return;
          if (feel) setHistory((records) => records.map((r) => (r.id === feelAsk.id ? { ...r, feel } : r)));
          if (share) setShare(feelAsk.share);
          setFeelAsk(null);
        }} />
      <ShareDialog request={share} onClose={() => setShare(null)} />
      <RecordDialog records={viewRecords} all={history} onClose={() => setViewRecords(null)} />

      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        {/* Flex column + shrink-0: in the default grid the max height squeezed the square media over the text below. */}
        <DialogContent className="flex max-h-[90vh] flex-col overflow-y-auto sm:max-w-lg">
          {detail && (
            <>
              <DialogHeader><DialogTitle className="font-display text-2xl">{detail.name}</DialogTitle></DialogHeader>
              <ExerciseMedia exercise={detail} className="aspect-[3/2] w-full shrink-0 rounded-2xl border border-border" />
              <p className="-mt-2 text-xs text-muted-foreground">
                {GROUP_LABEL[detail.group]} · {detail.equipment}
                {detail.mediaId && !photosFor(detail.id) && <> · Ilustração de referência: {byId(detail.mediaId).name}</>}
              </p>
              <div>
                <h4 className="font-bold">Execução</h4>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">{detail.steps.map((s) => <li key={s}>{s}</li>)}</ol>
              </div>
              <div className="rounded-2xl bg-accent/10 p-4">
                <h4 className="font-bold">Postura</h4>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{detail.posture.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
              {detail.group !== "cardio" && detail.group !== "core" && (
                <section className="rounded-2xl border border-border p-4">
                  <h4 className="font-bold">Teste de carga máxima</h4>
                  {maxTests[detail.id] ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      Último teste em {formatDate(maxTests[detail.id]!.date)}: <b className="text-foreground">{kgNumber(maxTests[detail.id]!.kg)} kg × {maxTests[detail.id]!.reps}</b>, força estimada de {formatKg(Math.round(maxTests[detail.id]!.e1rm * 10) / 10)}.
                    </p>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">Um teste de 3 a 5 repetições dá o ponto de partida da carga sugerida, bom para exercício novo ou depois de uma pausa.</p>
                  )}
                  <Button type="button" variant="secondary" onClick={() => setTesting(detail)} className="mt-3 min-h-11 w-full rounded-full">{maxTests[detail.id] ? "Refazer o teste" : "Fazer o teste"}</Button>
                </section>
              )}
              <LoadHistory
                points={strengthHistory(history, detail.id)}
                entries={historyFor(detail.id)}
                onDelete={(id) => setLoads((entries) => entries.filter((entry) => entry.id !== id))}
              />
            </>
          )}
        </DialogContent>
      </Dialog>

      <MaxTestDialog exercise={testing} estimate={testing ? referenceMax(strengthHistory(history, testing.id), maxTests[testing.id], today())?.kg ?? null : null} onClose={() => setTesting(null)}
        onSave={(exId, test) => { setMaxTests((all) => ({ ...all, [exId]: test })); toast.success(`Teste salvo: ${kgNumber(test.kg)} kg × ${test.reps}`, { description: `Força estimada de ${formatKg(Math.round(test.e1rm * 10) / 10)}. A carga sugerida passa a partir dela.` }); }} />
      <MethodDialog open={methodOpen} onClose={() => setMethodOpen(false)} method={plan.method} />

      <Dialog open={!!combining} onOpenChange={(o) => !o && setCombining(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {combining && (() => {
            const planDay = plan.days[combining.d];
            if (!planDay) return null;
            const count = combining.picked.length;
            const toggle = (j: number) => setCombining({ ...combining, picked: combining.picked.includes(j) ? combining.picked.filter((k) => k !== j) : [...combining.picked, j] });
            return (
              <>
                <DialogHeader><DialogTitle className="font-display text-xl">Combinar exercícios</DialogTitle></DialogHeader>
                <p className="text-sm text-muted-foreground">Marque dois ou mais, na ordem em que quer fazer. Eles são feitos um depois do outro, sem descanso, e o descanso vem só no fim da rodada.</p>
                <div className="space-y-2">
                  {planDay.items.map((it, j) => {
                    const a = byId(it.exId);
                    const rank = combining.picked.indexOf(j) + 1;
                    const on = rank > 0;
                    const current = comboOf(planDay.items, j);
                    return (
                      <button key={j} type="button" role="checkbox" aria-checked={on} aria-label={on ? `${a.name}, ${rank}º do bloco` : a.name} onClick={() => toggle(j)}
                        className={`flex w-full items-center gap-3 rounded-2xl border-2 p-2 text-left ${on ? "border-accent bg-accent/10" : "border-border"}`}>
                        <img src={photosFor(a.id)?.[1] ?? a.img} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold leading-tight">{a.name}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {it.sets}x{it.reps}{current && <span className="font-semibold text-accent"> · já em {current.label}</span>}
                          </span>
                        </span>
                        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 ${on ? "border-accent bg-accent text-accent-foreground" : "border-border"}`}>
                          {on && <b className="font-display text-sm">{rank}</b>}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <Button type="button" disabled={count < 2} onClick={combine} className="min-h-11 w-full rounded-full bg-accent text-accent-foreground hover:bg-accent/90">
                  <Link2 />{count < 2 ? "Marque pelo menos dois" : `Combinar ${count} em ${comboName(count).toLowerCase()}`}
                </Button>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={!!adding} onOpenChange={(o) => !o && setAdding(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {adding && (() => {
            const planDay = plan.days[adding.d];
            if (!planDay) return null;
            const group = adding.group;
            if (!group) {
              return (
                <>
                  <DialogHeader><DialogTitle className="font-display text-xl">Adicionar exercício</DialogTitle></DialogHeader>
                  <p className="text-sm text-muted-foreground">Escolha o músculo. Séries, repetições e descanso seguem o método do plano ({plan.method}).</p>
                  <div className="space-y-4">
                    {PPL_SECTIONS.map((section) => (
                      <section key={section.id} aria-labelledby={`ppl-${section.id}`}>
                        <h3 id={`ppl-${section.id}`} className="mb-2 flex items-baseline gap-2">
                          <span className="font-display text-base font-bold">{section.label}</span>
                          <span className="type-overline text-muted-foreground">{section.hint}</span>
                        </h3>
                        <div className="grid grid-cols-2 gap-2">
                          {section.groups.map((g) => {
                            const count = EXERCISES.filter((e) => e.group === g).length;
                            const added = planDay.items.filter((it) => it.extra && byId(it.exId).group === g).length;
                            return (
                              <button key={g} type="button" onClick={() => setAdding({ ...adding, group: g })}
                                className="pressable flex min-h-14 items-center justify-between gap-1 rounded-2xl border border-border bg-card py-2 pl-3 pr-2 text-left hover:border-brand-line hover:bg-brand-soft">
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold leading-tight">{GROUP_LABEL[g]}</span>
                                  <span className="block text-xs text-muted-foreground">{count} {count === 1 ? "exercício" : "exercícios"}</span>
                                  {added > 0 && <Badge variant="info" className="mt-1"><Plus aria-hidden />{added} {added === 1 ? "adicionado" : "adicionados"}</Badge>}
                                </span>
                                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                </>
              );
            }
            const inDay = new Set(planDay.items.map((it) => it.exId));
            const addedByHand = new Set(planDay.items.filter((it) => it.extra).map((it) => it.exId));
            const options = EXERCISES.filter((e) => e.group === group).sort((a, b) => Number(b.compound) - Number(a.compound) || a.name.localeCompare(b.name, "pt-BR"));
            return (
              <>
                <DialogHeader>
                  <p className="type-overline text-accent">{PPL_SECTIONS.find((x) => x.groups.includes(group))?.label}</p>
                  <DialogTitle className="font-display text-xl">{GROUP_LABEL[group]}</DialogTitle>
                </DialogHeader>
                <button type="button" onClick={() => setAdding({ ...adding, group: null })} className="-my-1 inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold text-primary">
                  <ArrowLeft className="h-4 w-4" />Outro músculo
                </button>
                <p className="text-sm text-muted-foreground">Entra no fim do {planDay.name}, com as séries e repetições que o método define para cada exercício.</p>
                <div className="space-y-2">
                  {options.map((a) => {
                    const rx = prescribeFor(profile, a, plan);
                    return (
                      <button key={a.id} type="button" onClick={() => addExtra(a.id)} disabled={inDay.has(a.id)}
                        className={`flex w-full items-center gap-3 rounded-2xl border p-2 text-left hover:border-accent disabled:cursor-not-allowed ${addedByHand.has(a.id) ? "border-info/40 bg-info/5 disabled:hover:border-info/40" : "border-border disabled:opacity-50 disabled:hover:border-border"}`}>
                        <img src={photosFor(a.id)?.[1] ?? a.img} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                        <div className="min-w-0 flex-1">
                          <div className="font-bold leading-tight">{a.name}</div>
                          <span className="mt-1 inline-block rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">{a.equipment}</span>
                          {addedByHand.has(a.id)
                            ? <Badge variant="info" className="ml-2"><Plus aria-hidden />Adicionado por você</Badge>
                            : inDay.has(a.id) && <span className="ml-2 text-xs text-muted-foreground">já no treino (do plano)</span>}
                        </div>
                        <span className="shrink-0 font-display text-sm font-extrabold tabular-nums">{rx.sets}x{rx.reps}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={!!swap} onOpenChange={(o) => !o && setSwap(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {swap && (() => {
            const planDay = plan.days[swap.d];
            const planItem = planDay?.items[swap.i];
            if (!planItem) return null;
            const cur = byId(planItem.exId);
            const { same, similar } = alternatives(cur.id);
            const inDay = new Set(planDay.items.map((it) => it.exId));
            const section = (title: string, hint: string, options: Exercise[]) => options.length > 0 && (
              <section className="space-y-2">
                <div>
                  <h3 className="font-bold">{title}</h3>
                  <p className="text-xs text-muted-foreground">{hint}</p>
                </div>
                {options.map((a) => (
                  <button key={a.id} onClick={() => doSwap(a.id)} disabled={inDay.has(a.id)}
                    className="flex w-full items-center gap-3 rounded-2xl border border-border p-2 text-left hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border">
                    <img src={photosFor(a.id)?.[1] ?? a.img} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                    <div className="min-w-0">
                      <div className="font-bold leading-tight">{a.name}</div>
                      <span className="mt-1 inline-block rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">{a.equipment}</span>
                      {inDay.has(a.id) && <span className="ml-2 text-xs text-muted-foreground">já está neste treino</span>}
                    </div>
                  </button>
                ))}
              </section>
            );
            return (
              <>
                <DialogHeader><DialogTitle className="font-display text-xl">Trocar {cur.name}</DialogTitle></DialogHeader>
                <p className="text-sm text-muted-foreground">
                  Opções para {GROUP_LABEL[cur.group].toLowerCase()}. O histórico de carga de cada exercício continua separado.
                </p>
                {section("Mesmo movimento", "Mesmo estímulo, muda o equipamento ou a posição.", same)}
                {section("Movimento parecido", "Mesma região e mesmos músculos, com outra forma de trabalhar.", similar)}
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** End of the class: total weight (load × reps) of the previous session of this workout next to the current one. */
function SessionCompare({ previous, previousTotal, currentTotal, dayName, finished = false }: { previous: WorkoutRecord | undefined; previousTotal: number; currentTotal: number; dayName: string; finished?: boolean }) {
  const diff = currentTotal - previousTotal;
  const pct = previousTotal > 0 ? Math.round((diff / previousTotal) * 100) : null;
  return (
    <section className="rounded-2xl border-2 border-primary bg-card p-4">
      <h2 className="font-display text-lg font-bold">Peso total da sessão</h2>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-muted p-3">
          <div className="type-overline text-muted-foreground">Sessão anterior</div>
          <div className="mt-1 font-display text-2xl font-extrabold leading-none tabular-nums">{previousTotal > 0 ? formatKg(previousTotal) : "—"}</div>
          <div className="mt-1 text-xs text-muted-foreground">{previous ? `${dayName} · ${formatDate(previous.date)}` : "primeira vez"}</div>
        </div>
        <div className="rounded-2xl border border-brand-line bg-brand-soft p-3">
          <div className="type-overline text-accent">{finished ? "Sessão de hoje" : "Sessão atual"}</div>
          <div className="mt-1 font-display text-2xl font-extrabold leading-none tabular-nums">{formatKg(currentTotal)}</div>
          <div className="mt-1 text-xs text-muted-foreground">{finished ? "concluída" : "até agora"}</div>
        </div>
      </div>
      {previousTotal > 0 && currentTotal > 0 && (
        <p className={`mt-3 text-center text-sm font-bold ${diff >= 0 ? "text-success-text" : "text-muted-foreground"}`}>
          {diff === 0 ? "Igual à sessão anterior" : diff > 0 ? `${formatDiff(diff)}${pct ? ` (+${pct}%)` : ""} em relação à sessão anterior` : `Faltam ${kgNumber(-diff)} kg para igualar a sessão anterior`}
        </p>
      )}
    </section>
  );
}

// Browsers only allow sound after a tap, so the context is opened on "Concluir série" and reused when the rest ends.
let audio: AudioContext | null = null;

function unlockAudio() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    audio = null;
  }
}

// iOS suspends the context whenever the app leaves the screen; any tap after coming back opens it again.
if (typeof document !== "undefined") document.addEventListener("pointerdown", () => { if (audio && audio.state !== "running") void audio.resume(); }, { capture: true });

function beep() {
  if (!audio) return;
  // A context the phone suspended plays nothing: resume first, then sound once it runs.
  if (audio.state !== "running") {
    void audio.resume().then(() => audio?.state === "running" && tones(), () => undefined);
    return;
  }
  tones();
}

function tones() {
  if (!audio) return;
  for (const at of [0, 0.35]) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.2;
    osc.connect(gain).connect(audio.destination);
    osc.start(audio.currentTime + at);
    osc.stop(audio.currentTime + at + 0.2);
  }
}

/** Rest left, in ms, ticking while a rest runs; when it reaches zero it alerts (and speaks, with the voice on) and calls `onDone`. */
function useRestLeft(endsAt: number | null, next: string, onDone: () => void, voice = false, say?: string) {
  const [now, setNow] = useState(() => Date.now());
  const left = endsAt === null ? 0 : Math.max(0, endsAt - now);
  // Long enough rests get a heads-up at 10 s; it only fires when the count crosses that mark on screen.
  const [startLeft, setStartLeft] = useState(() => (endsAt === null ? 0 : endsAt - Date.now()));
  useEffect(() => { if (endsAt !== null) setStartLeft(endsAt - Date.now()); }, [endsAt]);
  const warn = left > 0 && left <= 10_000 && startLeft > 20_000;
  useEffect(() => {
    if (warn && voice) speak("Faltam 10 segundos.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warn]);

  useEffect(() => {
    if (endsAt === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [endsAt]);

  // The server push is never called off here: the phone may be locked a moment before the rest ends, after any
  // check the page could make. With the app on screen, the service worker clears that push itself (sw-template.js).

  const over = endsAt !== null && left <= 0;
  useEffect(() => {
    if (!over) return;
    navigator.vibrate?.([300, 150, 300]);
    beep();
    // After the beep, so the two don't talk over each other.
    if (voice) setTimeout(() => speak(say ?? `Descanso acabou. ${next}.`), 700);
    // Devices with push on get the server's notification instead (it also works with the screen off).
    if (!deviceId()) void notifyRestOver(next);
    toast("Descanso acabou! Hora da próxima série", { description: next });
    onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over]);

  return left;
}

/** The sets of an exercise as numbered circles: done, the one up next, still to do. */
/**
 * In the sticky workout bar: the rest left, visible wherever the screen is scrolled. Display only: the rest itself
 * (its end, the notice and the voice) is run by the exercise card. A tap goes to that exercise.
 */
function RestChip({ endsAt, item }: { endsAt: number; item: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const left = endsAt - now;
  if (left <= 0) return null;
  return (
    <a href={`#exercicio-${item}`} className="flex min-h-11 shrink-0 flex-col items-end justify-center rounded-2xl bg-brand-soft px-3 py-1 animate-fade-up" aria-label={`Descanso: ${formatDuration(left + 999)}`}>
      <span className="type-overline text-accent">Descanso</span>
      <span className="type-number text-xl leading-tight text-accent" role="timer">{formatDuration(left + 999)}</span>
    </a>
  );
}

function SetDots({ total, done, dark }: { total: number; done: number; dark?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="img" aria-label={`${done} de ${total} séries feitas`}>
      {Array.from({ length: total }, (_, s) => (
        <span key={s} className={`grid h-7 w-7 place-items-center rounded-full text-xs font-bold ${
          s < done ? "bg-success text-on-brand"
            : s === done ? "border-[3px] border-accent"
              : dark ? "border-2 border-primary-foreground/40 opacity-85" : "border-2 border-dashed border-border text-muted-foreground"}`}>
          {s < done ? <Check className="h-4 w-4" strokeWidth={3} /> : s + 1}
        </span>
      ))}
    </div>
  );
}

/** Small ring split in one piece per set, filled as the sets are done (the exercise list during a workout). */
function SetsRing({ total, done }: { total: number; done: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const gap = total > 1 ? 2.5 : 0;
  const seg = c / total - gap;
  const fill = done > 0 ? [...Array.from({ length: done }, () => `${seg} ${gap}`), `0 ${c}`].join(" ") : `0 ${c}`;
  return (
    <span className="relative grid h-10 w-10 shrink-0 place-items-center" role="img" aria-label={`${done} de ${total} séries feitas`}>
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
        <circle cx="20" cy="20" r={r} fill="none" strokeWidth="4.5" className="stroke-muted" strokeDasharray={`${seg} ${gap}`} />
        <circle cx="20" cy="20" r={r} fill="none" strokeWidth="4.5" className="stroke-success" strokeDasharray={fill} />
      </svg>
      <span className="text-xs font-bold tabular-nums">{done}/{total}</span>
    </span>
  );
}

const OUTER_R = 104;
const INNER_R = 80;
const OUTER_C = 2 * Math.PI * OUTER_R;
const INNER_C = 2 * Math.PI * INNER_R;
/** Size of the drawing (viewBox) and how far from its centre each set's label sits, past the outer ring. */
const RING_BOX = 340;
const LABEL_R = 146;

/**
 * The open exercise: one circle with two rings and each set's numbers beside its own piece of the outer ring.
 * The outer ring has a piece per set, green once done; the inner one is the rest, emptying as it runs out.
 */
function SetsAndRest({ total, done, labels, caption, onComplete, completeHint, rest, restTotal, voice, onVoice, onAdd, onSkip, onDone }: {
  total: number; done: number; rest: WorkoutSession["rest"]; restTotal: number;
  /** Marks the next set (with the weight and reps typed below the circle); missing when there is nothing to mark. */
  onComplete?: (() => void) | undefined;
  /** Weight × reps the next set will be saved with, shown under the button. */
  completeHint?: string | undefined;
  /** What each set shows beside its piece: weight × reps when done, else the last time (or the target). */
  labels: string[];
  /** Set on a workout that is only there to look at (no set is "next"). */
  caption?: string | undefined;
  /** Voice during the rest (end of rest, next set): the toggle sits beside +15s. */
  voice: boolean; onVoice: (on: boolean) => void;
  onAdd: (seconds: number) => void; onSkip: () => void; onDone: () => void;
}) {
  const left = useRestLeft(rest?.endsAt ?? null, rest?.next ?? "", onDone, voice, rest?.say);
  const resting = !!rest && left > 0;
  const gap = total > 1 ? 8 : 0;
  const seg = OUTER_C / total - gap;
  const pieces = (n: number) => (n > 0 ? [...Array.from({ length: n }, () => `${seg} ${gap}`), `0 ${OUTER_C}`].join(" ") : `0 ${OUTER_C}`);
  const time = formatDuration(left + 999);
  const allDone = done >= total;
  const live = caption === undefined;
  // During the rest the middle is only the countdown; "Concluir" comes back when it ends or is skipped.
  const canComplete = !!onComplete && !resting;
  const c = RING_BOX / 2;
  return (
    <div data-sets-ring className="mt-3 rounded-2xl bg-muted/60 p-2">
      <div className="relative mx-auto aspect-square w-full max-w-[340px]">
        <svg viewBox={`0 0 ${RING_BOX} ${RING_BOX}`} className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
          <circle cx={c} cy={c} r={OUTER_R} fill="none" strokeWidth="18" className="stroke-border" strokeDasharray={pieces(total).replace(` 0 ${OUTER_C}`, "")} />
          <circle cx={c} cy={c} r={OUTER_R} fill="none" strokeWidth="18" className="stroke-success transition-all duration-300" strokeDasharray={pieces(done)} />
          {/* The set up next, only on the workout being done (a workout to look at has no "next"). */}
          {!allDone && live && (
            <circle cx={c} cy={c} r={OUTER_R} fill="none" strokeWidth="18" className="stroke-accent opacity-60" strokeDasharray={`${seg} ${OUTER_C}`} strokeDashoffset={-done * (seg + gap)} />
          )}
          <circle cx={c} cy={c} r={INNER_R} fill="none" strokeWidth="10" className="stroke-muted" />
          <circle cx={c} cy={c} r={INNER_R} fill="none" strokeWidth="10" strokeLinecap="round" className="stroke-accent transition-[stroke-dashoffset] duration-300"
            strokeDasharray={INNER_C} strokeDashoffset={resting ? INNER_C * (1 - Math.min(1, left / restTotal)) : INNER_C} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
          <span className="sr-only">{`${done} de ${total} séries feitas${resting ? `, descanso restante ${time}` : ""}`}</span>
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground" aria-hidden>
            {resting ? "Descanso" : allDone ? "Concluído" : canComplete ? `Série ${done + 1} de ${total}` : "Séries"}
          </span>
          <span className={`font-display font-extrabold leading-none tabular-nums ${canComplete ? "text-3xl" : "text-5xl"} ${resting ? "text-accent" : ""}`}
            role={resting ? "timer" : undefined} aria-hidden={!resting}>
            {resting ? time : `${done}/${total}`}
          </span>
          {canComplete && (
            <>
              <button type="button" onClick={onComplete} aria-label={`Concluir série ${done + 1}${completeHint ? `, ${completeHint}` : ""}`}
                className="mt-1 inline-flex min-h-14 items-center gap-2 rounded-full bg-primary px-6 font-display text-lg font-bold text-primary-foreground shadow-md hover:bg-brand-hover">
                <Check className="h-5 w-5" strokeWidth={3} />Concluir
              </button>
              {completeHint && <span className="text-xs font-semibold text-muted-foreground tabular-nums" aria-hidden>{completeHint}</span>}
            </>
          )}
        </div>
        <ol aria-label="Séries">
          {labels.map((value, s) => {
            const angle = ((s + 0.5) / total) * 2 * Math.PI;
            const isDone = s < done;
            const now = live && s === done && !allDone;
            return (
              <li key={s} className={`absolute w-[26%] -translate-x-1/2 -translate-y-1/2 rounded-2xl px-1.5 py-1 text-center tabular-nums ${
                isDone ? "bg-success/15 animate-pop" : now ? "border-2 border-brand bg-card shadow-sm" : "bg-card"}`}
                style={{ left: `${((c + LABEL_R * Math.sin(angle)) / RING_BOX) * 100}%`, top: `${((c - LABEL_R * Math.cos(angle)) / RING_BOX) * 100}%` }}>
                <span className={`block text-xs font-bold uppercase tracking-wide ${isDone ? "text-success-text" : "text-muted-foreground"}`}>
                  Série {s + 1}{isDone ? " ✓" : ""}{now && <span className="sr-only"> (agora)</span>}
                </span>
                <span className={`block text-sm font-extrabold leading-tight ${isDone ? "text-success-text" : now ? "" : "text-muted-foreground"}`}>{value}</span>
              </li>
            );
          })}
        </ol>
      </div>
      {resting && (
        <div className="mt-1 flex justify-center gap-2 pb-1">
          <button type="button" onClick={() => onVoice(!voice)} aria-pressed={voice} aria-label={voice ? "Desligar a voz" : "Ligar a voz"}
            className={`grid h-12 w-12 place-items-center rounded-full border border-input bg-card ${voice ? "" : "text-muted-foreground"}`}>
            {voice ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => onAdd(15)} className="min-h-12 rounded-full border border-input bg-card px-5 text-sm font-bold tabular-nums">+15s</button>
          <button type="button" onClick={onSkip} className="min-h-12 rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground">Pular descanso</button>
        </div>
      )}
      {caption && <p className="pb-1 text-center text-xs text-muted-foreground">{caption}</p>}
    </div>
  );
}

/** One number with − and + beside it (focus mode): typing works too, the buttons step by `step`. */
function Stepper({ label, value, onChange, step, decimals, aria, onEnter }: {
  label: string; value: string; onChange: (text: string) => void; step: number; decimals: boolean; aria: string; onEnter: () => void;
}) {
  const bump = (dir: 1 | -1) => {
    const n = value ? Number(value.replace(",", ".")) : 0;
    const next = Math.max(0, Math.round(((Number.isFinite(n) ? n : 0) + dir * step) * 100) / 100);
    onChange(decimals ? kgInput(next) : String(Math.max(1, Math.round(next))));
  };
  const btn = "grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-foreground active:scale-95 transition-transform";
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card px-1.5 pb-1 pt-0.5">
      <span className="block px-1 text-[0.6875rem] font-semibold leading-4 text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => bump(-1)} aria-label={`Diminuir ${aria}`} className={btn}><Minus className="h-5 w-5" /></button>
        <input aria-label={aria} inputMode={decimals ? "decimal" : "numeric"} value={value} placeholder="0"
          onChange={(event) => onChange(event.target.value)} onFocus={(event) => event.target.select()}
          onKeyDown={(event) => event.key === "Enter" && onEnter()}
          className="w-full min-w-[3ch] flex-1 bg-transparent text-center font-display text-xl font-extrabold tabular-nums outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring" />
        <button type="button" onClick={() => bump(1)} aria-label={`Aumentar ${aria}`} className={btn}><Plus className="h-5 w-5" /></button>
      </div>
    </div>
  );
}

/**
 * Focus mode (2026-12-13, "cartão + player guiado"): one exercise on the whole screen. The photo or clip fills the
 * top with the name over it; under it the coach's tip (spoken with the voice on), weight and reps with − and +, the
 * sets as chips, "Concluir série" between previous and next like a player, and the exercise after this one.
 * During the rest the steppers give way to a big countdown with +30 s.
 */
function FocusExercise({ ex, index, count, segments, startedAt, pausedMs, setsDone, total, perSide, kg, sides, reps,
  onKg, onSide, onReps, kgStep, onPerSide, tip, rest, restTotal, voice, onVoice, onAdd, onSkip, onRestDone, onComplete, completeHint,
  onPrev, onNext, onFinish, next, onExit, onDetails, onSwap, onUndo, onLater, extra, swipe }: {
  ex: Exercise; index: number; count: number; segments: ("done" | "now" | "todo")[];
  startedAt: number; pausedMs?: number | undefined;
  setsDone: number; total: number; perSide: boolean;
  kg: string; sides: { l: string; r: string }; reps: string | null;
  onKg: (text: string) => void; onSide: (side: "l" | "r", text: string) => void; onReps: (text: string) => void; kgStep: number;
  /** Switches between one weight and a weight per side; missing when the exercise has no sets left. */
  onPerSide?: ((on: boolean) => void) | undefined;
  tip: string; rest: WorkoutSession["rest"]; restTotal: number;
  voice: boolean; onVoice: (on: boolean) => void; onAdd: (seconds: number) => void; onSkip: () => void; onRestDone: () => void;
  onComplete?: (() => void) | undefined; completeHint: string;
  onPrev?: (() => void) | undefined; onNext?: (() => void) | undefined; onFinish?: (() => void) | undefined;
  next?: { name: string; detail: string; go: () => void } | undefined;
  onExit: () => void; onDetails: () => void; onSwap?: (() => void) | undefined; onUndo?: (() => void) | undefined; onLater?: (() => void) | undefined;
  extra?: ReactNode; swipe: { onTouchStart: (e: React.TouchEvent) => void; onTouchEnd: (e: React.TouchEvent) => void };
}) {
  const left = useRestLeft(rest?.endsAt ?? null, rest?.next ?? "", onRestDone, voice, rest?.say);
  const resting = !!rest && left > 0;
  const allDone = setsDone >= total;
  // The tip is said when the exercise comes on screen (voice on); the mic button says it again on a tap.
  useEffect(() => {
    if (voice && !resting) speak(tip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ex.id]);
  const label = resting ? `Descansando · série ${setsDone + 1} a seguir` : allDone ? "Exercício concluído" : `Agora · série ${setsDone + 1} de ${total}`;
  const round = "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border bg-card disabled:opacity-40";
  const main = "pressable inline-flex min-h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-3 font-display text-lg font-bold text-primary-foreground shadow-[0_4px_0_var(--accent-step)]";
  const link = "inline-flex min-h-9 items-center gap-1 px-1 text-xs font-semibold text-muted-foreground underline-offset-4 hover:underline";
  return (
    <article id={`exercicio-${index}`} {...swipe} aria-label={`Modo foco: ${ex.name}`}
      className="focus-overlay fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-y-auto overscroll-contain bg-background text-foreground animate-fade-up">
      {/* One screen, no scrolling (2026-12-13): every control keeps its size and the photo takes the height left. */}
      <div className="shrink-0 bg-background px-4 pb-1 pt-[max(0.25rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-lg items-center gap-3">
          <button type="button" onClick={onExit} aria-label="Sair do modo foco" title="Sair do foco"
            className="-ml-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"><Minimize2 className="h-5 w-5" /></button>
          <WorkoutClock startedAt={startedAt} pausedMs={pausedMs} className="type-number text-lg tabular-nums" />
          <div className="flex min-w-0 flex-1 gap-1" aria-hidden>
            {segments.map((s, j) => (
              <span key={j} className={`h-1.5 flex-1 rounded-full ${s === "done" ? "bg-reward" : s === "now" ? "bg-foreground" : "bg-surface-3"}`} />
            ))}
          </div>
          <span className="shrink-0 text-sm font-bold tabular-nums">{index + 1}/{count}</span>
        </div>
      </div>
      {/* Music sits right under the workout clock, above the photo (2026-12-15), so it is reachable without hunting the bottom. */}
      <MusicBar className="mx-4 mb-2 shrink-0 sm:mx-auto sm:w-full sm:max-w-lg" />
      <div className="relative mx-auto min-h-28 w-full max-w-lg flex-1">
        <ExerciseMedia exercise={ex} fill onOpen={onDetails} className="absolute inset-0 h-full w-full sm:rounded-2xl" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 pb-2 pr-16 pt-10 text-white sm:rounded-b-2xl">
          <p className="text-xs font-bold text-reward">{label}</p>
          <h2 className="line-clamp-2 font-display text-xl font-extrabold leading-tight">{ex.name}</h2>
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-lg shrink-0 flex-col gap-2 px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
        <div className="flex items-center gap-2 rounded-2xl border border-border bg-card px-2.5 py-1.5">
          <button type="button" onClick={() => { unlockVoice(); speak(tip); }} aria-label="Ouvir a dica do coach"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Mic className="h-4 w-4" /></button>
          <p className="line-clamp-2 min-w-0 flex-1 text-[0.8125rem] leading-snug" title={tip}>{tip}</p>
          <button type="button" onClick={() => onVoice(!voice)} aria-pressed={voice} aria-label={voice ? "Desligar a voz" : "Ligar a voz"}
            className={`-my-1 grid h-10 w-8 shrink-0 place-items-center ${voice ? "text-foreground" : "text-muted-foreground"}`}>
            {voice ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>

        {resting ? (
          <div className="relative overflow-hidden rounded-2xl bg-muted px-4 py-2" role="timer" aria-label={`Descanso: ${formatDuration(left + 999)}`}>
            <div className="absolute inset-y-0 left-0 border-r-[3px] border-reward bg-brand-soft transition-[width] duration-300" style={{ width: `${Math.min(100, (left / restTotal) * 100)}%` }} aria-hidden />
            <div className="relative flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-semibold text-muted-foreground">Descanso</span>
                <span className="block font-display text-4xl font-extrabold leading-none tabular-nums">{formatDuration(left + 999)}</span>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <button type="button" onClick={() => onAdd(30)} className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-bold tabular-nums">+30 s</button>
                {completeHint && <span className="rounded-lg bg-card px-2 py-0.5 text-xs font-bold tabular-nums">Próxima: {completeHint}</span>}
              </div>
            </div>
          </div>
        ) : !allDone && (
          <div className="space-y-1.5">
            {onPerSide && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Peso</span>
                <span role="group" aria-label="Como registrar o peso" className="inline-flex rounded-xl bg-muted p-0.5 text-xs font-bold">
                  {([[false, "Único"], [true, "Por lado"]] as const).map(([value, text]) => (
                    <button key={text} type="button" aria-pressed={perSide === value} onClick={() => onPerSide(value)}
                      className={`min-h-8 rounded-lg px-3 ${perSide === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>{text}</button>
                  ))}
                </span>
              </div>
            )}
            {/* Per side: left and right share a row and reps get their own, so no number is squeezed between − and +. */}
            <div className={`grid gap-1.5 ${perSide || reps !== null ? "grid-cols-2" : "grid-cols-1"}`}>
              {perSide ? (<>
                <Stepper label="Esquerdo (kg)" aria="peso do lado esquerdo em kg" value={sides.l} onChange={(t) => onSide("l", t)} step={kgStep} decimals onEnter={() => onComplete?.()} />
                <Stepper label="Direito (kg)" aria="peso do lado direito em kg" value={sides.r} onChange={(t) => onSide("r", t)} step={kgStep} decimals onEnter={() => onComplete?.()} />
              </>) : (
                <Stepper label="Peso (kg)" aria="peso em kg" value={kg} onChange={onKg} step={kgStep} decimals onEnter={() => onComplete?.()} />
              )}
              {reps !== null && (
                <div className={perSide ? "col-span-2" : ""}>
                  <Stepper label="Reps" aria="repetições" value={reps} onChange={onReps} step={1} decimals={false} onEnter={() => onComplete?.()} />
                </div>
              )}
            </div>
          </div>
        )}

        {extra}

        <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="img" aria-label={`${setsDone} de ${total} séries feitas`}>
          {Array.from({ length: total }, (_, s) => (
            <span key={s} className={`grid h-8 w-8 place-items-center rounded-xl border-2 font-display text-sm font-bold ${
              s < setsDone ? "border-transparent bg-reward text-on-reward" : s === setsDone ? "border-foreground" : "border-border text-muted-foreground"}`}>
              {s < setsDone ? <Check className="h-4 w-4" strokeWidth={3} /> : s + 1}
            </span>
          ))}
        </div>
        {!resting && !allDone && completeHint && <span className="min-w-0 truncate text-xs font-semibold text-muted-foreground tabular-nums">{completeHint}</span>}
        </div>

        <div className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2">
          <button type="button" onClick={onPrev} disabled={!onPrev} aria-label="Exercício anterior" className={round}><ChevronLeft className="h-6 w-6" /></button>
          {resting ? (
            <button type="button" onClick={onSkip} className={main}><SkipForward className="h-5 w-5" />Pular descanso</button>
          ) : !allDone && onComplete ? (
            <button type="button" onClick={onComplete} aria-label={`Concluir série ${setsDone + 1}${completeHint ? `, ${completeHint}` : ""}`} className={main}><Check className="h-5 w-5" strokeWidth={3} />Concluir série</button>
          ) : onFinish ? (
            <button type="button" onClick={onFinish} className={main}><CheckCheck className="h-5 w-5" />Concluir treino</button>
          ) : onNext ? (
            <button type="button" onClick={onNext} className={main}>Próximo exercício<ChevronRight className="h-5 w-5" /></button>
          ) : <span />}
          <button type="button" onClick={onNext} disabled={!onNext} aria-label="Próximo exercício" className={round}><ChevronRight className="h-6 w-6" /></button>
        </div>

        {next && (
          <button type="button" onClick={next.go} className="flex min-h-10 items-center gap-2 rounded-xl border border-dashed border-line-strong bg-card px-3 py-1 text-left">
            <span className="min-w-0 flex-1 truncate text-sm"><span className="text-muted-foreground">Depois: </span><b>{next.name}</b></span>
            <span className="shrink-0 text-xs font-semibold text-muted-foreground">{next.detail}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        )}

        <div className="-my-1 flex flex-nowrap justify-center gap-x-2 overflow-hidden">
          {onUndo && <button type="button" onClick={onUndo} className={link}><RotateCcw className="h-3.5 w-3.5" />Desfazer</button>}
          {onSwap && <button type="button" onClick={onSwap} className={link}><ArrowLeftRight className="h-3.5 w-3.5" />Trocar</button>}
          {onLater && <button type="button" onClick={onLater} className={link}><SkipForward className="h-3.5 w-3.5" />Ocupado</button>}
          <button type="button" onClick={onDetails} className={link}><Info className="h-3.5 w-3.5" />Como fazer</button>
        </div>
      </div>
    </article>
  );
}

const HOLD_STEP = 5;
const HOLD_MAX = 600;

/**
 * Countdown for a time-based set (plank). It opens on the suggested time, which can be changed before starting;
 * the set is marked done when it reaches zero, or earlier with "Concluir série".
 */
function HoldTimer({ label, seconds, suggested, endsAt, onChange, onStart, onCancel, onFinish }: {
  label: string; seconds: number; suggested: number; endsAt: number | null;
  onChange: (seconds: number) => void; onStart: () => void; onCancel: () => void; onFinish: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const running = endsAt !== null;
  const left = running ? Math.max(0, endsAt - now) : 0;
  // The first set comes before the workout's own screen lock, and a dark screen would stop the count.
  useWakeLock(running);

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (!running || left > 0) return;
    navigator.vibrate?.([300, 150, 300]);
    beep();
    onFinish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running && left <= 0]);

  if (running) {
    return (
      <div className="mt-3 rounded-2xl border border-brand-line bg-brand-soft px-4 py-3">
        <div className="type-overline text-accent">{label} · segure</div>
        <div className="type-number text-5xl leading-tight text-foreground" role="timer" aria-label="Tempo restante da série">{formatDuration(left + 999)}</div>
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={onFinish} className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 text-base font-bold text-primary-foreground">
            <Check className="h-5 w-5" />Concluir série
          </button>
          <button type="button" onClick={onCancel} className="min-h-12 rounded-full border border-input bg-card px-4 text-sm font-semibold">Cancelar</button>
        </div>
      </div>
    );
  }

  const step = (delta: number) => onChange(Math.min(HOLD_MAX, Math.max(HOLD_STEP, seconds + delta)));
  return (
    <div className="mt-3 rounded-2xl bg-muted/60 px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Cronômetro · {label}</span>
        {seconds !== suggested && (
          <button type="button" onClick={() => onChange(suggested)} className="-my-2 py-2 text-xs font-semibold text-primary underline-offset-4 hover:underline">Voltar a {formatDuration(suggested * 1000)}</button>
        )}
      </div>
      <div className="mt-1 flex items-center justify-between gap-3">
        <button type="button" onClick={() => step(-HOLD_STEP)} disabled={seconds <= HOLD_STEP} aria-label={`Diminuir ${HOLD_STEP} segundos`}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border bg-card disabled:opacity-40"><Minus className="h-5 w-5" /></button>
        <div className="font-display text-4xl font-extrabold tabular-nums" aria-live="polite" aria-label={`Tempo da série: ${seconds} segundos`}>{formatDuration(seconds * 1000)}</div>
        <button type="button" onClick={() => step(HOLD_STEP)} disabled={seconds >= HOLD_MAX} aria-label={`Aumentar ${HOLD_STEP} segundos`}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border bg-card disabled:opacity-40"><Plus className="h-5 w-5" /></button>
      </div>
      <Button type="button" onClick={onStart} className="mt-3 min-h-11 w-full rounded-full bg-accent text-accent-foreground hover:bg-accent/90">
        <Play />Iniciar cronômetro
      </Button>
    </div>
  );
}

const kgNumber = (kg: number) => kg.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

/** Weight as typed in the field: decimal comma, no thousands separator. */
const kgInput = (kg: number) => String(kg).replace(".", ",");

const formatRest = (seconds: number) => (seconds % 60 === 0 ? `${seconds / 60} min` : seconds > 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60}s` : `${seconds}s`);

/** Starting weight for a drop: 20% below the set, rounded to 0,5 kg. */
const dropKg = (kg: number) => Math.max(0, Math.round(kg * 0.8 * 2) / 2);

/** The next exercise to open: the ones in order first (after `from`, then from the top), the ones left for later last. */
function nextInLine(pending: number[], later: number[] | undefined, from: number) {
  const inOrder = pending.filter((j) => !later?.includes(j));
  return inOrder.find((j) => j > from) ?? inOrder[0] ?? (later ?? []).find((j) => pending.includes(j));
}

const FEELS = [5, 4, 3, 2, 1] as const;
const FOCUS_KEY = "forma.focus";

/** What the finish screen shows; computed when the workout is saved. */
type FinishSummary = { durationMs: number | null; setsDone: number; setsPlanned: number; total: number; lastTotal: number; records: string[] };

/**
 * Full screen right after a workout is saved: time, sets, volume, the records of the day and the comparison with
 * last time; then "how did it feel?" (goes into the record and feeds the day and week reviews) and sharing.
 */
function WorkoutComplete({ ask, groups, onClose, onResume }: {
  ask: { dayName: string; summary: FinishSummary } | null;
  /** Muscle groups of the workout, for the stretching routine. */
  groups: Group[];
  onClose: (feel: WorkoutFeel | null, share: boolean) => void;
  /** Concluded by mistake: back to the workout in progress, with its sets and its clock. */
  onResume: () => void;
}) {
  const [feel, setFeel] = useState<WorkoutFeel | null>(null);
  useEffect(() => { if (ask) setFeel(null); }, [ask]);
  const s = ask?.summary;
  const diff = s && s.lastTotal > 0 && s.total > 0 ? s.total - s.lastTotal : null;
  const pct = diff !== null && s ? Math.round((diff / s.lastTotal) * 100) : 0;
  const tonnes = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} t` : `${kgNumber(kg)} kg`);
  return (
    <Dialog open={!!ask} onOpenChange={(open) => !open && onClose(feel, false)}>
      <DialogContent className="top-0 left-0 h-[100dvh] max-h-none w-full max-w-none translate-x-0 translate-y-0 gap-0 overflow-y-auto rounded-none border-0 bg-background p-0 sm:top-[50%] sm:left-[50%] sm:h-auto sm:max-h-[92dvh] sm:max-w-md sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-2xl sm:border">
        {ask && s && (
          <div className="flex min-h-full flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))] sm:pt-8">
            <div className="text-center">
              <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-brand-soft text-4xl animate-pop" aria-hidden>🏆</span>
              <p className="type-overline mt-4 text-accent">Treino concluído</p>
              <DialogTitle className="mt-1 pr-0 text-3xl leading-tight">{ask.dayName}</DialogTitle>
            </div>
            <dl className="mt-6 grid grid-cols-3 gap-2">
              {([["Tempo", s.durationMs !== null ? formatDuration(s.durationMs) : "—"], ["Séries", `${s.setsDone}/${s.setsPlanned}`], ["Volume", s.total > 0 ? tonnes(s.total) : "—"]] as const).map(([label, value]) => (
                <div key={label} className="rounded-2xl bg-muted px-3 py-3 animate-fade-up">
                  <dt className="type-overline text-muted-foreground">{label}</dt>
                  <dd className="type-number mt-0.5 text-xl leading-tight">{value}</dd>
                </div>
              ))}
            </dl>
            {s.records.length > 0 && (
              <section className="mt-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 animate-fade-up">
                <p className="type-overline text-warning-text">{s.records.length === 1 ? "Novo recorde" : `${s.records.length} recordes`}</p>
                <ul className="mt-1 space-y-1 text-sm font-semibold">{s.records.map((r) => <li key={r}>{r}</li>)}</ul>
              </section>
            )}
            {diff !== null && (
              <section className="mt-3 rounded-2xl surface-card p-4">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-semibold">Comparado com a última vez</span>
                  <b className={diff >= 0 ? "text-success-text" : "text-muted-foreground"}>{formatDiff(diff)}{diff > 0 && pct ? ` (+${pct}%)` : ""}</b>
                </div>
                <ProgressBar className="mt-2" value={s.total} max={Math.max(s.total, s.lastTotal)} color={diff >= 0 ? "var(--success)" : "var(--data-5)"} label="Volume comparado com a última vez" />
              </section>
            )}
            <MobilityButton phase="depois" groups={groups} className="mt-3" />
            <section className="mt-6">
              <p className="text-sm font-semibold">Como foi?</p>
              <div role="radiogroup" aria-label="Como foi o treino" className="mt-2 grid grid-cols-5 gap-1.5">
                {FEELS.map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={feel === n} onClick={() => setFeel(n)} title={FEEL_LABEL[n]}
                    className={`flex min-h-14 flex-col items-center justify-center rounded-2xl border text-xs font-semibold ${feel === n ? "border-brand bg-brand-soft text-accent" : "border-input bg-card text-muted-foreground"}`}>
                    <span className="type-number text-lg text-foreground">{n}</span>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 min-h-5 text-center text-xs text-muted-foreground">{feel ? FEEL_LABEL[feel] : "5 = muito bem · 1 = muito difícil. A IA cruza isso com o sono e a carga."}</p>
            </section>
            <div className="mt-auto grid gap-2 pt-6">
              <Button size="lg" onClick={() => onClose(feel, true)}><Share2 />Compartilhar</Button>
              <Button size="lg" variant="ghost" onClick={() => onClose(feel, false)}>Fechar</Button>
              <Button size="lg" variant="ghost" className="text-muted-foreground" onClick={onResume}><RotateCcw />Concluí sem querer · Retomar</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function formatDiff(kg: number) {
  return kg === 0 ? "igual" : `${kg > 0 ? "+" : "−"}${kgNumber(Math.abs(kg))} kg`;
}

function formatSetKgs(kgs: (number | null)[], setReps: SetValues, reps: string, setSides?: (SidesKg | null)[]) {
  if (sumKg(kgs) === 0) return `${kgs.length} série(s) sem peso`;
  // A set logged per side shows both sides ("12 + 12"); the total after "=" is their sum.
  const kgOf = (kg: number | null, j: number) => { const sides = setSides?.[j]; return sides ? `(${sidesText(sides)})` : kg === null ? "—" : kgNumber(kg); };
  if (repsCount(reps) === null) return `${kgs.map(kgOf).join(" · ")} kg`;
  const sets = kgs.map((kg, j) => `${kgOf(kg, j)}×${repsOfSet(setReps, j, reps)}`);
  return `${sets.join(" · ")} = ${formatKg(volume(kgs, setReps, reps))}`;
}

function formatClock(ms: number) {
  return new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** Time, sets and total weight of a finished workout. */
function RecordStats({ r, done, planned, total, diff }: { r: WorkoutRecord; done: number; planned: number; total: number; diff: number | null }) {
  return (
    <div className="mt-2 grid grid-cols-3 gap-2">
      <HistoryStat label="tempo" value={r.durationMs !== undefined ? formatDuration(r.durationMs) : "—"} />
      <HistoryStat label="séries" value={`${done}/${planned}`} />
      <HistoryStat label="peso total" value={total > 0 ? formatKg(total) : "—"}
        extra={diff !== null ? <span className={diff >= 0 ? "text-accent" : "text-destructive"}>{formatDiff(diff)}</span> : undefined} />
    </div>
  );
}

/** Each exercise of a finished workout with its sets, loads and reps. */
function RecordExercises({ r, prs }: { r: WorkoutRecord; prs: Set<string> }) {
  return (
    <ul className="mt-3 divide-y divide-border border-t border-border text-sm">
      {r.exercises.map((e, i) => (
        <li key={i} className="py-2">
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0">{e.name}{prs.has(e.exId) && <span className="ml-1" role="img" aria-label="recorde pessoal">🏆</span>}</span>
            <span className={`shrink-0 font-semibold tabular-nums ${e.setsDone >= e.setsPlanned ? "text-accent" : ""}`}>{e.setsDone}/{e.setsPlanned} séries</span>
          </div>
          <div className="text-xs tabular-nums text-muted-foreground">
            {e.setKgs && sumKg(e.setKgs) > 0 ? formatSetKgs(e.setKgs, e.setReps, e.reps, e.setSides) : `${e.reps}${repsCount(e.reps) ? " reps" : ""}${e.kg !== undefined ? ` · carga ${formatKg(e.kg)}` : ""}`}
          </div>
          {e.setDrops && Object.keys(e.setDrops).length > 0 && (
            <div className="text-xs tabular-nums text-accent">
              {Object.entries(e.setDrops).map(([setIdx, list]) => `drop na série ${Number(setIdx) + 1}: ${list.map((d) => `${d.kg !== null ? kgNumber(d.kg) : "—"}×${d.reps}`).join(" · ")}`).join(" · ")} = {formatKg(dropVolume(e.setDrops))}
            </div>
          )}
          {e.skipped && <div className="text-xs text-muted-foreground">deixado para depois e não feito</div>}
        </li>
      ))}
    </ul>
  );
}

/** A finished day opened from the week, read-only, with the same numbers as the history. */
function RecordDialog({ records, all, onClose }: { records: WorkoutRecord[] | null; all: WorkoutRecord[]; onClose: () => void }) {
  return (
    <Dialog open={!!records} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {records && (
          <>
            <DialogHeader>
              <DialogTitle className="font-display text-xl">
                {new Date(`${records[0]!.date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" })}
              </DialogTitle>
            </DialogHeader>
            {records.map((r) => {
              const index = all.findIndex((x) => x.id === r.id);
              const earlier = all.slice(0, Math.max(0, index));
              const total = recordTotal(r);
              const beforeTotal = recordTotal(lastRecordBefore(earlier, r.dayName));
              return (
                <section key={r.id}>
                  <h3 className="font-display text-lg font-bold">{r.dayName}</h3>
                  <p className="text-sm text-muted-foreground">{musclesOf(r.exercises.map((e) => e.exId))}</p>
                  <RecordStats r={r} done={r.exercises.reduce((n, e) => n + e.setsDone, 0)} planned={r.exercises.reduce((n, e) => n + e.setsPlanned, 0)}
                    total={total} diff={total > 0 && beforeTotal > 0 ? total - beforeTotal : null} />
                  <RecordExercises r={r} prs={new Set(personalRecords(earlier, r).map((p) => p.exId))} />
                  <p className="mt-2 text-xs text-muted-foreground">
                    {r.startedAt !== undefined ? `Início ${formatClock(r.startedAt)} · fim ${formatClock(r.finishedAt)}` : `Concluído às ${formatClock(r.finishedAt)}`}
                  </p>
                </section>
              );
            })}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function HistoryStat({ label, value, extra }: { label: string; value: string; extra?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl bg-muted/60 px-2.5 py-2">
      <div className="whitespace-nowrap font-display text-sm font-bold leading-tight tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
      {extra && <div className="whitespace-nowrap text-xs font-bold tabular-nums">{extra}</div>}
    </div>
  );
}

const workoutShare = (record: WorkoutRecord, previous: WorkoutRecord | undefined): ShareRequest => ({
  heading: `${record.dayName} concluído! 💪`,
  title: `${record.dayName} concluído no forma.`,
  fileName: `forma-treino-${record.date}.png`,
  make: (bg) => workoutCard(record, previous, bg),
});

function WorkoutHistory({ records, onDelete, onShare }: { records: WorkoutRecord[]; onDelete: (id: string) => void; onShare: (request: ShareRequest) => void }) {
  return (
    <section id="historico" className="scroll-mt-24 space-y-3">
      <h2 className="text-2xl font-bold">Histórico de treinos</h2>
      {records.length === 0 ? (
        <p className="text-sm text-muted-foreground">Conclua um treino para ver aqui a data, o tempo e as séries de cada exercício.</p>
      ) : (
        records.map((r, index) => {
          const done = r.exercises.reduce((sum, e) => sum + e.setsDone, 0);
          const planned = r.exercises.reduce((sum, e) => sum + e.setsPlanned, 0);
          const total = recordTotal(r);
          const beforeTotal = recordTotal(lastRecordBefore(records.slice(0, index), r.dayName));
          const prs = new Set(personalRecords(records.slice(0, index), r).map((p) => p.exId));
          return { r, index, done, planned, total, prs, diff: total > 0 && beforeTotal > 0 ? total - beforeTotal : null };
        }).reverse().map(({ r, index, done, planned, total, prs, diff }) => {
          return (
            <details key={r.id} className="group rounded-2xl surface-card px-4 py-3">
              <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {new Date(`${r.date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}
                    </div>
                    <div className="font-display text-lg font-bold leading-tight">
                      {r.dayName}
                      {prs.size > 0 && <span className="ml-2 align-middle text-xs font-bold text-accent">🏆 {prs.size === 1 ? "recorde" : `${prs.size} recordes`}</span>}
                    </div>
                    {r.feel && <div className="text-xs font-semibold text-muted-foreground">Como foi: {FEEL_LABEL[r.feel]} ({r.feel} de 5)</div>}
                  </div>
                  <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </div>
                <RecordStats r={r} done={done} planned={planned} total={total} diff={diff} />
              </summary>
              <RecordExercises r={r} prs={prs} />
              <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span>{r.startedAt !== undefined ? `Início ${formatClock(r.startedAt)} · fim ${formatClock(r.finishedAt)}` : `Concluído às ${formatClock(r.finishedAt)}, sem cronômetro`}</span>
                <span className="flex shrink-0 gap-4">
                  <button type="button" onClick={() => onShare(workoutShare(r, lastRecordBefore(records.slice(0, index), r.dayName)))} className="inline-flex items-center gap-1 font-semibold text-accent"><Share2 className="h-3.5 w-3.5" />Compartilhar</button>
                  <button type="button" onClick={() => { if (confirm("Excluir este registro de treino?")) onDelete(r.id); }} className="font-semibold hover:text-destructive">Excluir</button>
                </span>
              </div>
            </details>
          );
        })
      )}
    </section>
  );
}

// Weekly hard sets per muscle that most hypertrophy studies land on (e.g. Schoenfeld et al. 2017, Baz-Valle et al. 2022).
const WEEK_SETS = { min: 10, max: 20 };
const SCALE_SETS = 25;

function WeeklyVolume({ records }: { records: WorkoutRecord[] }) {
  const from = weekStart(today());
  const sets = setsByGroup(records, from);
  // Conditioning work is not hypertrophy volume, so it stays out of the weekly sets.
  const groups = (Object.keys(GROUP_LABEL) as Group[]).filter((g) => g !== "cardio");
  const pct = (n: number) => `${(Math.min(n, SCALE_SETS) / SCALE_SETS) * 100}%`;
  return (
    <section className="space-y-3 rounded-2xl surface-card p-4">
      <div>
        <h2 className="text-xl font-bold">Séries da semana por músculo</h2>
        <p className="text-xs text-muted-foreground">
          Desde segunda ({formatDate(from)}). A faixa marcada ({WEEK_SETS.min} a {WEEK_SETS.max} séries) é a referência para ganho de massa; abdômen e
          braços também recebem estímulo dos exercícios compostos.
        </p>
      </div>
      <ul className="space-y-2">
        {groups.map((g) => {
          const n = sets[g] ?? 0;
          const tone = n > WEEK_SETS.max ? "bg-destructive" : n >= WEEK_SETS.min ? "bg-accent" : "bg-primary/40";
          return (
            <li key={g} className="grid grid-cols-[8.5rem_1fr_2rem] items-center gap-2 text-sm">
              <span className="truncate">{GROUP_LABEL[g]}</span>
              <span className="relative h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${GROUP_LABEL[g]}: ${n} séries`}>
                <span className="absolute inset-y-0 border-x border-accent/60 bg-accent/10" style={{ left: pct(WEEK_SETS.min), width: `calc(${pct(WEEK_SETS.max)} - ${pct(WEEK_SETS.min)})` }} />
                <span className={`absolute inset-y-0 left-0 rounded-full ${tone}`} style={{ width: pct(n) }} />
              </span>
              <span className="text-right font-display font-bold tabular-nums">{n}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function formatKg(kg: number) {
  return `${kg.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} kg`;
}

function formatDate(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

type StrengthPoint = ReturnType<typeof strengthHistory>[number];

/**
 * Evolution of an exercise: the heaviest set of each workout and the estimated max (Epley), which also rises when
 * the same weight goes for more reps. The list below keeps the stored loads (they feed "Última").
 */
function LoadHistory({ points, entries, onDelete }: { points: StrengthPoint[]; entries: LoadEntry[]; onDelete: (id: string) => void }) {
  const chartData = points.map((p) => ({ ...p, label: formatDate(p.date) }));
  const withEstimate = points.filter((p) => p.e1rm !== null);
  const first = withEstimate[0];
  const last = withEstimate.at(-1);
  const gain = first && last && first !== last ? Math.round(((last.e1rm! - first.e1rm!) / first.e1rm!) * 100) : null;

  return (
    <section className="border-t border-border pt-4">
      <div className="flex items-center justify-between gap-3">
        <h4 className="font-bold">Evolução de carga e força</h4>
        <span className="text-xs text-muted-foreground">{points.length} treino(s)</span>
      </div>
      {points.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Entra aqui sozinho quando você conclui um treino com peso neste exercício: a carga mais alta e a força estimada de cada dia.</p>
      ) : (
        <>
          {last && (
            <p className="mt-2 text-sm text-muted-foreground">
              Força estimada atual: <b className="text-foreground tabular-nums">{formatKg(last.e1rm!)}</b> para 1 repetição, pela melhor série do último treino ({last.set})
              {gain !== null && gain !== 0 && <>; <b className={gain > 0 ? "text-success-text" : "text-destructive"}>{gain > 0 ? "+" : "−"}{Math.abs(gain)}%</b> desde {formatDate(first!.date)}</>}.
            </p>
          )}
          <div className="mt-3 h-52 w-full" aria-label="Gráfico de evolução de carga e força estimada">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="load-gradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={11} />
                <YAxis domain={[(min: number) => Math.floor((min - 2) / 5) * 5, (max: number) => Math.ceil((max + 2) / 5) * 5]} allowDecimals={false}
                  tickFormatter={(v: number) => `${Math.round(v).toLocaleString("pt-BR")} kg`} stroke="var(--muted-foreground)" fontSize={11} width={58} />
                <Tooltip
                  formatter={(value, name) => [`${Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg`, name]}
                  contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="kg" name="Carga mais alta" stroke="var(--accent)" strokeWidth={3} fill="url(#load-gradient)" dot={{ r: 4, fill: "var(--accent)" }} />
                {withEstimate.length > 0 && <Line type="monotone" dataKey="e1rm" name="Força estimada" stroke="var(--primary)" strokeWidth={2} strokeDasharray="5 3" dot={{ r: 3, fill: "var(--primary)" }} connectNulls />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Força estimada: quanto você levantaria numa repetição, calculado pela carga e pelas repetições (fórmula de Epley, séries de até 12).</p>
          <ul className="mt-2 max-h-40 divide-y divide-border overflow-y-auto">
            {[...entries].reverse().map((entry) => (
              <li key={entry.id} className="flex items-center justify-between py-2 text-sm">
                <span className="text-muted-foreground">{new Date(`${entry.date}T12:00:00`).toLocaleDateString("pt-BR")}</span>
                <span className="flex items-center gap-3 font-display font-bold">
                  {formatKg(entry.kg)}
                  <Button type="button" variant="ghost" size="icon" aria-label={`Excluir carga de ${formatDate(entry.date)}`} onClick={() => onDelete(entry.id)} className="h-8 w-8 text-muted-foreground hover:text-destructive">
                    <Trash2 />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Toast line of a personal record: a heavier set, or more reps for the weight (higher estimated max). */
function recordText(r: PersonalRecord) {
  return r.kind === "carga"
    ? `${r.name}: ${formatKg(r.kg)} (antes ${formatKg(r.previousKg)})`
    : `${r.name}: ${kgNumber(r.kg)} kg × ${r.reps}, força estimada ${formatKg(Math.round(r.e1rm * 10) / 10)} (antes ${formatKg(Math.round(r.previousE1rm * 10) / 10)})`;
}

/** Fixed note of an exercise (seat height, grip, which machine), shown every time it opens. */
function ExerciseNote({ text, onSave }: { text: string; onSave: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  if (editing) {
    return (
      <div className="mt-3 rounded-2xl bg-muted/60 p-3">
        <label htmlFor="nota-exercicio" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Anotação deste exercício</label>
        <textarea id="nota-exercicio" value={draft} onChange={(e) => setDraft(e.target.value.slice(0, 200))} rows={2} autoFocus
          placeholder="Ex: banco no furo 4, pegada fechada"
          className="mt-1 w-full rounded-xl border border-input bg-card px-3 py-2 text-base" />
        <div className="mt-2 flex gap-2">
          <Button type="button" onClick={() => { onSave(draft.trim()); setEditing(false); }} className="min-h-11 flex-1 rounded-full">Salvar</Button>
          <Button type="button" variant="secondary" onClick={() => { setDraft(text); setEditing(false); }} className="min-h-11 rounded-full">Cancelar</Button>
        </div>
      </div>
    );
  }
  return text ? (
    <button type="button" onClick={() => { setDraft(text); setEditing(true); }}
      className="mt-3 flex w-full items-start gap-2 rounded-2xl bg-accent/10 px-3 py-2.5 text-left text-sm">
      <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 flex-1 whitespace-pre-wrap">{text}</span>
      <Pencil className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Editar anotação" />
    </button>
  ) : (
    <button type="button" onClick={() => { setDraft(""); setEditing(true); }}
      className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
      <StickyNote className="h-4 w-4" />Adicionar anotação
    </button>
  );
}

/** Lighter sets before the first working set of a compound lift; ticking them is just a checklist, nothing is saved. */
function Warmup({ ex, workKg }: { ex: Exercise; workKg: number }) {
  const sets = warmupSets(workKg, ex);
  const [done, setDone] = useState<number[]>([]);
  if (sets.length === 0) return null;
  return (
    <details className="group mt-3 rounded-2xl border border-border px-3 py-2">
      <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2"><Flame className="h-4 w-4 text-accent" aria-hidden />Aquecimento sugerido · {sets.length} séries leves</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="mt-1 divide-y divide-border">
        {sets.map((s, k) => {
          const on = done.includes(k);
          return (
            <li key={k}>
              <button type="button" role="checkbox" aria-checked={on} onClick={() => setDone(on ? done.filter((d) => d !== k) : [...done, k])}
                className={`flex min-h-11 w-full items-center gap-3 text-left text-sm tabular-nums ${on ? "text-muted-foreground line-through" : ""}`}>
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${on ? "border-success bg-success text-on-brand" : "border-border"}`}>{on && <Check className="h-3.5 w-3.5" />}</span>
                <span className="flex-1">{s.kg === barKg(ex) ? `Barra vazia (${kgNumber(s.kg)} kg)` : formatKg(s.kg)}</span>
                <span className="font-semibold">× {s.reps}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="pb-1 text-xs text-muted-foreground">Não contam no volume nem nos recordes. Descanse uns 60 s antes da primeira série válida.</p>
    </details>
  );
}

/** Plates per side for a barbell load, under the weight field. */
function PlatesLine({ ex, kg }: { ex: Exercise; kg: number }) {
  const bar = barKg(ex);
  if (bar === null || kg <= bar) return null;
  const { plates, left } = platesPerSide(kg, bar);
  return (
    <p className="mt-1.5 text-xs text-muted-foreground">
      Cada lado: <b className="tabular-nums text-foreground">{plates.map(kgNumber).join(" + ")} kg</b> · barra de {bar} kg
      {left > 0 && <> · sobram {kgNumber(left * 2)} kg que as anilhas não fecham</>}
    </p>
  );
}

const RECOVERY_LABEL = { cansado: "ainda cansado", recuperando: "quase pronto", pronto: "recuperado" } as const;

/** How rested each muscle trained in the last week is, with today's workout muscles called out. */
function RecoveryCard({ records, dayGroups, dayName }: { records: WorkoutRecord[]; dayGroups: Group[]; dayName: string }) {
  const [now] = useState(() => Date.now());
  const groups = muscleRecovery(records, now);
  const list = (Object.entries(groups) as [Group, { state: "cansado" | "recuperando" | "pronto"; hours: number; sets: number }][])
    .sort((a, b) => a[1].hours - b[1].hours);
  if (list.length === 0) return null;
  const tiredToday = dayGroups.filter((g) => groups[g]?.state === "cansado");
  const almostToday = dayGroups.filter((g) => groups[g]?.state === "recuperando");
  const resting = list.filter(([, v]) => v.state !== "pronto").length;
  const names = (gs: Group[]) => gs.map((g) => GROUP_LABEL[g]).join(", ");
  const summary = tiredToday.length > 0
    ? `${names(tiredToday)} ${tiredToday.length === 1 ? "ainda está cansado" : "ainda estão cansados"} para o ${dayName}`
    : almostToday.length > 0
      ? `${names(almostToday)} ${almostToday.length === 1 ? "está quase pronto" : "estão quase prontos"} para o ${dayName}`
      : resting > 0 ? `${resting} ${resting === 1 ? "músculo ainda se recupera" : "músculos ainda se recuperam"}, nenhum do ${dayName}` : "Todos os músculos treinados estão recuperados";
  return (
    <details className="group rounded-2xl surface-card px-4 py-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">Recuperação dos músculos</span>
          <span className="block text-sm font-semibold">{summary}</span>
        </span>
        <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-start">
        <RecoveryMap groups={groups} className="shrink-0" />
        <ul className="min-w-0 flex-1 divide-y divide-border text-sm">
          {list.map(([g, v]) => (
            <li key={g} className="flex items-center justify-between gap-3 py-1.5">
              <span className="inline-flex min-w-0 items-center gap-2">
                <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${v.state === "pronto" ? "bg-success" : v.state === "recuperando" ? "bg-accent/45" : "bg-accent"}`} aria-hidden />
                <span className="truncate">{GROUP_LABEL[g]}</span>
              </span>
              <span className="shrink-0 text-right text-xs text-muted-foreground"><b className="text-foreground">{RECOVERY_LABEL[v.state]}</b> · há {v.hours < 48 ? `${v.hours} h` : `${Math.round(v.hours / 24)} dias`}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Pelo tempo desde o último treino de cada músculo e pelas séries que ele recebeu: até 6 séries pedem cerca de 48 h; mais que isso, 72 h.</p>
    </details>
  );
}

/** The six intensity bars of a cycle, the given week lit. */
function IntensityBars({ current, small = false }: { current: number; small?: boolean }) {
  return (
    <div className={`flex items-end gap-1 ${small ? "h-8" : "h-12"}`} role="img" aria-label={`Intensidade da semana ${current}: ${PROGRAM_WEEKS[current - 1]!.pct}%`}>
      {PROGRAM_WEEKS.map((w, i) => (
        <span key={i} className="flex flex-1 flex-col items-center justify-end gap-0.5">
          {!small && <span className={`text-xs tabular-nums ${i + 1 === current ? "font-bold text-foreground" : "text-muted-foreground"}`}>{w.pct}%</span>}
          <span className={`w-full rounded-sm ${i + 1 === current ? "bg-accent" : "bg-muted"}`} style={{ height: `${(w.pct / 65) * (small ? 28 : 26)}px` }} />
        </span>
      ))}
    </div>
  );
}

/**
 * Treino: the six-week cycle. Closed it says where the week is; open it lists the weeks with their intensity, the
 * workouts done (date and total weight), the one of today and the ones still to come, in sequence order.
 */
function ProgramCard({ plan, history, days, nextIdx, lockedToday }: { plan: Plan; history: WorkoutRecord[]; days: number; nextIdx: number; lockedToday: boolean }) {
  const now = programAt(plan, today());
  let upcoming = 0;
  const nextName = () => plan.days[(nextIdx + upcoming++) % plan.days.length]!.name;
  const weeks = PROGRAM_WEEKS.map((w, i) => {
    const start = addDaysTo(now.cycleStart, i * 7);
    const end = addDaysTo(start, 6);
    const done = history.filter((r) => r.date >= start && r.date <= end);
    const n = i + 1;
    const todo = n < now.week ? 0 : Math.max(0, days - (n === now.week ? done.length : 0));
    const planned = Array.from({ length: todo }, nextName);
    return { n, ...w, start, done, planned, missed: n < now.week ? Math.max(0, days - done.length) : 0 };
  });
  return (
    <details className="group rounded-2xl surface-card px-4 py-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">Ciclo {now.cycle} · semana {now.week} de {CYCLE_WEEKS}</span>
          <span className="block text-sm font-semibold">Intensidade {now.pct}%: {rirText(now.rir)}</span>
        </span>
        <span className="w-20 shrink-0"><IntensityBars current={now.week} small /></span>
        <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-3 space-y-5 border-t border-border pt-3">
        <p className="text-sm text-muted-foreground">
          Seis semanas com a intensidade subindo de 40% a 65%: as séries vão chegando mais perto do limite, enquanto a carga sobe pelo selo de progressão. Depois começa um ciclo novo, a partir das cargas maiores que você alcançou.
        </p>
        {weeks.map((w) => (
          <section key={w.n} className={w.n < now.week ? "opacity-80" : ""}>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className={`font-display text-lg font-bold ${w.n === now.week ? "text-accent" : ""}`}>Semana {w.n}{w.n === now.week ? " · agora" : ""}</h3>
              <span className="text-xs tabular-nums text-muted-foreground">{formatDate(w.start)} · {w.pct}%</span>
            </div>
            <div className="mt-1"><IntensityBars current={w.n} /></div>
            <ul className="mt-2 space-y-2">
              {w.done.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 rounded-2xl border-2 border-success px-3 py-2">
                  <span className="min-w-0">
                    <span className="block font-bold leading-tight">{r.dayName}</span>
                    <span className="block text-xs tabular-nums text-muted-foreground">{formatDate(r.date)}{recordTotal(r) > 0 ? ` · peso total ${formatKg(recordTotal(r))}` : ""}</span>
                  </span>
                  <Check className="h-5 w-5 shrink-0 text-success-text" aria-label="concluído" />
                </li>
              ))}
              {w.planned.map((name, k) => {
                const isNext = w.n === now.week && k === 0 && !lockedToday;
                return (
                  <li key={`p${k}`} className={`flex items-center justify-between gap-3 rounded-2xl border-2 px-3 py-2 ${isNext ? "border-accent" : "border-border text-muted-foreground"}`}>
                    <span className="font-bold leading-tight">{name}</span>
                    {isNext && <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs font-bold uppercase text-accent-foreground">Próximo treino</span>}
                  </li>
                );
              })}
              {w.missed > 0 && <li className="px-1 text-xs text-muted-foreground">{w.missed} {w.missed === 1 ? "treino ficou" : "treinos ficaram"} de fora nesta semana.</li>}
            </ul>
          </section>
        ))}
      </div>
    </details>
  );
}

const addDaysTo = (date: string, n: number) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const MAX_TEST_ATTEMPTS = 3;

/**
 * Guided test of 3 to 5 max reps: warm-up, up to three attempts with a long rest, and the best one (highest
 * estimated max) is saved. Lighter than a true 1-rep max and safer without a spotter.
 */
function MaxTestDialog({ exercise, estimate, onClose, onSave }: { exercise: Exercise | null; estimate: number | null; onClose: () => void; onSave: (exId: string, test: MaxTest) => void }) {
  const [tries, setTries] = useState<{ kg: string; reps: string }[]>([{ kg: "", reps: "" }]);
  useEffect(() => { setTries([{ kg: estimate ? kgInput(Math.floor(estimate * 0.87 / 2.5) * 2.5) : "", reps: "" }]); }, [exercise, estimate]);
  if (!exercise) return null;
  const parsed = tries.map((t) => ({ kg: Number(t.kg.replace(",", ".")), reps: Number(t.reps) }));
  const valid = parsed.filter((t) => Number.isFinite(t.kg) && t.kg > 0 && Number.isInteger(t.reps) && t.reps >= 1 && t.reps <= 10);
  const best = valid.map((t) => ({ ...t, e1rm: e1rmOf(t.kg, t.reps) })).sort((a, b) => b.e1rm - a.e1rm)[0];
  const startKg = parsed[0]?.kg && parsed[0].kg > 0 ? parsed[0].kg : estimate ? estimate * 0.87 : 0;
  const warm = startKg ? warmupSets(startKg, { ...exercise, compound: true }) : [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle className="font-display text-xl">Teste · {exercise.name}</DialogTitle></DialogHeader>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Aqueça com as séries leves abaixo.</li>
          <li>Escolha uma carga que você levante de 3 a 5 vezes com boa execução, sem chegar a falhar a técnica.</li>
          <li>Faça o máximo de repetições e anote. Sobrou fôlego? Descanse 3 minutos e tente mais pesado (até 3 tentativas).</li>
        </ol>
        {warm.length > 0 && (
          <p className="rounded-2xl bg-muted/60 px-3 py-2 text-sm tabular-nums">Aquecimento: {warm.map((s) => `${kgNumber(s.kg)} kg × ${s.reps}`).join(" · ")}</p>
        )}
        <div className="space-y-2">
          {tries.map((t, i) => (
            <div key={i} className="grid grid-cols-[2rem_1fr_1fr] items-center gap-2">
              <span className="text-sm font-bold" aria-hidden>{i + 1}ª</span>
              <div className="relative">
                <Input inputMode="decimal" aria-label={`Carga da tentativa ${i + 1}`} value={t.kg} placeholder="kg" onFocus={(e) => e.target.select()}
                  onChange={(e) => setTries((all) => all.map((x, j) => (j === i ? { ...x, kg: e.target.value } : x)))} className="pr-9" />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">kg</span>
              </div>
              <div className="relative">
                <Input inputMode="numeric" aria-label={`Repetições da tentativa ${i + 1}`} value={t.reps} placeholder="reps" onFocus={(e) => e.target.select()}
                  onChange={(e) => setTries((all) => all.map((x, j) => (j === i ? { ...x, reps: e.target.value } : x)))} className="pr-11" />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">reps</span>
              </div>
            </div>
          ))}
        </div>
        {tries.length < MAX_TEST_ATTEMPTS && (
          <button type="button" onClick={() => setTries((all) => [...all, { kg: all.at(-1)?.kg ?? "", reps: "" }])} className="inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold text-primary">
            <Plus className="h-4 w-4" />Outra tentativa
          </button>
        )}
        <p className="text-sm text-muted-foreground">
          {best ? <>Melhor: <b className="text-foreground">{kgNumber(best.kg)} kg × {best.reps}</b>, força estimada de <b className="text-foreground">{formatKg(Math.round(best.e1rm * 10) / 10)}</b>.</> : "Preencha a carga e as repetições (de 1 a 10)."}
          {best && best.reps > 6 ? " Com mais de 6 repetições a estimativa perde precisão: da próxima vez, use mais peso." : ""}
        </p>
        <Button type="button" disabled={!best} onClick={() => { if (best) { onSave(exercise.id, { kg: best.kg, reps: best.reps, e1rm: best.e1rm, date: today() }); onClose(); } }}
          className="min-h-11 w-full rounded-full bg-accent text-accent-foreground hover:bg-accent/90">Salvar teste</Button>
      </DialogContent>
    </Dialog>
  );
}

const e1rmOf = (kg: number, reps: number) => (reps <= 1 ? kg : kg * (1 + reps / 30));

/** How the app builds and moves the training, in plain words, with the references behind it. */
function MethodDialog({ open, onClose, method }: { open: boolean; onClose: () => void; method: string }) {
  const part = (title: string, text: ReactNode) => (
    <section>
      <h3 className="font-bold">{title}</h3>
      <p className="mt-0.5 text-sm text-muted-foreground">{text}</p>
    </section>
  );
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle className="font-display text-xl">Como o forma monta seu treino</DialogTitle></DialogHeader>
        <div className="space-y-4">
          {part("O método", <>Seu plano é <b className="text-foreground">{method}</b>. O método sai do seu foco, do nível e dos dias por semana (full body para poucos dias, divisões para mais dias); você pode trocar no Perfil.</>)}
          {part("Os exercícios", "Cada músculo recebe exercícios compostos primeiro e isolados depois. Panturrilha, trapézio e antebraço entram em todos os métodos. Trocar mantém o mesmo músculo e um movimento parecido.")}
          {part("Séries e volume", "A referência para ganho de massa é de 10 a 20 séries por músculo na semana (Schoenfeld et al. 2017). A tela Histórico mostra quanto cada músculo recebeu.")}
          {part("Ciclo de 6 semanas", "A intensidade sobe de 40% a 65%: as séries chegam mais perto do limite (de 4 repetições sobrando até 1). Num exercício sem histórico, ou logo depois de um teste, a carga sugerida sai da sua força estimada (fórmula de Epley) e das repetições que devem sobrar.")}
          {part("Subir carga", "Fez todas as repetições em todas as séries? Suba 2,5 kg (5 kg nos compostos de perna). Falhou duas vezes seguidas? Reduza uns 10%. Se marcou que chegou no limite, a carga se repete.")}
          {part("Descanso e recuperação", "O descanso entre séries segue os Ajustes. Cada músculo precisa de cerca de 48 h depois de até 6 séries e 72 h depois de mais que isso; o quadro de recuperação mostra quem está pronto.")}
          {part("Cardio", "A meta de tempo sobe junto com a semana do ciclo, e a zona-alvo fica entre 55% e 70% da sua reserva cardíaca (Karvonen), com a FC máxima pela idade (Tanaka) e a de repouso da Mi Band.")}
        </div>
        <Button type="button" onClick={onClose} className="min-h-11 w-full rounded-full">Entendi</Button>
      </DialogContent>
    </Dialog>
  );
}

/** Unsaved inputs of the workout in progress (localStorage): typed weights and reps, the open exercise, a plank countdown. */
const WORKOUT_UI_KEY = "forma.session.ui";
type WorkoutUi = {
  startedAt: number; loadInputs: Record<string, string>; sideInputs: Record<string, { l?: string; r?: string }>; repsInputs: Record<string, string>;
  rirInputs: Record<string, number | null>; holdTimes: Record<string, number>; hold: { item: number; endsAt: number } | null; openItem: number | null;
};
function readWorkoutUi(): WorkoutUi | null {
  try { return JSON.parse(localStorage.getItem(WORKOUT_UI_KEY) ?? "null") as WorkoutUi | null; } catch { return null; }
}
function writeWorkoutUi(ui: WorkoutUi) {
  try { localStorage.setItem(WORKOUT_UI_KEY, JSON.stringify(ui)); } catch { /* private mode */ }
}
function clearWorkoutUi() {
  try { localStorage.removeItem(WORKOUT_UI_KEY); } catch { /* private mode */ }
}
