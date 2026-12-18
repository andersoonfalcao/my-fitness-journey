import { useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { disconnectStrava, startStravaConnect, STRAVA_LOGIN_URL, STRAVA_LOGOUT_URL, stravaStatus, syncStrava } from "@/lib/strava";

/** Configurações: connect, sync or disconnect the user's own Strava account. */
export function StravaCard() {
  const uid = useAuth().user?.uid;
  const [status, setStatus] = useState<{ connected: boolean; athlete?: { name: string } } | null>(null);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    stravaStatus().then(setStatus, () => setStatus({ connected: false }));
  }, []);

  const sync = async () => {
    if (!uid) return;
    setBusy(true);
    try {
      const added = await syncStrava(uid, true);
      toast.success(added === null ? "O Strava foi desconectado; conecte de novo." : `${added} atividade(s) nova(s) importada(s).`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao sincronizar.");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!confirm("Desconectar o Strava? As atividades já importadas continuam no histórico.")) return;
    setBusy(true);
    try {
      setStatus(await disconnectStrava());
      toast.success("Strava desconectado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao desconectar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl surface-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold"><StravaLogo />Strava</h2>
          <p className="text-sm text-muted-foreground">
            {status === null
              ? "Verificando…"
              : status.connected
                ? `Conectado${status.athlete?.name ? ` como ${status.athlete.name}` : ""}. Corridas, pedais e outras atividades aparecem em Treinos e no fechamento do dia.`
                : "Traga suas corridas, pedais e outras atividades para o app (somente leitura)."}
          </p>
        </div>
        {status?.connected ? (
          <div className="flex gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void sync()} className="rounded-full">
              {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}Sincronizar
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void disconnect()} className="rounded-full text-muted-foreground">Desconectar</Button>
          </div>
        ) : (
          <Button type="button" disabled={status === null} onClick={startStravaConnect} className="rounded-full bg-strava text-white hover:bg-strava/90">
            Conectar ao Strava
          </Button>
        )}
      </div>
      {status !== null && !choosing && (
        <button type="button" onClick={() => setChoosing(true)} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          <UserRound className="h-4 w-4" />
          {status.connected ? "Trocar de conta do Strava" : "Escolher outra conta do Strava"}
        </button>
      )}
      {choosing && <ChooseAccount onClose={() => setChoosing(false)} />}
    </section>
  );
}

/**
 * Strava's authorization page has no "use another account" option: it connects whoever is signed in on strava.com
 * in this browser. These steps sign out there and in with the account the user wants, then connect.
 */
function ChooseAccount({ onClose }: { onClose: () => void }) {
  const open = (url: string) => window.open(url, "_blank", "noopener");
  const steps = [
    { title: "Saia da conta que está aberta", text: "Abre o Strava numa aba nova e sai da conta atual. Se ainda aparecer logado, toque na foto e em Sair.", action: <Button type="button" variant="secondary" size="sm" className="rounded-full" onClick={() => open(STRAVA_LOGOUT_URL)}><ExternalLink />Sair do Strava</Button> },
    { title: "Entre com a conta que você quer", text: "Na mesma aba, faça login com o e-mail, Google ou Apple da conta certa.", action: <Button type="button" variant="secondary" size="sm" className="rounded-full" onClick={() => open(STRAVA_LOGIN_URL)}><ExternalLink />Entrar no Strava</Button> },
    { title: "Volte aqui e conecte", text: "A tela do Strava mostra o nome da conta antes de autorizar: confira e toque em Autorizar.", action: <Button type="button" size="sm" className="rounded-full bg-strava text-white hover:bg-strava/90" onClick={startStravaConnect}>Conectar ao Strava</Button> },
  ];
  return (
    <div className="mt-4 rounded-xl border border-border/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold">Conectar outra conta</p>
        <button type="button" onClick={onClose} className="text-sm text-muted-foreground hover:text-foreground">Fechar</button>
      </div>
      <ol className="mt-3 space-y-4">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold">{i + 1}</span>
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-medium">{step.title}</p>
              <p className="text-xs text-muted-foreground">{step.text}</p>
              {step.action}
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs text-muted-foreground">Se o celular abrir o app do Strava em vez do navegador, troque a conta no app (Você → Configurações → Sair) e depois toque em Conectar.</p>
    </div>
  );
}

function StravaLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="h-5 w-5" fill="var(--brand-strava)">
      <path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169" />
    </svg>
  );
}
