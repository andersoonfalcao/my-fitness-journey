import { expect, test } from "bun:test";
import { shoppingList, shoppingName, shoppingText } from "../src/lib/shopping";
import type { FoodEntry } from "../src/lib/store";

let n = 0;
const f = (date: string, name: string, grams: number, extra: Partial<FoodEntry> = {}): FoodEntry => ({ id: String(n++), date, meal: "almoco", name, grams, kcal: 0, p: 0, c: 0, f: 0, ...extra });

test("names lose the cooking method", () => {
  expect(shoppingName("Frango, peito, sem pele, grelhado")).toBe("Frango, peito, sem pele");
  expect(shoppingName("Arroz, tipo 1, cozido")).toBe("Arroz, tipo 1");
  expect(shoppingName("Banana, prata, crua")).toBe("Banana, prata, crua");
});

test("sums the week, converts cooked to raw, eggs by the unit, by section", () => {
  const planned = [
    f("2026-12-14", "Frango, peito, sem pele, grelhado", 150), f("2026-12-15", "Frango, peito, sem pele, grelhado", 150),
    f("2026-12-14", "Arroz, tipo 1, cozido", 200), f("2026-12-16", "Arroz, tipo 1, cozido", 200),
    f("2026-12-14", "Ovo, de galinha, inteiro, cozido/10minutos", 100, { meal: "cafe" }), f("2026-12-15", "Ovo, de galinha, inteiro, cozido/10minutos", 100, { meal: "cafe" }),
    f("2026-12-15", "Banana, prata, crua", 100, { meal: "lanche" }),
    f("2026-12-15", "Whey protein", 30, { suppId: "whey" }),
    f("2026-12-25", "Pão, trigo, francês", 50),
  ];
  const list = shoppingList(planned, "2026-12-14", "2026-12-20");
  const by = Object.fromEntries(list.map((i) => [i.name, i]));
  expect(by["Frango, peito, sem pele"]!.label).toBe("450 g");
  expect(by["Frango, peito, sem pele"]!.section).toBe("Açougue e peixaria");
  expect(by["Arroz, tipo 1"]!.label).toBe("200 g");
  expect(by["Arroz, tipo 1"]!.section).toBe("Mercearia");
  expect(Object.keys(by).some((k) => k.startsWith("Ovo"))).toBe(true);
  expect(list.find((i) => i.name.startsWith("Ovo"))!.label).toBe("4 un");
  expect(by["Banana, prata, crua"]!.section).toBe("Hortifrúti");
  expect(list.some((i) => /whey|pão/i.test(i.name))).toBe(false);
  expect(list[0]!.section).toBe("Açougue e peixaria");
  const text = shoppingText(list, "Lista", new Set([by["Arroz, tipo 1"]!.key]));
  expect(text).toContain("• Frango, peito, sem pele: 450 g");
  expect(text).not.toContain("Arroz");
});
