import { useEffect, useRef } from "react";
import { api } from "./api";
import { currentTime } from "./audio";
import { usePlayer } from "./player";

export function snapshot(position?: number) {
  const { queue, index } = usePlayer.getState();
  return {
    track_ids: queue.map((t) => t.id),
    index,
    position: position ?? (index >= 0 ? currentTime() : 0),
  };
}

/**
 * Salva coda e posizione sul server (per utente) e le ripristina all'apertura:
 * si riprende l'ascolto da dove lo si era lasciato, anche su un altro dispositivo.
 */
export function usePlayerSync() {
  const restored = useRef(false);

  useEffect(() => {
    let cancelled = false;
    api
      .playerState()
      .then((s) => {
        if (cancelled) return;
        if (usePlayer.getState().queue.length === 0 && s.tracks.length && s.index >= 0) {
          usePlayer.getState().restore(s.tracks, s.index, s.position);
        }
      })
      .catch(() => {})
      .finally(() => {
        restored.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      if (restored.current) api.savePlayerState(snapshot()).catch(() => {});
    };
    // salvataggio a ogni cambio di coda/brano (con un piccolo ritardo)...
    const unsub = usePlayer.subscribe((s, prev) => {
      if (s.queue !== prev.queue || s.index !== prev.index) {
        clearTimeout(timer);
        timer = setTimeout(save, 1000);
      }
    });
    // ...periodicamente durante l'ascolto...
    const interval = setInterval(() => {
      if (usePlayer.getState().isPlaying) save();
    }, 15_000);
    // ...e quando si chiude la pagina
    const onHide = () => {
      if (restored.current) api.savePlayerState(snapshot(), true).catch(() => {});
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      unsub();
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);
}
