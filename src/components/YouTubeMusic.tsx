import { useState } from "react";
import { ExternalLink, ListMusic, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PlayerBar, useProgress } from "@/components/PlayerBar";
import { SpotifyBar } from "@/components/SpotifyPlayer";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLocal } from "@/lib/store";
import { controlYt, findPlaylist, type MusicApp, useAppAnswered, useMusicApp, useYtNow, YT_PLAYLISTS_KEY, type YtPlaylist, ytMusicUrl } from "@/lib/youtube-music";

/** The workout's player: YouTube Music inside the Android app when chosen in Configurações, else Spotify. */
export function MusicBar({ className = "" }: { className?: string }) {
  const { app } = useMusicApp();
  return app === "youtube" ? <YtMusicBar className={className} /> : <SpotifyBar className={className} />;
}

function YtMusicBar({ className }: { className: string }) {
  const now = useYtNow();
  const progress = useProgress(now);
  const [open, setOpen] = useState(false);
  const subtitle = !now ? "Atualize o app do forma para controlar daqui" : !now.installed ? "O app não está instalado neste celular" : now.title ? now.artist : now.playing ? "Tocando" : "Toque para escolher uma playlist";
  return (
    <PlayerBar className={className} title={now?.title || "YouTube Music"} subtitle={subtitle} image={now?.image ?? null} playing={!!now?.playing} controls={!!now?.installed} progress={progress}
      openLabel={now?.title ? `Tocando ${now.title}, de ${now.artist}. Trocar a música` : "Escolher o que tocar no YouTube Music"}
      onOpen={() => setOpen(true)} onAct={(action) => { controlYt(action); }}>
      <YtSheet open={open} onClose={() => setOpen(false)} />
    </PlayerBar>
  );
}

function YtSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="top-auto bottom-0 left-0 flex max-h-[85dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-y-auto rounded-b-none rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom sm:bottom-auto sm:top-[50%] sm:left-[50%] sm:max-w-lg sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-2xl">
        <DialogTitle className="flex items-center gap-2 pr-10 text-xl"><ListMusic className="h-5 w-5 text-accent" aria-hidden />Música do treino</DialogTitle>
        <p className="mt-1 text-sm text-muted-foreground">A playlist abre no YouTube Music. Depois é só voltar para o treino.</p>
        <YtPlaylists />
        <Button asChild variant="secondary" className="mt-3 min-h-11 w-full rounded-full"><a href={ytMusicUrl()}><ExternalLink aria-hidden />Abrir o YouTube Music</a></Button>
      </DialogContent>
    </Dialog>
  );
}

/** Saved playlists: YouTube Music doesn't let other apps list the person's own, so each one is added by its link. */
function YtPlaylists() {
  const [list, setList] = useLocal<YtPlaylist[]>(YT_PLAYLISTS_KEY, []);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const add = () => {
    const url = findPlaylist(link);
    if (!url) { toast.error("Cole o link de uma playlist do YouTube Music (Compartilhar → Copiar link)."); return; }
    setList([...list.filter((p) => p.url !== url), { url, name: name.trim() || "Minha playlist" }]);
    setAdding(false); setName(""); setLink("");
  };
  return (
    <div className="mt-3">
      <ul className="space-y-1">
        {list.map((p) => (
          <li key={p.url} className="flex items-center gap-1 rounded-2xl bg-muted pr-1">
            <a href={ytMusicUrl(p.url)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 font-semibold">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface-3 text-muted-foreground"><Play className="h-5 w-5" aria-hidden /></span>
              <span className="truncate">{p.name}</span>
            </a>
            <button type="button" aria-label={`Tirar ${p.name}`} onClick={() => setList(list.filter((x) => x.url !== p.url))} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground"><Trash2 className="h-4 w-4" /></button>
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="mt-2 space-y-2 rounded-2xl bg-muted p-3">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome (ex.: Treino pesado)" aria-label="Nome da playlist" className="h-11 rounded-full" />
          <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Link da playlist" aria-label="Link da playlist" inputMode="url" className="h-11 rounded-full" />
          <p className="text-xs text-muted-foreground">No YouTube Music, abra a playlist, toque em Compartilhar e em Copiar link.</p>
          <div className="flex gap-2">
            <Button type="button" onClick={add} className="min-h-11 flex-1 rounded-full">Salvar</Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)} className="min-h-11 rounded-full">Cancelar</Button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="mt-1 flex min-h-11 items-center gap-2 rounded-full px-2 text-sm font-bold text-accent"><Plus className="h-4 w-4" aria-hidden />Adicionar playlist</button>
      )}
    </div>
  );
}

const APPS: [MusicApp, string][] = [["spotify", "Spotify"], ["youtube", "YouTube Music"]];

/** Configurações → Conexões, only in the Android app: which music app the workout controls. */
export function MusicAppCard() {
  const { app, inside, setChosen } = useMusicApp();
  const version = useAppAnswered();
  if (!inside) return null;
  return (
    <section className="rounded-2xl surface-card p-6">
      <h2 className="text-xl font-bold">Música no treino</h2>
      <p className="text-sm text-muted-foreground">O app que aparece na barra do treino e da corrida.</p>
      <div role="radiogroup" aria-label="Música no treino" className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-muted p-1 text-sm font-semibold">
        {APPS.map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={app === id} onClick={() => setChosen(id)} className={`min-h-11 rounded-full ${app === id ? "bg-card shadow-sm" : "text-muted-foreground"}`}>{label}</button>
        ))}
      </div>
      {app === "youtube" && (
        <>
          {!version && <p className="mt-3 text-sm text-warning-text">Para controlar o YouTube Music, instale a versão 0.3 do app ou mais nova.</p>}
          <YtPlaylists />
        </>
      )}
    </section>
  );
}
