import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { isActive } from "../lib/downloads";
import { formatTime, plural } from "../lib/format";
import type { DownloadItem, DownloadJob, JobStatus, LookupEntry } from "../lib/types";
import { PageSection } from "./common";

const STATUS_LABEL: Record<JobStatus, string> = {
  queued: "In coda",
  downloading: "Download",
  converting: "Conversione MP3",
  tagging: "Tag e copertina",
  done: "Completato",
  failed: "Errore",
  canceled: "Annullato",
};

type Draft = DownloadItem & { selected: boolean; existing: LookupEntry["existing"]; duration: number | null; channel: string };

function toDraft(e: LookupEntry): Draft {
  return {
    ...e.suggestion,
    video_id: e.video_id,
    url: e.url,
    source_title: e.title,
    thumbnail: e.thumbnail,
    channel: e.channel,
    duration: e.duration,
    existing: e.existing,
    selected: e.existing === null,
  };
}

const field =
  "w-full min-w-0 rounded bg-white/5 px-2 py-1 text-sm text-white outline-none ring-1 ring-transparent focus:bg-white/10 focus:ring-white/40";

function Thumb({ src, className = "" }: { src: string | null; className?: string }) {
  return src ? (
    <img src={src} alt="" loading="lazy" className={`aspect-video rounded object-cover ${className}`} />
  ) : (
    <div className={`aspect-video rounded bg-elevated ${className}`} />
  );
}

function ResultRow({ d, onChange }: { d: Draft; onChange: (patch: Partial<Draft>) => void }) {
  return (
    <li
      className={`grid grid-cols-[auto_8rem_minmax(0,1fr)] items-start gap-3 rounded-md p-2 ${
        d.selected ? "bg-white/5" : "opacity-70"
      }`}
    >
      <input
        type="checkbox"
        checked={d.selected}
        onChange={(e) => onChange({ selected: e.target.checked })}
        aria-label={`Seleziona ${d.source_title}`}
        className="mt-2 h-4 w-4 accent-[var(--color-accent)]"
      />
      <Thumb src={d.thumbnail} className="w-32" />
      <div className="min-w-0 space-y-2">
        <div className="flex items-baseline gap-2 text-xs text-muted">
          <span className="truncate" title={d.source_title}>
            {d.source_title}
          </span>
          <span className="shrink-0">
            {d.channel} {d.duration ? `· ${formatTime(d.duration)}` : ""}
          </span>
          {d.existing && (
            <span className="shrink-0 rounded-full bg-amber-500/15 px-2 text-amber-300">
              {d.existing === "in_library" ? "già in libreria" : "già in coda"}
            </span>
          )}
        </div>
        <div className="grid grid-cols-[2fr_2fr_2fr_5rem] gap-2">
          <input className={field} aria-label="Artista" placeholder="Artista" value={d.artist}
            onChange={(e) => onChange({ artist: e.target.value })} />
          <input className={field} aria-label="Titolo" placeholder="Titolo" value={d.title}
            onChange={(e) => onChange({ title: e.target.value })} />
          <input className={field} aria-label="Album" placeholder="Album" value={d.album}
            onChange={(e) => onChange({ album: e.target.value })} />
          <input className={field} aria-label="Anno" placeholder="Anno" inputMode="numeric"
            value={d.year ?? ""}
            onChange={(e) => {
              const n = parseInt(e.target.value, 10);
              onChange({ year: Number.isFinite(n) ? n : null });
            }} />
        </div>
      </div>
    </li>
  );
}

function JobRow({ job }: { job: DownloadJob }) {
  const cancel = useMutation({ mutationFn: () => api.cancelDownload(job.id) });
  const retry = useMutation({ mutationFn: () => api.retryDownload(job.id) });
  const remove = useMutation({ mutationFn: () => api.removeDownload(job.id) });
  const active = isActive(job);
  const pct = job.status === "downloading" ? (job.progress ?? 0) : job.status === "queued" ? 0 : 100;

  return (
    <li className="grid grid-cols-[6rem_minmax(0,1fr)_auto] items-center gap-3 rounded-md p-2 hover:bg-white/5">
      <Thumb src={job.thumbnail} className="w-24" />
      <div className="min-w-0">
        <div className="truncate font-semibold">
          {job.album_id ? (
            <Link to={`/albums/${job.album_id}`} className="hover:underline">
              {job.title}
            </Link>
          ) : (
            job.title
          )}
        </div>
        <div className="truncate text-sm text-muted">
          {job.artist} · {job.album}
        </div>
        <div className="mt-1 flex items-center gap-2 text-xs">
          {job.status === "done" && <CheckCircle2 className="h-3.5 w-3.5 text-accent" />}
          {job.status === "failed" && <AlertCircle className="h-3.5 w-3.5 text-red-400" />}
          {active && job.status !== "queued" && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
          )}
          <span className={job.status === "failed" ? "text-red-400" : "text-muted"}>
            {STATUS_LABEL[job.status]}
            {job.status === "downloading" && job.progress != null && ` ${Math.round(job.progress)}%`}
            {job.error && `: ${job.error}`}
          </span>
          <span className="text-muted/60">· {job.requested_by}</span>
        </div>
        {active && (
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full bg-accent transition-all ${
                job.status === "converting" || job.status === "tagging" ? "animate-pulse" : ""
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>
      <div className="flex gap-1 text-muted">
        {active && (
          <button type="button" title="Annulla" aria-label={`Annulla ${job.title}`}
            onClick={() => cancel.mutate()} className="rounded p-1.5 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        )}
        {(job.status === "failed" || job.status === "canceled") && (
          <button type="button" title="Riprova" aria-label={`Riprova ${job.title}`}
            onClick={() => retry.mutate()} className="rounded p-1.5 hover:bg-white/10 hover:text-white">
            <RotateCcw className="h-4 w-4" />
          </button>
        )}
        {!active && (
          <button type="button" title="Rimuovi dall'elenco" aria-label={`Rimuovi ${job.title}`}
            onClick={() => remove.mutate()} className="rounded p-1.5 hover:bg-white/10 hover:text-white">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
    </li>
  );
}

export default function DownloadsPage() {
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const info = useQuery({ queryKey: ["downloads-info"], queryFn: api.downloadsInfo });
  const jobs = useQuery({ queryKey: ["downloads"], queryFn: api.downloads, staleTime: Infinity });

  const lookup = useMutation({
    mutationFn: api.lookup,
    onSuccess: (r) => {
      setDrafts(r.entries.map(toDraft));
      setNotice(r.entries.length ? null : "Nessun risultato.");
    },
  });
  const enqueue = useMutation({
    mutationFn: api.enqueue,
    onSuccess: (r) => {
      setDrafts([]);
      setQuery("");
      const parts = [`${plural(r.created.length, "download avviato", "download avviati")}`];
      if (r.skipped.length) {
        parts.push(`${r.skipped.length} saltati (${r.skipped.map((s) => s.reason).join(", ")})`);
      }
      setNotice(parts.join(" · "));
    },
  });

  const selected = drafts.filter((d) => d.selected);
  const invalid = selected.some((d) => !d.title.trim() || !d.artist.trim());
  const all = jobs.data ?? [];
  const active = all.filter(isActive);
  const finished = all.filter((j) => !isActive(j));

  const update = (i: number, patch: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  const submit = () =>
    enqueue.mutate(
      selected.map(({ selected: _s, existing: _e, duration: _d, channel: _c, ...item }) => item),
    );

  return (
    <>
      <div className="bg-gradient-to-b from-red-900/50 to-transparent px-4 pt-8 pb-6 sm:px-6">
        <p className="text-sm font-semibold">Strumenti</p>
        <h1 className="text-3xl font-black sm:text-5xl">Scarica da YouTube</h1>
        <p className="mt-3 max-w-2xl text-sm text-muted">
          Incolla il link di un video o di una playlist, oppure cerca per titolo. L'audio viene
          convertito in MP3, con tag e copertina, e aggiunto subito alla libreria. Scarica solo
          contenuti che hai il diritto di scaricare.
        </p>
      </div>

      <PageSection>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) lookup.mutate(query.trim());
          }}
          className="flex max-w-3xl gap-2"
        >
          <label className="relative flex-1">
            <Search className="absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=…  oppure  artista titolo"
              aria-label="Link YouTube o ricerca"
              className="w-full rounded-full bg-elevated py-3 pr-4 pl-11 text-sm text-white placeholder:text-muted focus:ring-2 focus:ring-white focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={lookup.isPending || !query.trim()}
            className="flex items-center gap-2 rounded-full bg-white px-6 font-bold text-black transition hover:scale-[1.02] disabled:opacity-50"
          >
            {lookup.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Cerca
          </button>
        </form>
        {lookup.error && <p className="mt-3 text-sm text-red-400">{lookup.error.message}</p>}
        {enqueue.error && <p className="mt-3 text-sm text-red-400">{enqueue.error.message}</p>}
        {notice && <p className="mt-3 text-sm text-muted">{notice}</p>}

        {drafts.length > 0 && (
          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm text-muted">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--color-accent)]"
                  checked={selected.length === drafts.length}
                  onChange={(e) =>
                    setDrafts((ds) => ds.map((d) => ({ ...d, selected: e.target.checked })))
                  }
                />
                {plural(drafts.length, "risultato", "risultati")} · controlla artista, titolo e
                album prima di scaricare
              </label>
              <button
                type="button"
                onClick={submit}
                disabled={!selected.length || invalid || enqueue.isPending}
                className="flex items-center gap-2 rounded-full bg-accent px-5 py-2 font-bold text-black transition hover:scale-[1.02] hover:bg-accent-strong disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                Scarica {selected.length > 0 && plural(selected.length, "brano", "brani")}
              </button>
            </div>
            <ul className="space-y-1">
              {drafts.map((d, i) => (
                <ResultRow key={d.video_id} d={d} onChange={(p) => update(i, p)} />
              ))}
            </ul>
          </div>
        )}
      </PageSection>

      {active.length > 0 && (
        <PageSection title="In corso">
          <ul className="space-y-1">
            {active.map((j) => (
              <JobRow key={j.id} job={j} />
            ))}
          </ul>
        </PageSection>
      )}

      {finished.length > 0 && (
        <PageSection>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-2xl font-bold">Cronologia</h2>
            <button
              type="button"
              onClick={() => api.clearDownloads()}
              className="text-sm font-semibold text-muted hover:text-white"
            >
              Svuota cronologia
            </button>
          </div>
          <ul className="space-y-1">
            {finished.map((j) => (
              <JobRow key={j.id} job={j} />
            ))}
          </ul>
        </PageSection>
      )}

      {info.data && (
        <p className="px-6 pb-6 text-xs text-muted">
          yt-dlp {info.data.ytdlp_version} · formato {info.data.format.toUpperCase()} ·{" "}
          {info.data.concurrency} download in parallelo
        </p>
      )}
    </>
  );
}
