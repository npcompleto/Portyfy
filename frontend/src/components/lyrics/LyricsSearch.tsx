import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/api";
import { formatTime } from "../../lib/format";
import type { Track } from "../../lib/types";

export default function LyricsSearch({ track, onDone }: { track: Track; onDone: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(`${track.artist.name} ${track.title}`);
  const [query, setQuery] = useState(text);
  const results = useQuery({
    queryKey: ["lyrics-search", track.id, query],
    queryFn: () => api.searchLyrics(track.id, query),
    staleTime: 5 * 60_000,
  });
  const link = useMutation({
    mutationFn: (id: number) => api.linkLyrics(track.id, id),
    onSuccess: (data) => {
      qc.setQueryData(["lyrics", track.id], data);
      onDone();
    },
  });

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(text.trim());
        }}
        className="flex gap-2"
      >
        <label className="relative flex-1">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-white/60" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Cerca testo su LRCLIB"
            className="w-full rounded-full bg-black/30 py-2 pr-4 pl-9 text-sm text-white placeholder:text-white/50 focus:ring-2 focus:ring-white focus:outline-none"
          />
        </label>
        <button type="submit" className="rounded-full bg-white px-5 text-sm font-bold text-black">
          Cerca
        </button>
      </form>
      {results.isPending && <Loader2 className="h-5 w-5 animate-spin" />}
      {results.error && <p className="text-sm text-red-200">{results.error.message}</p>}
      {results.data?.length === 0 && <p className="text-sm text-white/70">Nessun risultato.</p>}
      <ul className="space-y-1">
        {results.data?.map((c) => (
          <li
            key={c.id}
            className="flex items-center gap-3 rounded-md bg-black/20 p-3 hover:bg-black/30"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">
                {c.track} <span className="font-normal text-white/70">· {c.artist}</span>
              </div>
              <div className="truncate text-xs text-white/70">
                {c.album} · {formatTime(c.duration)}
                {Math.abs(c.duration - track.duration) > 3 && (
                  <span className="text-amber-200">
                    {" "}
                    (il brano dura {formatTime(track.duration)})
                  </span>
                )}
              </div>
              {c.preview && <div className="truncate text-xs text-white/50">{c.preview}</div>}
            </div>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                c.synced ? "bg-accent/90 text-black" : "bg-white/20"
              }`}
            >
              {c.instrumental ? "strumentale" : c.synced ? "sincronizzato" : "solo testo"}
            </span>
            <button
              type="button"
              onClick={() => link.mutate(c.id)}
              disabled={link.isPending}
              className="shrink-0 rounded-full border border-white/50 px-3 py-1 text-xs font-bold hover:border-white"
            >
              Usa
            </button>
          </li>
        ))}
      </ul>
      {link.error && <p className="text-sm text-red-200">{link.error.message}</p>}
    </div>
  );
}
