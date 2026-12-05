import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ImageUp } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { usePlayer } from "../../lib/player";
import type { AlbumDetail, Track, TrackEdit } from "../../lib/types";
import Cover from "../Cover";
import Modal, { inputClass, primaryBtn, secondaryBtn } from "../Modal";

type Field = { key: string; label: string; type?: "number"; span?: boolean };

const TRACK_FIELDS: Field[] = [
  { key: "title", label: "Titolo", span: true },
  { key: "artist", label: "Artista" },
  { key: "album_artist", label: "Artista dell'album" },
  { key: "album", label: "Album", span: true },
  { key: "track_no", label: "Traccia n.", type: "number" },
  { key: "disc_no", label: "Disco n.", type: "number" },
  { key: "year", label: "Anno", type: "number" },
  { key: "genre", label: "Genere" },
];

const ALBUM_FIELDS: Field[] = [
  { key: "title", label: "Titolo dell'album", span: true },
  { key: "artist", label: "Artista dell'album", span: true },
  { key: "year", label: "Anno", type: "number" },
  { key: "genre", label: "Genere (per tutti i brani)" },
];

function Fields({
  fields,
  values,
  onChange,
}: {
  fields: Field[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {fields.map((f) => (
        <label key={f.key} className={`text-sm ${f.span ? "col-span-2" : ""}`}>
          <span className="mb-1 block text-xs font-semibold text-muted">{f.label}</span>
          <input
            className={inputClass}
            type={f.type ?? "text"}
            min={f.type ? 0 : undefined}
            value={values[f.key] ?? ""}
            onChange={(e) => onChange(f.key, e.target.value)}
          />
        </label>
      ))}
    </div>
  );
}

/** Solo i campi cambiati; i numeri vuoti diventano null (tag rimosso). */
function diff(fields: Field[], initial: Record<string, string>, values: Record<string, string>) {
  const out: Record<string, string | number | null> = {};
  for (const f of fields) {
    const v = (values[f.key] ?? "").trim();
    if (v === (initial[f.key] ?? "").trim()) continue;
    out[f.key] = f.type === "number" ? (v === "" ? null : Number(v)) : v === "" ? null : v;
  }
  return out;
}

const str = (v: unknown) => (v == null ? "" : String(v));

function useRefreshLibrary() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "me" });
}

export function EditTrackDialog({ track, onClose }: { track: Track; onClose: () => void }) {
  const initial: Record<string, string> = {
    title: track.title,
    artist: track.artist.name,
    album_artist: track.album_artist.name,
    album: track.album.name,
    track_no: str(track.track_no),
    disc_no: str(track.disc_no),
    year: str(track.year),
    genre: str(track.genre),
  };
  const [values, setValues] = useState(initial);
  const refresh = useRefreshLibrary();
  const changes = diff(TRACK_FIELDS, initial, values);
  const save = useMutation({
    mutationFn: () => api.editTrack(track.id, changes as TrackEdit),
    onSuccess: (updated) => {
      // aggiorna anche i brani già in coda
      usePlayer.setState((s) => ({
        queue: s.queue.map((t) => (t.id === updated.id ? updated : t)),
        original: s.original?.map((t) => (t.id === updated.id ? updated : t)) ?? null,
      }));
      refresh();
      onClose();
    },
  });
  return (
    <Modal title="Modifica informazioni" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Fields
          fields={TRACK_FIELDS}
          values={values}
          onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))}
        />
        <p className="mt-3 text-xs text-muted">
          Le modifiche vengono scritte nei tag del file audio.
        </p>
        {save.error && <p className="mt-2 text-sm text-red-400">{save.error.message}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtn}>
            Annulla
          </button>
          <button
            type="submit"
            disabled={save.isPending || Object.keys(changes).length === 0}
            className={primaryBtn}
          >
            {save.isPending ? "Salvataggio…" : "Salva"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function EditAlbumDialog({ album, onClose }: { album: AlbumDetail; onClose: () => void }) {
  const genres = new Set(album.tracks.map((t) => t.genre ?? ""));
  const initial: Record<string, string> = {
    title: album.title,
    artist: album.artist.name,
    year: str(album.year),
    genre: genres.size === 1 ? [...genres][0] : "",
  };
  const [values, setValues] = useState(initial);
  const [cover, setCover] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const refresh = useRefreshLibrary();
  const changes = diff(ALBUM_FIELDS, initial, values);
  const save = useMutation({
    mutationFn: async () => {
      let id = album.id;
      if (cover) await api.replaceCover(id, cover);
      if (Object.keys(changes).length) id = (await api.editAlbum(id, changes)).album_id;
      return id;
    },
    onSuccess: (id) => {
      refresh();
      onClose();
      if (id !== album.id) navigate(`/albums/${id}`, { replace: true });
    },
  });
  return (
    <Modal title="Modifica album" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="mb-4 flex items-center gap-4">
          <Cover src={preview ?? album.cover_url} alt="" className="w-24 shrink-0" />
          <div>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className={`${secondaryBtn} flex items-center gap-2`}
            >
              <ImageUp className="h-4 w-4" /> Cambia copertina
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setCover(f);
                setPreview(URL.createObjectURL(f));
              }}
            />
            <p className="mt-2 text-xs text-muted">Viene incorporata anche nei file (MP3, FLAC, M4A).</p>
          </div>
        </div>
        <Fields
          fields={ALBUM_FIELDS}
          values={values}
          onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))}
        />
        <p className="mt-3 text-xs text-muted">
          I tag di tutti i {album.tracks.length} brani dell'album vengono riscritti.
        </p>
        {save.error && <p className="mt-2 text-sm text-red-400">{save.error.message}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtn}>
            Annulla
          </button>
          <button
            type="submit"
            disabled={save.isPending || (!cover && Object.keys(changes).length === 0)}
            className={primaryBtn}
          >
            {save.isPending ? "Salvataggio…" : "Salva"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
