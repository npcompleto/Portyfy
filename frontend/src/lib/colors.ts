import { useEffect, useState } from "react";
import { useSettings } from "./settings";

export const FALLBACK_COLOR = "rgb(83 83 83)";
const cache = new Map<string, string>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

/**
 * Colore dominante di un'immagine: media dei pixel pesata per saturazione,
 * con luminosità limitata perché il testo bianco resti leggibile.
 */
export function dominantColor(img: HTMLImageElement): string {
  const size = 24;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return FALLBACK_COLOR;
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  let r = 0;
  let g = 0;
  let b = 0;
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    // i pixel quasi bianchi/neri o grigi contano poco
    const w = 0.05 + s * (1 - Math.abs(l - 0.5) * 1.6);
    if (w <= 0) continue;
    r += data[i] * w;
    g += data[i + 1] * w;
    b += data[i + 2] * w;
    total += w;
  }
  if (total === 0) return FALLBACK_COLOR;
  const [h, s, l] = rgbToHsl(r / total, g / total, b / total);
  const sat = Math.min(0.75, s * 1.2);
  const light = Math.min(0.42, Math.max(0.22, l));
  return `hsl(${Math.round(h)} ${Math.round(sat * 100)}% ${Math.round(light * 100)}%)`;
}

/** Colore dominante della copertina (o un grigio neutro). */
export function useCoverColor(url: string | null): string {
  const enabled = useSettings((s) => s.dynamicColors);
  const [color, setColor] = useState(() => (url && cache.get(url)) || FALLBACK_COLOR);
  useEffect(() => {
    if (!url || !enabled) {
      setColor(FALLBACK_COLOR);
      return;
    }
    const cached = cache.get(url);
    if (cached) {
      setColor(cached);
      return;
    }
    let alive = true;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      let c = FALLBACK_COLOR;
      try {
        c = dominantColor(img);
      } catch {
        /* immagine non leggibile (es. canvas "tainted") */
      }
      cache.set(url, c);
      if (alive) setColor(c);
    };
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url, enabled]);
  return color;
}

/** Sfondo sfumato in tinta con la copertina (undefined = sfondo predefinito della pagina). */
export function useCoverGradient(
  url: string | null | undefined,
  to = "transparent",
): React.CSSProperties | undefined {
  const enabled = useSettings((s) => s.dynamicColors);
  useSettings((s) => s.theme); // ricalcolo al cambio di tema
  const color = useCoverColor(url ?? null);
  if (!url || !enabled) return undefined;
  // sul tema chiaro una tinta più tenue, perché il testo è scuro
  const light = document.documentElement.dataset.theme === "light" && to === "transparent";
  const from = light ? `color-mix(in srgb, ${color} 40%, transparent)` : color;
  return { backgroundImage: `linear-gradient(to bottom, ${from}, ${to})` };
}
