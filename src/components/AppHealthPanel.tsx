import { useEffect, useState } from "react";
import { AlertTriangle, Bug, CheckCircle2, Loader2, ShieldCheck, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { appCheckStatus } from "@/lib/firebase";
import { clearErrors, listErrors, type ReportedError } from "@/lib/error-report";

const KIND: Record<string, string> = { app: "App", salvar: "Ao salvar", ia: "IA", tela: "Tela" };
const when = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Configurações → Sobre o app: whether the AI goes out verified (App Check) on this device. */
export function AiShield() {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof appCheckStatus>> | null>(null);
  useEffect(() => { void appCheckStatus().then(setStatus); }, []);
  return (
    <section className="space-y-2 rounded-2xl surface-card p-6" aria-live="polite">
      <div className="flex items-center gap-3">
        {status === null ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : status.ok ? <ShieldCheck className="h-6 w-6 text-success-text" /> : <ShieldAlert className="h-6 w-6 text-warning-text" />}
        <h3 className="min-w-0 flex-1 text-xl font-bold">{status === null ? "Conferindo a proteção da IA…" : status.ok ? "IA protegida" : "IA sem verificação"}</h3>
        <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">App Check</span>
      </div>
      <p className="text-sm text-muted-foreground">
        {status === null || status.ok
          ? "Só o app forma consegue usar a IA da sua conta: cada pedido sai com a prova de que veio daqui."
          : `Este aparelho não conseguiu a prova do App Check (${status.reason}). Os pedidos à IA podem ser recusados; se continuar, me avise.`}
      </p>
    </section>
  );
}

/** Configurações → Sobre o app: the errors the app reported in the last 30 days (src/lib/error-report.ts). */
export function ErrorsPanel() {
  const [errors, setErrors] = useState<ReportedError[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => listErrors().then((e) => { setErrors(e); setFailed(false); }, () => setFailed(true));
  useEffect(() => { void load(); }, []);
  const clear = async () => {
    setBusy(true);
    try { await clearErrors(); setErrors([]); toast.success("Lista de erros limpa."); } catch { toast.error("Não foi possível limpar agora."); } finally { setBusy(false); }
  };
  const ai = errors?.filter((e) => e.kind === "ia" && Date.now() - e.last < 7 * 86400_000).reduce((s, e) => s + e.count, 0) ?? 0;
  return (
    <section id="erros" className="space-y-3 rounded-2xl surface-card p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-xl font-bold"><Bug className="h-5 w-5" aria-hidden />Erros do app</h3>
          <p className="text-sm text-muted-foreground">O que deu errado nos últimos 30 dias. O primeiro de cada tipo chega como notificação.</p>
        </div>
        {!!errors?.length && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void clear()}><Trash2 />Limpar</Button>
        )}
      </div>
      {errors === null && !failed && <p className="text-sm text-muted-foreground">Buscando…</p>}
      {failed && <p className="text-sm text-muted-foreground">Não deu para ver os erros agora.</p>}
      {errors && (
        <dl className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-muted px-3 py-2"><dt className="text-xs text-muted-foreground">Tipos de erro</dt><dd className="type-number text-xl">{errors.length}</dd></div>
          <div className="rounded-2xl bg-muted px-3 py-2"><dt className="text-xs text-muted-foreground">IA recusada (7 dias)</dt><dd className="type-number text-xl">{ai}</dd></div>
        </dl>
      )}
      {errors && !errors.length && (
        <p className="flex items-center gap-2 rounded-2xl bg-brand-soft px-4 py-3 text-sm font-semibold"><CheckCircle2 className="h-4 w-4" aria-hidden />Nenhum erro nos últimos 30 dias.</p>
      )}
      {!!errors?.length && (
        <ul className="space-y-2">
          {errors.slice(0, 30).map((e) => (
            <li key={`${e.email}${e.message}${e.first}`} className="rounded-2xl bg-muted/60 px-4 py-3 text-sm">
              <details>
                <summary className="flex cursor-pointer items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold">{e.message}</span>
                    <span className="block text-xs text-muted-foreground">{KIND[e.kind] ?? e.kind} · {e.route} · {e.count}× · último {when(e.last)}</span>
                  </span>
                </summary>
                {e.stack && <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-card p-2 text-[11px] leading-snug text-muted-foreground">{e.stack}</pre>}
                <p className="mt-1 text-xs text-muted-foreground">{e.email} · desde {when(e.first)}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
