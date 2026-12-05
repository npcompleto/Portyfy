import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { api } from "./api";
import { engine } from "./engine";
import { currentTrack, upcomingTrack, usePlayer } from "./player";
import { streamUrl, useSettings } from "./settings";

/** Posizione e durata del brano corrente (aggiornate ~4 volte al secondo). */
export const usePlayback = create<{ time: number; duration: number }>(() => ({
  time: 0,
  duration: 0,
}));

/**
 * Collega lo store del player al motore audio. Va montato una sola volta.
 * Gestisce anche il conteggio degli ascolti, la Media Session e la radio automatica.
 */
export function useAudioEngine() {
  const qc = useQueryClient();
  const track = usePlayer(currentTrack);
  const upcoming = usePlayer(upcomingTrack);
  const restartToken = usePlayer((s) => s.restartToken);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const settings = useSettings();
  const loaded = useRef<{ id: number | null; token: number }>({ id: null, token: -1 });
  // ascolto effettivo (esclude i salti): registrato dopo 30 s o metà brano
  const played = useRef({ key: "", seconds: 0, last: 0, sent: false });
  const radioFor = useRef<number | null>(null);

  useEffect(() => {
    const { setPlaying } = usePlayer.getState();
    engine.on({
      time: (now) => {
        usePlayback.setState({ time: now });
        const p = played.current;
        const delta = now - p.last;
        if (delta > 0 && delta < 2) p.seconds += delta;
        p.last = now;
        const t = engine.currentTrack;
        const d = usePlayback.getState().duration || t?.duration || 0;
        const threshold = Math.min(30, d > 0 ? d / 2 : 30);
        if (!p.sent && t && p.seconds >= threshold) {
          p.sent = true;
          api
            .recordPlay(t.id)
            .then(() => {
              for (const key of ["history", "stats", "recent-albums", "playlist"]) {
                qc.invalidateQueries({ queryKey: [key] });
              }
            })
            .catch(() => {});
        }
      },
      duration: (duration) => usePlayback.setState({ duration }),
      playing: (playing) => setPlaying(playing),
      advance: () => usePlayer.getState().next(true),
      error: () => setPlaying(false),
    });
  }, [qc]);

  useEffect(() => {
    engine.setOptions({
      crossfade: settings.crossfade,
      preloadNext: settings.preloadNext,
      replayGain: settings.replayGain,
      preamp: settings.preamp,
      eqEnabled: settings.eqEnabled,
      eqGains: settings.eqGains,
    });
  }, [
    settings.crossfade,
    settings.preloadNext,
    settings.replayGain,
    settings.preamp,
    settings.eqEnabled,
    settings.eqGains,
  ]);

  useEffect(() => {
    engine.setVolume(muted ? 0 : volume);
  }, [volume, muted]);

  // cambio brano, richiesta di ripartire da capo o cambio di qualità
  useEffect(() => {
    if (!track) {
      loaded.current.id = null;
      engine.load(null, "");
      usePlayback.setState({ time: 0, duration: 0 });
      return;
    }
    const url = streamUrl(track.stream_url, settings.quality);
    const state = usePlayer.getState();
    const resume = state.resumePosition;
    const sameTrack = loaded.current.id === track.id;
    const restart = loaded.current.token !== restartToken;
    const position = resume ?? (sameTrack && !restart ? engine.currentTime : 0);
    engine.load(track, url, position, restart);
    if (resume != null) usePlayer.setState({ resumePosition: null });
    const key = `${track.id}:${restartToken}`;
    if (played.current.key !== key) {
      played.current = { key, seconds: 0, last: position, sent: false };
    }
    loaded.current = { id: track.id, token: restartToken };
    if (state.isPlaying) engine.play().catch(() => state.setPlaying(false));
  }, [track, restartToken, settings.quality]);

  useEffect(() => {
    engine.setNext(upcoming, upcoming ? streamUrl(upcoming.stream_url, settings.quality) : "");
  }, [upcoming, settings.quality]);

  useEffect(() => {
    if (!track) return;
    if (isPlaying && engine.paused) {
      engine.play().catch(() => usePlayer.getState().setPlaying(false));
    }
    if (!isPlaying && !engine.paused) engine.pause();
  }, [isPlaying, track]);

  // radio automatica: quando parte l'ultimo brano della coda si aggiungono brani simili
  useEffect(() => {
    if (!settings.autoRadio || !track || upcoming || !isPlaying) return;
    if (radioFor.current === track.id) return;
    radioFor.current = track.id;
    const exclude = usePlayer.getState().queue.map((t) => t.id);
    api
      .radio({ track_id: track.id }, { limit: 20, exclude })
      .then((tracks) => {
        const s = usePlayer.getState();
        // solo se nel frattempo la coda non è cambiata
        if (s.queue[s.queue.length - 1]?.id === track.id) {
          s.appendTracks(tracks.filter((t) => t.id !== track.id));
        }
      })
      .catch(() => {});
  }, [settings.autoRadio, track, upcoming, isPlaying]);

  // Media Session: tasti multimediali, cuffie, schermata di blocco
  useEffect(() => {
    if (!("mediaSession" in navigator) || !track) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist.name,
      album: track.album.name,
      artwork: track.cover_url
        ? [
            {
              src: new URL(track.cover_url, location.origin).href,
              sizes: "600x600",
              type: "image/jpeg",
            },
          ]
        : [],
    });
    document.title = `${track.title} • ${track.artist.name}`;
  }, [track]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const p = usePlayer.getState;
    ms.setActionHandler("play", () => p().setPlaying(true));
    ms.setActionHandler("pause", () => p().setPlaying(false));
    ms.setActionHandler("nexttrack", () => p().next());
    ms.setActionHandler("previoustrack", () => p().prev(engine.currentTime));
    ms.setActionHandler("seekto", (d) => {
      if (d.seekTime != null) engine.seek(d.seekTime);
    });
  }, []);
}
