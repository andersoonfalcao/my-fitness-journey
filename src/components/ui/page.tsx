import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Page building blocks of the "Jornada + Agenda com Coach" layout (2026-12-12):
 * - PageHeader: a short context line over the large title, with an optional action on the right.
 * - Section: a small label over a block (cards, lists).
 * - ListGroup / ListRow: grouped rows with a coloured icon square, label, value and chevron, the way settings,
 *   goals, weigh-ins and summaries are listed across the app.
 */

export function PageHeader({ context, title, action, className }: { context?: ReactNode; title: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <header className={cn("flex items-end justify-between gap-3 animate-fade-up", className)}>
      <div className="min-w-0">
        {context && <p className="text-sm font-medium text-muted-foreground first-letter:uppercase">{context}</p>}
        <h1 className="type-h1 mt-0.5 break-words">{title}</h1>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
}

export function Section({ label, action, children, className, id }: { label: ReactNode; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-24", className)}>
      <div className="mb-2 flex min-h-6 items-center justify-between gap-3 px-1">
        <h2 className="text-sm font-semibold text-muted-foreground">{label}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ListGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn("divide-y divide-border overflow-hidden rounded-2xl surface-card", className)}>{children}</ul>;
}

/** Colour of a row's icon square: a data colour of the design system, white icon on it. */
export type Tone = "orange" | "blue" | "violet" | "green" | "pink" | "teal" | "grey" | "lime" | "strava";
const TONE: Record<Tone, string> = {
  orange: "var(--warning)", blue: "var(--data-carbs)", violet: "var(--data-protein)", green: "var(--success)",
  pink: "var(--data-fat)", teal: "var(--data-4)", grey: "var(--data-5)", lime: "var(--reward)", strava: "var(--brand-strava)",
};

export function IconSquare({ icon: Icon, tone = "grey", size = "md" }: { icon: LucideIcon; tone?: Tone | undefined; size?: "md" | "lg" }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-xl", size === "lg" ? "h-12 w-12" : "h-9 w-9", tone === "lime" ? "text-on-reward" : "text-white")} style={{ background: TONE[tone] }}>
      <Icon className={size === "lg" ? "h-6 w-6" : "h-[18px] w-[18px]"} aria-hidden />
    </span>
  );
}

type RowLink = { to: LinkProps["to"]; search?: LinkProps["search"]; hash?: string };

export function ListRow({ icon, tone, label, sub, value, link, onClick, chevron = true, children }: {
  icon?: LucideIcon | undefined; tone?: Tone | undefined; label: ReactNode; sub?: ReactNode; value?: ReactNode;
  link?: RowLink; onClick?: () => void; chevron?: boolean; children?: ReactNode;
}) {
  const body = (
    <>
      {icon && <IconSquare icon={icon} tone={tone} />}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold leading-tight">{label}</span>
        {sub && <span className="mt-0.5 block text-sm text-muted-foreground">{sub}</span>}
      </span>
      {value !== undefined && <span className="max-w-[60%] text-right font-semibold leading-tight tabular-nums">{value}</span>}
      {children}
      {(link || onClick) && chevron && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
    </>
  );
  const cls = "flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left";
  return (
    <li>
      {link ? (
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        <Link to={link.to as any} search={link.search as any} {...(link.hash ? { hash: link.hash } : {})} className={cn(cls, "pressable hover:bg-muted/60")}>{body}</Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={cn(cls, "pressable hover:bg-muted/60")}>{body}</button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}
