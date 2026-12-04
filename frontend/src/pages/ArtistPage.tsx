import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { AlbumCard, CardGrid } from "../components/Cards";
import Cover from "../components/Cover";
import PlayButton from "../components/PlayButton";
import TrackList from "../components/TrackList";
import { api } from "../lib/api";
import { plural } from "../lib/format";
import { usePlayer } from "../lib/player";
import { ErrorMessage, Loading, PageSection } from "./common";

export default function ArtistPage() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["artist", id], queryFn: () => api.artist(id) });
  const playTracks = usePlayer((s) => s.playTracks);

  if (q.isPending) return <Loading />;
  if (q.error) return <ErrorMessage error={q.error} />;
  const artist = q.data;

  return (
    <>
      <div className="flex items-end gap-6 bg-gradient-to-b from-rose-900/50 to-transparent px-6 pt-8 pb-6">
        <Cover
          src={artist.cover_url}
          alt={artist.name}
          round
          className="w-48 shrink-0 shadow-2xl shadow-black/60"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold">Artista</p>
          <h1 className="my-2 line-clamp-2 text-6xl font-black">{artist.name}</h1>
          <p className="text-sm text-muted">
            {plural(artist.albums.length, "album", "album")} ·{" "}
            {plural(artist.tracks.length, "brano", "brani")}
          </p>
        </div>
      </div>
      <PageSection>
        <PlayButton size="lg" onClick={() => playTracks(artist.tracks)} className="mb-6" />
        <h2 className="mb-4 text-2xl font-bold">Brani</h2>
        <TrackList tracks={artist.tracks} />
      </PageSection>
      {artist.albums.length > 0 && (
        <PageSection title="Discografia">
          <CardGrid>
            {artist.albums.map((a) => (
              <AlbumCard key={a.id} album={a} />
            ))}
          </CardGrid>
        </PageSection>
      )}
    </>
  );
}
