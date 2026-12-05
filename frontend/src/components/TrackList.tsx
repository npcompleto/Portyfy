import { Clock3, ListEnd, ListStart, Play, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatTime } from "../lib/format";
import { useLibraryIds } from "../lib/personal";
import { currentTrack, usePlayer } from "../lib/player";
import type { Track } from "../lib/types";
import Cover from "./Cover";
import AddToPlaylist from "./personal/AddToPlaylist";
import HeartButton from "./personal/HeartButton";

interface Props {
  tracks: Track[];
  /** "album": numero traccia, niente colonna album; "full": copertina + album */
  variant?: "album" | "full";
  /** testo della colonna extra (es. data di aggiunta) */
  extra?: (index: number) => React.ReactNode;
  extraLabel?: string;
  onRemove?: (index: number) => void;
  /** riordino trascinando le righe */
  onMove?: (from: number, to: number) => void;
}

export default function TrackList({
  tracks,
  variant = "full",
  extra,
  extraLabel = "Aggiunto",
  onRemove,
  onMove,
}: Props) {
  const playTracks = usePlayer((s) => s.playTracks);
  const playNext = usePlayer((s) => s.playNext);
  const addToQueue = usePlayer((s) => s.addToQueue);
  const current = usePlayer(currentTrack);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const { likedTracks } = useLibraryIds();
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const full = variant === "full";
  const cols = full
    ? "grid-cols-[2rem_minmax(0,4fr)_minmax(0,3fr)_auto_7rem_4.5rem]"
    : "grid-cols-[2rem_minmax(0,1fr)_auto_7rem_4.5rem]";

  return (
    <div role="table" className="text-sm">
      <div
        role="row"
        className={`grid ${cols} items-center gap-4 border-b border-white/10 px-4 py-2 text-muted`}
      >
        <span className="text-right">#</span>
        <span>Titolo</span>
        {full && <span className="hidden md:block">Album</span>}
        <span className="hidden lg:block">{extra ? extraLabel : ""}</span>
        <span />
        <Clock3 className="h-4 w-4 justify-self-end" aria-label="Durata" />
      </div>
      <div className="mt-2">
        {tracks.map((t, i) => {
          const active = current?.id === t.id;
          const liked = likedTracks.has(t.id);
          return (
            <div
              role="row"
              key={`${t.id}-${i}`}
              onDoubleClick={() => playTracks(tracks, i)}
              draggable={!!onMove}
              onDragStart={onMove ? () => setDragFrom(i) : undefined}
              onDragOver={
                onMove
                  ? (e) => {
                      e.preventDefault();
                      setDragOver(i);
                    }
                  : undefined
              }
              onDragEnd={() => {
                setDragFrom(null);
                setDragOver(null);
              }}
              onDrop={
                onMove
                  ? () => {
                      if (dragFrom != null && dragFrom !== i) onMove(dragFrom, i);
                      setDragFrom(null);
                      setDragOver(null);
                    }
                  : undefined
              }
              className={`group grid ${cols} items-center gap-4 rounded-md px-4 py-2 hover:bg-white/10 ${
                dragOver === i && dragFrom !== null && dragFrom !== i
                  ? "border-t-2 border-accent"
                  : ""
              }`}
            >
              <div className="relative text-right text-muted tabular-nums">
                <span
                  className={`group-focus-within:invisible group-hover:invisible ${active ? "text-accent" : ""}`}
                >
                  {active && isPlaying ? "♪" : variant === "album" ? (t.track_no ?? i + 1) : i + 1}
                </span>
                <button
                  type="button"
                  aria-label={`Riproduci ${t.title}`}
                  onClick={() => playTracks(tracks, i)}
                  className="absolute inset-0 grid place-items-center text-white opacity-0 group-hover:opacity-100 focus:opacity-100"
                >
                  <Play className="h-4 w-4" fill="currentColor" />
                </button>
              </div>
              <div className="flex min-w-0 items-center gap-3">
                {full && <Cover src={t.cover_url} alt="" className="h-10 w-10 shrink-0" />}
                <div className="min-w-0">
                  <div className={`truncate text-base ${active ? "text-accent" : "text-white"}`}>
                    {t.title}
                  </div>
                  <Link
                    to={`/artists/${t.artist.id}`}
                    className="truncate text-muted hover:text-white hover:underline"
                  >
                    {t.artist.name}
                  </Link>
                </div>
              </div>
              {full && (
                <Link
                  to={`/albums/${t.album.id}`}
                  className="hidden truncate text-muted hover:text-white hover:underline md:block"
                >
                  {t.album.name}
                </Link>
              )}
              <span className="hidden text-muted lg:block">{extra?.(i)}</span>
              <div className="flex items-center justify-end gap-3 text-muted">
                <div className="flex gap-3 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    type="button"
                    title="Riproduci dopo"
                    aria-label={`Riproduci dopo: ${t.title}`}
                    onClick={() => playNext(t)}
                    className="hover:text-white"
                  >
                    <ListStart className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="Aggiungi in coda"
                    aria-label={`Aggiungi in coda: ${t.title}`}
                    onClick={() => addToQueue(t)}
                    className="hover:text-white"
                  >
                    <ListEnd className="h-4 w-4" />
                  </button>
                  <AddToPlaylist tracks={[t]} />
                  {onRemove && (
                    <button
                      type="button"
                      title="Rimuovi dalla playlist"
                      aria-label={`Rimuovi dalla playlist: ${t.title}`}
                      onClick={() => onRemove(i)}
                      className="hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <HeartButton
                  kind="tracks"
                  id={t.id}
                  name={t.title}
                  className={liked ? "" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}
                />
              </div>
              <span className="text-right text-muted tabular-nums">{formatTime(t.duration)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
