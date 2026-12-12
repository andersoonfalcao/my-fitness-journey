import type { FoodEntry } from "./store";

/**
 * Lista de compras: the planned meals of the coming days (the week menu or food planned by hand) added up per food,
 * by market section. Cooked foods are bought raw, so rice, beans, pasta and meats are converted with the usual
 * cooking yields; eggs go by the unit. Pure: the screen is `ShoppingList`.
 */
export type Section = "Açougue e peixaria" | "Hortifrúti" | "Laticínios e ovos" | "Padaria" | "Mercearia" | "Outros";
export const SECTIONS: Section[] = ["Açougue e peixaria", "Hortifrúti", "Laticínios e ovos", "Padaria", "Mercearia", "Outros"];

export type ShoppingItem = { key: string; name: string; section: Section; grams: number; units?: number; meals: number; label: string };

const SECTION_WORDS: [Section, RegExp][] = [
  ["Laticínios e ovos", /\b(ovo|ovos|leite|iogurte|queijo|requeij|ricota|cottage|manteiga|creme de leite|coalhada|kefir)/],
  ["Açougue e peixaria", /\b(frango|peito|coxa|sobrecoxa|carne|patinho|alcatra|acém|acem|músculo|musculo|maminha|fraldinha|contrafil|picanha|lombo|porco|suín|suin|bife|moída|moida|peixe|tilápia|tilapia|salmão|salmao|atum|sardinha|merluza|camarão|camarao|peru|presunto|linguiça|linguica|fígado|figado)/],
  ["Padaria", /\b(pão|pao|pães|bisnaguinha|torrada|cuscuz|tapioca|bolo)/],
  ["Hortifrúti", /\b(banana|maçã|maca|mamão|mamao|laranja|tangerina|uva|morango|abacaxi|melancia|melão|melao|manga|pera|kiwi|abacate|limão|limao|goiaba|açaí|acai|batata|mandioca|aipim|macaxeira|inhame|cará|cara|abóbora|abobora|cenoura|beterraba|brócolis|brocolis|couve|alface|tomate|pepino|cebola|alho|abobrinha|berinjela|chuchu|vagem|espinafre|rúcula|rucula|repolho|pimentão|pimentao|quiabo|milho verde|salada|legumes|fruta)/],
  ["Mercearia", /\b(arroz|feijão|feijao|lentilha|grão-de-bico|grao-de-bico|ervilha|macarrão|macarrao|massa|aveia|granola|farinha|farofa|quinoa|azeite|óleo|oleo|pasta de amendoim|amendoim|castanha|nozes|amêndoa|amendoa|mel|açúcar|acucar|café|cafe|chocolate|cacau|sal|molho|whey|chia|linhaça|linhaca|sementes|biscoito|bolacha|barra)/],
];

/** Grams of raw food that give 1 g cooked (rice ~2.5×, dry beans ~2.2×, pasta ~2.3×; meat and fish lose ~25–30%). */
const RAW_PER_COOKED: [RegExp, number][] = [
  [/\barroz\b/, 0.4], [/\b(feijão|feijao|lentilha|grão-de-bico|grao-de-bico)\b/, 0.45], [/\b(macarrão|macarrao|massa)\b/, 0.43],
  [/\b(frango|carne|patinho|alcatra|acém|acem|músculo|musculo|bife|moída|moida|peixe|tilápia|tilapia|salmão|salmao|lombo|porco|merluza)\b/, 1.35],
];
const COOKED = /\b(cozid[oa]s?|grelhad[oa]s?|assad[oa]s?|refogad[oa]s?|frit[oa]s?|ensopad[oa]s?|na chapa|no vapor)\b/;
const EGG_G = 50;

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** "Frango, peito, sem pele, grelhado" → "Frango, peito, sem pele": the food as it is bought. */
export function shoppingName(name: string) {
  const parts = name.split(",").map((p) => p.trim()).filter(Boolean);
  const kept = parts.filter((p, i) => i === 0 || !COOKED.test(p.toLowerCase()));
  const cleaned = kept.join(", ").replace(COOKED, "").replace(/\s{2,}/g, " ").replace(/[\s,]+$/, "").trim();
  return cleaned ? cleaned[0]!.toUpperCase() + cleaned.slice(1) : name;
}

export const sectionOf = (name: string): Section => SECTION_WORDS.find(([, re]) => re.test(name.toLowerCase()))?.[0] ?? "Outros";

const amount = (grams: number) => {
  const g = Math.max(50, Math.ceil(grams / 50) * 50);
  return g >= 1000 ? `${(Math.ceil(g / 100) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg` : `${g} g`;
};

/** Planned foods from `from` to `to` (inclusive) as a shopping list, by section, biggest amounts first. */
export function shoppingList(planned: FoodEntry[], from: string, to: string): ShoppingItem[] {
  const by = new Map<string, ShoppingItem>();
  for (const f of planned) {
    if (f.date < from || f.date > to || f.suppId || !(f.grams > 0)) continue;
    const lower = f.name.toLowerCase();
    const name = shoppingName(f.name);
    const key = fold(name);
    const cooked = COOKED.test(lower);
    const raw = cooked ? RAW_PER_COOKED.find(([re]) => re.test(lower))?.[1] ?? 1 : 1;
    const item = by.get(key) ?? { key, name, section: sectionOf(name), grams: 0, meals: 0, label: "" };
    item.grams += f.grams * raw;
    item.meals += 1;
    by.set(key, item);
  }
  const list = [...by.values()].map((it) => {
    const egg = /\bovos?\b/.test(it.name.toLowerCase()) && !/codorna/.test(it.name.toLowerCase());
    const units = egg ? Math.ceil(it.grams / EGG_G) : undefined;
    return { ...it, ...(units ? { units } : {}), label: units ? `${units} un` : amount(it.grams) };
  });
  return list.sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || b.grams - a.grams);
}

/** The list as plain text, to paste in a message or a notes app. */
export function shoppingText(items: ShoppingItem[], title: string, have: Set<string> = new Set()) {
  const lines = [title];
  for (const section of SECTIONS) {
    const rows = items.filter((i) => i.section === section && !have.has(i.key));
    if (!rows.length) continue;
    lines.push("", section.toUpperCase(), ...rows.map((i) => `• ${i.name}: ${i.label}`));
  }
  return lines.join("\n");
}

/** Items already at home, per week (`forma.shopping`: first day of the list → item keys). */
export const SHOPPING_KEY = "forma.shopping";
export type ShoppingHave = Record<string, string[]>;
