import {
  ListMusic,
  MicVocal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { registerAudio } from "../lib/audio";
import { formatTime } from "../lib/format";
import { currentTrack, usePlayer } from "../lib/player";
import Cover from "./Cover";
import HeartButton from "./personal/HeartButton";

function Slider({
  value,
  max,
  onChange,
  onCommit,
  label,
  step = 1,
}: {
  value: number;
  max: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  label: string;
  step?: number;
}) {
  const fill = max > 0 ? (value / max) * 100 : 0;
  return (
    <input
      type="range"
      className="slider"
      aria-label={label}
      min={0}
      max={max || 0}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      onPointerUp={onCommit}
      onKeyUp={onCommit}
      style={{ "--fill": `${fill}%` } as React.CSSProperties}
    />
  );
}

export default function PlayerBar() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const loaded = useRef<{ id: number | null; token: number }>({ id: null, token: -1 });
  // ascolto effettivo del brano corrente (esclude i salti): registrato dopo 30 s o metà brano
  const played = useRef({ key: "", seconds: 0, last: 0, sent: false });
  const track = usePlayer(currentTrack);
  const {
    isPlaying,
    restartToken,
    shuffle,
    repeat,
    volume,
    muted,
    showQueue,
    setPlaying,
    togglePlay,
    next,
    prev,
    toggleShuffle,
    cycleRepeat,
    setVolume,
    toggleMute,
    toggleQueue,
  } = usePlayer();

  const navigate = useNavigate();
  const qc = useQueryClient();
  const onLyrics = useLocation().pathname === "/lyrics";
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seek, setSeek] = useState<number | null>(null);

  useEffect(() => {
    registerAudio(audioRef.current);
    return () => registerAudio(null);
  }, []);

  // cambio brano o richiesta di ripartire da capo
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!track) {
      loaded.current.id = null;
      audio.removeAttribute("src");
      audio.load();
      setTime(0);
      setDuration(0);
      return;
    }
    const resume = usePlayer.getState().resumePosition;
    if (loaded.current.id !== track.id) {
      loaded.current.id = track.id;
      audio.src = track.stream_url;
      setTime(resume ?? 0);
      setDuration(track.duration);
      if (resume) {
        audio.addEventListener("loadedmetadata", () => (audio.currentTime = resume), {
          once: true,
        });
      }
    } else if (loaded.current.token !== restartToken) {
      audio.currentTime = resume ?? 0;
    }
    if (resume != null) usePlayer.setState({ resumePosition: null });
    played.current = { key: `${track.id}:${restartToken}`, seconds: 0, last: resume ?? 0, sent: false };
    loaded.current.token = restartToken;
    if (usePlayer.getState().isPlaying) audio.play().catch(() => setPlaying(false));
  }, [track, restartToken, setPlaying]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !audio.src) return;
    if (isPlaying && audio.paused) audio.play().catch(() => setPlaying(false));
    if (!isPlaying && !audio.paused) audio.pause();
  }, [isPlaying, setPlaying]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = muted ? 0 : volume;
  }, [volume, muted]);

  // Media Session: tasti multimediali, cuffie, schermata di blocco
  useEffect(() => {
    if (!("mediaSession" in navigator) || !track) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist.name,
      album: track.album.name,
      artwork: track.cover_url
        ? [{ src: new URL(track.cover_url, location.origin).href, sizes: "600x600", type: "image/jpeg" }]
        : [],
    });
    document.title = `${track.title} • ${track.artist.name}`;
  }, [track]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const audio = () => audioRef.current;
    ms.setActionHandler("play", () => setPlaying(true));
    ms.setActionHandler("pause", () => setPlaying(false));
    ms.setActionHandler("nexttrack", () => next());
    ms.setActionHandler("previoustrack", () => prev(audio()?.currentTime ?? 0));
    ms.setActionHandler("seekto", (d) => {
      const a = audio();
      if (a && d.seekTime != null) a.currentTime = d.seekTime;
    });
  }, [next, prev, setPlaying]);

  // barra spaziatrice = play/pausa (fuori dai campi di testo)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== "Space" || el.closest("input, textarea, button, [contenteditable]")) return;
      e.preventDefault();
      togglePlay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay]);

  const commitSeek = () => {
    if (seek != null && audioRef.current) audioRef.current.currentTime = seek;
    setSeek(null);
  };

  const shownTime = seek ?? time;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const RepeatIcon = repeat === "one" ? Repeat1 : Repeat;
  const iconBtn = "text-muted transition hover:text-white disabled:opacity-40";

  return (
    <footer className="grid h-20 grid-cols-[1fr_2fr_1fr] items-center gap-4 px-2">
      <audio
        ref={audioRef}
        preload="auto"
        onTimeUpdate={(e) => {
          const now = e.currentTarget.currentTime;
          setTime(now);
          const p = played.current;
          const delta = now - p.last;
          if (delta > 0 && delta < 2) p.seconds += delta;
          p.last = now;
          const d = e.currentTarget.duration;
          const threshold = Math.min(30, Number.isFinite(d) ? d / 2 : 30);
          if (!p.sent && track && p.seconds >= threshold) {
            p.sent = true;
            api
              .recordPlay(track.id)
              .then(() => {
                for (const key of ["history", "stats", "recent-albums", "playlist"]) {
                  qc.invalidateQueries({ queryKey: [key] });
                }
              })
              .catch(() => {});
          }
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onPlay={() => setPlaying(true)}
        onPause={(e) => {
          if (!e.currentTarget.ended) setPlaying(false);
        }}
        onEnded={() => next(true)}
      />

      <div className="flex min-w-0 items-center gap-3">
        {track && (
          <>
            <Link to={`/albums/${track.album.id}`} className="shrink-0">
              <Cover src={track.cover_url} alt={track.album.name} className="h-14 w-14" />
            </Link>
            <div className="min-w-0">
              <Link
                to={`/albums/${track.album.id}`}
                className="block truncate text-sm font-semibold hover:underline"
              >
                {track.title}
              </Link>
              <Link
                to={`/artists/${track.artist.id}`}
                className="block truncate text-xs text-muted hover:text-white hover:underline"
              >
                {track.artist.name}
              </Link>
            </div>
            <HeartButton kind="tracks" id={track.id} name={track.title} className="ml-2 shrink-0" />
          </>
        )}
      </div>

      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={toggleShuffle}
            aria-label="Riproduzione casuale"
            aria-pressed={shuffle}
            className={shuffle ? "text-accent" : iconBtn}
          >
            <Shuffle className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => prev(audioRef.current?.currentTime ?? 0)}
            disabled={!track}
            aria-label="Precedente"
            className={iconBtn}
          >
            <SkipBack className="h-5 w-5" fill="currentColor" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            disabled={!track}
            aria-label={isPlaying ? "Pausa" : "Riproduci"}
            className="grid h-8 w-8 place-items-center rounded-full bg-white text-black transition hover:scale-105 disabled:opacity-40"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" fill="currentColor" />
            ) : (
              <Play className="h-4 w-4 translate-x-px" fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            onClick={() => next()}
            disabled={!track}
            aria-label="Successivo"
            className={iconBtn}
          >
            <SkipForward className="h-5 w-5" fill="currentColor" />
          </button>
          <button
            type="button"
            onClick={cycleRepeat}
            aria-label={`Ripeti: ${repeat === "off" ? "disattivato" : repeat === "all" ? "tutto" : "brano"}`}
            className={repeat !== "off" ? "text-accent" : iconBtn}
          >
            <RepeatIcon className="h-4 w-4" />
          </button>
        </div>
        <div className="flex w-full max-w-xl items-center gap-2 text-xs text-muted tabular-nums">
          <span className="w-10 text-right">{formatTime(shownTime)}</span>
          <Slider
            label="Avanzamento"
            value={shownTime}
            max={duration}
            onChange={setSeek}
            onCommit={commitSeek}
          />
          <span className="w-10">{formatTime(duration)}</span>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={() => (onLyrics ? navigate(-1) : navigate("/lyrics"))}
          aria-label="Testo"
          aria-pressed={onLyrics}
          className={onLyrics ? "text-accent" : iconBtn}
        >
          <MicVocal className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={toggleQueue}
          aria-label="Coda"
          aria-pressed={showQueue}
          className={showQueue ? "text-accent" : iconBtn}
        >
          <ListMusic className="h-4 w-4" />
        </button>
        <button type="button" onClick={toggleMute} aria-label="Muto" className={iconBtn}>
          <VolumeIcon className="h-4 w-4" />
        </button>
        <div className="w-24">
          <Slider
            label="Volume"
            value={muted ? 0 : volume}
            max={1}
            step={0.01}
            onChange={setVolume}
          />
        </div>
      </div>
    </footer>
  );
}
