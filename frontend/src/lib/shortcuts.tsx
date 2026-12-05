import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Modal from "../components/Modal";
import { engine } from "./engine";
import { useLibraryIds, useToggleFavorite } from "./personal";
import { currentTrack, usePlayer } from "./player";

export const SHORTCUTS: [string, string][] = [
  ["Spazio / K", "Riproduci / pausa"],
  ["← / →", "Indietro / avanti di 5 secondi"],
  ["Maiusc + ← / →", "Brano precedente / successivo"],
  ["↑ / ↓", "Alza / abbassa il volume"],
  ["M", "Muto"],
  ["S", "Riproduzione casuale"],
  ["R", "Ripeti (tutto / brano / no)"],
  ["L", "Mi piace / non mi piace più"],
  ["Q", "Mostra la coda"],
  ["T", "Testo del brano"],
  ["/ oppure Ctrl + K", "Cerca"],
  ["?", "Questo elenco"],
];

function isTyping(el: EventTarget | null) {
  return el instanceof HTMLElement && !!el.closest("input, textarea, select, [contenteditable]");
}

/** Scorciatoie da tastiera globali; ritorna l'elemento del dialogo di aiuto. */
export function useShortcuts() {
  const navigate = useNavigate();
  const pathname = useLocation().pathname;
  const { likedTracks } = useLibraryIds();
  const like = useToggleFavorite("tracks");
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const p = usePlayer.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        navigate("/search");
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      // con lo spazio su un pulsante si attiva il pulsante, non la riproduzione
      if (e.code === "Space" && (e.target as HTMLElement).closest?.("button, a")) return;
      const track = currentTrack(p);
      let handled = true;
      switch (e.key) {
        case " ":
        case "k":
        case "K":
          p.togglePlay();
          break;
        case "ArrowLeft":
          if (e.shiftKey) p.prev(engine.currentTime);
          else engine.seek(engine.currentTime - 5);
          break;
        case "ArrowRight":
          if (e.shiftKey) p.next();
          else engine.seek(engine.currentTime + 5);
          break;
        case "ArrowUp":
          p.setVolume(Math.min(1, Math.round((p.volume + 0.05) * 100) / 100));
          break;
        case "ArrowDown":
          p.setVolume(Math.max(0, Math.round((p.volume - 0.05) * 100) / 100));
          break;
        case "m":
        case "M":
          p.toggleMute();
          break;
        case "s":
        case "S":
          p.toggleShuffle();
          break;
        case "r":
        case "R":
          p.cycleRepeat();
          break;
        case "l":
        case "L":
          if (track) like.mutate({ id: track.id, on: !likedTracks.has(track.id) });
          break;
        case "q":
        case "Q":
          p.toggleQueue();
          break;
        case "t":
        case "T":
          if (pathname === "/lyrics") navigate(-1);
          else navigate("/lyrics");
          break;
        case "/":
          navigate("/search");
          break;
        case "?":
          setHelp((h) => !h);
          break;
        default:
          handled = false;
      }
      // le frecce scorrono la pagina solo se non c'è niente in riproduzione
      if (handled && (track || !e.key.startsWith("Arrow"))) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, pathname, likedTracks, like]);

  return help ? (
    <Modal title="Scorciatoie da tastiera" onClose={() => setHelp(false)}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys} className="contents">
            <dt>
              <kbd className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs">{keys}</kbd>
            </dt>
            <dd className="text-muted">{what}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  ) : null;
}
