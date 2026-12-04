import { Pause, Play } from "lucide-react";

interface Props {
  playing?: boolean;
  onClick: () => void;
  size?: "md" | "lg";
  className?: string;
  label?: string;
}

export default function PlayButton({ playing, onClick, size = "md", className = "", label }: Props) {
  const dims = size === "lg" ? "h-14 w-14" : "h-12 w-12";
  const icon = size === "lg" ? "h-6 w-6" : "h-5 w-5";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      aria-label={label ?? (playing ? "Pausa" : "Riproduci")}
      className={`grid ${dims} place-items-center rounded-full bg-accent text-black shadow-lg shadow-black/40 transition hover:scale-105 hover:bg-accent-strong ${className}`}
    >
      {playing ? (
        <Pause className={icon} fill="currentColor" />
      ) : (
        <Play className={`${icon} translate-x-0.5`} fill="currentColor" />
      )}
    </button>
  );
}
