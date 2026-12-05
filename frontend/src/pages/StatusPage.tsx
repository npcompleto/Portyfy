import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DatabaseBackup, Download, Trash2 } from "lucide-react";
import { primaryBtn } from "../components/Modal";
import { api } from "../lib/api";
import { formatBytes, formatLongDuration, plural } from "../lib/format";
import type { Disk } from "../lib/types";
import { ErrorMessage, Loading, PageSection } from "./common";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg bg-surface p-5">
      <h2 className="mb-3 text-sm font-bold tracking-wider text-muted uppercase">{title}</h2>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="text-right tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function DiskBar({ label, disk }: { label: string; disk: Disk | null }) {
  if (!disk) return <p className="text-sm text-muted">{label}: non disponibile</p>;
  const pct = disk.total ? (disk.used / disk.total) * 100 : 0;
  const color = pct > 90 ? "bg-red-500" : pct > 75 ? "bg-amber-400" : "bg-accent";
  return (
    <div className="mb-4">
      <div className="mb-1 flex justify-between text-sm">
        <span>
          {label} <span className="text-xs text-muted">{disk.path}</span>
        </span>
        <span className="text-muted tabular-nums">
          {formatBytes(disk.free)} liberi di {formatBytes(disk.total)}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-white/10"
        role="meter"
        aria-label={`Spazio usato: ${label}`}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function uptime(s: number) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} g ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

const when = (iso: string) => new Date(iso).toLocaleString("it-IT");

export default function StatusPage() {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["system-status"],
    queryFn: api.systemStatus,
    refetchInterval: 10_000,
  });
  const backups = useQuery({ queryKey: ["backups"], queryFn: api.backups });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["backups"] });
    qc.invalidateQueries({ queryKey: ["system-status"] });
  };
  const create = useMutation({ mutationFn: api.createBackup, onSuccess: refresh });
  const remove = useMutation({ mutationFn: api.deleteBackup, onSuccess: refresh });

  if (status.isPending) return <Loading />;
  if (status.error) return <ErrorMessage error={status.error} />;
  const s = status.data;
  const job = (running: boolean, text: string) =>
    running ? <span className="text-accent">{text}</span> : <span className="text-muted">inattivo</span>;

  return (
    <>
      <div className="bg-gradient-to-b from-slate-700/60 to-transparent px-4 pt-8 pb-6 sm:px-6">
        <p className="text-sm font-semibold">Amministrazione</p>
        <h1 className="text-3xl font-black sm:text-5xl">Stato del sistema</h1>
      </div>
      <PageSection>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Versioni">
            <Rows
              rows={[
                ["Portyfy", s.version],
                ["yt-dlp", s.ytdlp ?? "—"],
                ["ffmpeg", s.ffmpeg ?? <span className="text-red-400">non trovato</span>],
                ["Python", s.python],
                ["Autenticazione", s.auth_mode === "kanidm" ? "Kanidm (OIDC)" : "simulata"],
                ["Attivo da", uptime(s.uptime_seconds)],
              ]}
            />
          </Card>
          <Card title="Libreria">
            <Rows
              rows={[
                ["Brani", s.library.tracks],
                ["Album", s.library.albums],
                ["Artisti", s.library.artists],
                ["Durata totale", formatLongDuration(s.library.duration_seconds)],
                ["Testi collegati", s.library.lyrics],
                ["Utenti", s.library.users],
                ["Playlist", s.library.playlists],
              ]}
            />
          </Card>
          <Card title="Spazio su disco">
            <DiskBar label="Musica" disk={s.storage.music} />
            <DiskBar label="Dati" disk={s.storage.data} />
            <Rows
              rows={[
                ["Database", formatBytes(s.storage.database_bytes)],
                ["Copertine", formatBytes(s.storage.covers_bytes)],
                [
                  "Cache transcodifica",
                  `${formatBytes(s.storage.transcode_cache_bytes)} / ${formatBytes(s.storage.transcode_cache_limit_bytes)}`,
                ],
                ["Backup", formatBytes(s.storage.backups_bytes)],
              ]}
            />
          </Card>
          <Card title="Attività">
            <Rows
              rows={[
                ["Scansione libreria", job(s.jobs.scan.running, "in corso")],
                [
                  "Download",
                  s.jobs.downloads.active ? (
                    <span className="text-accent">{plural(s.jobs.downloads.active, "attivo", "attivi")}</span>
                  ) : (
                    <span className="text-muted">nessuno attivo</span>
                  ),
                ],
                ...Object.entries(s.jobs.downloads.by_status).map(
                  ([k, n]) => [`  · ${k}`, n] as [string, React.ReactNode],
                ),
                [
                  "Recupero testi",
                  job(s.jobs.lyrics.running, `${s.jobs.lyrics.done}/${s.jobs.lyrics.total}`),
                ],
                [
                  "Analisi del volume",
                  job(s.jobs.loudness.running, `${s.jobs.loudness.done}/${s.jobs.loudness.total}`),
                ],
              ]}
            />
          </Card>
        </div>

        <div className="mt-4">
          <Card title="Backup del database">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">
                Il database contiene utenti, playlist, preferiti, cronologia e testi.{" "}
                {s.backups.interval_hours > 0
                  ? `Backup automatico ogni ${s.backups.interval_hours} ore, ultimi ${s.backups.keep} conservati.`
                  : "Backup automatico disattivato."}
              </p>
              <button
                type="button"
                onClick={() => create.mutate()}
                disabled={create.isPending}
                className={`${primaryBtn} flex items-center gap-2`}
              >
                <DatabaseBackup className="h-4 w-4" />
                {create.isPending ? "Backup in corso…" : "Crea backup ora"}
              </button>
            </div>
            {(create.error || s.backups.last_error) && (
              <p className="mb-3 text-sm text-red-400">
                {create.error?.message ?? `Ultimo backup automatico fallito: ${s.backups.last_error}`}
              </p>
            )}
            {backups.data?.length ? (
              <ul className="divide-y divide-white/10 text-sm">
                {backups.data.map((b) => (
                  <li key={b.name} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1 truncate">{when(b.created_at)}</span>
                    <span className="text-muted tabular-nums">{formatBytes(b.size)}</span>
                    <a
                      href={`/api/admin/backups/${encodeURIComponent(b.name)}`}
                      download
                      aria-label={`Scarica il backup del ${when(b.created_at)}`}
                      className="rounded-full p-2 text-muted hover:bg-white/10 hover:text-white"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                    <button
                      type="button"
                      aria-label={`Elimina il backup del ${when(b.created_at)}`}
                      onClick={() => {
                        if (confirm("Eliminare questo backup?")) remove.mutate(b.name);
                      }}
                      className="rounded-full p-2 text-muted hover:bg-white/10 hover:text-white"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Nessun backup ancora.</p>
            )}
            <p className="mt-4 text-xs text-muted">
              Per ripristinare: ferma Portyfy, sostituisci <code>data/portyfy.db</code> con il file
              scaricato (rimuovendo <code>portyfy.db-wal</code> e <code>portyfy.db-shm</code>) e
              riavvia.
            </p>
          </Card>
        </div>
      </PageSection>
    </>
  );
}
