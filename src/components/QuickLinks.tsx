import { Link } from "@tanstack/react-router";
import { CalendarDays, Moon, Settings, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { LEVEL_XP } from "@/lib/journey";
import { useJourney } from "@/components/Achievements";
import { useTheme } from "@/lib/theme";
import type { Profile } from "@/lib/store";

/**
 * Atalhos always in sight (he found them hidden behind the avatar, 2026-12-12): the level with its XP bar
 * (opens Sua jornada in Evolução), Calendário, the dark/light switch and Ajustes (Configurações).
 * Shown at the top of Hoje and Perfil.
 */
export function QuickLinks({ profile }: { profile: Profile }) {
  const j = useJourney(profile);
  const [theme, toggleTheme] = useTheme();
  const dark = theme === "dark";
  const pct = Math.round((j.inLevel / LEVEL_XP) * 100);
  const tile = "pressable flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-2xl surface-card px-1 py-2.5 text-center text-xs font-semibold";
  const icon = (node: ReactNode) => <span className="grid h-8 w-8 place-items-center rounded-xl bg-surface-3 text-foreground">{node}</span>;
  return (
    <nav aria-label="Atalhos" className="grid grid-cols-4 gap-2">
      <Link to="/evolucao" hash="jornada" className={tile} aria-label={`Nível ${j.level}: ${j.inLevel} de ${LEVEL_XP} XP. Ver sua jornada`}>
        <span className="relative grid h-8 w-8 place-items-center rounded-xl bg-reward font-display text-base font-extrabold text-on-reward">{j.ready ? j.level : "·"}</span>
        <span className="w-full px-1">
          <span className="block leading-none">Nível {j.ready ? j.level : ""}</span>
          <span className="mx-auto mt-1 block h-1 w-10 overflow-hidden rounded-full bg-surface-3"><span className="block h-full rounded-full bg-foreground" style={{ width: `${pct}%` }} /></span>
        </span>
      </Link>
      <Link to="/calendario" className={tile}>{icon(<CalendarDays className="h-[18px] w-[18px]" aria-hidden />)}Calendário</Link>
      <button type="button" onClick={toggleTheme} className={tile} aria-pressed={dark} aria-label={dark ? "Modo escuro ligado. Mudar para o claro" : "Modo claro ligado. Mudar para o escuro"}>
        {icon(dark ? <Sun className="h-[18px] w-[18px]" aria-hidden /> : <Moon className="h-[18px] w-[18px]" aria-hidden />)}{dark ? "Modo claro" : "Modo escuro"}
      </button>
      <Link to="/configuracoes" className={tile}>{icon(<Settings className="h-[18px] w-[18px]" aria-hidden />)}Ajustes</Link>
    </nav>
  );
}
