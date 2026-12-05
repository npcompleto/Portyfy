import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { usePlayer } from "../lib/player";
import type { Album, Artist, Playlist } from "../lib/types";
import PlaylistCover from "./personal/PlaylistCover";
import Cover from "./Cover";
import PlayButton from "./PlayButton";

export function CardGrid({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2">{children}</div>
  );
}

function CardShell({
  to,
  cover,
  title,
  subtitle,
  onPlay,
}: {
  to: string;
  cover: React.ReactNode;
  title: string;
  subtitle: string;
  onPlay: () => void;
}) {
  return (
    <Link to={to} className="group rounded-lg p-3 transition hover:bg-elevated">
      <div className="relative mb-3">
        {cover}
        <PlayButton
          onClick={onPlay}
          className="absolute right-2 bottom-2 translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100"
        />
      </div>
      <div className="truncate font-semibold">{title}</div>
      <div className="truncate text-sm text-muted">{subtitle}</div>
    </Link>
  );
}

export function AlbumCard({ album }: { album: Album }) {
  const qc = useQueryClient();
  const playTracks = usePlayer((s) => s.playTracks);
  const play = async () => {
    const detail = await qc.fetchQuery({
      queryKey: ["album", album.id],
      queryFn: () => api.album(album.id),
    });
    playTracks(detail.tracks);
  };
  return (
    <CardShell
      to={`/albums/${album.id}`}
      cover={<Cover src={album.cover_url} alt={album.title} className="w-full shadow-lg" />}
      title={album.title}
      subtitle={[album.year, album.artist.name].filter(Boolean).join(" • ")}
      onPlay={play}
    />
  );
}

export function ArtistCard({ artist }: { artist: Artist }) {
  const qc = useQueryClient();
  const playTracks = usePlayer((s) => s.playTracks);
  const play = async () => {
    const detail = await qc.fetchQuery({
      queryKey: ["artist", artist.id],
      queryFn: () => api.artist(artist.id),
    });
    playTracks(detail.tracks);
  };
  return (
    <CardShell
      to={`/artists/${artist.id}`}
      cover={<Cover src={artist.cover_url} alt={artist.name} round className="w-full shadow-lg" />}
      title={artist.name}
      subtitle="Artista"
      onPlay={play}
    />
  );
}

export function PlaylistCard({ playlist }: { playlist: Playlist }) {
  const qc = useQueryClient();
  const playTracks = usePlayer((s) => s.playTracks);
  const play = async () => {
    const detail = await qc.fetchQuery({
      queryKey: ["playlist", playlist.id],
      queryFn: () => api.playlist(playlist.id),
    });
    playTracks(detail.entries.map((e) => e.track));
  };
  return (
    <CardShell
      to={`/playlists/${playlist.id}`}
      cover={<PlaylistCover playlist={playlist} className="w-full shadow-lg" />}
      title={playlist.name}
      subtitle={playlist.description || (playlist.smart ? "Playlist intelligente" : "Playlist")}
      onPlay={play}
    />
  );
}
