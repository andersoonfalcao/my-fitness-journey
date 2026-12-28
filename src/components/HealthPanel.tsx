import { useEffect, useState } from "react";
import { Check, Copy, HeartPulse, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { today, useLocal } from "@/lib/store";
import { appUrl, useAndroidApp } from "@/lib/android-app";
import { createHealthKey, DEFAULT_STEPS_GOAL, HC_WEBHOOK_RELEASES, HEALTH_INGEST_URL, healthLast, healthStatus, type HealthLast, isIos, revokeHealthKey, STEPS_GOAL_KEY, useLastHealthSend } from "@/lib/health";

type Phone = "android" | "iphone";

/**
 * Configurações: the personal key and how to send the Mi Band's data. Android (Health Connect through the HC Webhook
 * app) is the default; an iPhone opens on the Shortcut steps. Both use the same key and address.
 */
export function HealthPanel() {
  // Inside the Android app the phone reads Health Connect itself: no key to copy.
  const native = useAndroidApp();
  return native ? <NativeHealth /> : <KeyHealth />;
}

function KeyHealth() {
  const [phone, setPhone] = useState<Phone>("android");
  useEffect(() => { if (isIos()) setPhone("iphone"); }, []);
  const [status, setStatus] = useState<{ hasKey: boolean } | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const last = useLastHealthSend(today());

  useEffect(() => {
    healthStatus().then(setStatus, () => setStatus({ hasKey: false }));
  }, []);

  const make = async () => {
    if (status?.hasKey && !confirm("Gerar uma chave nova? A atual para de funcionar e o HC Webhook (ou o atalho do iPhone) precisa receber a nova.")) return;
    setBusy(true);
    try {
      setKey((await createHealthKey()).key);
      setStatus({ hasKey: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar a chave.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!confirm("Desligar a chave? O celular para de enviar até você gerar outra. Os dados já recebidos continuam.")) return;
    setBusy(true);
    try {
      await revokeHealthKey();
      setKey(null);
      setStatus({ hasKey: false });
      toast.success("Chave desligada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível desligar a chave.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl surface-card p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent"><HeartPulse className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold">Saúde do celular</h2>
            <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${status?.hasKey ? "bg-success/15 text-success-text" : "bg-muted text-muted-foreground"}`}>
              {status === null ? "…" : status.hasKey ? "Ligada" : "Desligada"}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Sono, passos, distância, energia ativa e batimento em repouso da sua Mi Band. No Android, o Mi Fitness grava no Health Connect e o app HC Webhook envia ao forma.
          </p>
          {last > 0 && <p className="mt-1 text-xs font-semibold">Último envio: {new Date(last).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>}
        </div>
      </div>

      {key ? (
        <div className="space-y-2 rounded-2xl border border-brand-line bg-brand-soft p-4">
          <p className="text-sm font-semibold">Sua chave (aparece só agora; copie para o {phone === "android" ? "HC Webhook" : "atalho"}):</p>
          <CopyField label="Endereço (URL do webhook)" value={HEALTH_INGEST_URL} />
          <CopyField label="Valor do cabeçalho Authorization (já com Bearer)" value={`Bearer ${key}`} />
        </div>
      ) : (
        <Button type="button" disabled={busy || status === null} onClick={() => void make()} className="min-h-11 w-full rounded-full bg-accent text-accent-foreground hover:bg-accent/90">
          {busy ? <Loader2 className="animate-spin" /> : <KeyRound />}{status?.hasKey ? "Gerar chave nova" : "Gerar chave"}
        </Button>
      )}

      <StepsGoal />

      <div role="radiogroup" aria-label="Seu celular" className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1 text-sm font-semibold">
        {([["android", "Android"], ["iphone", "iPhone"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={phone === id} onClick={() => setPhone(id)}
            className={`min-h-11 rounded-full ${phone === id ? "bg-card shadow-sm" : "text-muted-foreground"}`}>{label}</button>
        ))}
      </div>

      {phone === "android" ? <AndroidSetup last={last} /> : <IphoneSetup last={last} />}

      {status?.hasKey && !key && (
        <button type="button" onClick={() => void revoke()} disabled={busy} className="text-sm font-semibold text-muted-foreground underline-offset-4 hover:underline">
          Desligar a chave
        </button>
      )}
    </section>
  );
}

function StepsGoal() {
  const [stepsGoal, setStepsGoal] = useLocal<number>(STEPS_GOAL_KEY, DEFAULT_STEPS_GOAL);
  // Typed freely and saved on leaving the field, so clearing it to type a new number doesn't fight back.
  const [stepsDraft, setStepsDraft] = useState<string | null>(null);
  return (
    <label className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-muted/60 px-4 py-3">
      <span className="min-w-0">
        <span className="block text-sm font-semibold">Meta de passos por dia</span>
        <span className="block text-xs text-muted-foreground">Aparece no quadro da Mi Band, na tela Hoje</span>
      </span>
      <input type="number" inputMode="numeric" min={1000} max={50000} step={500} value={stepsDraft ?? stepsGoal}
        onChange={(e) => setStepsDraft(e.target.value)}
        onBlur={() => { const n = Number(stepsDraft); if (stepsDraft !== null && n >= 1000 && n <= 50000) setStepsGoal(Math.round(n)); setStepsDraft(null); }}
        className="w-28 rounded-xl border border-input bg-card px-3 py-2 text-center tabular-nums" />
    </label>
  );
}

/** Inside the Android app: its own screen asks for the permissions, shows the last send and sends on demand. */
function NativeHealth() {
  const last = useLastHealthSend(today());
  return (
    <section className="space-y-4 rounded-2xl surface-card p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent"><HeartPulse className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold">Mi Band</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">O forma lê direto do Saúde Connect o que o Mi Fitness grava: sono, passos, calorias, batimentos e treinos.</p>
          {last > 0 && <p className="mt-1 text-xs font-semibold">Último envio: {new Date(last).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>}
        </div>
      </div>
      <Button asChild className="min-h-11 w-full rounded-full bg-accent text-accent-foreground hover:bg-accent/90">
        <a href={appUrl("saude")}>{last > 0 ? "Ver ou enviar agora" : "Ligar a Mi Band"}</a>
      </Button>
      <StepsGoal />
      <LastSend />
    </section>
  );
}

/** The iPhone Shortcut (Health app), as it was before the move to Android. */
function IphoneSetup({ last }: { last: number }) {
  return (
    <>
      <AutoSend last={last} />

      <details className="rounded-2xl bg-muted/60 px-4 py-3 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Como montar o atalho</summary>
        <p className="mt-2 text-xs text-muted-foreground">No app Atalhos, cada “Obter Detalhes” e cada “Encontrar Amostras” vira uma variável com o nome indicado (toque no resultado → Renomear). Os nomes em azul no corpo JSON precisam ser escritos exatamente assim.</p>
        <ol className="mt-3 list-decimal space-y-3 pl-5 leading-snug">
          <li>No app <b>Atalhos</b>, toque em <b>+</b> e dê o nome <b>forma Saúde</b> (com esse nome: o botão de atualizar do forma procura por ele).</li>
          <li><b>Passos.</b> Adicione <b>Encontrar Amostras de Saúde</b>: tipo <b>Passos</b>, filtro <b>Data de Início é hoje</b>, sem agrupar nem somar. Depois, quatro vezes <b>Obter Detalhes de Amostras de Saúde</b> sobre esse resultado: <b>Valor</b> → <i>passosValor</i>, <b>Data de Início</b> → <i>passosInicio</i>, <b>Data de Fim</b> → <i>passosFim</i>, <b>Fonte</b> → <i>passosFonte</i>.</li>
          <li><b>Energia e distância.</b> Repita o passo 2 para <b>Energia Ativa</b> (<i>energiaValor</i>, <i>energiaInicio</i>, <i>energiaFim</i>, <i>energiaFonte</i>) e para <b>Distância de Caminhada + Corrida</b> (<i>distValor</i>, <i>distInicio</i>, <i>distFim</i>, <i>distFonte</i>).</li>
          <li><b>Batimentos.</b> <b>Encontrar Amostras de Saúde</b>: <b>Frequência Cardíaca</b>, filtro <b>Data de Início está no último 1 dia</b>, sem limite → <i>batimentos</i>.</li>
          <li><b>Sono.</b> <b>Encontrar Amostras de Saúde</b>: <b>Análise do Sono</b>, filtro <b>Data de Fim está no último 1 dia</b> (é a Data de <b>Fim</b>: o sono começa ontem à noite), sem limite, sem agrupar. Depois, cinco vezes <b>Obter Detalhes de Amostras de Saúde</b> sobre <b>esse mesmo resultado</b>: <b>Valor</b> → <i>sonoTipo</i>, <b>Data de Início</b> → <i>sonoInicio</i>, <b>Data de Fim</b> → <i>sonoFim</i>, <b>Fonte</b> → <i>sonoFonte</i>, <b>Duração</b> → <i>sonoDuracao</i> (o Mi Fitness grava as fases sem horário; o tempo vem da duração). Conta a noite que terminou entre 12h de ontem e 12h de hoje, só as fases de sono (Dormindo, Essencial, Profundo, REM); se mais de um app gravou a noite, vale o Mi Fitness.</li>
          <li><b>HRV.</b> <b>Encontrar Amostras de Saúde</b>: <b>Variabilidade da Frequência Cardíaca</b>, filtro <b>Data de Início está no último 1 dia</b>, sem limite. Depois, duas vezes <b>Obter Detalhes de Amostras de Saúde</b>: <b>Valor</b> → <i>hrvValor</i>, <b>Data de Início</b> → <i>hrvInicio</i>. Vale a média da noite (18h de ontem às 12h de hoje) e entra na prontidão da tela Hoje.</li>
          <li><b>VO2 máx.</b> <b>Encontrar Amostras de Saúde</b>: <b>Preparo Cardiovascular</b>, ordenar por <b>Data de Início</b>, <b>mais recente primeiro</b>, limite <b>1</b> → <i>vo2</i>.</li>
          <li><b>Envio.</b> <b>Obter Conteúdo do URL</b> com o <b>Endereço</b> acima, Método <b>POST</b>, Cabeçalho <b>Authorization</b> = o <b>Valor do cabeçalho</b> copiado acima, colado inteiro (já começa com <b>Bearer</b>; cada chave nova invalida a anterior). Corpo da requisição <b>JSON</b>, todos os campos do tipo <b>Texto</b>:
            <ul className="mt-1.5 grid gap-x-3 gap-y-0.5 font-mono text-xs sm:grid-cols-2">
              {([["stepValues", "passosValor"], ["stepStarts", "passosInicio"], ["stepEnds", "passosFim"], ["stepSources", "passosFonte"], ["kcalValues", "energiaValor"], ["kcalStarts", "energiaInicio"], ["kcalEnds", "energiaFim"], ["kcalSources", "energiaFonte"], ["distValues", "distValor"], ["distStarts", "distInicio"], ["distEnds", "distFim"], ["distSources", "distFonte"], ["heartRates", "batimentos"], ["sleepValues", "sonoTipo"], ["sleepStarts", "sonoInicio"], ["sleepEnds", "sonoFim"], ["sleepSources", "sonoFonte"], ["sleepDurations", "sonoDuracao"], ["hrvValues", "hrvValor"], ["hrvStarts", "hrvInicio"], ["vo2max", "vo2"]] as const).map(([field, variable]) => (
                <li key={field}><span className="text-info-text">{field}</span> = {variable}</li>
              ))}
            </ul>
          </li>
          <li><b>Resultado.</b> Termine com <b>Mostrar Resultado</b> (o Conteúdo do URL). Rode uma vez e permita todos os acessos ao Saúde: deve aparecer “forma recebeu: sono …, passos …”.</li>
          <li><b>Automação.</b> Em <b>Automação</b> → <b>+</b> → <b>App</b> → <b>Mi Fitness</b> → <b>É Aberto</b> → <b>Executar Imediatamente</b> → atalho <b>forma Saúde</b>. Ele roda sempre que a Mi Band sincroniza, com o iPhone desbloqueado.</li>
          <li>Para mandar na hora, toque no botão de atualizar ao lado do calendário, no topo do forma.</li>
        </ol>
      </details>

      <details className="rounded-2xl bg-muted/60 px-4 py-3 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">O sono não chega?</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5 leading-snug">
          <li><b>O app da pulseira grava o sono no Saúde?</b> App <b>Saúde</b> → foto do perfil → <b>Apps</b> → <b>Mi Fitness</b>: <b>Sono</b> ligado. No Mi Fitness, a conexão com o Apple Saúde (em Perfil) também precisa estar com o Sono ligado. Confira em Saúde → Navegar → Sono se a noite de hoje aparece lá.</li>
          <li><b>O atalho pode ler o sono?</b> <b>Ajustes</b> do iPhone → <b>Saúde</b> → <b>Acesso a Dados e Dispositivos</b> → <b>Atalhos</b>: <b>Análise do Sono</b> ligado. Quando o atalho foi criado, esse acesso pode ter ficado negado sem aviso.</li>
          <li><b>O filtro está certo?</b> No passo do sono, o filtro é <b>Data de Fim</b> no último 1 dia. “Data de Início é hoje” perde o sono que começou ontem à noite.</li>
          <li><b>As quatro variáveis vêm do mesmo resultado?</b> sonoTipo, sonoInicio, sonoFim e sonoFonte saem do mesmo “Encontrar Amostras” de Análise do Sono, e no JSON os nomes são <i>sleepValues</i>, <i>sleepStarts</i>, <i>sleepEnds</i> e <i>sleepSources</i>.</li>
          <li><b>Sincronizou antes?</b> Abra o app da pulseira e espere sincronizar; só então o sono da noite entra no Saúde. Rode o atalho de novo.</li>
          <li>A mensagem que o atalho mostra no fim traz uma linha “sono: …” com o total, a fonte usada e o horário (por exemplo “sono: 6h05 dormindo (Mi Fitness · 23:47–06:12 · 9 fases)”), ou o motivo de o sono não ter entrado.</li>
        </ol>
      </details>
    </>
  );
}

/**
 * Android (HyperOS on the Poco X8 Pro Max): Mi Fitness → Health Connect → HC Webhook → the Worker. HC Webhook syncs
 * at fixed times by itself (AlarmManager), so the automation lives there; HyperOS must be told not to stop it.
 */
function AndroidSetup({ last }: { last: number }) {
  const hours = last ? (Date.now() - last) / 3_600_000 : null;
  const ok = hours !== null && hours < 16;
  return (
    <>
      <div className={`space-y-3 rounded-2xl px-4 py-3 text-sm ${ok ? "border border-brand-line bg-brand-soft" : "bg-muted/60"}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold">Envio automático</p>
            <p className="text-xs text-muted-foreground">O HC Webhook envia sozinho nos horários agendados, sem abrir o forma.</p>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${ok ? "bg-reward text-on-reward" : "bg-surface-3"}`}>{ok ? "Em dia" : hours === null ? "Nunca enviou" : "Atrasado"}</span>
        </div>
        <dl className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-card px-3 py-2"><dt className="text-xs text-muted-foreground">07:00</dt><dd className="font-semibold">sono da noite</dd></div>
          <div className="rounded-xl bg-card px-3 py-2"><dt className="text-xs text-muted-foreground">22:00</dt><dd className="font-semibold">passos do dia</dd></div>
        </dl>
      </div>

      <LastSend />

      <details className="rounded-2xl bg-muted/60 px-4 py-3 text-sm" open={!last}>
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Como ligar no Android (5 minutos)</summary>
        <ol className="mt-3 list-decimal space-y-3 pl-5 leading-snug">
          <li><b>Mi Fitness → Health Connect.</b> No <b>Mi Fitness</b>, abra <b>Perfil</b> → engrenagem → <b>Health Connect</b> e permita tudo (passos, distância, calorias, sono, batimentos). A cada sincronização da Mi Band os dados vão para o Health Connect.</li>
          <li><b>Instale o HC Webhook de graça.</b> Na Play Store ele é pago, mas o mesmo app sai de graça no site do autor: <a href={HC_WEBHOOK_RELEASES} target="_blank" rel="noreferrer" className="font-semibold text-info-text underline underline-offset-4">abrir a página de versões</a>, toque no arquivo <b>.apk</b> em <b>Assets</b>, abra o download e permita que o Chrome instale apps (<b>Instalar apps desconhecidos</b>). Para receber as atualizações sozinho, use o app grátis <b>Obtainium</b> com o endereço github.com/mcnaveen/health-connect-webhook.</li>
          <li><b>Tipos de dados.</b> Ligue <b>Passos</b>, <b>Distância</b>, <b>Calorias ativas</b>, <b>Sono</b>, <b>Frequência cardíaca</b>, <b>FC em repouso</b>, <b>Variabilidade da FC</b>, <b>VO2 máx</b> e <b>Exercício</b> (os treinos da pulseira), e conceda as permissões quando o Health Connect pedir. Deixe a resolução como vem: passos, distância e calorias em <b>Diário</b>.</li>
          <li><b>Webhook.</b> Em <b>URLs de webhook</b>, adicione o <b>Endereço</b> acima. Em <b>Editar cabeçalhos</b>, nome <b>Authorization</b> e valor = o <b>Valor do cabeçalho</b> copiado acima (já começa com <b>Bearer</b>; cada chave nova invalida a anterior). Formato <b>JSON</b>.</li>
          <li><b>Calorias.</b> Em <b>O que sincronizar</b>, abra <b>Total de calorias</b> e escolha a resolução <b>Diário</b>. O Mi Fitness grava só o total do dia no Health Connect; o forma tira dele o gasto em repouso para chegar às calorias ativas. As calorias de cada treino vêm do batimento médio dele.</li>
          <li><b>Horário.</b> Em <b>Quando sincronizar</b>, escolha <b>Agendado</b> com <b>07:00</b> e <b>22:00</b>. Nas configurações do app, carimbo de data em <b>Hora local</b>.</li>
          <li><b>Teste.</b> Toque em <b>Sincronizar agora</b>. No registro do webhook deve aparecer 200 e “forma recebeu” com a data, o sono e os passos.</li>
          <li><b>Na hora que quiser.</b> Segure a tela inicial → <b>Widgets</b> → <b>HC Webhook</b>, ou adicione o bloco do <b>HC Webhook</b> nos atalhos rápidos (deslize a barra de cima). Um toque envia na hora.</li>
        </ol>
      </details>

      <details className="rounded-2xl bg-muted/60 px-4 py-3 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">O HyperOS para o envio?</summary>
        <p className="mt-2 text-xs text-muted-foreground">O HyperOS fecha apps em segundo plano para poupar bateria. Faça isto para o <b>HC Webhook</b> e para o <b>Mi Fitness</b>:</p>
        <ol className="mt-2 list-decimal space-y-2 pl-5 leading-snug">
          <li>Segure o ícone → <b>Informações do app</b> → <b>Economia de bateria</b> → <b>Sem restrições</b>.</li>
          <li>Na mesma tela, ligue <b>Início automático</b>.</li>
          <li>Em <b>Apps recentes</b>, puxe o card do app para baixo para travar (cadeado) e ele não ser fechado ao limpar.</li>
          <li>O sono só chega depois que a Mi Band sincroniza com o Mi Fitness: abra o Mi Fitness pela manhã se o sono atrasar, e depois toque no widget do HC Webhook.</li>
        </ol>
      </details>
    </>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Não deu para copiar; toque e segure no texto para copiar.");
    }
  };
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-muted-foreground">{label}</div>
        <div className="select-all break-all font-mono text-xs">{value}</div>
      </div>
      <Button type="button" variant="secondary" size="sm" onClick={() => void copy()} className="min-h-11 shrink-0 rounded-full" aria-label={`Copiar ${label.toLowerCase()}`}>
        {copied ? <Check /> : <Copy />}{copied ? "Copiado" : "Copiar"}
      </Button>
    </div>
  );
}

/**
 * Envio automático: two personal automations of the iPhone (time of day) run the Shortcut at 07:00 and 22:00 with
 * the app closed, so the morning brings the night's sleep and the evening the day's steps. Shows the last send so
 * the person can tell it is running.
 */
function AutoSend({ last }: { last: number }) {
  const hours = last ? (Date.now() - last) / 3_600_000 : null;
  const ok = hours !== null && hours < 16;
  return (
    <div className={`space-y-3 rounded-2xl px-4 py-3 text-sm ${ok ? "border border-brand-line bg-brand-soft" : "bg-muted/60"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">Envio automático</p>
          <p className="text-xs text-muted-foreground">O iPhone roda o atalho forma Saúde sozinho, sem abrir o app.</p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${ok ? "bg-reward text-on-reward" : "bg-surface-3"}`}>{ok ? "Em dia" : hours === null ? "Nunca enviou" : "Atrasado"}</span>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-card px-3 py-2"><dt className="text-xs text-muted-foreground">07:00</dt><dd className="font-semibold">sono da noite</dd></div>
        <div className="rounded-xl bg-card px-3 py-2"><dt className="text-xs text-muted-foreground">22:00</dt><dd className="font-semibold">passos do dia</dd></div>
      </dl>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Como ligar no iPhone (1 minuto)</summary>
        <ol className="mt-2 list-decimal space-y-2 pl-5 leading-snug">
          <li>No app <b>Atalhos</b>, abra a aba <b>Automação</b> e toque em <b>+</b>.</li>
          <li>Escolha <b>Horário do Dia</b>, marque <b>07:00</b> e <b>Diariamente</b>.</li>
          <li>Marque <b>Executar Imediatamente</b> (sem perguntar) e desligue <b>Notificar ao Executar</b>, se quiser.</li>
          <li>Toque em <b>Avançar</b>, escolha o atalho <b>forma Saúde</b> e salve.</li>
          <li>Repita para as <b>22:00</b>. O iPhone precisa estar desbloqueado pelo menos uma vez desde que ligou: com ele bloqueado o Saúde não entrega os dados, e o atalho tenta de novo no próximo horário.</li>
        </ol>
      </details>
    </div>
  );
}

/** Names of the Health Connect types the forma reads, as HC Webhook shows them in Portuguese. */
const TYPES: [string, string][] = [
  ["steps", "Passos"], ["distance", "Distância"], ["active_calories", "Calorias ativas"], ["total_calories", "Total de calorias"],
  ["basal_metabolic_rate", "Taxa metabólica basal"], ["sleep", "Sono"], ["heart_rate", "Frequência cardíaca"],
  ["resting_heart_rate", "FC em repouso"], ["heart_rate_variability", "Variabilidade da FC"], ["vo2_max", "VO2 máx"], ["exercise", "Exercícios"],
];

/**
 * What the server got in the last send from HC Webhook: how many records of each type the forma reads, so a type
 * that never arrives (permission off in Health Connect, or a band app that doesn't write it) shows at a glance.
 */
function LastSend() {
  const [data, setData] = useState<HealthLast | null | undefined>(undefined);
  useEffect(() => { healthLast().then(setData, () => setData(null)); }, []);
  if (!data || data.source !== "health-connect") return null;
  const count = (k: string) => (typeof data.body[k] === "number" ? (data.body[k] as number) : 0);
  return (
    <details className="rounded-2xl bg-muted/60 px-4 py-3 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">O que chegou no último envio</summary>
      <p className="mt-1 text-xs text-muted-foreground">{new Date(data.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · cada envio traz só o que é novo desde o anterior.</p>
      <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
        {TYPES.map(([k, label]) => (
          <li key={k} className="flex justify-between gap-2"><span className="min-w-0">{label}</span><span className={`tabular-nums ${count(k) ? "font-semibold" : "text-muted-foreground"}`}>{count(k) || "—"}</span></li>
        ))}
      </ul>
      {!!data.checks?.length && (
        <div className="mt-4 space-y-2">
          <p className="font-semibold">De onde saiu a conta</p>
          {data.checks.slice(0, 5).map((d) => (
            <div key={d.day} className="rounded-xl bg-card px-3 py-2 text-xs tabular-nums">
              <p className="font-semibold">{d.day.slice(8)}/{d.day.slice(5, 7)}</p>
              <p>Calorias: ativas {kcal(d.active)} · total {kcal(d.total)} · repouso do corpo {kcal(d.basal)}</p>
              {!!d.night && <p>Descontado das ativas: {kcal(d.night)}, o repouso da noite que o Mi Fitness somou no primeiro trecho do dia</p>}
              <p>Trechos: {d.pieces} em {(d.piecesMin / 60).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h, {kcal(d.piecesKcal)}</p>
              <p>Batimentos: {d.heart} minutos medidos, em {d.heartHours} {d.heartHours === 1 ? "hora" : "horas"} do dia</p>
            </div>
          ))}
        </div>
      )}
    </details>
  );
}

const kcal = (n: number | null) => (n === null ? "não veio" : `${n.toLocaleString("pt-BR")} kcal`);
