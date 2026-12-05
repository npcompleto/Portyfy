import { useQuery } from "@tanstack/react-query";
import { Pencil, Radio } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { EditAlbumDialog } from "../components/metadata/EditDialogs";
import { useMe } from "../lib/me";
import { startRadio } from "../lib/radio";
import Cover from "../components/Cover";
import PlayButton from "../components/PlayButton";
import AddToPlaylist from "../components/personal/AddToPlaylist";
import HeartButton from "../components/personal/HeartButton";
import TrackList from "../components/TrackList";
import { api } from "../lib/api";
import { formatLongDuration, plural } from "../lib/format";
import { useCoverGradient } from "../lib/colors";
import { currentTrack, usePlayer } from "../lib/player";
import { ErrorMessage, Loading, PageSection } from "./common";

export default function AlbumPage() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["album", id], queryFn: () => api.album(id) });
  const playTracks = usePlayer((s) => s.playTracks);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const current = usePlayer(currentTrack);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const header = useCoverGradient(q.data?.cover_url);
  const me = useMe();
  const [editing, setEditing] = useState(false);

  if (q.isPending) return <Loading />;
  if (q.error) return <ErrorMessage error={q.error} />;
  const album = q.data;
  const playingThis = current?.album.id === album.id;

  return (
    <>
      <div style={header} className="flex flex-col items-center gap-6 bg-gradient-to-b text-center sm:flex-row sm:items-end sm:text-left from-zinc-600/60 to-transparent px-4 pt-8 pb-6 sm:px-6">
        <Cover
          src={album.cover_url}
          alt={album.title}
          className="w-40 shrink-0 shadow-2xl sm:w-48 shadow-black/60"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold">Album</p>
          <h1 className="my-2 line-clamp-2 text-3xl font-black sm:text-5xl">{album.title}</h1>
          <p className="text-sm">
            <Link to={`/artists/${album.artist.id}`} className="font-semibold hover:underline">
              {album.artist.name}
            </Link>
            <span className="text-muted">
              {album.year && ` • ${album.year}`} • {plural(album.tracks.length, "brano", "brani")},{" "}
              {formatLongDuration(album.duration)}
            </span>
          </p>
        </div>
      </div>
      <PageSection>
        <div className="mb-6 flex items-center gap-6">
          <PlayButton
            size="lg"
            playing={playingThis && isPlaying}
            onClick={() => (playingThis ? togglePlay() : playTracks(album.tracks))}
          />
          <HeartButton kind="albums" id={album.id} name={album.title} size="lg" />
          <AddToPlaylist tracks={album.tracks} label="Aggiungi l'album a una playlist" />
          <button
            type="button"
            onClick={() => album.tracks[0] && startRadio({ track_id: album.tracks[0].id })}
            title="Avvia radio dall'album"
            aria-label="Avvia radio dall'album"
            className="text-muted transition hover:text-white"
          >
            <Radio className="h-6 w-6" />
          </button>
          {me?.is_admin && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              title="Modifica album"
              aria-label="Modifica album"
              className="text-muted transition hover:text-white"
            >
              <Pencil className="h-5 w-5" />
            </button>
          )}
        </div>
        <TrackList tracks={album.tracks} variant="album" />
      </PageSection>
      {editing && <EditAlbumDialog album={album} onClose={() => setEditing(false)} />}
    </>
  );
}
