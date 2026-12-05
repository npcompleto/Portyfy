/** Accesso alla posizione del player da altri componenti (es. testi sincronizzati). */
import { engine } from "./engine";

export function currentTime(): number {
  return engine.currentTime;
}

export function seekTo(seconds: number) {
  engine.seek(seconds);
}
