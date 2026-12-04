/** Accesso all'elemento <audio> del player da altri componenti (es. testi sincronizzati). */
let element: HTMLAudioElement | null = null;

export function registerAudio(el: HTMLAudioElement | null) {
  element = el;
}

export function currentTime(): number {
  return element?.currentTime ?? 0;
}

export function seekTo(seconds: number) {
  if (element) element.currentTime = Math.max(0, seconds);
}
