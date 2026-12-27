import { createFileRoute } from "@tanstack/react-router";
import { createContext, useContext, useState, type ReactNode } from "react";
import { collection, getDocs } from "firebase/firestore";
import { Bell, ChevronDown, Download, Dumbbell, Info, Link2, Loader2, LogOut, Monitor, Moon, RefreshCw, Sun, UserRound, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/firebase";
import { today } from "@/lib/store";
import { useCloseCalendar } from "@/components/AppShell";
import { HealthPanel } from "@/components/HealthPanel";
import { LinkPhone } from "@/components/LinkPhone";
import { InstallCard } from "@/components/InstallCard";
import { BackupPanel } from "@/components/BackupPanel";
import { DeleteAccount, LegalLink } from "@/components/AccountLegal";
import { AiShield, ErrorsPanel } from "@/components/AppHealthPanel";
import { InvitesPanel } from "@/components/InvitesPanel";
import { NotificationSettings, ReminderSettings, RestSetting } from "@/components/SettingsPanel";
import { useThemePreference } from "@/lib/theme";
import { StravaCard } from "@/components/StravaCard";
import { MusicAppCard } from "@/components/YouTubeMusic";
import { SpotifyCard } from "@/components/SpotifyCard";
import { logout, useAuth } from "@/lib/auth";
import { updateApp, useAppVersion } from "@/lib/offline";
import { isIos } from "@/lib/health";

export const Route = createFileRoute("/configuracoes")({
  head: () => ({
    meta: [
      { title: "Configurações — forma" },
      { name: "description", content: "Descanso entre séries, notificações, conta, Strava e convites." },
    ],
  }),
  component: ConfiguracoesPage,
});

const GROUPS = [
  { id: "treino", label: "Treino", icon: Dumbbell },
  { id: "notificacoes", label: "Notificações", icon: Bell },
  { id: "aparencia", label: "Aparência", icon: Moon },
  { id: "conexoes", label: "Conexões", icon: Link2 },
  { id: "conta", label: "Conta e dados", icon: UserRound },
  { id: "sobre", label: "Sobre o app", icon: Info },
] as const;

type GroupId = (typeof GROUPS)[number]["id"];

// Which categories are open, kept on this device; all start closed so the screen opens short.
const OPEN_KEY = "forma.config.open";
const Open = createContext<{ open: Set<GroupId>; toggle: (id: GroupId) => void }>({ open: new Set(), toggle: () => {} });

/** Links to a section (a notice opens /configuracoes#erros) open the category that holds it. */
const HASH_GROUP: Record<string, GroupId> = { "#erros": "sobre", "#backup": "conta", "#conexoes": "conexoes" };

function loadOpen(): Set<GroupId> {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]") as unknown;
    const open = new Set(Array.isArray(saved) ? (saved as GroupId[]).filter((id) => GROUPS.some((g) => g.id === id)) : []);
    const fromHash = typeof window !== "undefined" ? (window.location.hash.startsWith("#ligar=") ? "conexoes" : HASH_GROUP[window.location.hash]) : undefined;
    if (fromHash) open.add(fromHash);
    return open;
  } catch {
    return new Set();
  }
}

function saveOpen(open: Set<GroupId>) {
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify([...open]));
  } catch {
    // Private mode or blocked storage: the choice lasts while the screen is open.
  }
}

/** One category of the settings: a heading that opens and closes it. */
function Group({ id, title, children }: { id: GroupId; title?: string; children: ReactNode }) {
  const { open, toggle } = useContext(Open);
  const group = GROUPS.find((g) => g.id === id)!;
  const Icon: LucideIcon = group.icon;
  const expanded = open.has(id);
  return (
    <section id={id} className="scroll-mt-24 space-y-3">
      <h2>
        <button type="button" onClick={() => toggle(id)} aria-expanded={expanded} aria-controls={`${id}-conteudo`}
          className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 text-left">
          <Icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="flex-1 font-display text-lg font-bold">{title ?? group.label}</span>
          <ChevronDown className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </h2>
      {expanded && <div id={`${id}-conteudo`} className="space-y-3">{children}</div>}
    </section>
  );
}

function ConfiguracoesPage() {
  const close = useCloseCalendar();
  const { user, isAdmin } = useAuth();
  const [open, setOpen] = useState<Set<GroupId>>(loadOpen);
  const update = (next: Set<GroupId>) => { setOpen(next); saveOpen(next); };
  const toggle = (id: GroupId) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    update(next);
  };
  const allOpen = open.size === GROUPS.length;
  return (
    <Open.Provider value={{ open, toggle }}>
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-widest text-accent">Configurações</p>
          <h1 className="mt-1 text-4xl font-extrabold">Ajustes do app</h1>
        </div>
        <button type="button" onClick={close} aria-label="Fechar configurações" className="rounded-full p-2 text-muted-foreground hover:text-foreground">
          <X className="h-6 w-6" />
        </button>
      </div>

      <InstallCard />
      <LinkPhone />

      <div className="flex justify-end">
        <button type="button" onClick={() => update(allOpen ? new Set() : new Set(GROUPS.map((g) => g.id)))}
          className="min-h-11 px-1 text-sm font-semibold text-primary underline-offset-4 hover:underline">
          {allOpen ? "Fechar tudo" : "Abrir tudo"}
        </button>
      </div>

      <Group id="treino">
        <RestSetting />
      </Group>

      <Group id="notificacoes" title="Notificações e lembretes">
        <NotificationSettings />
        <ReminderSettings />
      </Group>

      <Group id="aparencia">
        <ThemeSetting />
      </Group>

      <Group id="conexoes">
        <StravaCard />
        <MusicAppCard />
        <SpotifyCard />
        <HealthPanel />
      </Group>

      <Group id="conta">
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl surface-card p-6">
          <div className="min-w-0">
            <h3 className="text-xl font-bold">Conta</h3>
            <p className="text-sm text-muted-foreground">{user?.email}{isAdmin ? " · administrador" : ""}</p>
          </div>
          <button onClick={() => { if (confirm("Sair da sua conta neste aparelho?")) void logout(); }}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-input px-4 py-2 text-sm font-semibold">
            <LogOut className="h-4 w-4" />Sair
          </button>
        </section>
        <BackupPanel />
        <ExportData />
        {isAdmin && <InvitesPanel />}
        <DeleteAccount />
      </Group>

      <Group id="sobre">
        <AppVersion />
        <section className="rounded-2xl surface-card px-5 py-3"><LegalLink /></section>
        <AiShield />
        {isAdmin && <ErrorsPanel />}
      </Group>
    </div>
    </Open.Provider>
  );
}

/** Aparência: follow the device (default) or keep light / dark; the moon/sun in the header switches too. */
function ThemeSetting() {
  const [pref, setPref] = useThemePreference();
  const options = [
    { v: "system", label: "Sistema", icon: Monitor },
    { v: "light", label: "Claro", icon: Sun },
    { v: "dark", label: "Escuro", icon: Moon },
  ] as const;
  return (
    <section className="rounded-2xl surface-card p-5 shadow-sm sm:p-6">
      <h2 className="type-h3">Aparência</h2>
      <p className="mt-1 text-sm text-muted-foreground">Vale para este aparelho. "Sistema" acompanha o modo claro ou escuro do celular.</p>
      <div role="radiogroup" aria-label="Tema" className="mt-4 grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1">
        {options.map((o) => (
          <button key={o.v} type="button" role="radio" aria-checked={pref === o.v} onClick={() => setPref(o.v)}
            className={`pressable flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold ${pref === o.v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
            <o.icon className="h-4 w-4" aria-hidden />{o.label}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Which build this device runs, and a button to fetch the newest one right away. */
function AppVersion() {
  const version = useAppVersion();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      if ((await updateApp()) === "nova") toast("Baixando a versão nova…", { description: "O app recarrega sozinho em alguns segundos." });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível procurar atualização.");
      setBusy(false);
    }
  };
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl surface-card p-6">
      <div className="min-w-0">
        <h3 className="text-xl font-bold">Versão do app</h3>
        <p className="text-sm text-muted-foreground">
          Neste aparelho: <span className="font-mono text-foreground">{version ?? "—"}</span>. O app também procura sozinho sempre que é aberto.
        </p>
      </div>
      <button type="button" onClick={() => void run()} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
        <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />Atualizar o app
      </button>
    </section>
  );
}

/** A file with every record of the account (the free Firebase plan has no automatic backups). */
function ExportData() {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!user) return;
    setBusy(true);
    try {
      const snap = await getDocs(collection(db(), "users", user.uid, "data"));
      const data: Record<string, unknown> = {};
      snap.forEach((d) => {
        const json = d.data()["json"] as string | undefined;
        data[d.id] = json === undefined ? null : JSON.parse(json);
      });
      const text = JSON.stringify({ app: "forma", exportedAt: new Date().toISOString(), email: user.email, data }, null, 1);
      const file = new File([text], `forma-dados-${today()}.json`, { type: "application/json" });
      // The iPhone's home-screen app has no downloads: the share sheet saves to Arquivos. Android downloads to Downloads.
      if (isIos() && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Meus dados do forma" });
      } else {
        const url = URL.createObjectURL(file);
        const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
        a.click();
        URL.revokeObjectURL(url);
      }
      toast.success(`Cópia gerada com ${snap.size} registros.`);
    } catch (error) {
      if ((error as { name?: string })?.name !== "AbortError") toast.error("Não foi possível gerar a cópia. Confira a conexão e tente de novo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl surface-card p-6">
      <div className="min-w-0">
        <h3 className="text-xl font-bold">Cópia dos seus dados</h3>
        <p className="text-sm text-muted-foreground">Um arquivo com tudo o que a conta guarda: perfil, refeições, pesagens, treinos e saúde.</p>
      </div>
      <button type="button" onClick={() => void run()} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-input px-4 py-2 text-sm font-semibold disabled:opacity-60">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Baixar meus dados
      </button>
    </section>
  );
}
