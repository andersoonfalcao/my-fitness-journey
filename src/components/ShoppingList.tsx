import { useMemo, useState } from "react";
import { Check, ChevronRight, Copy, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { addDays } from "@/lib/insights";
import { SECTIONS, SHOPPING_KEY, shoppingList, shoppingText, type ShoppingHave } from "@/lib/shopping";
import { plannedKey, today, useLocal, type FoodEntry } from "@/lib/store";

const DAYS = 7;
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Alimentação: the shopping list of what is planned for the next 7 days (the week menu or food planned by hand),
 * summed per food and split by market section, with a tick for what is already at home and a copy as text.
 */
export function ShoppingList() {
  const from = today();
  const to = addDays(from, DAYS - 1);
  const [a] = useLocal<FoodEntry[]>(plannedKey(from), []);
  const [b] = useLocal<FoodEntry[]>(plannedKey(to), []);
  const [have, setHave] = useLocal<ShoppingHave>(SHOPPING_KEY, {});
  const [open, setOpen] = useState(false);
  const planned = plannedKey(from) === plannedKey(to) ? a : [...a, ...b];
  const items = useMemo(() => shoppingList(planned, from, to), [planned, from, to]);
  if (!items.length) return null;

  const days = new Set(planned.filter((f) => f.date >= from && f.date <= to).map((f) => f.date));
  const meals = new Set(planned.filter((f) => f.date >= from && f.date <= to).map((f) => `${f.date}|${f.meal}`)).size;
  // Ticks belong to this list's first day; older weeks are dropped when the list is touched.
  const ticked = new Set(have[from] ?? []);
  const left = items.filter((i) => !ticked.has(i.key)).length;
  const toggle = (key: string) => setHave(() => {
    const next = new Set(ticked);
    if (next.has(key)) next.delete(key); else next.add(key);
    return { [from]: [...next] };
  });
  const title = `Lista de compras · ${dm(from)} a ${dm(to)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shoppingText(items, title, ticked));
      toast.success("Lista copiada");
    } catch {
      toast.error("Não foi possível copiar neste aparelho.");
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="pressable flex w-full items-center gap-3 rounded-2xl surface-card px-4 py-3 text-left">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-accent"><ShoppingCart className="h-5 w-5" aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Lista de compras</span>
          <span className="block text-xs text-muted-foreground">{items.length} itens de {meals} refeições planejadas em {days.size} {days.size === 1 ? "dia" : "dias"}{ticked.size ? ` · faltam ${left}` : ""}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-auto bottom-0 left-0 flex max-h-[92dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-b-none rounded-t-3xl p-0 pb-[env(safe-area-inset-bottom)] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom sm:bottom-auto sm:top-[50%] sm:left-[50%] sm:max-w-lg sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-2xl sm:pb-0">
          <div className="shrink-0 border-b border-border px-5 pb-3 pt-5">
            <DialogTitle className="pr-10 text-xl">Lista da semana</DialogTitle>
            <p className="mt-0.5 text-sm text-muted-foreground">Cardápio {dm(from)} a {dm(to)} · {meals} refeições</p>
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold">{items.length - left} de {items.length} itens em casa</p>
              <Button type="button" variant="secondary" size="sm" onClick={() => void copy()}><Copy />Copiar</Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
            {SECTIONS.map((section) => {
              const rows = items.filter((i) => i.section === section);
              if (!rows.length) return null;
              return (
                <section key={section} className="mt-4">
                  <p className="type-overline text-muted-foreground">{section}</p>
                  <ul className="mt-1">
                    {rows.map((i) => {
                      const on = ticked.has(i.key);
                      return (
                        <li key={i.key}>
                          <button type="button" role="checkbox" aria-checked={on} onClick={() => toggle(i.key)} className="flex min-h-12 w-full items-center gap-3 border-b border-border py-2 text-left">
                            <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 ${on ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>{on && <Check className="h-4 w-4" />}</span>
                            <span className={`min-w-0 flex-1 ${on ? "text-muted-foreground line-through" : "font-semibold"}`}>{i.name}</span>
                            <span className="shrink-0 tabular-nums text-sm text-muted-foreground">{i.label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
            <p className="mt-4 text-xs text-muted-foreground">Arroz, feijão, massas e carnes aparecem em peso cru, pelo rendimento comum no cozimento. Marque o que você já tem em casa.</p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
