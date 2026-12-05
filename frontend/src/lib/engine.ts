/**
 * Motore audio: due elementi <audio> ("deck") collegati a un grafo Web Audio.
 *
 *   deck A ─ guadagno ReplayGain ─ dissolvenza ┐
 *                                              ├─ equalizzatore (10 bande) ─ volume ─ uscita
 *   deck B ─ guadagno ReplayGain ─ dissolvenza ┘
 *
 * Il deck inattivo precarica il brano successivo: alla fine del brano corrente parte
 * subito (pause quasi azzerate) oppure, con il crossfade attivo, i due brani si
 * sovrappongono per alcuni secondi. Se la Web Audio API non è disponibile si usa il
 * volume degli elementi audio (niente equalizzatore né crossfade).
 *
 * Su iOS/iPadOS si usa invece la "modalità semplice": un solo elemento <audio>, senza
 * Web Audio. iOS sospende l'AudioContext quando la PWA va in background o lo schermo si
 * blocca, e gli elementi collegati al grafo smettono di suonare; inoltre può rifiutare
 * il play() di un secondo elemento avviato in background. Con un solo elemento, già
 * sbloccato dal gesto dell'utente, la riproduzione continua anche a schermo bloccato.
 */
import type { Track } from "./types";

export type ReplayGainMode = "off" | "track" | "album";

export interface EngineOptions {
  crossfade: number; // secondi, 0 = disattivato
  preloadNext: boolean;
  replayGain: ReplayGainMode;
  preamp: number; // dB
  eqEnabled: boolean;
  eqGains: number[]; // dB per banda
}

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export interface EngineEvents {
  time: (seconds: number) => void;
  duration: (seconds: number) => void;
  playing: (playing: boolean) => void;
  /** il brano è finito (o la dissolvenza verso il successivo è iniziata) */
  advance: () => void;
  error: (message: string) => void;
}

interface Deck {
  el: HTMLAudioElement;
  rg: GainNode | null;
  fade: GainNode | null;
  track: Track | null;
  url: string;
  fadeTimer: number | null;
}

/** iPhone, iPod e iPad (iPadOS si presenta come un Mac con schermo touch). */
export const isIOS =
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

const dbToGain = (db: number) => Math.pow(10, db / 20);

export function replayGainFactor(track: Track | null, mode: ReplayGainMode, preamp: number) {
  if (!track || mode === "off") return 1;
  const g = track.gain;
  const gain = mode === "album" ? (g?.album_gain ?? g?.track_gain) : (g?.track_gain ?? g?.album_gain);
  const peak = mode === "album" ? (g?.album_peak ?? g?.track_peak) : (g?.track_peak ?? g?.album_peak);
  if (gain == null) return dbToGain(preamp);
  let factor = dbToGain(gain + preamp);
  // niente clipping: il picco amplificato non deve superare 1
  if (peak && peak > 0) factor = Math.min(factor, 1 / peak);
  return factor;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private eq: BiquadFilterNode[] = [];
  private eqHeadroom: GainNode | null = null;
  private master: GainNode | null = null;
  private decks: [Deck, Deck];
  private active = 0;
  private next: { track: Track; url: string } | null = null;
  /** brano già avviato dal motore (dissolvenza o passaggio automatico) */
  private adopted: number | null = null;
  private fading = false;
  private volume = 1;
  private opts: EngineOptions = {
    crossfade: 0,
    preloadNext: true,
    replayGain: "track",
    preamp: 0,
    eqEnabled: false,
    eqGains: EQ_FREQUENCIES.map(() => 0),
  };
  private handlers: Partial<EngineEvents> = {};

  /** un solo elemento audio, senza Web Audio (vedi sopra) */
  readonly simple: boolean;

  constructor(simple = false) {
    this.simple = simple;
    this.decks = [this.makeDeck(), this.makeDeck()];
  }

  on(handlers: Partial<EngineEvents>) {
    this.handlers = handlers;
  }

  get element(): HTMLAudioElement {
    return this.cur.el;
  }

  get currentTrack(): Track | null {
    return this.cur.track;
  }

  private get cur(): Deck {
    return this.decks[this.active];
  }

  private get other(): Deck {
    return this.decks[1 - this.active];
  }

  private makeDeck(): Deck {
    const el = new Audio();
    el.preload = "auto";
    const deck: Deck = { el, rg: null, fade: null, track: null, url: "", fadeTimer: null };
    el.addEventListener("timeupdate", () => {
      if (deck !== this.cur) return;
      this.handlers.time?.(el.currentTime);
      this.maybeCrossfade();
    });
    el.addEventListener("durationchange", () => {
      if (deck === this.cur && Number.isFinite(el.duration)) this.handlers.duration?.(el.duration);
    });
    el.addEventListener("play", () => deck === this.cur && this.handlers.playing?.(true));
    el.addEventListener("pause", () => {
      if (deck === this.cur && !el.ended && !this.fading) this.handlers.playing?.(false);
    });
    el.addEventListener("ended", () => {
      if (deck !== this.cur) return;
      if (this.startNext(0)) return;
      this.handlers.advance?.();
    });
    el.addEventListener("error", () => {
      if (deck === this.cur && deck.url) this.handlers.error?.("Impossibile riprodurre il brano");
    });
    return deck;
  }

  /** Crea il grafo Web Audio (va chiamato dopo un gesto dell'utente). */
  private ensureGraph() {
    if (this.simple) return;
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    try {
      const ctx = new Ctx();
      this.eq = EQ_FREQUENCIES.map((f, i) => {
        const b = ctx.createBiquadFilter();
        b.type = i === 0 ? "lowshelf" : i === EQ_FREQUENCIES.length - 1 ? "highshelf" : "peaking";
        b.frequency.value = f;
        b.Q.value = 1.1;
        return b;
      });
      this.eqHeadroom = ctx.createGain();
      this.master = ctx.createGain();
      let node: AudioNode = this.eqHeadroom;
      for (const b of this.eq) {
        node.connect(b);
        node = b;
      }
      node.connect(this.master);
      this.master.connect(ctx.destination);
      for (const deck of this.decks) {
        const src = ctx.createMediaElementSource(deck.el);
        deck.rg = ctx.createGain();
        deck.fade = ctx.createGain();
        src.connect(deck.rg).connect(deck.fade).connect(this.eqHeadroom);
        deck.el.volume = 1;
      }
      this.decks[1 - this.active].fade!.gain.value = 0;
      this.ctx = ctx;
      this.applyOptions();
    } catch {
      this.ctx = null; // si continua con il volume degli elementi
    }
  }

  get webAudio(): boolean {
    return this.ctx != null;
  }

  /** equalizzatore, crossfade e normalizzazione sono utilizzabili */
  get webAudioAvailable(): boolean {
    if (this.simple) return false;
    return this.ctx != null || typeof AudioContext !== "undefined" || "webkitAudioContext" in window;
  }

  setOptions(opts: Partial<EngineOptions>) {
    this.opts = { ...this.opts, ...opts };
    this.applyOptions();
    if (!this.opts.preloadNext && this.opts.crossfade === 0) this.unloadOther();
    else this.preload();
  }

  private applyOptions() {
    if (this.ctx) {
      const t = this.ctx.currentTime;
      const gains = this.opts.eqEnabled ? this.opts.eqGains : EQ_FREQUENCIES.map(() => 0);
      this.eq.forEach((b, i) => b.gain.setTargetAtTime(gains[i] ?? 0, t, 0.02));
      // margine contro la saturazione quando si alzano delle bande
      const boost = Math.max(0, ...gains);
      this.eqHeadroom!.gain.setTargetAtTime(dbToGain(-boost * 0.6), t, 0.02);
    }
    for (const deck of this.decks) this.applyTrackGain(deck);
    this.applyVolume();
  }

  private applyTrackGain(deck: Deck) {
    const f = replayGainFactor(deck.track, this.opts.replayGain, this.opts.preamp);
    if (deck.rg && this.ctx) deck.rg.gain.setTargetAtTime(f, this.ctx.currentTime, 0.02);
  }

  setVolume(volume: number) {
    this.volume = volume;
    this.applyVolume();
  }

  private applyVolume() {
    // curva percettiva: metà corsa ≈ -12 dB
    const v = this.volume * this.volume;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
    else for (const d of this.decks) d.el.volume = d === this.cur ? v : 0;
  }

  /**
   * Carica un brano nel deck attivo. Se il motore lo sta già riproducendo
   * (dissolvenza o passaggio automatico) non fa nulla.
   */
  load(track: Track | null, url: string, position = 0, restart = false) {
    if (track && this.adopted === track.id && this.cur.track?.id === track.id) {
      this.adopted = null;
      return;
    }
    this.adopted = null;
    this.cancelFade();
    const d = this.cur;
    if (!track) {
      d.track = null;
      d.url = "";
      d.el.removeAttribute("src");
      d.el.load();
      this.unloadOther();
      return;
    }
    if (d.track?.id === track.id && d.url === url && !restart) return;
    if (d.track?.id === track.id && d.url === url) {
      d.el.currentTime = position;
      return;
    }
    // il brano era già precaricato nell'altro deck: basta scambiarli
    const o = this.other;
    if (o.track?.id === track.id && o.url === url && position === 0) {
      d.el.pause();
      this.swap();
      if (o.el.currentTime > 0) o.el.currentTime = 0;
    } else {
      d.track = track;
      d.url = url;
      d.el.src = url;
      if (position > 0) {
        d.el.addEventListener("loadedmetadata", () => (d.el.currentTime = position), {
          once: true,
        });
      }
    }
    this.applyTrackGain(this.cur);
    this.setFade(this.cur, 1);
    this.setFade(this.other, 0);
    this.applyVolume();
    this.handlers.duration?.(track.duration);
    this.handlers.time?.(position);
  }

  /** Brano da precaricare (e verso cui dissolvere). */
  setNext(track: Track | null, url = "") {
    this.next = track ? { track, url } : null;
    this.preload();
  }

  private preload() {
    if (this.fading || this.simple) return;
    const o = this.other;
    const wanted = this.opts.preloadNext || this.opts.crossfade > 0 ? this.next : null;
    if (!wanted) return;
    if (o.track?.id === wanted.track.id && o.url === wanted.url) return;
    o.el.pause();
    o.track = wanted.track;
    o.url = wanted.url;
    o.el.src = wanted.url;
    o.el.load();
    this.applyTrackGain(o);
    this.setFade(o, 0);
  }

  private unloadOther() {
    if (this.fading) return;
    const o = this.other;
    if (!o.url) return;
    o.el.pause();
    o.track = null;
    o.url = "";
    o.el.removeAttribute("src");
    o.el.load();
  }

  async play(): Promise<void> {
    this.ensureGraph();
    if (!this.cur.url) return;
    await this.cur.el.play();
  }

  pause() {
    this.cancelFade();
    this.cur.el.pause();
  }

  get paused(): boolean {
    return this.cur.el.paused;
  }

  get currentTime(): number {
    return this.cur.el.currentTime;
  }

  seek(seconds: number) {
    if (this.fading) this.cancelFade();
    this.cur.el.currentTime = Math.max(0, seconds);
  }

  private maybeCrossfade() {
    const xf = this.opts.crossfade;
    const el = this.cur.el;
    if (xf <= 0 || this.fading || el.paused || !Number.isFinite(el.duration)) return;
    const remaining = el.duration - el.currentTime;
    // brani molto brevi: dissolvenza al massimo su metà durata
    if (remaining <= Math.min(xf, el.duration / 2) && remaining > 0.2) this.startNext(remaining);
  }

  /** Avvia il brano precaricato; con `fade` > 0 lo sovrappone al corrente. */
  private startNext(fade: number): boolean {
    const o = this.other;
    if (!this.next || o.track?.id !== this.next.track.id || o.url !== this.next.url) return false;
    if (o.el.readyState < 2 && fade === 0) return false; // non ancora pronto: caricamento normale
    const old = this.cur;
    this.swap();
    this.adopted = o.track!.id;
    o.el.currentTime = 0;
    o.el.play().catch(() => this.handlers.playing?.(false));
    if (fade > 0 && this.ctx) {
      this.fading = true;
      this.ramp(o, 0, 1, fade);
      this.ramp(old, 1, 0, fade);
      old.fadeTimer = window.setTimeout(() => {
        old.el.pause();
        old.fadeTimer = null;
        this.fading = false;
        this.preload();
      }, fade * 1000 + 50);
    } else {
      old.el.pause();
      this.setFade(o, 1);
      this.setFade(old, 0);
      this.applyVolume();
    }
    this.handlers.duration?.(o.track!.duration);
    this.handlers.advance?.();
    return true;
  }

  private swap() {
    this.active = 1 - this.active;
  }

  private ramp(deck: Deck, from: number, to: number, seconds: number) {
    if (!deck.fade || !this.ctx) return;
    const t = this.ctx.currentTime;
    const g = deck.fade.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(from, t);
    // curva a potenza costante (niente "buco" di volume a metà)
    const steps = 32;
    const curve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const x = i / (steps - 1);
      curve[i] = from < to ? Math.sin((x * Math.PI) / 2) : Math.cos((x * Math.PI) / 2);
    }
    g.setValueCurveAtTime(curve, t, Math.max(0.05, seconds));
  }

  private setFade(deck: Deck, value: number) {
    if (deck.fade && this.ctx) {
      deck.fade.gain.cancelScheduledValues(this.ctx.currentTime);
      deck.fade.gain.setValueAtTime(value, this.ctx.currentTime);
    }
  }

  private cancelFade() {
    if (!this.fading) return;
    const old = this.other;
    if (old.fadeTimer) window.clearTimeout(old.fadeTimer);
    old.fadeTimer = null;
    old.el.pause();
    this.setFade(old, 0);
    this.setFade(this.cur, 1);
    this.fading = false;
  }
}

export const engine = new AudioEngine(isIOS);
