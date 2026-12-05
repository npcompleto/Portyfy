import { Heart } from "lucide-react";
import { useLibraryIds, useToggleFavorite } from "../../lib/personal";

type Kind = "tracks" | "albums" | "artists";

const LABELS: Record<Kind, [string, string]> = {
  tracks: ["Aggiungi a Brani che ti piacciono", "Rimuovi da Brani che ti piacciono"],
  albums: ["Salva nella tua libreria", "Rimuovi dalla tua libreria"],
  artists: ["Segui", "Smetti di seguire"],
};

export default function HeartButton({
  kind,
  id,
  name,
  size = "sm",
  className = "",
}: {
  kind: Kind;
  id: number;
  name?: string;
  size?: "sm" | "lg";
  className?: string;
}) {
  const ids = useLibraryIds();
  const toggle = useToggleFavorite(kind);
  const set =
    kind === "tracks" ? ids.likedTracks : kind === "albums" ? ids.savedAlbums : ids.followedArtists;
  const on = set.has(id);
  const label = LABELS[kind][on ? 1 : 0] + (name ? `: ${name}` : "");
  const icon = size === "lg" ? "h-8 w-8" : "h-4 w-4";
  return (
    <button
      type="button"
      title={LABELS[kind][on ? 1 : 0]}
      aria-label={label}
      aria-pressed={on}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle.mutate({ id, on: !on });
      }}
      className={`transition hover:scale-110 ${on ? "text-accent" : "text-muted hover:text-white"} ${className}`}
    >
      <Heart className={icon} fill={on ? "currentColor" : "none"} />
    </button>
  );
}
