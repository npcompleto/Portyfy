import { useCoverGradient } from "../lib/colors";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Pencil, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { primaryBtn, secondaryBtn } from "../components/Modal";
import Modal from "../components/Modal";
import PlayButton from "../components/PlayButton";
import { EditPlaylistDialog } from "../components/personal/PlaylistDialogs";
import PlaylistCover from "../components/personal/PlaylistCover";
import TrackList from "../components/TrackList";
import { api } from "../lib/api";
import { formatLongDuration, plural } from "../lib/format";
import { usePlayer } from "../lib/player";
import type { PlaylistDetail } from "../lib/types";
import { ErrorMessage, Loading, PageSection } from "./common";

const dateFmt = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" });

export default function PlaylistPage() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const playTracks = usePlayer((s) => s.playTracks);
  const q = useQuery({ queryKey: ["playlist", id], queryFn: () => api.playlist(id) });

  const update = (pl: PlaylistDetail) => {
    qc.setQueryData(["playlist", id], pl);
    qc.invalidateQueries({ queryKey: ["playlists"] });
  };
  const remove = useMutation({
    mutationFn: (entryId: number) => api.removeFromPlaylist(id, entryId),
    onSuccess: update,
  });
  const move = useMutation({
    mutationFn: ({ entryId, to }: { entryId: number; to: number }) =>
      api.movePlaylistEntry(id, entryId, to),
    onMutate: ({ entryId, to }) => {
      // riordino immediato, confermato dalla risposta del server
      qc.setQueryData<PlaylistDetail>(["playlist", id], (old) => {
        if (!old) return old;
        const entries = [...old.entries];
        const from = entries.findIndex((e) => e.entry_id === entryId);
        const [item] = entries.splice(from, 1);
        entries.splice(to, 0, item);
        return { ...old, entries };
      });
    },
    onSuccess: update,
    onError: () => qc.invalidateQueries({ queryKey: ["playlist", id] }),
  });
  const del = useMutation({
    mutationFn: () => api.deletePlaylist(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["playlists"] });
      qc.removeQueries({ queryKey: ["playlist", id] });
      navigate("/");
    },
  });

  const header = useCoverGradient(q.data?.covers[0]);

  if (q.isPending) return <Loading />;
  if (q.error) return <ErrorMessage error={q.error} />;
  const pl = q.data;
  const tracks = pl.entries.map((e) => e.track);
  const iconBtn = "rounded-full p-2 text-muted transition hover:bg-white/10 hover:text-white";

  return (
    <>
      <div style={header} className="flex flex-col items-center gap-6 bg-gradient-to-b text-center sm:flex-row sm:items-end sm:text-left from-teal-800/60 to-transparent px-4 pt-8 pb-6 sm:px-6">
        <PlaylistCover playlist={pl} className="w-40 shrink-0 shadow-2xl sm:w-48 shadow-black/60" />
        <div className="min-w-0">
          <p className="flex items-center gap-1 text-sm font-semibold">
            {pl.smart && <Sparkles className="h-4 w-4" />}
            {pl.smart ? "Playlist intelligente" : "Playlist"}
          </p>
          <h1 className="my-2 line-clamp-2 text-3xl font-black sm:text-5xl">{pl.name}</h1>
          {pl.description && <p className="text-sm text-muted">{pl.description}</p>}
          <p className="mt-1 text-sm text-muted">
            {plural(pl.track_count, "brano", "brani")}
            {pl.duration > 0 && `, ${formatLongDuration(pl.duration)}`}
          </p>
        </div>
      </div>
      <PageSection>
        <div className="mb-6 flex items-center gap-2">
          <PlayButton size="lg" onClick={() => playTracks(tracks)} className="mr-4"
            label={`Riproduci ${pl.name}`} />
          <button type="button" className={iconBtn} onClick={() => setEditing(true)}
            title={pl.smart ? "Modifica regole" : "Modifica"} aria-label="Modifica playlist">
            <Pencil className="h-5 w-5" />
          </button>
          <a href={`/api/playlists/${id}/m3u`} className={iconBtn} title="Esporta M3U"
            aria-label="Esporta M3U" download>
            <Download className="h-5 w-5" />
          </a>
          <button type="button" className={iconBtn} onClick={() => setConfirmDelete(true)}
            title="Elimina" aria-label="Elimina playlist">
            <Trash2 className="h-5 w-5" />
          </button>
        </div>
        {tracks.length === 0 ? (
          <p className="py-8 text-muted">
            {pl.smart
              ? "Nessun brano rispetta le regole di questa playlist."
              : "Playlist vuota: aggiungi brani con il pulsante ⊕ nelle liste dei brani."}
          </p>
        ) : (
          <TrackList
            tracks={tracks}
            extra={
              pl.smart
                ? undefined
                : (i) => {
                    const at = pl.entries[i].added_at;
                    return at ? dateFmt.format(new Date(at)) : "";
                  }
            }
            onRemove={
              pl.smart ? undefined : (i) => remove.mutate(pl.entries[i].entry_id as number)
            }
            onMove={
              pl.smart
                ? undefined
                : (from, to) => move.mutate({ entryId: pl.entries[from].entry_id as number, to })
            }
          />
        )}
      </PageSection>
      {editing && <EditPlaylistDialog playlist={pl} onClose={() => setEditing(false)} />}
      {confirmDelete && (
        <Modal title="Eliminare la playlist?" onClose={() => setConfirmDelete(false)}>
          <p className="mb-6 text-sm text-muted">
            “{pl.name}” verrà eliminata. I brani restano nella libreria.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryBtn} onClick={() => setConfirmDelete(false)}>
              Annulla
            </button>
            <button type="button" className={primaryBtn} onClick={() => del.mutate()}
              disabled={del.isPending}>
              Elimina
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
