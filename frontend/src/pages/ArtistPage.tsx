import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { AlbumCard, CardGrid } from "../components/Cards";
import Cover from "../components/Cover";
import PlayButton from "../components/PlayButton";
import { useLibraryIds, useToggleFavorite } from "../lib/personal";
import TrackList from "../components/TrackList";
import { api } from "../lib/api";
import { plural } from "../lib/format";
import { useCoverGradient } from "../lib/colors";
import { usePlayer } from "../lib/player";
import { startRadio } from "../lib/radio";
import { Radio } from "lucide-react";
import { ErrorMessage, Loading, PageSection } from "./common";

export default function ArtistPage() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["artist", id], queryFn: () => api.artist(id) });
  const playTracks = usePlayer((s) => s.playTracks);
  const { followedArtists } = useLibraryIds();
  const follow = useToggleFavorite("artists");
  const header = useCoverGradient(q.data?.cover_url);

  if (q.isPending) return <Loading />;
  if (q.error) return <ErrorMessage error={q.error} />;
  const artist = q.data;

  return (
    <>
      <div style={header} className="flex flex-col items-center gap-6 bg-gradient-to-b text-center sm:flex-row sm:items-end sm:text-left from-rose-900/50 to-transparent px-4 pt-8 pb-6 sm:px-6">
        <Cover
          src={artist.cover_url}
          alt={artist.name}
          round
          className="w-40 shrink-0 shadow-2xl sm:w-48 shadow-black/60"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold">Artista</p>
          <h1 className="my-2 line-clamp-2 text-4xl font-black sm:text-6xl">{artist.name}</h1>
          <p className="text-sm text-muted">
            {plural(artist.albums.length, "album", "album")} ·{" "}
            {plural(artist.tracks.length, "brano", "brani")}
          </p>
        </div>
      </div>
      <PageSection>
        <div className="mb-6 flex items-center gap-6">
          <PlayButton size="lg" onClick={() => playTracks(artist.tracks)} />
          <button
            type="button"
            aria-pressed={followedArtists.has(artist.id)}
            onClick={() =>
              follow.mutate({ id: artist.id, on: !followedArtists.has(artist.id) })
            }
            className="rounded-full border border-white/40 px-4 py-1.5 text-sm font-bold transition hover:scale-105 hover:border-white"
          >
            {followedArtists.has(artist.id) ? "Segui già" : "Segui"}
          </button>
          <button
            type="button"
            onClick={() => startRadio({ artist_id: artist.id })}
            title="Brani dell'artista e di artisti simili"
            className="flex items-center gap-2 rounded-full border border-white/40 px-4 py-1.5 text-sm font-bold transition hover:scale-105 hover:border-white"
          >
            <Radio className="h-4 w-4" /> Radio
          </button>
        </div>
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
