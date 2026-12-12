import { expect, test } from "bun:test";
import { parseAction } from "../src/lib/coach";

test("coach actions are checked before they reach a card", () => {
  expect(parseAction({ tipo: "comida", alimentos: " 2 ovos e 1 pão ", refeicao: "cafe" })).toEqual({ type: "comida", meal: "cafe", text: "2 ovos e 1 pão" });
  expect(parseAction({ tipo: "comida", alimentos: "2 ovos", refeicao: "ceia" })).toBeNull();
  expect(parseAction({ tipo: "agua", ml: 500 })).toEqual({ type: "agua", ml: 500 });
  expect(parseAction({ tipo: "agua", ml: 20000 })).toBeNull();
  expect(parseAction({ tipo: "peso", kg: "84,35" })).toEqual({ type: "peso", kg: 84.35 });
  expect(parseAction({ tipo: "peso", kg: 8 })).toBeNull();
  expect(parseAction({ tipo: "pular_treino" })).toEqual({ type: "pular_treino" });
  expect(parseAction({ tipo: "semana_leve" })).toEqual({ type: "semana_leve" });
  expect(parseAction({ tipo: "nenhuma" })).toBeNull();
  expect(parseAction({ tipo: "apagar_tudo" })).toBeNull();
  expect(parseAction(undefined)).toBeNull();
});
