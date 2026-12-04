import { useEffect, useRef, useState } from "react";
import { currentTime, seekTo } from "../../lib/audio";
import { usePlayer } from "../../lib/player";
import type { LyricLine } from "../../lib/types";

/** Indice dell'ultima riga già iniziata al tempo t (ricerca binaria). */
export function activeIndex(lines: LyricLine[], t: number, shift: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time - shift <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

interface Props {
  lines: LyricLine[];
  /** offset in ms: positivo = testo in anticipo */
  offsetMs: number;
}

export default function SyncedLyrics({ lines, offsetMs }: Props) {
  const [active, setActive] = useState(-1);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const userScrolledAt = useRef(0);
  const setPlaying = usePlayer((s) => s.setPlaying);
  const shift = offsetMs / 1000;

  // posizione aggiornata a ogni frame: evidenziazione fluida
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setActive(activeIndex(lines, currentTime(), shift));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lines, shift]);

  // scorrimento automatico, sospeso per qualche secondo se l'utente scorre a mano
  useEffect(() => {
    if (active < 0 || Date.now() - userScrolledAt.current < 3000) return;
    refs.current[active]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [active]);

  useEffect(() => {
    const mark = () => {
      userScrolledAt.current = Date.now();
    };
    window.addEventListener("wheel", mark, { passive: true });
    window.addEventListener("touchmove", mark, { passive: true });
    return () => {
      window.removeEventListener("wheel", mark);
      window.removeEventListener("touchmove", mark);
    };
  }, []);

  return (
    <div className="space-y-4 py-[30vh] text-3xl leading-snug font-bold md:text-4xl">
      {lines.map((line, i) => (
        <button
          type="button"
          key={`${i}-${line.time}`}
          ref={(el) => {
            refs.current[i] = el;
          }}
          onClick={() => {
            userScrolledAt.current = 0;
            seekTo(line.time - shift);
            setPlaying(true);
          }}
          className={`block text-left transition-colors duration-300 hover:text-white hover:underline ${
            i === active ? "text-white" : i < active ? "text-white/45" : "text-black/55"
          }`}
        >
          {line.text || "♪"}
        </button>
      ))}
    </div>
  );
}
