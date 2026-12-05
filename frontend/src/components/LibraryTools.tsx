import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AudioLines, MicVocal, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { plural } from "../lib/format";
import type { User } from "../lib/types";

const toolBtn =
  "flex items-center gap-2 rounded-full border border-white/20 px-3 py-1.5 font-semibold text-white transition hover:border-white disabled:opacity-60";

/** Riepilogo della libreria e strumenti di amministrazione (scansione, testi, volume). */
export default function LibraryTools({ user }: { user: User }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["library-status"],
    queryFn: api.libraryStatus,
    refetchInterval: (q) =>
      q.state.data?.running || q.state.data?.loudness.running ? 1500 : 30_000,
  });
  const lyricsStatus = useQuery({
    queryKey: ["lyrics-status"],
    queryFn: api.lyricsStatus,
    enabled: user.is_admin,
    refetchInterval: (q) => (q.state.data?.running ? 1500 : false),
  });
  const fetchLyrics = useMutation({
    mutationFn: api.fetchMissingLyrics,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["lyrics-status"] }),
  });
  const scan = useMutation({
    mutationFn: api.scan,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["library-status"] }),
  });
  const loudness = useMutation({
    mutationFn: api.analyzeLoudness,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["library-status"] }),
  });
  const s = status.data;
  const ls = lyricsStatus.data;
  const running = s?.running ?? false;

  return (
    <div className="space-y-2 text-xs text-muted">
      {s && (
        <p>
          {plural(s.tracks, "brano", "brani")} · {plural(s.albums, "album", "album")} ·{" "}
          {plural(s.artists, "artista", "artisti")}
        </p>
      )}
      {user.is_admin && (
        <button
          type="button"
          onClick={() => scan.mutate()}
          disabled={running || scan.isPending}
          className={toolBtn}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${running ? "animate-spin" : ""}`} />
          {running ? "Scansione in corso…" : "Aggiorna libreria"}
        </button>
      )}
      {user.is_admin && (
        <button
          type="button"
          onClick={() => fetchLyrics.mutate()}
          disabled={ls?.running || fetchLyrics.isPending}
          className={toolBtn}
        >
          <MicVocal className={`h-3.5 w-3.5 ${ls?.running ? "animate-pulse" : ""}`} />
          {ls?.running ? `Testi: ${ls.done}/${ls.total}…` : "Recupera testi mancanti"}
        </button>
      )}
      {user.is_admin && s && (s.loudness_missing > 0 || s.loudness.running) && (
        <button
          type="button"
          onClick={() => loudness.mutate()}
          disabled={s.loudness.running || loudness.isPending}
          title="Misura il volume dei brani senza ReplayGain (per la normalizzazione)"
          className={toolBtn}
        >
          <AudioLines className={`h-3.5 w-3.5 ${s.loudness.running ? "animate-pulse" : ""}`} />
          {s.loudness.running
            ? `Volume: ${s.loudness.done}/${s.loudness.total}…`
            : `Analizza volume (${s.loudness_missing})`}
        </button>
      )}
      {user.is_admin && ls && !ls.running && ls.finished_at && (
        <p>
          Testi trovati: {ls.found}/{ls.total}
          {ls.error && <span className="text-amber-400"> · {ls.error}</span>}
        </p>
      )}
      {user.is_admin && s?.last_result && !running && (
        <p>
          Ultima scansione: +{s.last_result.added} / ~{s.last_result.updated} / −
          {s.last_result.removed} in {s.last_result.seconds}s
          {s.last_result.errors.length > 0 && (
            <span title={s.last_result.errors.join("\n")} className="text-amber-400">
              {" "}
              · {plural(s.last_result.errors.length, "errore", "errori")}
            </span>
          )}
        </p>
      )}
    </div>
  );
}
