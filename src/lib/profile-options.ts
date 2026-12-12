import type { Focus, Level, Profile } from "./store";

/** Options of the profile form, shared by Perfil and the first steps. */
export const DEFAULT: Profile = { name: "", sex: "m", age: 30, height: 175, weight: 80, goalWeight: 75, activity: 1.55, focus: "perder", days: 4, level: "intermediario", minutes: 60 };

export const FOCUS: { v: Focus; t: string; d: string }[] = [
  { v: "perder", t: "Perder gordura", d: "Déficit calórico + musculação para manter músculo" },
  { v: "massa", t: "Ganhar massa", d: "Superávit leve + volume de hipertrofia" },
  { v: "forca", t: "Ficar mais forte", d: "Cargas altas, poucas repetições" },
  { v: "condicionamento", t: "Condicionamento", d: "Mais repetições, menos descanso" },
];
export const ACT = [
  { v: 1.2, t: "Sedentário (trabalho sentado)" },
  { v: 1.375, t: "Levemente ativo" },
  { v: 1.55, t: "Moderadamente ativo" },
  { v: 1.725, t: "Muito ativo" },
];
export const LEVELS: { v: Level; t: string }[] = [
  { v: "iniciante", t: "Iniciante (< 6 meses)" },
  { v: "intermediario", t: "Intermediário (6 meses a 3 anos)" },
  { v: "avancado", t: "Avançado (> 3 anos)" },
];
