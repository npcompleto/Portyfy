import { create } from "zustand";
import type { Track } from "./types";

export type RepeatMode = "off" | "all" | "one";

interface PlayerState {
  queue: Track[];
  /** ordine originale, per ripristinarlo quando si disattiva lo shuffle */
  original: Track[] | null;
  index: number;
  isPlaying: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  muted: boolean;
  showQueue: boolean;
  /** incrementato per chiedere al motore audio di ripartire da 0 */
  restartToken: number;
  /** posizione da ripristinare al caricamento del brano (ripresa da un'altra sessione) */
  resumePosition: number | null;

  restore: (tracks: Track[], index: number, position: number) => void;
  playTracks: (tracks: Track[], startIndex?: number) => void;
  playNext: (track: Track) => void;
  addToQueue: (track: Track) => void;
  /** accoda più brani senza interrompere l'ascolto (es. radio automatica) */
  appendTracks: (tracks: Track[]) => void;
  jumpTo: (index: number) => void;
  removeAt: (index: number) => void;
  move: (from: number, to: number) => void;
  clearUpcoming: () => void;
  next: (auto?: boolean) => void;
  prev: (currentTime: number) => void;
  setPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleQueue: () => void;
}

function shuffled<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const storedVolume = Number(localStorage.getItem("portyfy.volume") ?? "0.8");

export const usePlayer = create<PlayerState>((set, get) => ({
  queue: [],
  original: null,
  index: -1,
  isPlaying: false,
  shuffle: false,
  repeat: "off",
  volume: Number.isFinite(storedVolume) ? storedVolume : 0.8,
  muted: false,
  showQueue: false,
  restartToken: 0,
  resumePosition: null,

  restore: (queue, index, position) =>
    set((s) => ({
      queue,
      original: null,
      index,
      isPlaying: false,
      resumePosition: position,
      restartToken: s.restartToken + 1,
    })),

  playTracks: (tracks, startIndex = 0) => {
    if (!tracks.length) return;
    if (get().shuffle) {
      const first = tracks[startIndex];
      const rest = shuffled(tracks.filter((_, i) => i !== startIndex));
      set({ queue: [first, ...rest], original: tracks, index: 0 });
    } else {
      set({ queue: tracks, original: null, index: startIndex });
    }
    set((s) => ({ isPlaying: true, restartToken: s.restartToken + 1 }));
  },

  playNext: (track) =>
    set((s) => {
      if (s.index < 0) return { queue: [track], index: 0, isPlaying: true };
      const queue = [...s.queue];
      queue.splice(s.index + 1, 0, track);
      return { queue, original: s.original ? [...s.original, track] : null };
    }),

  addToQueue: (track) =>
    set((s) => {
      if (s.index < 0) return { queue: [track], index: 0, isPlaying: true };
      return {
        queue: [...s.queue, track],
        original: s.original ? [...s.original, track] : null,
      };
    }),

  appendTracks: (tracks) =>
    set((s) => {
      if (!tracks.length) return {};
      if (s.index < 0) return { queue: tracks, index: 0, isPlaying: true };
      return {
        queue: [...s.queue, ...tracks],
        original: s.original ? [...s.original, ...tracks] : null,
      };
    }),

  jumpTo: (index) =>
    set((s) => ({ index, isPlaying: true, restartToken: s.restartToken + 1 })),

  removeAt: (index) =>
    set((s) => {
      if (index === s.index) return {};
      const removed = s.queue[index];
      const queue = s.queue.filter((_, i) => i !== index);
      return {
        queue,
        original: s.original ? s.original.filter((t) => t !== removed) : null,
        index: index < s.index ? s.index - 1 : s.index,
      };
    }),

  move: (from, to) =>
    set((s) => {
      if (from === to) return {};
      const queue = [...s.queue];
      const [item] = queue.splice(from, 1);
      queue.splice(to, 0, item);
      let index = s.index;
      if (from === s.index) index = to;
      else if (from < s.index && to >= s.index) index--;
      else if (from > s.index && to <= s.index) index++;
      return { queue, index };
    }),

  clearUpcoming: () =>
    set((s) => ({ queue: s.queue.slice(0, s.index + 1), original: null })),

  next: (auto = false) => {
    const { queue, index, repeat } = get();
    if (!queue.length) return;
    if (auto && repeat === "one") {
      set((s) => ({ restartToken: s.restartToken + 1, isPlaying: true }));
      return;
    }
    if (index < queue.length - 1) {
      set((s) => ({ index: index + 1, isPlaying: true, restartToken: s.restartToken + 1 }));
    } else if (repeat !== "off") {
      set((s) => ({ index: 0, isPlaying: true, restartToken: s.restartToken + 1 }));
    } else if (auto) {
      set({ isPlaying: false });
    }
  },

  prev: (currentTime) => {
    const { index } = get();
    // come nei player classici: dopo 3 secondi "indietro" riavvia il brano
    if (currentTime > 3 || index <= 0) {
      set((s) => ({ restartToken: s.restartToken + 1 }));
    } else {
      set((s) => ({ index: index - 1, isPlaying: true, restartToken: s.restartToken + 1 }));
    }
  },

  setPlaying: (isPlaying) => set({ isPlaying }),
  togglePlay: () => set((s) => ({ isPlaying: s.index >= 0 ? !s.isPlaying : false })),

  toggleShuffle: () =>
    set((s) => {
      const current = s.queue[s.index];
      if (!s.shuffle) {
        const upcoming = shuffled(s.queue.filter((_, i) => i !== s.index));
        return {
          shuffle: true,
          original: s.queue,
          queue: current ? [current, ...upcoming] : upcoming,
          index: current ? 0 : -1,
        };
      }
      const original = s.original ?? s.queue;
      const index = current ? original.findIndex((t) => t === current) : -1;
      return { shuffle: false, original: null, queue: original, index };
    }),

  cycleRepeat: () =>
    set((s) => ({ repeat: s.repeat === "off" ? "all" : s.repeat === "all" ? "one" : "off" })),

  setVolume: (volume) => {
    localStorage.setItem("portyfy.volume", String(volume));
    set({ volume, muted: false });
  },
  toggleMute: () => set((s) => ({ muted: !s.muted })),
  toggleQueue: () => set((s) => ({ showQueue: !s.showQueue })),
}));

export const currentTrack = (s: PlayerState): Track | null => s.queue[s.index] ?? null;

/** Brano che partirà alla fine di quello corrente (per precaricamento e crossfade). */
export const upcomingTrack = (s: PlayerState): Track | null => {
  if (s.index < 0) return null;
  if (s.repeat === "one") return s.queue[s.index] ?? null;
  if (s.index < s.queue.length - 1) return s.queue[s.index + 1];
  return s.repeat === "all" ? (s.queue[0] ?? null) : null;
};
