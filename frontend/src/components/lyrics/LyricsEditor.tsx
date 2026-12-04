import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../lib/api";
import type { Lyrics, Track } from "../../lib/types";

export default function LyricsEditor({
  track,
  lyrics,
  onDone,
}: {
  track: Track;
  lyrics: Lyrics | undefined;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState(lyrics?.raw ?? "");
  const save = useMutation({
    mutationFn: () => api.setLyrics(track.id, text),
    onSuccess: (data) => {
      qc.setQueryData(["lyrics", track.id], data);
      onDone();
    },
  });

  return (
    <div className="space-y-3">
      <p className="text-sm text-white/80">
        Scrivi o incolla il testo. Per un testo sincronizzato usa il formato LRC, ad esempio{" "}
        <code className="rounded bg-black/30 px-1">[01:23.45]Riga del testo</code>, oppure salva
        il testo semplice e usa “Sincronizza”.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Testo del brano"
        rows={18}
        className="w-full rounded-md bg-black/30 p-3 font-mono text-sm text-white focus:ring-2 focus:ring-white focus:outline-none"
      />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="rounded-full bg-white px-5 py-2 text-sm font-bold text-black disabled:opacity-50"
        >
          Salva
        </button>
        <button
          type="button"
          onClick={onDone}
          className="rounded-full border border-white/50 px-5 py-2 text-sm font-bold hover:border-white"
        >
          Annulla
        </button>
      </div>
      {save.error && <p className="text-sm text-red-200">{save.error.message}</p>}
    </div>
  );
}
