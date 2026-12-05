import {
  ChevronDown,
  ListMusic,
  MicVocal,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useCoverColor } from "../lib/colors";
import { engine } from "../lib/engine";
import { formatTime } from "../lib/format";
import { usePlayback } from "../lib/playback";
import { currentTrack, usePlayer } from "../lib/player";
import { startRadio } from "../lib/radio";
import AudioSettings from "./AudioSettings";
import Cover from "./Cover";
import HeartButton from "./personal/HeartButton";

export function Slider({
  value,
  max,
  onChange,
  onCommit,
  label,
  step = 1,
  className = "",
}: {
  value: number;
  max: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  label: string;
  step?: number;
  className?: string;
}) {
  const fill = max > 0 ? (value / max) * 100 : 0;
  return (
    <input
      type="range"
      className={`slider ${className}`}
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

const iconBtn = "text-muted transition hover:text-white disabled:opacity-40";

/** Barra di avanzamento con trascinamento (il seek avviene al rilascio). */
function Progress({ className = "" }: { className?: string }) {
  const { time, duration } = usePlayback();
  const [seek, setSeek] = useState<number | null>(null);
  const shown = seek ?? time;
  return (
    <div className={`flex w-full items-center gap-2 text-xs text-muted tabular-nums ${className}`}>
      <span className="w-10 text-right">{formatTime(shown)}</span>
      <Slider
        label="Avanzamento"
        value={shown}
        max={duration}
        onChange={setSeek}
        onCommit={() => {
          if (seek != null) engine.seek(seek);
          setSeek(null);
        }}
      />
      <span className="w-10">{formatTime(duration)}</span>
    </div>
  );
}

function Controls({ size = "md" }: { size?: "md" | "lg" }) {
  const track = usePlayer(currentTrack);
  const { isPlaying, shuffle, repeat, togglePlay, next, prev, toggleShuffle, cycleRepeat } =
    usePlayer();
  const RepeatIcon = repeat === "one" ? Repeat1 : Repeat;
  const lg = size === "lg";
  const small = lg ? "h-6 w-6" : "h-4 w-4";
  const skip = lg ? "h-8 w-8" : "h-5 w-5";
  return (
    <div className={`flex items-center ${lg ? "w-full justify-between" : "gap-5"}`}>
      <button
        type="button"
        onClick={toggleShuffle}
        aria-label="Riproduzione casuale"
        aria-pressed={shuffle}
        className={shuffle ? "text-accent" : iconBtn}
      >
        <Shuffle className={small} />
      </button>
      <button
        type="button"
        onClick={() => prev(engine.currentTime)}
        disabled={!track}
        aria-label="Precedente"
        className={iconBtn}
      >
        <SkipBack className={skip} fill="currentColor" />
      </button>
      <button
        type="button"
        onClick={togglePlay}
        disabled={!track}
        aria-label={isPlaying ? "Pausa" : "Riproduci"}
        className={`grid place-items-center rounded-full bg-white text-black transition hover:scale-105 disabled:opacity-40 ${
          lg ? "h-16 w-16" : "h-8 w-8"
        }`}
      >
        {isPlaying ? (
          <Pause className={lg ? "h-7 w-7" : "h-4 w-4"} fill="currentColor" />
        ) : (
          <Play className={`${lg ? "h-7 w-7" : "h-4 w-4"} translate-x-px`} fill="currentColor" />
        )}
      </button>
      <button
        type="button"
        onClick={() => next()}
        disabled={!track}
        aria-label="Successivo"
        className={iconBtn}
      >
        <SkipForward className={skip} fill="currentColor" />
      </button>
      <button
        type="button"
        onClick={cycleRepeat}
        aria-label={`Ripeti: ${repeat === "off" ? "disattivato" : repeat === "all" ? "tutto" : "brano"}`}
        className={repeat !== "off" ? "text-accent" : iconBtn}
      >
        <RepeatIcon className={small} />
      </button>
    </div>
  );
}

function LyricsButton({ className = "h-4 w-4" }: { className?: string }) {
  const navigate = useNavigate();
  const onLyrics = useLocation().pathname === "/lyrics";
  return (
    <button
      type="button"
      onClick={() => (onLyrics ? navigate(-1) : navigate("/lyrics"))}
      aria-label="Testo"
      aria-pressed={onLyrics}
      className={onLyrics ? "text-accent" : iconBtn}
    >
      <MicVocal className={className} />
    </button>
  );
}

function QueueButton({ className = "h-4 w-4" }: { className?: string }) {
  const showQueue = usePlayer((s) => s.showQueue);
  const toggleQueue = usePlayer((s) => s.toggleQueue);
  return (
    <button
      type="button"
      onClick={toggleQueue}
      aria-label="Coda"
      aria-pressed={showQueue}
      className={showQueue ? "text-accent" : iconBtn}
    >
      <ListMusic className={className} />
    </button>
  );
}

function VolumeControl() {
  const { volume, muted, setVolume, toggleMute } = usePlayer();
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  return (
    <>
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
    </>
  );
}

/** Schermata intera "In riproduzione" (mobile). */
function NowPlaying({ onClose }: { onClose: () => void }) {
  const track = usePlayer(currentTrack);
  const color = useCoverColor(track?.cover_url ?? null);
  const [settings, setSettings] = useState(false);
  const location = useLocation();
  const [opened] = useState(location.key);
  // si chiude navigando (es. verso testo, album o artista)
  useEffect(() => {
    if (location.key !== opened) onClose();
  }, [location.key, opened, onClose]);
  if (!track) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="In riproduzione"
      className="fixed inset-0 z-40 flex flex-col bg-bg px-6 pt-4 pb-8"
      style={{ background: `linear-gradient(to bottom, ${color} 0%, var(--color-bg) 85%)` }}
    >
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Riduci" onClick={onClose} className={iconBtn}>
          <ChevronDown className="h-7 w-7" />
        </button>
        <span className="truncate px-4 text-xs font-semibold tracking-wider uppercase">
          {track.album.name}
        </span>
        <button
          type="button"
          aria-label="Impostazioni audio"
          onClick={() => setSettings(true)}
          className={iconBtn}
        >
          <SlidersHorizontal className="h-5 w-5" />
        </button>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center py-6">
        <Cover
          src={track.cover_url}
          alt={track.album.name}
          className="max-h-full w-full max-w-sm shadow-2xl"
        />
      </div>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Link
            to={`/albums/${track.album.id}`}
            className="block truncate text-2xl font-bold hover:underline"
          >
            {track.title}
          </Link>
          <Link
            to={`/artists/${track.artist.id}`}
            className="block truncate text-muted hover:underline"
          >
            {track.artist.name}
          </Link>
        </div>
        <HeartButton kind="tracks" id={track.id} name={track.title} className="shrink-0" />
      </div>
      <Progress className="mt-4" />
      <div className="mt-4">
        <Controls size="lg" />
      </div>
      <div className="mt-6 flex items-center justify-between">
        <LyricsButton className="h-5 w-5" />
        <button
          type="button"
          aria-label="Avvia radio dal brano"
          onClick={() => startRadio({ track_id: track.id })}
          className={iconBtn}
        >
          <Radio className="h-5 w-5" />
        </button>
        <QueueButton className="h-5 w-5" />
      </div>
      {settings && <AudioSettings onClose={() => setSettings(false)} />}
    </div>
  );
}

export default function PlayerBar() {
  const track = usePlayer(currentTrack);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const { time, duration } = usePlayback();
  const [settings, setSettings] = useState(false);
  const [expanded, setExpanded] = useState(false);

  return (
    <>
      {/* desktop */}
      <footer className="hidden h-20 grid-cols-[1fr_2fr_1fr] items-center gap-4 px-2 md:grid">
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
              <HeartButton
                kind="tracks"
                id={track.id}
                name={track.title}
                className="ml-2 shrink-0"
              />
            </>
          )}
        </div>

        <div className="flex flex-col items-center gap-1">
          <Controls />
          <Progress className="max-w-xl" />
        </div>

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setSettings(true)}
            aria-label="Impostazioni audio"
            title="Impostazioni audio (equalizzatore, crossfade…)"
            className={iconBtn}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <LyricsButton />
          <QueueButton />
          <VolumeControl />
        </div>
      </footer>

      {/* mobile */}
      {track && (
        <div className="relative mx-1 overflow-hidden rounded-md bg-elevated md:hidden">
          <div className="flex items-center gap-3 p-2">
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-label="Apri il player"
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <Cover src={track.cover_url} alt="" className="h-10 w-10 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{track.title}</span>
                <span className="block truncate text-xs text-muted">{track.artist.name}</span>
              </span>
            </button>
            <HeartButton kind="tracks" id={track.id} name={track.title} className="shrink-0" />
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? "Pausa" : "Riproduci"}
              className="grid h-9 w-9 shrink-0 place-items-center"
            >
              {isPlaying ? (
                <Pause className="h-6 w-6" fill="currentColor" />
              ) : (
                <Play className="h-6 w-6" fill="currentColor" />
              )}
            </button>
          </div>
          <div className="absolute inset-x-2 bottom-0 h-0.5 rounded bg-white/20">
            <div
              className="h-full rounded bg-white"
              style={{ width: `${duration > 0 ? (time / duration) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}
      {expanded && <NowPlaying onClose={() => setExpanded(false)} />}
      {settings && <AudioSettings onClose={() => setSettings(false)} />}
    </>
  );
}
