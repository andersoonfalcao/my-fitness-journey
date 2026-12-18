import { useEffect, useState } from "react";
import { CloudUpload, Download, History, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { auth } from "@/lib/firebase";
import { restoreCloud } from "@/lib/cloud-store";
import { STRAVA_WORKER } from "@/lib/strava";
import { useAuth } from "@/lib/auth";
import { isIos } from "@/lib/health";

/**
 * Configurações → Conta e dados: the weekly backup the Worker makes on Sunday night (strava-worker/src/backup.ts),
 * kept 13 weeks. Each copy can be downloaded (same file as "Baixar meus dados") or restored over the account.
 */
type Copy = { date: string; at: string; docs: number; bytes: number };
type BackupFile = { app: "forma"; exportedAt: string; data: Record<string, unknown> };

async function call<T>(path: string, body: Record<string, unknown> = {}): Promise<T> {
  const token = await auth().currentUser?.getIdToken();
  if (!token) throw new Error("Entre na sua conta.");
  const res = await fetch(`${STRAVA_WORKER}${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Não foi possível falar com o servidor agora.");
  return data;
}

const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
const size = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);

async function saveFile(file: BackupFile, date: string) {
  const blob = new File([JSON.stringify(file, null, 1)], `forma-backup-${date}.json`, { type: "application/json" });
  // The iPhone's home-screen app has no downloads: the share sheet saves to Arquivos. Android downloads to Downloads.
  if (isIos() && navigator.canShare?.({ files: [blob] })) await navigator.share({ files: [blob], title: "Backup do forma" });
  else {
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: url, download: blob.name }).click();
    URL.revokeObjectURL(url);
  }
}

export function BackupPanel() {
  const { user } = useAuth();
  const [copies, setCopies] = useState<Copy[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<Copy | null>(null);

  const load = () => call<{ copies: Copy[] }>("/backup/list").then((r) => { setCopies(r.copies); setFailed(false); }, () => setFailed(true));
  useEffect(() => { if (user) void load(); }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = async () => {
    setBusy("agora");
    try {
      const { copy } = await call<{ copy: Copy }>("/backup/now");
      toast.success(`Cópia feita: ${copy.docs} registros.`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível fazer a cópia.");
    } finally {
      setBusy(null);
    }
  };

  const download = async (c: Copy) => {
    setBusy(c.date);
    try {
      await saveFile(await call<BackupFile>("/backup/get", { date: c.date }), c.date);
    } catch (error) {
      if ((error as { name?: string })?.name !== "AbortError") toast.error("Não foi possível baixar a cópia.");
    } finally {
      setBusy(null);
    }
  };

  const restore = async (c: Copy) => {
    if (!user) return;
    setBusy(c.date);
    const id = toast.loading("Restaurando…");
    try {
      const file = await call<BackupFile>("/backup/get", { date: c.date });
      const entries = Object.entries(file.data);
      await restoreCloud(user.uid, entries, (done) => toast.loading(`Restaurando… ${done} de ${entries.length}`, { id }));
      toast.success(`Pronto: ${entries.length} registros voltaram para ${dayLabel(c.date)}.`, { id });
    } catch {
      toast.error("A restauração parou no meio. Confira a conexão e tente de novo: o que já voltou fica salvo.", { id });
    } finally {
      setBusy(null);
    }
  };

  const last = copies?.[0];
  return (
    <section className="space-y-4 rounded-2xl surface-card p-6" id="backup">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-xl font-bold">Backup automático</h3>
          <p className="text-sm text-muted-foreground">Todo domingo de madrugada, uma cópia completa da conta fica guardada por 13 semanas.</p>
        </div>
        <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={!!busy} onClick={() => void now()}>
          {busy === "agora" ? <Loader2 className="animate-spin" /> : <CloudUpload />}Fazer cópia agora
        </Button>
      </div>

      {copies === null && !failed && <p className="text-sm text-muted-foreground">Buscando as cópias…</p>}
      {failed && <p className="text-sm text-muted-foreground">Não deu para ver as cópias agora. Tente de novo mais tarde.</p>}
      {copies && !copies.length && <p className="rounded-2xl bg-muted/60 px-4 py-3 text-sm">Ainda não há cópias. A primeira sai no próximo domingo, ou toque em “Fazer cópia agora”.</p>}

      {last && (
        <div className="rounded-2xl bg-coach px-4 py-3 text-on-coach">
          <p className="type-overline opacity-75">Última cópia</p>
          <p className="type-number text-2xl text-reward">{dayLabel(last.date)} · {new Date(last.at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p>
          <p className="text-sm opacity-80">{last.docs} registros · {size(last.bytes)}</p>
        </div>
      )}

      {copies && copies.length > 0 && (
        <ul className="divide-y divide-border rounded-2xl bg-muted/60">
          {copies.map((c) => (
            <li key={c.date} className="flex items-center gap-3 px-4 py-2">
              <History className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 text-sm">
                <b className="block">{dayLabel(c.date)}</b>
                <span className="block text-xs text-muted-foreground">{c.docs} registros · {size(c.bytes)}</span>
              </span>
              <Button type="button" variant="ghost" size="icon" disabled={!!busy} onClick={() => void download(c)} aria-label={`Baixar a cópia de ${dayLabel(c.date)}`} title="Baixar">
                {busy === c.date ? <Loader2 className="animate-spin" /> : <Download />}
              </Button>
              <Button type="button" variant="ghost" size="icon" disabled={!!busy} onClick={() => setRestoring(c)} aria-label={`Restaurar a cópia de ${dayLabel(c.date)}`} title="Restaurar">
                <RotateCcw />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={!!restoring} onOpenChange={(open) => !open && setRestoring(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restaurar a cópia de {restoring ? dayLabel(restoring.date) : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              Tudo o que estava na conta nesse dia volta como era: refeições, pesagens, treinos, corridas e fotos. O que você registrou depois dele, nos mesmos meses, é substituído. Baixe uma cópia de hoje antes, se quiser guardar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const c = restoring; setRestoring(null); if (c) void restore(c); }}>Restaurar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
