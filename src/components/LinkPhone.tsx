import { useEffect, useState } from "react";
import { Check, HeartPulse } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { appUrl, keyFromHash } from "@/lib/android-app";
import { useAuth } from "@/lib/auth";
import { linkHealthKey } from "@/lib/health";

/**
 * Opened by the Android app (`/configuracoes#ligar=<key>`): confirms that this phone's Health Connect goes to the
 * signed-in account. Nothing is linked without the tap, since any page could open this address.
 */
export function LinkPhone() {
  const { user } = useAuth();
  const [key, setKey] = useState<string | null>(null);
  const [state, setState] = useState<"ask" | "busy" | "done">("ask");
  useEffect(() => {
    const read = () => {
      const found = keyFromHash(window.location.hash);
      if (!found) return;
      setKey(found);
      setState("ask");
      // Out of the address and the history as soon as it is read.
      window.history.replaceState(window.history.state, "", window.location.pathname);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  if (!key) return null;

  const confirm = async () => {
    setState("busy");
    try {
      await linkHealthKey(key);
      setState("done");
    } catch (error) {
      setState("ask");
      toast.error(error instanceof Error ? error.message : "Não foi possível ligar. Tente de novo.");
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-brand-line bg-brand-soft p-6" aria-live="polite">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">{state === "done" ? <Check className="h-5 w-5" /> : <HeartPulse className="h-5 w-5" />}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold">{state === "done" ? "Conta confirmada" : "Ligar a Mi Band a esta conta?"}</h2>
          <p className="mt-0.5 break-words text-sm text-muted-foreground">
            {state === "done"
              ? "Volte para enviar o último mês. O HC Webhook não envia mais: pode desinstalar."
              : <>Sono, passos, batimentos e treinos deste celular vão entrar em <b>{user?.email}</b>. A chave do HC Webhook deixa de valer.</>}
          </p>
        </div>
      </div>
      {state === "done" ? (
        <Button asChild className="min-h-11 w-full rounded-full"><a href={appUrl("saude")} onClick={() => setKey(null)}>Voltar e enviar</a></Button>
      ) : (
        <div className="flex gap-2">
          <Button type="button" loading={state === "busy"} onClick={() => void confirm()} className="min-h-11 flex-1 rounded-full">Confirmar</Button>
          <Button type="button" variant="outline" disabled={state === "busy"} onClick={() => setKey(null)} className="min-h-11 flex-1 rounded-full">Agora não</Button>
        </div>
      )}
    </section>
  );
}
