import { api } from "./api";
import { usePlayer } from "./player";

export type RadioSeed = { track_id?: number; artist_id?: number; genre?: string };

/** Sostituisce la coda con una radio generata dal seme e la avvia. */
export async function startRadio(seed: RadioSeed): Promise<number> {
  const tracks = await api.radio(seed, { limit: 50 });
  if (tracks.length) usePlayer.getState().playTracks(tracks, 0);
  return tracks.length;
}
