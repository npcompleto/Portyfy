import { create } from "zustand";
import { persist } from "zustand/middleware";
import { EQ_FREQUENCIES, type ReplayGainMode } from "./engine";

export type StreamQuality = "original" | "normal" | "low";
export type Theme = "dark" | "light" | "system";

export const EQ_PRESETS: Record<string, number[]> = {
  Piatto: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Bassi potenti": [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  "Acuti brillanti": [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Voce: [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1],
  Rock: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4],
  Pop: [-1, 1, 2, 3, 2, 0, -1, -1, 1, 2],
  Jazz: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
  Classica: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4],
  Elettronica: [5, 4, 1, 0, -2, 1, 0, 1, 4, 5],
  "Ascolto a basso volume": [6, 4, 2, 0, 0, 0, 0, 2, 4, 5],
};

interface SettingsState {
  crossfade: number;
  preloadNext: boolean;
  replayGain: ReplayGainMode;
  preamp: number;
  eqEnabled: boolean;
  eqPreset: string;
  eqGains: number[];
  quality: StreamQuality;
  autoRadio: boolean;
  theme: Theme;
  dynamicColors: boolean;
  set: (patch: Partial<Omit<SettingsState, "set" | "setEqBand" | "setEqPreset">>) => void;
  setEqBand: (index: number, gain: number) => void;
  setEqPreset: (name: string) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      crossfade: 0,
      preloadNext: true,
      replayGain: "track",
      preamp: 0,
      eqEnabled: false,
      eqPreset: "Piatto",
      eqGains: EQ_FREQUENCIES.map(() => 0),
      quality: "original",
      autoRadio: true,
      theme: "dark",
      dynamicColors: true,
      set: (patch) => set(patch),
      setEqBand: (index, gain) =>
        set((s) => {
          const eqGains = [...s.eqGains];
          eqGains[index] = gain;
          return { eqGains, eqPreset: "Personalizzato", eqEnabled: true };
        }),
      setEqPreset: (name) =>
        set({ eqPreset: name, eqGains: [...(EQ_PRESETS[name] ?? EQ_PRESETS.Piatto)] }),
    }),
    {
      name: "portyfy.settings",
      partialize: ({ set: _s, setEqBand: _b, setEqPreset: _p, ...rest }) => rest,
    },
  ),
);

/** URL di streaming con la qualità scelta. */
export function streamUrl(url: string, quality: StreamQuality): string {
  return quality === "original" ? url : `${url}?quality=${quality}`;
}
