import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { chromeIntentUrl, isInstalled, nonChromeAndroid, useInstallPrompt } from "@/lib/install";

const DISMISSED_KEY = "forma.install.dismissed";

/**
 * Android only, while forma runs in a browser tab: install it as an app (own icon, full screen, notifications with
 * the app closed, the icon's long-press shortcuts). In Mi Browser and other browsers it first sends the page to
 * Chrome. `dismissable` (Avisos) adds an X; Configurações keeps it until installed.
 */
export function InstallCard({ dismissable = false }: { dismissable?: boolean }) {
  const { canInstall, install } = useInstallPrompt();
  const [show, setShow] = useState(false);
  const [otherBrowser, setOtherBrowser] = useState(false);
  useEffect(() => {
    if (!/Android/i.test(navigator.userAgent) || isInstalled()) return;
    if (dismissable && localStorage.getItem(DISMISSED_KEY) === "1") return;
    setOtherBrowser(nonChromeAndroid());
    setShow(true);
  }, [dismissable]);
  if (!show) return null;

  const run = async () => {
    if (await install()) toast.success("Pronto: o forma está na tela inicial.");
  };
  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, "1");
    setShow(false);
  };

  return (
    <div role="status" className="flex items-center gap-3 rounded-2xl border border-brand-line bg-brand-soft py-2 pl-4 pr-2">
      <Download className="h-5 w-5 shrink-0 text-accent" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">{otherBrowser ? "Abra o forma no Chrome" : "Instale o forma no celular"}</p>
        <p className="text-xs text-muted-foreground">
          {otherBrowser
            ? "Neste navegador as notificações e a instalação falham. No Chrome, o forma vira app com ícone próprio."
            : canInstall
              ? "Ícone na tela inicial, tela cheia, avisos com o app fechado e atalhos ao segurar o ícone."
              : "No Chrome: menu ⋮ → Adicionar à tela inicial → Instalar."}
        </p>
      </div>
      {otherBrowser ? (
        <Button asChild className="min-h-11 shrink-0 rounded-full bg-accent px-4 text-accent-foreground hover:bg-accent/90">
          <a href={chromeIntentUrl()}>Abrir</a>
        </Button>
      ) : canInstall && (
        <Button type="button" onClick={() => void run()} className="min-h-11 shrink-0 rounded-full bg-accent px-4 text-accent-foreground hover:bg-accent/90">
          Instalar
        </Button>
      )}
      {dismissable && (
        <button type="button" onClick={dismiss} aria-label="Dispensar aviso" className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground">
          <X className="h-5 w-5" />
        </button>
      )}
    </div>
  );
}
