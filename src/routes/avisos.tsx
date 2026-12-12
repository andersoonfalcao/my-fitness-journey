import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCheck } from "lucide-react";
import { PageHeader, Section } from "@/components/ui/page";
import { ScreenSkeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { NoticeList, useNoticeCount } from "@/components/NoticeCenter";
import { KEYS, useLocal, type Profile } from "@/lib/store";

export const Route = createFileRoute("/avisos")({
  head: () => ({
    meta: [
      { title: "Avisos — forma" },
      { name: "description", content: "Conquistas, alertas de peso e alimentação, lembretes e notificações do aparelho." },
    ],
  }),
  component: NoticesPage,
});

/** The notices of the app in one place, opened from the bell in the tab bar. */
function NoticesPage() {
  const [profile, , ready] = useLocal<Profile | null>(KEYS.profile, null);
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const count = useNoticeCount(list);
  if (!ready) return <ScreenSkeleton cards={2} />;
  return (
    <div className="space-y-5">
      <PageHeader context={count ? `${count} ${count === 1 ? "aviso" : "avisos"}` : "Tudo em dia"} title="Avisos" />
      <Section label="Pedem uma decisão" className={count ? "" : "hidden"}>
        <div ref={setList} className="space-y-3" aria-live="polite">
          <NoticeList profile={profile} />
        </div>
        <p className="mt-3 px-1 text-sm text-muted-foreground">Dispensar um aviso o esconde por um tempo.</p>
      </Section>
      {count === 0 && (
        <EmptyState icon={CheckCheck} title="Tudo em dia por aqui">
          Nenhum aviso agora. Quando o peso, a alimentação ou o treino pedirem atenção, ou uma conquista nova chegar, aparece aqui.
        </EmptyState>
      )}
    </div>
  );
}
