import { Heart, ListMusic, Sparkles } from "lucide-react";
import type { Playlist } from "../../lib/types";

/** Copertina a mosaico (fino a 4 album) o icona se la playlist è vuota. */
export default function PlaylistCover({
  playlist,
  className = "",
}: {
  playlist: Pick<Playlist, "covers" | "smart">;
  className?: string;
}) {
  const { covers } = playlist;
  if (covers.length >= 4) {
    return (
      <div className={`grid aspect-square grid-cols-2 overflow-hidden rounded-md ${className}`}>
        {covers.slice(0, 4).map((c) => (
          <img key={c} src={c} alt="" loading="lazy" className="h-full w-full object-cover" />
        ))}
      </div>
    );
  }
  if (covers.length) {
    return (
      <img src={covers[0]} alt="" loading="lazy"
        className={`aspect-square rounded-md object-cover ${className}`} />
    );
  }
  const Icon = playlist.smart ? Sparkles : ListMusic;
  return (
    <div className={`grid aspect-square place-items-center rounded-md bg-elevated text-muted ${className}`}>
      <Icon className="h-1/3 w-1/3" strokeWidth={1.5} />
    </div>
  );
}

export function LikedCover({ className = "" }: { className?: string }) {
  return (
    <div
      className={`grid aspect-square place-items-center rounded-md bg-gradient-to-br from-indigo-700 to-sky-300 ${className}`}
    >
      <Heart className="h-1/3 w-1/3 text-white" fill="currentColor" />
    </div>
  );
}
