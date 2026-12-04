import { Clock3, ListEnd, ListPlus, Play } from "lucide-react";
import { Link } from "react-router-dom";
import { formatTime } from "../lib/format";
import { currentTrack, usePlayer } from "../lib/player";
import type { Track } from "../lib/types";
import Cover from "./Cover";

interface Props {
  tracks: Track[];
  /** "album": numero traccia, niente colonna album; "full": copertina + album */
  variant?: "album" | "full";
}

export default function TrackList({ tracks, variant = "full" }: Props) {
  const playTracks = usePlayer((s) => s.playTracks);
  const playNext = usePlayer((s) => s.playNext);
  const addToQueue = usePlayer((s) => s.addToQueue);
  const current = usePlayer(currentTrack);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const full = variant === "full";
  const cols = full
    ? "grid-cols-[2rem_minmax(0,4fr)_minmax(0,3fr)_5rem_4.5rem]"
    : "grid-cols-[2rem_minmax(0,1fr)_5rem_4.5rem]";

  return (
    <div role="table" className="text-sm">
      <div
        role="row"
        className={`grid ${cols} items-center gap-4 border-b border-white/10 px-4 py-2 text-muted`}
      >
        <span className="text-right">#</span>
        <span>Titolo</span>
        {full && <span className="hidden md:block">Album</span>}
        <span />
        <Clock3 className="h-4 w-4 justify-self-end" aria-label="Durata" />
      </div>
      <div className="mt-2">
        {tracks.map((t, i) => {
          const active = current?.id === t.id;
          return (
            <div
              role="row"
              key={`${t.id}-${i}`}
              onDoubleClick={() => playTracks(tracks, i)}
              className={`group grid ${cols} items-center gap-4 rounded-md px-4 py-2 hover:bg-white/10`}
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
              <div className="flex justify-end gap-2 text-muted opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                <button
                  type="button"
                  title="Riproduci dopo"
                  aria-label={`Riproduci dopo: ${t.title}`}
                  onClick={() => playNext(t)}
                  className="hover:text-white"
                >
                  <ListPlus className="h-4 w-4" />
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
              </div>
              <span className="text-right text-muted tabular-nums">{formatTime(t.duration)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
