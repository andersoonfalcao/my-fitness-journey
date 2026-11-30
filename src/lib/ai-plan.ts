import { BEST_MODELS, generateJson, Schema } from "./ai";
import { byId, EXERCISES, GROUP_LABEL } from "./exercises";
import { photosFor } from "./exercise-photos";
import { METHODS, PROGRESSION_NOTE, type MethodId } from "./methods";
import { holdSeconds, repsCount, tidyCombos, type Plan, type PlanDay, type PlanItem } from "./plan";
import type { MacroTargets, Profile } from "./store";

const METHOD_IDS = Object.keys(METHODS) as MethodId[];

// Same rule as generatePlan: library entries without execution photos stay out of generated plans.
const CATALOG = EXERCISES.filter((e) => !e.extra || !!photosFor(e.id))
  .map((e) => `${e.id} | ${e.name} | ${GROUP_LABEL[e.group]} | ${e.equipment} | ${e.compound ? "composto" : "isolado"}`)
  .join("\n");

const SYSTEM = `Você é um treinador de musculação brasileiro, com formação em educação física, que monta treinos baseados em evidência.
A pessoa descreve o treino que quer com as palavras dela. SIGA O PEDIDO AO PÉ DA LETRA: tudo o que ela disser (número de treinos,
divisão, métodos, exercícios, ordem, séries, repetições, descanso, técnicas, metas de macros) vale mais que qualquer regra padrão abaixo.
As regras padrão só servem para o que ela NÃO especificou. Nunca troque, "melhore" ou ignore algo que ela pediu.
Monte de 1 a 3 VARIAÇÕES de plano semanal. Todas cumprem o pedido inteiro; elas só podem diferir no que a pessoa deixou em aberto
(se ela definiu tudo, devolva 1 variação, exatamente como pedida).
Métodos combinados: a pessoa pode pedir mais de um método no mesmo plano ou no mesmo treino (por exemplo 5×5 nos básicos e
bi-set ou circuito nos acessórios, drop-set no último exercício, um dia de força e outro de hipertrofia). Monte assim, sem escolher um só.
- Bi-set, tri-set, superset, circuito: dê aos exercícios do mesmo bloco o mesmo combo ("A", "B"…), na ordem em que são feitos,
  um logo depois do outro; o descanso vem no fim da rodada. Exercício fora de bloco tem combo "".
- Técnicas que não cabem em séries × repetições (drop-set, rest-pause, cluster, cadência, pirâmide, faixa de repetições, RIR, carga)
  vão em note do exercício, curto ("Drop-set na última série", "Cadência 3-0-1", "Faixa 8 a 12"). Sem técnica, note "".
- methodId de cada treino (dia) é o método do catálogo mais parecido com aquele dia; methodId da variação é o predominante.
  Os ids possíveis: ${METHOD_IDS.join(", ")}. title da variação cita os métodos usados quando houver mais de um ("5×5 + bi-sets").
Metas de macros: se a pessoa der metas de calorias, proteína, carboidratos ou gordura, devolva-as em macros, em gramas por dia
(converta g/kg pelo peso do perfil e porcentagens pelas calorias). O que ela não disser fica 0. Sem nenhuma meta, tudo 0.
Regras padrão (só quando a pessoa não disse outra coisa):
- Use SOMENTE exercícios do catálogo, pelo id exato (primeira coluna). Não invente ids. Se ela pedir um exercício que não está no
  catálogo, use o mais parecido e diga isso em unmet.
- Número de treinos por semana do perfil.
- Tempo por treino: até 45 min → 5 exercícios; até 60 min → 6; mais que isso → até 7.
- Não repita um exercício no mesmo treino. Respeite lesões, dores ou limitações citadas (troque ou evite o movimento).
- Para iniciantes evite movimentos muito técnicos (barra fixa, búlgaro, terra pesado) no começo.
- reps é um número único ("8", "12") ou um tempo ("40 s", "45 s") para prancha, carregamentos e exercícios de condicionamento;
  uma faixa pedida ("8 a 12") vira o número de cima em reps e a faixa vai em note.
- rest em segundos (padrão 30 a 180). sets padrão entre 2 e 5 (até 10 se ela pedir).
- name do treino é curto ("Treino A", "Superior 1", "Pernas"); focus resume os músculos e, se houver, o método do dia.
- why explica em 1 ou 2 frases como a variação cumpre o pedido.
- analysis resume em 2 ou 3 frases como você entendeu o pedido.
- unmet lista, em frases curtas, cada coisa pedida que não deu para cumprir exatamente e por quê. Se tudo foi cumprido, lista vazia.
Escreva tudo em português do Brasil.

Catálogo (id | nome | grupo | equipamento | tipo):
${CATALOG}`;

const SCHEMA = Schema.object({
  properties: {
    analysis: Schema.string(),
    unmet: Schema.array({ items: Schema.string() }),
    macros: Schema.object({ properties: { kcal: Schema.integer(), protein: Schema.integer(), carbs: Schema.integer(), fat: Schema.integer() } }),
    options: Schema.array({
      items: Schema.object({
        properties: {
          title: Schema.string(),
          why: Schema.string(),
          methodId: Schema.enumString({ enum: METHOD_IDS }),
          days: Schema.array({
            items: Schema.object({
              properties: {
                name: Schema.string(),
                focus: Schema.string(),
                methodId: Schema.enumString({ enum: METHOD_IDS }),
                items: Schema.array({
                  items: Schema.object({
                    properties: { exId: Schema.string(), sets: Schema.integer(), reps: Schema.string(), rest: Schema.integer(), combo: Schema.string(), note: Schema.string() },
                  }),
                }),
              },
            }),
          }),
        },
      }),
    }),
  },
});

const LEVEL: Record<Profile["level"], string> = { iniciante: "iniciante (< 6 meses)", intermediario: "intermediário", avancado: "avançado (> 3 anos)" };

/** `unmet`: what the person asked for that the AI could not follow exactly; `macros`: the daily targets they gave, if any. */
export type AiPlans = { analysis: string; unmet: string[]; macros: MacroTargets | null; plans: Plan[] };

/** Asks the AI for plan variations for an objective written by the person. Nothing is saved here. */
export async function suggestPlans(goal: string, p: Profile, current: Plan | null): Promise<AiPlans> {
  const prompt = [
    `Pedido da pessoa (siga à risca): ${goal.trim()}`,
    `Perfil: ${p.sex === "f" ? "mulher" : "homem"}, ${p.age} anos, ${p.height} cm, ${p.weight} kg (meta ${p.goalWeight} kg), nível ${LEVEL[p.level]}, ${p.days} treinos por semana, ${p.minutes} min por treino.`,
    current ? `Plano atual: ${current.method} — ${current.days.map((d) => d.name).join(", ")}.` : "Ainda não tem plano.",
  ].join("\n");
  const result = (await generateJson(SYSTEM, SCHEMA, prompt, { models: BEST_MODELS, timeoutMs: 90_000 })) as { analysis?: unknown; unmet?: unknown; macros?: unknown; options?: unknown };
  const options = Array.isArray(result.options) ? result.options : [];
  const plans = options.flatMap((o: Record<string, unknown>) => {
    const plan = toPlan(o, p, goal.trim(), current?.variation);
    return plan ? [plan] : [];
  });
  if (!plans.length) throw new Error("A IA não conseguiu montar um treino com esse objetivo. Tente descrever de outro jeito.");
  const unmet = (Array.isArray(result.unmet) ? result.unmet : []).map((u) => String(u).trim()).filter(Boolean);
  return { analysis: String(result.analysis ?? ""), unmet, macros: toMacros(result.macros), plans };
}

/** Only the targets the person gave (above 0 and in a plausible range); null when there are none. */
function toMacros(raw: unknown): MacroTargets | null {
  const m = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (key: string, max: number) => {
    const n = Math.round(Number(m[key]));
    return Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
  };
  const out: MacroTargets = { kcal: pick("kcal", 8000), protein: pick("protein", 600), carbs: pick("carbs", 1200), fat: pick("fat", 400) };
  return Object.values(out).some((v) => v !== undefined) ? out : null;
}

const clamp = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const methodOf = (v: unknown, fallback: MethodId) => (METHOD_IDS.includes(v as MethodId) ? (v as MethodId) : fallback);

/**
 * Checks one AI option against the library: unknown exercises and repeats are dropped and numbers kept within
 * wide limits, so what the person asked for (10 sets, 5 min of rest) goes through. Each day may follow its own
 * method, and exercises sharing a combo are kept next to each other as a bi-set, tri-set or circuit.
 */
function toPlan(o: Record<string, unknown>, p: Profile, goal: string, variation: number | undefined): Plan | null {
  const methodId = methodOf(o["methodId"], "full-body");
  const m = METHODS[methodId];
  const dayMethods = new Set<MethodId>();
  const known = new Set(EXERCISES.map((e) => e.id));
  const names = new Set<string>();
  const days: PlanDay[] = (Array.isArray(o["days"]) ? o["days"] : []).flatMap((d: Record<string, unknown>, i: number) => {
    const used = new Set<string>();
    const dayMethod = methodOf(d["methodId"], methodId);
    dayMethods.add(dayMethod);
    const raw = (Array.isArray(d["items"]) ? d["items"] : []).flatMap((it: Record<string, unknown>): PlanItem[] => {
      const id = String(it["exId"] ?? "").trim();
      if (!known.has(id) || used.has(id)) return [];
      used.add(id);
      const ex = byId(id);
      const usual = METHODS[dayMethod].prescribe(p, ex, false);
      const text = String(it["reps"] ?? "").trim();
      const reps = repsCount(text) || holdSeconds(text) ? text : usual.reps;
      const combo = String(it["combo"] ?? "").trim().slice(0, 8);
      const note = String(it["note"] ?? "").trim().slice(0, 120);
      return [{
        exId: id, sets: clamp(it["sets"], 1, 10, usual.sets), reps, rest: clamp(it["rest"], 0, 600, usual.rest),
        ...(combo ? { combo: `ai-${i}-${combo}` } : {}), ...(note ? { note } : {}),
      }];
    });
    // Members of a block are done one after the other: they move next to its first exercise.
    const ordered = raw.flatMap((it, k) => {
      if (!it.combo) return [it];
      return raw.findIndex((other) => other.combo === it.combo) === k ? raw.filter((other) => other.combo === it.combo) : [];
    });
    // A circuit day the AI left without blocks becomes one block: one set of each exercise, rest at the end of the round.
    const circuitDay = dayMethod === "circuito" && ordered.length > 1 && ordered.every((it) => !it.combo);
    const items = tidyCombos(circuitDay ? ordered.map((it) => ({ ...it, combo: `ai-${i}-circuito` })) : ordered);
    if (!items.length) return [];
    // Workout names must be unique: the sequence and the history tell them apart by name.
    const base = String(d["name"] ?? "").trim() || `Treino ${String.fromCharCode(65 + i)}`;
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    names.add(name);
    return [{ name, focus: String(d["focus"] ?? "").trim(), items, ...(dayMethod !== methodId ? { methodId: dayMethod } : {}) }];
  });
  if (!days.length) return null;
  const why = String(o["why"] ?? "").trim();
  const based = [...dayMethods].map((id) => METHODS[id].name);
  return {
    createdAt: new Date().toISOString(),
    method: String(o["title"] ?? "").trim() || m.name,
    methodId,
    variation,
    // Circuits from the AI are combined blocks, so a plan can mix them with straight sets.
    circuit: false,
    summary: `${why ? `${why} ` : ""}Montado pela IA seguindo o seu pedido, com base ${based.length > 1 ? `nos métodos ${based.join(" + ")}` : `no método ${m.name}`}. ${PROGRESSION_NOTE}`,
    goal,
    ai: true,
    days,
  };
}
