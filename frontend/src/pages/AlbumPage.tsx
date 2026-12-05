import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import Cover from "../components/Cover";
import PlayButton from "../components/PlayButton";
import AddToPlaylist from "../components/personal/AddToPlaylist";
import HeartButton from "../components/personal/HeartButton";
import TrackList from "../components/TrackList";
import { api } from "../lib/api";
import { formatLongDuration, plural } from "../lib/format";
import { currentTrack, usePlayer } from "../lib/player";
import { ErrorMessage, Loading, PageSection } from "./common";

export default function AlbumPage() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["album", id], queryFn: () => api.album(id) });
  const playTracks = usePlayer((s) => s.playTracks);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const current = usePlayer(currentTrack);
  const isPlaying = usePlayer((s) => s.isPlaying);

  if (q.isPending) return <Loading />;
  if (q.error) return <ErrorMessage error={q.error} />;
  const album = q.data;
  const playingThis = current?.album.id === album.id;

  return (
    <>
      <div className="flex items-end gap-6 bg-gradient-to-b from-zinc-600/60 to-transparent px-6 pt-8 pb-6">
        <Cover
          src={album.cover_url}
          alt={album.title}
          className="w-48 shrink-0 shadow-2xl shadow-black/60"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold">Album</p>
          <h1 className="my-2 line-clamp-2 text-5xl font-black">{album.title}</h1>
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
        </div>
        <TrackList tracks={album.tracks} variant="album" />
      </PageSection>
    </>
  );
}
