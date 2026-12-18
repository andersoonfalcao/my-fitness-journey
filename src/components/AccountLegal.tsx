import { useState } from "react";
import { FileText, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteMyAccount, SignInAgain } from "@/lib/account";
import { logout } from "@/lib/auth";

export const LEGAL_UPDATED = "12/12/2026";

/** Terms of use and privacy, in plain words: what is kept, where, for how long, and the person's rights (LGPD). */
export function LegalText() {
  const h = "mt-5 font-display text-base font-bold";
  return (
    <div className="text-sm leading-relaxed">
      <p className="text-muted-foreground">Atualizado em {LEGAL_UPDATED}.</p>
      <h3 className={h}>Termos de uso</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        <li>O forma é um app pessoal de treino e alimentação, com acesso só por convite. Usar o app é aceitar estes termos.</li>
        <li>Treinos, cardápios, metas e respostas do coach são orientações gerais, calculadas a partir dos seus registros e de estudos publicados. Eles não substituem médico, nutricionista ou educador físico. Com dor, lesão ou qualquer sintoma, pare e procure um profissional.</li>
        <li>As respostas da IA podem errar. Confira antes de seguir, principalmente as quantidades de comida e as cargas.</li>
        <li>O app pode mudar ou sair do ar. Use "Baixar meus dados" sempre que quiser ter uma cópia sua.</li>
      </ul>
      <h3 className={h}>O que o app guarda</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        <li><b>Conta:</b> o seu e-mail e o login (Google ou senha).</li>
        <li><b>Os seus registros:</b> perfil (idade, altura, peso, meta), treinos e cargas, cardio, corridas, comida, água, suplementos, jejum, peso, medidas, bioimpedância, fotos de progresso e a conversa com o coach.</li>
        <li><b>Saúde (opcional):</b> se você ligar o envio do celular (HC Webhook no Android ou o atalho do iPhone), o app recebe passos, sono, batimento em repouso, HRV, energia ativa e VO2 máx.</li>
        <li><b>Conexões (opcionais):</b> com o Strava, as suas atividades; com o Spotify, só o que está tocando e as suas playlists, para controlar a música.</li>
      </ul>
      <h3 className={h}>Onde fica e por quanto tempo</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        <li>Os registros ficam no Firebase (Google) e só a sua conta lê e escreve neles. O servidor do app (Cloudflare) guarda os acessos do Strava, as inscrições de notificação, a chave do atalho de Saúde, as cópias de segurança semanais (por 13 semanas) e os erros do app (por 30 dias).</li>
        <li>Para responder, a IA (Google Gemini, pelo Firebase) recebe os números necessários à pergunta. Esses dados não são usados para anúncios.</li>
        <li>Os vídeos dos exercícios vêm do wger.de, e as fotos vêm do free-exercise-db. Eles não recebem nenhum dado seu.</li>
        <li>Nada é vendido nem compartilhado para publicidade. O app não tem anúncios nem rastreadores.</li>
      </ul>
      <h3 className={h}>Os seus direitos (LGPD)</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        <li><b>Ver e levar:</b> você pode baixar todos os seus dados em Configurações → Conta e dados.</li>
        <li><b>Corrigir:</b> tudo pode ser editado no próprio app.</li>
        <li><b>Apagar:</b> "Excluir minha conta" apaga tudo de uma vez: os registros, as cópias, as conexões e o acesso. As conexões do Strava e do Spotify podem ser desligadas a qualquer momento.</li>
        <li>Dúvidas ou pedidos: fale com quem convidou você para o app.</li>
      </ul>
    </div>
  );
}

/** The link that opens the terms and privacy (Configurações → Sobre, and the sign-in screen). */
export function LegalLink({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`inline-flex min-h-11 items-center gap-1.5 font-semibold underline-offset-4 hover:underline ${className}`}>
        <FileText className="h-4 w-4" aria-hidden />Termos de uso e privacidade
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-lg">
          <DialogTitle className="pr-8 text-xl">Termos de uso e privacidade</DialogTitle>
          <LegalText />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Configurações → Conta e dados: delete the account for good, after typing EXCLUIR. */
export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const run = async () => {
    setAgain(false);
    try {
      await deleteMyAccount(setStep);
      toast.success("Conta excluída. Até mais!");
    } catch (e) {
      setStep(null);
      if (e instanceof SignInAgain) { setAgain(true); return; }
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir agora.");
    }
  };
  return (
    <section className="rounded-2xl border border-destructive/30 p-5 sm:p-6">
      <h3 className="type-h3">Excluir minha conta</h3>
      <p className="mt-1 text-sm text-muted-foreground">Apaga para sempre os seus registros, fotos, cópias de segurança e conexões (Strava, Saúde, notificações) e o seu acesso. Antes, se quiser, baixe os seus dados acima.</p>
      <Button type="button" variant="outline" onClick={() => { setOpen(true); setTyped(""); setAgain(false); }} className="mt-3 border-destructive/40 text-destructive"><Trash2 />Excluir minha conta</Button>
      <Dialog open={open} onOpenChange={(o) => { if (!step) setOpen(o); }}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle className="pr-8 text-xl">Excluir a conta para sempre?</DialogTitle>
          {step ? (
            <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{step}</p>
          ) : again ? (
            <>
              <p className="text-sm">Por segurança, o Firebase só exclui uma conta logo depois de um login. Saia, entre de novo e volte em Configurações → Conta e dados para excluir.</p>
              <Button type="button" onClick={() => void logout()}>Sair e entrar de novo</Button>
            </>
          ) : (
            <>
              <p className="text-sm">Isso não pode ser desfeito. Todos os treinos, refeições, pesos, fotos e conversas vão embora, e o seu acesso também.</p>
              <label className="text-sm font-semibold" htmlFor="confirm-delete">Para confirmar, digite EXCLUIR</label>
              <Input id="confirm-delete" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" className="h-11" />
              <Button type="button" disabled={typed.trim().toUpperCase() !== "EXCLUIR"} onClick={() => void run()} className="bg-destructive text-white hover:bg-destructive/90"><Trash2 />Excluir para sempre</Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
