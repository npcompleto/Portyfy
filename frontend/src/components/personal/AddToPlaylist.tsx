import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CirclePlus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { usePlaylists } from "../../lib/personal";
import type { Track } from "../../lib/types";

/** Menu "Aggiungi a playlist" per uno o più brani. */
export default function AddToPlaylist({
  tracks,
  label,
  className = "",
}: {
  tracks: Track[];
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const playlists = usePlaylists();
  const regular = (playlists.data ?? []).filter((p) => !p.smart);
  const ids = tracks.map((t) => t.id);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2000);
    return () => clearTimeout(t);
  }, [toast]);

  const done = (name: string) => {
    qc.invalidateQueries({ queryKey: ["playlists"] });
    qc.invalidateQueries({ queryKey: ["playlist"] });
    setOpen(false);
    setToast(`Aggiunto a ${name}`);
  };
  const add = useMutation({
    mutationFn: (id: number) => api.addToPlaylist(id, ids),
    onSuccess: (pl) => done(pl.name),
  });
  const create = useMutation({
    mutationFn: () =>
      api.createPlaylist({
        name: tracks.length === 1 ? tracks[0].title : "Nuova playlist",
        track_ids: ids,
      }),
    onSuccess: (pl) => {
      done(pl.name);
      navigate(`/playlists/${pl.id}`);
    },
  });

  return (
    <div className={`relative ${className}`} ref={ref}>
      <button
        type="button"
        title="Aggiungi a playlist"
        aria-label={label ?? `Aggiungi a playlist${tracks.length === 1 ? `: ${tracks[0].title}` : ""}`}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className="text-muted hover:text-white"
      >
        <CirclePlus className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 max-h-80 w-60 overflow-y-auto rounded-md bg-elevated p-1 text-sm shadow-xl shadow-black/60">
          <div className="px-3 py-2 text-xs font-semibold text-muted">Aggiungi a playlist</div>
          <button
            type="button"
            onClick={() => create.mutate()}
            className="flex w-full items-center gap-2 rounded px-3 py-2 text-left hover:bg-white/10"
          >
            <Plus className="h-4 w-4" /> Nuova playlist
          </button>
          {regular.length > 0 && <div className="my-1 border-t border-white/10" />}
          {regular.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => add.mutate(p.id)}
              className="block w-full truncate rounded px-3 py-2 text-left hover:bg-white/10"
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
      {toast &&
        createPortal(
          <div
            role="status"
            className="fixed bottom-28 left-1/2 z-50 -translate-x-1/2 rounded-md bg-sky-600 px-4 py-2 text-sm font-semibold shadow-lg"
          >
            {toast}
          </div>,
          document.body,
        )}
    </div>
  );
}
