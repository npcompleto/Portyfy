import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import Cover from "../components/Cover";
import TrackList from "../components/TrackList";
import { api } from "../lib/api";
import { plural } from "../lib/format";
import { ErrorMessage, Loading, PageSection } from "./common";

const PERIODS = [
  { days: 7, label: "7 giorni" },
  { days: 30, label: "30 giorni" },
  { days: 365, label: "Un anno" },
];

const timeFmt = new Intl.DateTimeFormat("it-IT", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export default function HistoryPage() {
  const [days, setDays] = useState(30);
  const stats = useQuery({ queryKey: ["stats", days], queryFn: () => api.stats(days) });
  const history = useQuery({ queryKey: ["history"], queryFn: () => api.history(100) });
  const s = stats.data;

  return (
    <>
      <div className="bg-gradient-to-b from-orange-800/50 to-transparent px-4 pt-8 pb-6 sm:px-6">
        <p className="text-sm font-semibold">I tuoi ascolti</p>
        <h1 className="text-3xl font-black sm:text-5xl">Cronologia e statistiche</h1>
        <div className="mt-4 flex gap-2" role="group" aria-label="Periodo">
          {PERIODS.map((p) => (
            <button
              key={p.days}
              type="button"
              aria-pressed={days === p.days}
              onClick={() => setDays(p.days)}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ${
                days === p.days ? "bg-white text-black" : "bg-white/10 hover:bg-white/20"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {stats.error && <ErrorMessage error={stats.error} />}
      {s && (
        <PageSection>
          <div className="mb-8 flex gap-4">
            <div className="rounded-lg bg-white/5 px-6 py-4">
              <div className="text-3xl font-black tabular-nums">{s.plays}</div>
              <div className="text-sm text-muted">ascolti</div>
            </div>
            <div className="rounded-lg bg-white/5 px-6 py-4">
              <div className="text-3xl font-black tabular-nums">{s.minutes}</div>
              <div className="text-sm text-muted">minuti</div>
            </div>
          </div>
          {s.plays === 0 ? (
            <p className="text-muted">Nessun ascolto in questo periodo.</p>
          ) : (
            <div className="grid gap-8 lg:grid-cols-[1fr_2fr]">
              <section>
                <h2 className="mb-3 text-xl font-bold">Artisti più ascoltati</h2>
                <ol className="space-y-1">
                  {s.top_artists.map(({ artist, plays }, i) => (
                    <li key={artist.id}>
                      <Link to={`/artists/${artist.id}`}
                        className="flex items-center gap-3 rounded-md p-2 hover:bg-white/10">
                        <span className="w-5 text-right text-muted tabular-nums">{i + 1}</span>
                        <Cover src={artist.cover_url} alt="" round className="h-10 w-10" />
                        <span className="flex-1 truncate font-semibold">{artist.name}</span>
                        <span className="text-sm text-muted">{plural(plays, "ascolto", "ascolti")}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
              <section>
                <h2 className="mb-3 text-xl font-bold">Brani più ascoltati</h2>
                <TrackList
                  tracks={s.top_tracks.map((t) => t.track)}
                  extra={(i) => plural(s.top_tracks[i].plays, "ascolto", "ascolti")}
                  extraLabel="Ascolti"
                />
              </section>
            </div>
          )}
        </PageSection>
      )}

      <PageSection title="Ascoltati di recente">
        {history.isPending && <Loading />}
        {history.data?.length === 0 && <p className="text-muted">Ancora nessun ascolto.</p>}
        {!!history.data?.length && (
          <TrackList
            tracks={history.data.map((h) => h.track)}
            extra={(i) => timeFmt.format(new Date(history.data[i].played_at))}
            extraLabel="Ascoltato"
          />
        )}
      </PageSection>
    </>
  );
}
