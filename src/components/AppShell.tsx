import { FirstSteps, useSetupOpen } from "@/components/FirstSteps";
import { Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { Bell, CalendarDays, ChevronLeft, ChevronRight, Zap, Dumbbell, Flame, Home, Mic, Moon, Plus, RefreshCw, Settings, Sun, TrendingUp, User, UserRound, Utensils } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useTheme } from "@/lib/theme";
import { ProgressBar, ProgressRing } from "@/components/ui/meter";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { useEffect, useState, type ReactNode } from "react";
import { readLive } from "@/lib/run-live";
import { syncPush, useSettings } from "@/lib/push";
import { NoticeList, useNoticeCount } from "@/components/NoticeCenter";
import { QuickLog } from "@/components/QuickLog";
import { CoachChat } from "@/components/CoachChat";
import { useJourney } from "@/components/Achievements";
import { LEVEL_XP } from "@/lib/journey";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { syncStrava } from "@/lib/strava";
import { isIos, runHealthShortcut, useLastHealthSend } from "@/lib/health";
import { KEYS, targets, today, useLocal, type Profile } from "@/lib/store";

/** Event that opens the coach chat from any screen. */
export const OPEN_COACH = "forma:coach";

/** Leaves the calendar back to the screen it was opened from (or Hoje when opened directly). */
export function useCloseCalendar() {
  const router = useRouter();
  return () => (router.history.canGoBack() ? router.history.back() : void router.navigate({ to: "/" }));
}

/** Header icon buttons: 44 px round targets, grey until their screen or panel is open. */
// 40 px circles that still answer a 44 px touch (::after).
const HEADER_ICON = "pressable relative grid h-10 w-10 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground after:absolute after:-inset-0.5 after:content-['']";

/** Tab bar (phones and tablets): four screens around the coach button in the middle. */
const TABS = [
  { to: "/", label: "Hoje", icon: Home },
  { to: "/treinos", label: "Treinos", icon: Dumbbell },
  { to: "/alimentacao", label: "Comida", icon: Utensils },
  { to: "/evolucao", label: "Evolução", icon: TrendingUp },
] as const;
/** Top menu on wide screens: every main screen. */
const MENU = [
  { to: "/", label: "Hoje" },
  { to: "/calendario", label: "Calendário" },
  { to: "/alimentacao", label: "Comida" },
  { to: "/corpo", label: "Corpo" },
  { to: "/treinos", label: "Treinos" },
  { to: "/evolucao", label: "Evolução" },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  // A device with notifications on is kept subscribed and its reminder settings and sign-in fresh at the server.
  const [settings, , settingsReady] = useSettings();
  const [profile] = useLocal<Profile | null>(KEYS.profile, null);
  const setupOpen = useSetupOpen();
  // The coach notices compare today's protein with the target, which only the app computes.
  const pushContext = profile ? { proteinTarget: targets(profile, today()).protein, goalWeight: profile.maintain?.goalWeight ?? profile.goalWeight } : {};
  useEffect(() => {
    if (!settingsReady) return;
    void syncPush(settings, pushContext);
    // An installed app stays open for days: coming back to it is the moment to check the subscription again.
    const onVisible = () => document.visibilityState === "visible" && void syncPush(settings, pushContext);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [settingsReady, settings.reminder, settings.reminderTime, JSON.stringify(settings.custom), settings.weeklySummary, settings.monthlyReview, JSON.stringify(settings.smart), JSON.stringify(pushContext)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Links like /alimentacao#agua: the section only exists once the account data loads, so wait for it a little.
  const { pathname, hash } = useLocation();
  const closeCalendar = useCloseCalendar();
  const [coachOpen, setCoachOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [probe, setProbe] = useState<HTMLDivElement | null>(null);
  const notices = useNoticeCount(probe);
  const badge = (to: string) => to === "/avisos" && notices > 0 && pathname !== "/avisos" ? notices : 0;
  // Tapping the calendar again while it is open closes it.
  const toggle = (to: string) => (event: { preventDefault: () => void }) => {
    if (pathname !== to) return;
    event.preventDefault();
    closeCalendar();
  };
  const toggleCalendar = toggle("/calendario");
  // Any screen can open the coach (Hoje's mission card, for one) with window.dispatchEvent(new Event(OPEN_COACH)).
  useEffect(() => {
    const open = () => setCoachOpen(true);
    window.addEventListener(OPEN_COACH, open);
    return () => window.removeEventListener(OPEN_COACH, open);
  }, []);
  useEffect(() => {
    if (!hash) return;
    let tries = 0;
    const id = setInterval(() => {
      const target = document.getElementById(hash.replace(/^#/, ""));
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      if (target || ++tries > 30) clearInterval(id);
    }, 100);
    return () => clearInterval(id);
  }, [pathname, hash]);

  // Tapping the "rest is over" notice with the app open (sw.js): the workout opens on the exercise being done.
  const navigate = useNavigate();
  useEffect(() => {
    const worker = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "descanso") void navigate({ to: "/treinos", search: {}, hash: "exercicio-atual" });
    };
    worker?.addEventListener("message", onMessage);
    return () => worker?.removeEventListener("message", onMessage);
  }, [navigate]);

  // A guided run in progress (started, not concluded) takes the person back to it when the app opens anywhere else.
  useEffect(() => {
    if (readLive() && !(pathname === "/treinos" && new URLSearchParams(window.location.search).get("aba") === "corrida")) void navigate({ to: "/treinos", search: { aba: "corrida" } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // iPhone: after the keyboard closes, Safari can leave the page shifted by the keyboard's height and the
  // fixed tab bar floats in the middle of the screen. Re-applying the scroll makes it lay fixed elements out
  // again; when it still doesn't, --tabbar-drop pushes the bar down by the gap between the bottom of what is on
  // screen (visualViewport) and the bottom fixed elements use (innerHeight). Never while typing, so the keyboard
  // still covers the bar as usual.
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const typing = () => {
      const el = document.activeElement;
      return el instanceof HTMLElement && el.matches("input, textarea, select, [contenteditable='true']");
    };
    const place = () => {
      const gap = vv && !typing() ? Math.round(vv.offsetTop + vv.height - window.innerHeight) : 0;
      root.style.setProperty("--tabbar-drop", `${gap > 1 ? gap : 0}px`);
    };
    const realign = () => {
      if (!typing()) window.scrollTo(window.scrollX, window.scrollY);
      place();
    };
    place();
    const timers: number[] = [];
    // The keyboard takes a moment to slide away: check again while it does.
    const onFocusOut = () => [100, 400, 800].forEach((ms) => timers.push(window.setTimeout(realign, ms)));
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("focusin", place);
    vv?.addEventListener("resize", realign);
    vv?.addEventListener("scroll", place);
    window.addEventListener("scroll", place, { passive: true });
    return () => {
      timers.forEach(clearTimeout);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("focusin", place);
      vv?.removeEventListener("resize", realign);
      vv?.removeEventListener("scroll", place);
      window.removeEventListener("scroll", place);
      root.style.removeProperty("--tabbar-drop");
    };
  }, []);

  return (
    <div className="min-h-screen pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150">
        <MobileHeader profile={profile} notices={badge("/avisos")} noticesLabel={notices > 0 && pathname !== "/avisos" ? `Avisos, ${notices} ${notices === 1 ? "novo" : "novos"}` : "Avisos"}
          accountActive={["/perfil", "/configuracoes"].includes(pathname)} onLog={() => setLogOpen(true)} logOpen={logOpen} />
        <div className="mx-auto hidden max-w-6xl items-center gap-2 py-2 pl-4 pr-2 md:px-4 lg:flex">
          <Link to="/" aria-label="forma, início" className="mr-2 hidden font-display text-2xl font-bold tracking-tight text-foreground lg:block">
            forma<span className="text-brand">.</span>
          </Link>
          <JourneyBadge profile={profile} />
          <nav className="hidden gap-0.5 lg:flex">
            {MENU.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                onClick={n.to === "/calendario" ? toggleCalendar : undefined}
                activeOptions={{ exact: n.to === "/" }}
                className="pressable rounded-xl px-3 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                activeProps={{ className: "!bg-brand-soft !text-foreground" }}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <StreakChip profile={profile} />
            <HeaderShortcuts />
            <button type="button" onClick={() => setCoachOpen(true)} aria-label="Pergunte ao coach" title="Pergunte ao coach" aria-expanded={coachOpen}
              className={`${HEADER_ICON} hidden lg:grid ${coachOpen ? "!text-foreground bg-brand-soft" : ""}`}>
              <Mic className="h-[22px] w-[22px]" />
            </button>
            <button type="button" onClick={() => setLogOpen(true)} aria-label="Registrar" title="Registrar" aria-expanded={logOpen}
              className="pressable relative mx-0.5 grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-[0_3px_0_var(--accent-step)] after:absolute after:-inset-0.5 after:content-['']">
              <Plus className={`h-6 w-6 transition-transform duration-200 ${logOpen ? "rotate-45" : ""}`} strokeWidth={2.5} aria-hidden />
            </button>
            <Link to="/avisos" aria-label={notices > 0 && pathname !== "/avisos" ? `Avisos, ${notices} ${notices === 1 ? "novo" : "novos"}` : "Avisos"} title="Avisos"
              className={HEADER_ICON} activeProps={{ className: "!text-foreground bg-brand-soft" }}>
              <Bell className="h-[22px] w-[22px]" />
              {badge("/avisos") > 0 && (
                <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-warning px-1 text-xs font-bold leading-none text-on-warning ring-2 ring-background tabular-nums animate-pop">
                  {badge("/avisos")}
                </span>
              )}
            </Link>
            <AccountMenu profile={profile} active={["/perfil", "/configuracoes"].includes(pathname)} />
          </div>
        </div>
      </header>
      <CoachChat open={coachOpen} onOpenChange={setCoachOpen} />
      <main className="mx-auto max-w-6xl px-4 pb-6 pt-4">
        {setupOpen ? <FirstSteps /> : children}
      </main>
      {/* The notices live in Avisos; this hidden copy only counts them for the badge (fresh on every screen change). */}
      <div hidden aria-hidden key={pathname} ref={setProbe}>{pathname !== "/avisos" && <NoticeList profile={profile} />}</div>
      <nav aria-label="Principal" style={{ transform: "translateY(var(--tabbar-drop, 0px))" }} className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border/70 bg-card/95 backdrop-blur-xl backdrop-saturate-150 lg:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5 items-start px-1 pt-1.5">
          {TABS.slice(0, 2).map((n) => <TabLink key={n.to} {...n} />)}
          <div className="flex flex-col items-center gap-1">
            <button type="button" onClick={() => setCoachOpen(true)} aria-label="Pergunte ao coach" aria-expanded={coachOpen}
              className="pressable -mt-5 grid h-14 w-14 place-items-center rounded-full bg-coach text-on-coach shadow-lg ring-4 ring-background dark:bg-brand dark:text-on-brand">
              <Mic className="h-6 w-6" strokeWidth={2.25} aria-hidden />
            </button>
            <span className="text-xs font-semibold text-foreground">Coach</span>
          </div>
          {TABS.slice(2).map((n) => <TabLink key={n.to} {...n} />)}
        </div>
      </nav>
      <QuickLog open={logOpen} onOpenChange={setLogOpen} />
    </div>
  );
}

function TabLink({ to, label, icon: Icon }: (typeof TABS)[number]) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: to === "/" }}
      className="group flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground transition-colors duration-200"
      activeProps={{ className: "!font-semibold !text-foreground", "aria-current": "page" }}
    >
      <span className="relative grid h-8 w-14 place-items-center rounded-xl transition-colors duration-200 group-aria-[current=page]:bg-brand-soft">
        <Icon className="h-[22px] w-[22px]" aria-hidden />
      </span>
      <span className="max-w-full truncate px-0.5">{label}</span>
    </Link>
  );
}

/** Level of the journey with its XP bar: the lime badge, the stage name and how far the next level is. */
function JourneyBadge({ profile }: { profile: Profile | null }) {
  const j = useJourney(profile);
  const pct = Math.round((j.inLevel / LEVEL_XP) * 100);
  // Compact on phones (the level square with its XP bar inside) so the shortcuts fit beside it.
  return (
    <Link to="/evolucao" hash="jornada" aria-label={`Nível ${j.level}, ${j.name}: ${j.inLevel} de ${LEVEL_XP} XP`} title={`Nível ${j.level} · ${j.inLevel} / ${LEVEL_XP} XP`}
      className="pressable flex min-w-0 items-center gap-2.5 rounded-xl py-0.5 sm:flex-1 lg:flex-none xl:w-56">
      <span className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-reward font-display text-lg font-extrabold leading-none text-on-reward">
        <span className="-mt-1">{j.ready ? j.level : "·"}</span>
        <span className="absolute inset-x-1.5 bottom-1.5 h-1 overflow-hidden rounded-full bg-black/15 sm:hidden"><span className="block h-full rounded-full bg-black/70" style={{ width: `${pct}%` }} /></span>
      </span>
      <span className="hidden min-w-0 flex-1 sm:block lg:hidden xl:block">
        <span className="block truncate text-sm font-bold leading-tight">Nível {j.level} · {j.name}</span>
        <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-3"><span className="block h-full rounded-full bg-foreground transition-[width] duration-500" style={{ width: `${pct}%` }} /></span>
        <span className="mt-0.5 block text-xs font-medium tabular-nums text-muted-foreground">{j.inLevel.toLocaleString("pt-BR")} / {LEVEL_XP.toLocaleString("pt-BR")} XP</span>
      </span>
    </Link>
  );
}

/** Calendário, the dark/light switch and Ajustes, always in the header (they were hidden in the avatar menu). */
function HeaderShortcuts() {
  const [theme, toggleTheme] = useTheme();
  const dark = theme === "dark";
  const icon = "h-[21px] w-[21px]";
  return (
    <>
      <Link to="/calendario" aria-label="Calendário" title="Calendário" className={HEADER_ICON} activeProps={{ className: "!text-foreground bg-brand-soft" }}><CalendarDays className={icon} /></Link>
      <button type="button" onClick={toggleTheme} aria-pressed={dark} aria-label={dark ? "Mudar para o modo claro" : "Mudar para o modo escuro"} title={dark ? "Modo claro" : "Modo escuro"} className={HEADER_ICON}>
        {dark ? <Sun className={icon} /> : <Moon className={icon} />}
      </button>
      <Link to="/configuracoes" aria-label="Ajustes" title="Ajustes" className={HEADER_ICON} activeProps={{ className: "!text-foreground bg-brand-soft" }}><Settings className={icon} /></Link>
    </>
  );
}

/**
 * The avatar opens the account menu: Perfil, Configurações and the theme, one tap away from any screen
 * (Configurações had moved into Perfil and was hard to find).
 */
function AccountMenu({ profile, active, ring = false }: { profile: Profile | null; active: boolean; ring?: boolean }) {
  const [theme, toggleTheme] = useTheme();
  const j = useJourney(profile);
  const navigate = useNavigate();
  const item = "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-[0.9375rem] font-semibold";
  return (
    <DropdownMenu>
      {ring ? (
        <DropdownMenuTrigger aria-label={`Conta: perfil e configurações. Nível ${j.level}`} title="Conta"
          className="pressable relative grid h-11 w-11 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(var(--foreground) ${Math.round((j.inLevel / LEVEL_XP) * 100)}%, var(--surface-3) 0)` }}>
          <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-3 font-display text-base font-bold uppercase text-foreground ring-2 ring-background">{(profile?.name || "").trim().charAt(0) || <User className="h-4 w-4" />}</span>
          <span className="absolute -bottom-1 -right-1.5 rounded-md bg-reward px-1.5 font-display text-xs font-extrabold leading-[18px] text-on-reward ring-2 ring-background">{j.ready ? j.level : "·"}</span>
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger aria-label="Conta: perfil, configurações e tema" title="Conta" className={`${HEADER_ICON} ${active ? "ring-2 ring-foreground" : ""}`}>
          <span className="grid h-8 w-8 place-items-center rounded-full bg-surface-3 font-display text-sm font-bold uppercase text-foreground">{(profile?.name || "").trim().charAt(0) || <User className="h-4 w-4" />}</span>
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align="end" sideOffset={8} className="w-60 rounded-2xl p-1.5">
        <DropdownMenuItem className={item} onSelect={() => void navigate({ to: "/perfil" })}><UserRound className="h-5 w-5" />Meu perfil</DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={() => void navigate({ to: "/configuracoes" })}><Settings className="h-5 w-5" />Configurações</DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={(e) => { e.preventDefault(); toggleTheme(); }}>
          {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}{theme === "dark" ? "Modo claro" : "Modo escuro"}
        </DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={() => void navigate({ to: "/calendario" })}><CalendarDays className="h-5 w-5" />Calendário</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Today's date as the header title: tap opens the Calendário, the left arrow opens yesterday there (no future days). */
function DayPill() {
  const now = new Date();
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterday = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
  const label = now.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "");
  const arrow = "grid h-8 w-8 place-items-center rounded-full text-muted-foreground";
  return (
    <div className="flex items-center rounded-full border border-border bg-card p-0.5 shadow-sm">
      <Link to="/calendario" search={{ dia: yesterday }} aria-label="Ver ontem no calendário" className={`pressable ${arrow} hover:bg-muted`}><ChevronLeft className="h-4 w-4" /></Link>
      <Link to="/calendario" aria-label={`Hoje, ${label}. Abrir o calendário`} className="pressable flex min-w-[6.5rem] flex-col items-center px-2 leading-tight">
        <span className="font-display text-base font-extrabold">Hoje</span>
        <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">{label}<CalendarDays className="h-3 w-3" aria-hidden /></span>
      </Link>
      <span className={`${arrow} opacity-30`} aria-hidden><ChevronRight className="h-4 w-4" /></span>
    </div>
  );
}

/**
 * Phone header, "Data no centro" (chosen 2026-12-12): you with the level ring (account menu) · today's date (Calendário) · Avisos;
 * a thin line under it with the streak and XP (→ Evolução) and Modo escuro, Ajustes and Registrar.
 */
function MobileHeader({ profile, notices, noticesLabel, accountActive, onLog, logOpen }: {
  profile: Profile | null; notices: number; noticesLabel: string; accountActive: boolean; onLog: () => void; logOpen: boolean;
}) {
  const j = useJourney(profile);
  const [theme, toggleTheme] = useTheme();
  const dark = theme === "dark";
  const chip = "pressable inline-flex h-7 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs font-bold tabular-nums";
  const mini = "pressable relative grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground after:absolute after:-inset-1.5 after:content-['']";
  return (
    <div className="mx-auto max-w-6xl px-3 lg:hidden">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center py-2">
        <div className="justify-self-start"><AccountMenu profile={profile} active={accountActive} ring /></div>
        <DayPill />
        <Link to="/avisos" aria-label={noticesLabel} title="Avisos" className={`${HEADER_ICON} justify-self-end`} activeProps={{ className: "!text-foreground bg-brand-soft" }}>
          <Bell className="h-[22px] w-[22px]" />
          {notices > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-warning px-1 text-xs font-bold leading-none text-on-warning ring-2 ring-background tabular-nums animate-pop">{notices}</span>
          )}
        </Link>
      </div>
      <div className="flex items-center gap-1.5 pb-2">
        {j.streak > 0 && <Link to="/evolucao" hash="jornada" className={`${chip} text-warning-text`} aria-label={`Sequência de ${j.streak} ${j.streak === 1 ? "dia" : "dias"}`}><Flame className="h-3.5 w-3.5" aria-hidden />{j.streak} {j.streak === 1 ? "dia" : "dias"}</Link>}
        <Link to="/evolucao" hash="jornada" className={chip} aria-label={`Nível ${j.level}: ${j.inLevel} de ${LEVEL_XP} XP`}><Zap className="h-3.5 w-3.5" aria-hidden />{j.inLevel.toLocaleString("pt-BR")} / {LEVEL_XP.toLocaleString("pt-BR")} XP</Link>
        <span className="flex-1" />
        <button type="button" onClick={toggleTheme} aria-pressed={dark} aria-label={dark ? "Mudar para o modo claro" : "Mudar para o modo escuro"} title={dark ? "Modo claro" : "Modo escuro"} className={mini}>
          {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
        </button>
        <Link to="/configuracoes" aria-label="Ajustes" title="Ajustes" className={mini} activeProps={{ className: "!text-foreground bg-brand-soft" }}><Settings className="h-[18px] w-[18px]" /></Link>
        <button type="button" onClick={onLog} aria-label="Registrar" title="Registrar" aria-expanded={logOpen}
          className="pressable relative ml-0.5 grid h-8 w-8 place-items-center rounded-[10px] bg-primary text-primary-foreground shadow-[0_2px_0_var(--accent-step)] after:absolute after:-inset-1.5 after:content-['']">
          <Plus className={`h-5 w-5 transition-transform duration-200 ${logOpen ? "rotate-45" : ""}`} strokeWidth={2.5} aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** Days in a row with something logged; hidden until there is one. */
function StreakChip({ profile }: { profile: Profile | null }) {
  const { streak: days } = useJourney(profile);
  if (!days) return null;
  return (
    <span title={`${days} ${days === 1 ? "dia" : "dias"} seguidos registrando`} aria-label={`Sequência de ${days} ${days === 1 ? "dia" : "dias"}`}
      className="mr-0.5 inline-flex h-8 items-center gap-1 rounded-full bg-warning/15 px-2.5 max-[374px]:hidden text-sm font-bold tabular-nums text-warning-text">
      <Flame className="h-4 w-4" aria-hidden />{days}
    </span>
  );
}

/** Calorie ring of Hoje: the figure in the middle in the display font. */
export function Ring({ value, max, label, sub }: { value: number; max: number; label: string; sub: string }) {
  const over = max > 0 && value > max;
  return (
    <ProgressRing value={value} max={max} size={152} stroke={12} color={over ? "var(--warning)" : "var(--accent-base)"} label={`${label} ${sub}`}>
      <div className="type-number text-3xl leading-none">{label}</div>
      <div className="mt-1 text-xs font-medium text-muted-foreground">{sub}</div>
    </ProgressRing>
  );
}

export function MacroBar({ name, value, max, color }: { name: string; value: number; max: number; color: string }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 font-semibold"><span className="h-2 w-2 rounded-full" style={{ background: color }} aria-hidden />{name}</span>
        <span className="tabular-nums text-muted-foreground"><b className="font-semibold text-foreground">{Math.round(value)}</b> / {max} g</span>
      </div>
      <ProgressBar value={value} max={max} color={color} label={name} />
    </div>
  );
}

/** No profile yet: the first steps (goal, days, body, connections) instead of the whole profile form. */
export function NeedProfile() {
  return <FirstSteps />;
}

/**
 * Next to the calendar, data only: on an iPhone whose Shortcut sent Health data this month or last month, runs it first
 * (Mi Band), then brings Strava's new activities. Screens update live; new versions come by themselves or in Configurações.
 */
export function RefreshButton() {
  const uid = useAuth().user?.uid;
  // Last month counts too: on the 1st this month is still empty and the Shortcut would never run again.
  const lastSend = useLastHealthSend(today());
  const usesShortcut = isIos() && lastSend > 0;
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      if (usesShortcut) await runHealthShortcut();
      if (!navigator.onLine) throw new Error("Sem internet. Conecte e tente de novo.");
      const strava = uid ? await syncStrava(uid, true) : null;
      const health = usesShortcut ? "Mi Band enviada. " : "";
      toast.success(strava === null ? `${health}Strava não conectado.`
        : `${health}${strava ? `${strava} ${strava === 1 ? "atividade nova" : "atividades novas"} do Strava.` : "Nada novo no Strava."}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar os dados.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={() => void run()} disabled={busy} aria-label={`Atualizar os dados: ${usesShortcut ? "Mi Band e " : ""}Strava`} title="Atualizar os dados"
      className={`${HEADER_ICON} ${busy ? "!text-accent" : ""}`}>
      <RefreshCw className={`h-[22px] w-[22px] ${busy ? "animate-spin" : ""}`} />
    </button>
  );
}
