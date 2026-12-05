import { useCoverGradient } from "../lib/colors";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Pencil, Plus, RotateCcw, Search, Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Cover from "../components/Cover";
import LyricsEditor from "../components/lyrics/LyricsEditor";
import LyricsSearch from "../components/lyrics/LyricsSearch";
import LyricsSync from "../components/lyrics/LyricsSync";
import SyncedLyrics from "../components/lyrics/SyncedLyrics";
import { api } from "../lib/api";
import { currentTrack, usePlayer } from "../lib/player";
import type { Lyrics, LyricsSource, Track } from "../lib/types";

type Mode = "view" | "search" | "edit" | "sync";

const SOURCE_LABEL: Record<LyricsSource, string> = {
  manual: "scelto o modificato a mano",
  lrclib: "LRCLIB",
  lrc_file: "file .lrc",
  embedded: "tag del file",
};

const btn =
  "flex items-center gap-1.5 rounded-full bg-black/25 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-black/40 disabled:opacity-40";

function OffsetControl({ track, lyrics }: { track: Track; lyrics: Lyrics }) {
  const qc = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useMutation({
    mutationFn: (ms: number) => api.setLyricsOffset(track.id, ms),
  });
  const change = (ms: number) => {
    qc.setQueryData<Lyrics>(["lyrics", track.id], (old) => old && { ...old, offset_ms: ms });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save.mutate(ms), 600);
  };
  const ms = lyrics.offset_ms;
  return (
    <div className="flex items-center gap-1 rounded-full bg-black/25 px-2 py-1 text-xs font-bold">
      <Timer className="h-3.5 w-3.5" aria-hidden />
      <button type="button" aria-label="Testo in ritardo di 0,25 secondi"
        title="Il testo arriva troppo presto" onClick={() => change(ms - 250)}
        className="rounded-full p-0.5 hover:bg-white/20">
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="w-14 text-center tabular-nums" title="Anticipo del testo">
        {ms > 0 ? "+" : ""}
        {(ms / 1000).toFixed(2)} s
      </span>
      <button type="button" aria-label="Testo in anticipo di 0,25 secondi"
        title="Il testo arriva troppo tardi" onClick={() => change(ms + 250)}
        className="rounded-full p-0.5 hover:bg-white/20">
        <Plus className="h-3.5 w-3.5" />
      </button>
      {ms !== 0 && (
        <button type="button" aria-label="Azzera sincronizzazione" onClick={() => change(0)}
          className="rounded-full p-0.5 hover:bg-white/20">
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

function LyricsBody({ track }: { track: Track }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>("view");
  const q = useQuery({
    queryKey: ["lyrics", track.id],
    queryFn: () => api.lyrics(track.id),
    staleTime: Infinity,
  });
  const reset = useMutation({
    mutationFn: () => api.resetLyrics(track.id),
    onSuccess: (data) => qc.setQueryData(["lyrics", track.id], data),
  });

  useEffect(() => setMode("view"), [track.id]);

  const l = q.data;
  const back = () => setMode("view");

  return (
    <div className="px-6 pb-10 md:px-10">
      <div className="sticky top-14 z-10 -mx-2 mb-4 flex flex-wrap items-center gap-2 px-2 py-2">
        <Link to={`/albums/${track.album.id}`} className="mr-2 flex min-w-0 items-center gap-3">
          <Cover src={track.cover_url} alt="" className="h-12 w-12 shadow-lg" />
          <div className="min-w-0">
            <div className="truncate font-bold">{track.title}</div>
            <div className="truncate text-sm text-white/75">{track.artist.name}</div>
          </div>
        </Link>
        <span className="flex-1" />
        {l?.synced && mode === "view" && <OffsetControl track={track} lyrics={l} />}
        <button type="button" className={btn} onClick={() => setMode("search")}>
          <Search className="h-3.5 w-3.5" /> Cerca testo
        </button>
        <button type="button" className={btn} onClick={() => setMode("edit")}>
          <Pencil className="h-3.5 w-3.5" /> Modifica
        </button>
        <button type="button" className={btn} onClick={() => setMode("sync")}
          disabled={!l?.plain}>
          <Timer className="h-3.5 w-3.5" /> Sincronizza
        </button>
        {l?.source === "manual" && (
          <button type="button" className={btn} onClick={() => reset.mutate()}
            title="Torna al testo trovato automaticamente">
            <RotateCcw className="h-3.5 w-3.5" /> Ripristina
          </button>
        )}
      </div>

      {mode === "search" && <LyricsSearch track={track} onDone={back} />}
      {mode === "edit" && <LyricsEditor track={track} lyrics={l} onDone={back} />}
      {mode === "sync" && l && <LyricsSync track={track} plain={l.plain} onDone={back} />}

      {mode === "view" && (
        <>
          {q.isPending && <p className="py-20 text-2xl font-bold text-white/70">Cerco il testo…</p>}
          {q.error && <p className="py-20 text-red-200">Errore: {q.error.message}</p>}
          {l && !l.found && (
            <div className="py-20">
              <p className="text-3xl font-bold">Nessun testo trovato.</p>
              <p className="mt-2 text-white/80">
                {l.error
                  ? `Impossibile contattare LRCLIB (${l.error}).`
                  : "Puoi cercarlo con un'altra formulazione o scriverlo tu."}
              </p>
              <div className="mt-6 flex gap-2">
                <button type="button" onClick={() => setMode("search")}
                  className="rounded-full bg-white px-5 py-2 text-sm font-bold text-black">
                  Cerca testo
                </button>
                <button type="button" onClick={() => setMode("edit")}
                  className="rounded-full border border-white/60 px-5 py-2 text-sm font-bold">
                  Scrivi testo
                </button>
              </div>
            </div>
          )}
          {l?.found && l.instrumental && !l.plain && (
            <p className="py-20 text-3xl font-bold">♪ Brano strumentale</p>
          )}
          {l?.found && l.synced && <SyncedLyrics lines={l.lines} offsetMs={l.offset_ms} />}
          {l?.found && !l.synced && l.plain && (
            <>
              <p className="mb-6 text-xs text-white/70">
                Testo non sincronizzato: usa “Sincronizza” per seguirlo durante l'ascolto.
              </p>
              <div className="text-2xl leading-relaxed font-bold whitespace-pre-line">
                {l.plain}
              </div>
            </>
          )}
          {l?.found && l.source && (
            <p className="mt-10 text-xs text-white/60">Fonte: {SOURCE_LABEL[l.source]}</p>
          )}
        </>
      )}
    </div>
  );
}

export default function LyricsPage() {
  const track = usePlayer(currentTrack);
  const bg = useCoverGradient(track?.cover_url, "rgb(0 0 0 / 0.85)");
  return (
    <div data-theme="dark" style={bg} className="min-h-full bg-gradient-to-b from-[#5b3f9e] to-[#2c1e52] text-white">
      {track ? (
        <LyricsBody key={track.id} track={track} />
      ) : (
        <p className="px-10 py-20 text-2xl font-bold">
          Avvia un brano per vederne il testo.
        </p>
      )}
    </div>
  );
}
