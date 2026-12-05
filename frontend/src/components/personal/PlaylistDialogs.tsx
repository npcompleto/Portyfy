import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileUp, ListMusic, Sparkles } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import type { PlaylistDetail, SmartRules } from "../../lib/types";
import Modal, { inputClass, primaryBtn, secondaryBtn } from "../Modal";
import SmartRulesEditor, { isValid, PRESETS } from "./SmartRulesEditor";

const EMPTY_RULES: SmartRules = {
  match: "all",
  rules: [{ field: "artist", op: "contains", value: "" }],
  sort: "random",
  limit: 50,
};

export function NewPlaylistDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [kind, setKind] = useState<"regular" | "smart" | "import" | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rules, setRules] = useState<SmartRules>(EMPTY_RULES);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{ matched: number; unmatched: string[]; id: number } | null>(
    null,
  );

  const opened = (id: number) => {
    qc.invalidateQueries({ queryKey: ["playlists"] });
    navigate(`/playlists/${id}`);
  };
  const create = useMutation({
    mutationFn: () =>
      api.createPlaylist({
        name: name.trim() || "Nuova playlist",
        description,
        rules: kind === "smart" ? rules : null,
      }),
    onSuccess: (pl) => {
      opened(pl.id);
      onClose();
    },
  });
  const importM3u = useMutation({
    mutationFn: async () => api.importPlaylist(await file!.text(), name.trim() || undefined),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["playlists"] });
      setResult({ matched: r.matched, unmatched: r.unmatched, id: r.playlist.id });
    },
  });

  if (kind === null) {
    const choice =
      "flex w-full items-start gap-3 rounded-lg bg-white/5 p-4 text-left transition hover:bg-white/10";
    return (
      <Modal title="Crea" onClose={onClose}>
        <div className="space-y-2">
          <button type="button" className={choice} onClick={() => setKind("regular")}>
            <ListMusic className="mt-0.5 h-5 w-5 shrink-0" />
            <span>
              <b>Playlist</b>
              <span className="block text-sm text-muted">Scegli tu i brani e il loro ordine.</span>
            </span>
          </button>
          <button type="button" className={choice} onClick={() => setKind("smart")}>
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0" />
            <span>
              <b>Playlist intelligente</b>
              <span className="block text-sm text-muted">
                Si aggiorna da sola in base a regole (genere, anno, ascolti, mi piace…).
              </span>
            </span>
          </button>
          <button type="button" className={choice} onClick={() => setKind("import")}>
            <FileUp className="mt-0.5 h-5 w-5 shrink-0" />
            <span>
              <b>Importa M3U</b>
              <span className="block text-sm text-muted">
                Da un file .m3u/.m3u8 esportato da un altro programma.
              </span>
            </span>
          </button>
        </div>
      </Modal>
    );
  }

  if (kind === "import") {
    return (
      <Modal title="Importa playlist M3U" onClose={onClose}>
        {result ? (
          <div className="space-y-3 text-sm">
            <p>
              Abbinati <b>{result.matched}</b> brani della tua libreria.
            </p>
            {result.unmatched.length > 0 && (
              <details>
                <summary className="cursor-pointer text-muted">
                  {result.unmatched.length} non trovati
                </summary>
                <ul className="mt-2 max-h-40 list-disc overflow-y-auto pl-5 text-muted">
                  {result.unmatched.map((u, i) => (
                    <li key={i}>{u}</li>
                  ))}
                </ul>
              </details>
            )}
            <button type="button" className={primaryBtn}
              onClick={() => { opened(result.id); onClose(); }}>
              Apri playlist
            </button>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (file) importM3u.mutate();
            }}
          >
            <input
              type="file"
              accept=".m3u,.m3u8,audio/x-mpegurl"
              aria-label="File M3U"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-sm text-muted file:mr-3 file:rounded-full file:border-0 file:bg-white file:px-4 file:py-2 file:font-bold file:text-black"
            />
            <input value={name} onChange={(e) => setName(e.target.value)}
              placeholder="Nome (facoltativo)" aria-label="Nome" className={inputClass} />
            <p className="text-xs text-muted">
              I brani vengono abbinati per percorso del file o per “Artista - Titolo”.
            </p>
            {importM3u.error && <p className="text-sm text-red-400">{importM3u.error.message}</p>}
            <button type="submit" disabled={!file || importM3u.isPending} className={primaryBtn}>
              Importa
            </button>
          </form>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      title={kind === "smart" ? "Nuova playlist intelligente" : "Nuova playlist"}
      onClose={onClose}
      wide={kind === "smart"}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        {kind === "smart" && (
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                title={p.description}
                onClick={() => {
                  setName(p.name);
                  setDescription(p.description);
                  setRules(p.rules);
                }}
                className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold hover:bg-white/20"
              >
                {p.name}
              </button>
            ))}
          </div>
        )}
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome"
          aria-label="Nome" className={inputClass} />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)}
          placeholder="Descrizione (facoltativa)" aria-label="Descrizione" rows={2}
          className={inputClass} />
        {kind === "smart" && <SmartRulesEditor value={rules} onChange={setRules} />}
        {create.error && <p className="text-sm text-red-400">{create.error.message}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>
            Annulla
          </button>
          <button
            type="submit"
            className={primaryBtn}
            disabled={create.isPending || (kind === "smart" && !isValid(rules))}
          >
            Crea
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function EditPlaylistDialog({
  playlist,
  onClose,
}: {
  playlist: PlaylistDetail;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(playlist.name);
  const [description, setDescription] = useState(playlist.description);
  const [rules, setRules] = useState<SmartRules | null>(playlist.rules);
  const save = useMutation({
    mutationFn: () =>
      api.updatePlaylist(playlist.id, { name, description, ...(rules ? { rules } : {}) }),
    onSuccess: (pl) => {
      qc.setQueryData(["playlist", playlist.id], pl);
      qc.invalidateQueries({ queryKey: ["playlists"] });
      onClose();
    },
  });
  return (
    <Modal title="Modifica playlist" onClose={onClose} wide={!!rules}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome"
          className={inputClass} />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)}
          placeholder="Descrizione (facoltativa)" aria-label="Descrizione" rows={2}
          className={inputClass} />
        {rules && <SmartRulesEditor value={rules} onChange={setRules} />}
        {save.error && <p className="text-sm text-red-400">{save.error.message}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryBtn} onClick={onClose}>
            Annulla
          </button>
          <button type="submit" className={primaryBtn}
            disabled={!name.trim() || save.isPending || (!!rules && !isValid(rules))}>
            Salva
          </button>
        </div>
      </form>
    </Modal>
  );
}
