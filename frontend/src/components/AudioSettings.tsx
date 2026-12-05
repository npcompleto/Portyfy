import { EQ_FREQUENCIES, engine, type ReplayGainMode } from "../lib/engine";
import { EQ_PRESETS, type StreamQuality, type Theme, useSettings } from "../lib/settings";
import Modal, { fieldClass } from "./Modal";

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${
        checked ? "bg-accent" : "bg-white/25"
      }`}
    >
      <span
        className={`absolute top-1 left-1 h-4 w-4 rounded-full bg-white transition ${
          checked ? "translate-x-5" : ""
        }`}
      />
    </button>
  );
}

function Row({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <div className="text-sm font-semibold">{title}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

const label = (f: number) => (f >= 1000 ? `${f / 1000}k` : String(f));

export default function AudioSettings({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  const webAudio = engine.webAudioAvailable;

  return (
    <Modal title="Impostazioni" onClose={onClose} wide>
      <section className="divide-y divide-white/10">
        <h3 className="pb-2 text-xs font-bold tracking-wider text-muted uppercase">Riproduzione</h3>
        <Row
          title="Crossfade"
          hint={s.crossfade ? `Dissolvenza di ${s.crossfade} s tra i brani` : "Disattivato"}
        >
          <input
            type="range"
            min={0}
            max={12}
            step={1}
            value={s.crossfade}
            disabled={!webAudio}
            aria-label="Durata del crossfade"
            onChange={(e) => s.set({ crossfade: Number(e.target.value) })}
            className="w-40 accent-[var(--color-accent)]"
          />
        </Row>
        {!engine.simple && (
          <Row
            title="Precarica il brano successivo"
            hint="Riduce la pausa tra un brano e l'altro (album dal vivo, mixati…)"
          >
            <Toggle
              label="Precarica il brano successivo"
              checked={s.preloadNext}
              onChange={(v) => s.set({ preloadNext: v })}
            />
          </Row>
        )}
        <Row
          title="Radio automatica"
          hint="Quando la coda finisce continua con brani simili"
        >
          <Toggle
            label="Radio automatica"
            checked={s.autoRadio}
            onChange={(v) => s.set({ autoRadio: v })}
          />
        </Row>
        <Row
          title="Qualità dello streaming"
          hint="Le qualità ridotte vengono transcodificate dal server (utile su rete mobile)"
        >
          <select
            aria-label="Qualità dello streaming"
            value={s.quality}
            onChange={(e) => s.set({ quality: e.target.value as StreamQuality })}
            className={fieldClass}
          >
            <option value="original">Originale</option>
            <option value="normal">Normale (160 kbps)</option>
            <option value="low">Bassa (96 kbps)</option>
          </select>
        </Row>
      </section>

      <section className="mt-6 divide-y divide-white/10">
        <h3 className="pb-2 text-xs font-bold tracking-wider text-muted uppercase">Volume</h3>
        <Row
          title="Normalizzazione (ReplayGain)"
          hint="Uniforma il volume tra brani diversi"
        >
          <select
            aria-label="Normalizzazione del volume"
            value={s.replayGain}
            disabled={!webAudio}
            onChange={(e) => s.set({ replayGain: e.target.value as ReplayGainMode })}
            className={fieldClass}
          >
            <option value="off">Disattivata</option>
            <option value="track">Per brano</option>
            <option value="album">Per album</option>
          </select>
        </Row>
        {s.replayGain !== "off" && (
          <Row title="Preamplificazione" hint={`${s.preamp > 0 ? "+" : ""}${s.preamp} dB`}>
            <input
              type="range"
              min={-6}
              max={6}
              step={0.5}
              value={s.preamp}
              aria-label="Preamplificazione"
              onChange={(e) => s.set({ preamp: Number(e.target.value) })}
              className="w-40 accent-[var(--color-accent)]"
            />
          </Row>
        )}
      </section>

      <section className="mt-6">
        <div className="flex items-center justify-between gap-4 pb-2">
          <h3 className="text-xs font-bold tracking-wider text-muted uppercase">Equalizzatore</h3>
          <div className="flex items-center gap-3">
            <select
              aria-label="Preset dell'equalizzatore"
              value={s.eqPreset}
              disabled={!webAudio}
              onChange={(e) => {
                s.setEqPreset(e.target.value);
                s.set({ eqEnabled: true });
              }}
              className={fieldClass}
            >
              {s.eqPreset === "Personalizzato" && <option>Personalizzato</option>}
              {Object.keys(EQ_PRESETS).map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <Toggle
              label="Attiva equalizzatore"
              checked={s.eqEnabled}
              onChange={(v) => s.set({ eqEnabled: v })}
            />
          </div>
        </div>
        <div
          className={`grid grid-cols-10 gap-1 rounded-lg bg-white/5 p-3 ${
            s.eqEnabled ? "" : "opacity-50"
          }`}
        >
          {EQ_FREQUENCIES.map((f, i) => (
            <div key={f} className="flex flex-col items-center gap-2">
              <span className="text-[10px] text-muted tabular-nums">
                {s.eqGains[i] > 0 ? "+" : ""}
                {s.eqGains[i]}
              </span>
              <input
                type="range"
                min={-12}
                max={12}
                step={1}
                value={s.eqGains[i]}
                disabled={!webAudio}
                aria-label={`${label(f)} Hz`}
                onChange={(e) => s.setEqBand(i, Number(e.target.value))}
                className="eq-band h-28 accent-[var(--color-accent)]"
              />
              <span className="text-[10px] text-muted">{label(f)}</span>
            </div>
          ))}
        </div>
        {!webAudio && (
          <p className="mt-2 text-xs text-red-400">
            {engine.simple
              ? "Su iPhone e iPad equalizzatore, crossfade e normalizzazione sono disattivati: " +
                "così la musica continua in background e a schermo bloccato."
              : "Il browser non supporta la Web Audio API: equalizzatore, crossfade e " +
                "normalizzazione non sono disponibili."}
          </p>
        )}
      </section>

      <section className="mt-6 divide-y divide-white/10">
        <h3 className="pb-2 text-xs font-bold tracking-wider text-muted uppercase">Aspetto</h3>
        <Row title="Tema">
          <select
            aria-label="Tema"
            value={s.theme}
            onChange={(e) => s.set({ theme: e.target.value as Theme })}
            className={fieldClass}
          >
            <option value="dark">Scuro</option>
            <option value="light">Chiaro</option>
            <option value="system">Come il sistema</option>
          </select>
        </Row>
        <Row title="Colori dalla copertina" hint="Sfondi delle pagine in tinta con le copertine">
          <Toggle
            label="Colori dalla copertina"
            checked={s.dynamicColors}
            onChange={(v) => s.set({ dynamicColors: v })}
          />
        </Row>
        <p className="pt-3 text-xs text-muted">
          Premi <kbd className="rounded bg-white/10 px-1.5">?</kbd> per l'elenco delle scorciatoie
          da tastiera.
        </p>
      </section>
    </Modal>
  );
}
