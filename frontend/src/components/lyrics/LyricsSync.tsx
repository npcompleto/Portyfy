import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { currentTime, seekTo } from "../../lib/audio";
import { api } from "../../lib/api";
import { usePlayer } from "../../lib/player";
import type { Track } from "../../lib/types";

function stamp(t: number): string {
  const m = Math.floor(t / 60);
  const s = (t - m * 60).toFixed(2).padStart(5, "0");
  return `${String(m).padStart(2, "0")}:${s}`;
}

/** Sincronizzazione "a tocchi": durante l'ascolto si segna l'inizio di ogni riga. */
export default function LyricsSync({
  track,
  plain,
  onDone,
}: {
  track: Track;
  plain: string;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const lines = plain
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const [times, setTimes] = useState<number[]>([]);
  const setPlaying = usePlayer((s) => s.setPlaying);
  const current = useRef<HTMLLIElement | null>(null);
  const next = times.length;
  const complete = next >= lines.length;

  const mark = () => {
    if (!complete) setTimes((ts) => [...ts, currentTime()]);
  };
  const undo = () => setTimes((ts) => ts.slice(0, -1));
  const restart = () => {
    setTimes([]);
    seekTo(0);
    setPlaying(true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === "Enter" || e.key === "ArrowDown") {
        e.preventDefault();
        mark();
      } else if (e.key === "Backspace" || e.key === "ArrowUp") {
        e.preventDefault();
        undo();
      }
    };
    // in cattura: precede le scorciatoie globali (↑/↓ qui non cambiano il volume)
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  useEffect(() => {
    current.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [next]);

  const save = useMutation({
    mutationFn: () =>
      api.setLyrics(track.id, lines.map((l, i) => `[${stamp(times[i])}]${l}`).join("\n")),
    onSuccess: (data) => {
      qc.setQueryData(["lyrics", track.id], data);
      onDone();
    },
  });

  if (!lines.length) {
    return <p className="text-white/80">Serve prima un testo da sincronizzare.</p>;
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-white/80">
        Avvia il brano e premi <b>Invio</b> (o il pulsante) all'inizio di ogni riga.{" "}
        <b>Backspace</b> annulla l'ultima.
      </p>
      <div className="sticky top-16 z-10 flex flex-wrap gap-2 rounded-lg bg-black/40 p-2 backdrop-blur">
        <button
          type="button"
          onClick={mark}
          disabled={complete}
          className="rounded-full bg-white px-5 py-2 text-sm font-bold text-black disabled:opacity-50"
        >
          Segna riga ({Math.min(next + 1, lines.length)}/{lines.length})
        </button>
        <button type="button" onClick={undo} disabled={!times.length}
          className="rounded-full border border-white/50 px-4 py-2 text-sm font-bold disabled:opacity-40">
          Annulla ultima
        </button>
        <button type="button" onClick={restart}
          className="rounded-full border border-white/50 px-4 py-2 text-sm font-bold">
          Ricomincia
        </button>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={!complete || save.isPending}
          className="rounded-full bg-accent px-5 py-2 text-sm font-bold text-black disabled:opacity-40"
        >
          Salva sincronizzazione
        </button>
        <button type="button" onClick={onDone}
          className="rounded-full border border-white/50 px-4 py-2 text-sm font-bold">
          Chiudi
        </button>
      </div>
      <ol className="space-y-1 text-lg">
        {lines.map((l, i) => (
          <li
            key={i}
            ref={i === next ? current : undefined}
            className={`flex gap-4 rounded px-2 py-1 ${
              i === next ? "bg-white/20 font-bold text-white" : i < next ? "text-white/60" : "text-black/60"
            }`}
          >
            <span className="w-16 shrink-0 font-mono text-sm leading-7 tabular-nums">
              {times[i] != null ? stamp(times[i]) : "--:--.--"}
            </span>
            <span>{l}</span>
          </li>
        ))}
      </ol>
      {save.error && <p className="text-sm text-red-200">{save.error.message}</p>}
    </div>
  );
}
