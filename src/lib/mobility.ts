import type { Group } from "./exercises";

/**
 * Mobilidade e alongamento guiados: a short routine before the workout (dynamic moves for the muscles of the day)
 * and one after it (static stretches). Photos are free-exercise-db's stretching entries (public domain).
 * Pure: the player (`MobilityPlayer`) only walks the steps.
 */
export type MobilityPhase = "antes" | "depois";
export type Area = "ombros" | "peito" | "costas" | "bracos" | "antebraco" | "quadril" | "coxas" | "posterior" | "panturrilha" | "coluna" | "pescoco";

export type MobilityMove = {
  id: string;
  /** free-exercise-db id of the photos. */
  photo: string;
  name: string;
  cue: string;
  /** Seconds (per side when `sides`). */
  seconds: number;
  sides?: boolean;
  phase: MobilityPhase;
  areas: Area[];
};

export const MOBILITY_MOVES: MobilityMove[] = [
  // Antes: dynamic, moving the joints the workout will load.
  { id: "circulos-bracos", photo: "Arm_Circles", name: "Círculos com os braços", cue: "Braços abertos na altura dos ombros, círculos pequenos. Na metade, inverta o sentido.", seconds: 40, phase: "antes", areas: ["ombros"] },
  { id: "abre-fecha", photo: "Dynamic_Chest_Stretch", name: "Abre e fecha os braços", cue: "Braços retos à frente. Abra para trás o máximo que der e volte, como uma palma exagerada.", seconds: 30, phase: "antes", areas: ["peito", "ombros"] },
  { id: "elevacao-bracos", photo: "Dynamic_Back_Stretch", name: "Balanço dos braços", cue: "Balance os braços retos à frente até acima da cabeça, subindo um pouco mais a cada vez.", seconds: 30, phase: "antes", areas: ["costas", "ombros"] },
  { id: "circulos-punhos", photo: "Wrist_Circles", name: "Círculos com os punhos", cue: "Braços estendidos, gire os punhos devagar para um lado e depois para o outro.", seconds: 20, phase: "antes", areas: ["antebraco", "bracos"] },
  { id: "gato", photo: "Cat_Stretch", name: "Gato", cue: "De quatro apoios, arredonde as costas puxando a barriga e solte devagar. Acompanhe com a respiração.", seconds: 30, phase: "antes", areas: ["coluna", "costas"] },
  { id: "circulos-quadril", photo: "Standing_Hip_Circles", name: "Círculos com o joelho", cue: "Apoiado em algo, suba o joelho a 90° e desenhe um círculo grande abrindo o quadril.", seconds: 20, sides: true, phase: "antes", areas: ["quadril"] },
  { id: "minhoca", photo: "Inchworm", name: "Minhoca", cue: "Pernas retas, mãos no chão, caminhe com as mãos até a prancha e volte com passos curtos.", seconds: 40, phase: "antes", areas: ["posterior", "coluna", "ombros"] },
  { id: "maior-alongamento", photo: "Worlds_Greatest_Stretch", name: "Avanço com rotação", cue: "Passo à frente, joelho de trás perto do chão, cotovelo desce por dentro do pé e o braço gira para cima.", seconds: 30, sides: true, phase: "antes", areas: ["quadril", "coxas", "coluna"] },
  { id: "balanco-perna", photo: "Front_Leg_Raises", name: "Balanço de perna", cue: "Apoiado em algo, balance a perna reta para frente e para trás, aumentando a amplitude.", seconds: 20, sides: true, phase: "antes", areas: ["posterior", "quadril"] },
  { id: "circulos-tornozelo", photo: "Ankle_Circles", name: "Círculos com o tornozelo", cue: "Pé um pouco fora do chão, desenhe círculos com a ponta do pé.", seconds: 15, sides: true, phase: "antes", areas: ["panturrilha"] },
  { id: "agachamento-livre", photo: "Sit_Squats", name: "Agachamento sem peso", cue: "Pés na largura dos ombros, sente para trás até onde for confortável e suba. Ritmo calmo.", seconds: 30, phase: "antes", areas: ["coxas", "quadril"] },
  // Depois: static, held while breathing slowly.
  { id: "cotovelos-tras", photo: "Elbows_Back", name: "Cotovelos para trás", cue: "Mãos na lombar, puxe os cotovelos para trás como se quisesse encostar um no outro.", seconds: 30, phase: "depois", areas: ["peito", "ombros"] },
  { id: "braco-cruzado", photo: "Shoulder_Stretch", name: "Braço cruzado", cue: "Leve o braço reto à frente do peito e segure com a outra mão. Ombros baixos.", seconds: 30, sides: true, phase: "depois", areas: ["ombros", "costas"] },
  { id: "triceps", photo: "Triceps_Stretch", name: "Tríceps atrás da cabeça", cue: "Mão nas costas, por cima do ombro. A outra mão puxa o cotovelo devagar.", seconds: 30, sides: true, phase: "depois", areas: ["bracos"] },
  { id: "biceps", photo: "Standing_Biceps_Stretch", name: "Bíceps com mãos atrás", cue: "Entrelace as mãos atrás das costas, braços retos, e suba devagar até sentir a frente do braço.", seconds: 30, phase: "depois", areas: ["bracos", "peito"] },
  { id: "costas-alta", photo: "Upper_Back_Stretch", name: "Abraço à frente", cue: "Mãos entrelaçadas à frente, arredonde os ombros e empurre as mãos para longe.", seconds: 30, phase: "depois", areas: ["costas", "ombros"] },
  { id: "crianca", photo: "Childs_Pose", name: "Postura da criança", cue: "Sente nos calcanhares e leve as mãos à frente no chão. Solte as costas a cada expiração.", seconds: 45, phase: "depois", areas: ["coluna", "costas"] },
  { id: "flexor-quadril", photo: "Kneeling_Hip_Flexor", name: "Flexor do quadril", cue: "Um joelho no chão, o outro pé à frente. Leve o quadril para frente sem arquear a lombar.", seconds: 30, sides: true, phase: "depois", areas: ["quadril", "coxas"] },
  { id: "quadriceps", photo: "On_Your_Side_Quad_Stretch", name: "Quadríceps deitado de lado", cue: "Deitado de lado, segure o pé de cima e leve o calcanhar para o glúteo.", seconds: 30, sides: true, phase: "depois", areas: ["coxas"] },
  { id: "posterior", photo: "Hamstring_Stretch", name: "Posterior com toalha", cue: "Deitado, perna para cima com uma toalha no pé. Puxe devagar, joelho quase reto.", seconds: 30, sides: true, phase: "depois", areas: ["posterior"] },
  { id: "gluteo", photo: "Knee_Across_The_Body", name: "Joelho cruzado", cue: "Deitado, leve o joelho dobrado para o outro lado e deixe os ombros no chão.", seconds: 30, sides: true, phase: "depois", areas: ["quadril", "coluna"] },
  { id: "panturrilha", photo: "Calf_Stretch_Hands_Against_Wall", name: "Panturrilha na parede", cue: "Mãos na parede, um pé atrás com o calcanhar no chão. Incline o corpo à frente.", seconds: 30, sides: true, phase: "depois", areas: ["panturrilha"] },
  { id: "antebraco", photo: "Kneeling_Forearm_Stretch", name: "Antebraço no chão", cue: "Ajoelhado, palmas no chão com os dedos para trás. Leve o corpo para trás devagar.", seconds: 30, phase: "depois", areas: ["antebraco"] },
  { id: "pescoco", photo: "Side_Neck_Stretch", name: "Pescoço de lado", cue: "Ombros soltos, incline a cabeça para o lado e ajude de leve com a mão.", seconds: 20, sides: true, phase: "depois", areas: ["pescoco"] },
];

const AREAS_OF: Record<Group, Area[]> = {
  peito: ["peito", "ombros"], costas: ["costas", "coluna"], ombros: ["ombros"], biceps: ["bracos"], triceps: ["bracos"],
  trapezio: ["pescoco", "ombros"], antebraco: ["antebraco"], quadriceps: ["coxas", "quadril"], posterior: ["posterior", "quadril"],
  panturrilha: ["panturrilha"], core: ["coluna"], cardio: ["quadril", "panturrilha", "coxas"],
};

/** A step of the routine: one move, or one side of it. */
export type MobilityStep = { move: MobilityMove; side?: "direito" | "esquerdo"; seconds: number };

const ROUTINE_MOVES = 6;

/**
 * The routine for a phase and the muscle groups of the day: the moves that touch most of the day's areas first,
 * up to six (with sides, that is 6–9 steps, about 5–7 minutes). Each side of a two-sided move is its own step.
 */
export function mobilityRoutine(phase: MobilityPhase, groups: Group[]): MobilityStep[] {
  const weight = new Map<Area, number>();
  for (const g of groups) for (const a of AREAS_OF[g] ?? []) weight.set(a, (weight.get(a) ?? 0) + 1);
  const score = (m: MobilityMove) => m.areas.reduce((s, a) => s + (weight.get(a) ?? 0), 0);
  const pool = MOBILITY_MOVES.filter((m) => m.phase === phase);
  const picked = [...pool].sort((a, b) => score(b) - score(a) || pool.indexOf(a) - pool.indexOf(b)).slice(0, ROUTINE_MOVES);
  // Shown in the catalogue's order (top to bottom of the body, standing before the floor).
  picked.sort((a, b) => pool.indexOf(a) - pool.indexOf(b));
  return picked.flatMap((move): MobilityStep[] => move.sides
    ? [{ move, side: "direito", seconds: move.seconds }, { move, side: "esquerdo", seconds: move.seconds }]
    : [{ move, seconds: move.seconds }]);
}

export const routineSeconds = (steps: MobilityStep[]) => steps.reduce((s, st) => s + st.seconds, 0);
export const routineMinutes = (steps: MobilityStep[]) => Math.max(1, Math.round(routineSeconds(steps) / 60));

/** Days with a routine done (`forma.mobility`: date → phases), for the Jornada XP and the "feito" tick. */
export const MOBILITY_KEY = "forma.mobility";
export type MobilityLog = Record<string, MobilityPhase[]>;
