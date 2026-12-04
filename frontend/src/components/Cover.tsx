import { Disc3, User } from "lucide-react";
import { useState } from "react";

interface Props {
  src: string | null;
  alt: string;
  className?: string;
  round?: boolean;
}

export default function Cover({ src, alt, className = "", round = false }: Props) {
  const [failed, setFailed] = useState(false);
  const shape = round ? "rounded-full" : "rounded-md";
  if (!src || failed) {
    const Icon = round ? User : Disc3;
    return (
      <div
        className={`grid aspect-square place-items-center bg-elevated text-muted ${shape} ${className}`}
        aria-label={alt}
      >
        <Icon className="h-1/3 w-1/3" strokeWidth={1.5} />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`aspect-square object-cover ${shape} ${className}`}
    />
  );
}
