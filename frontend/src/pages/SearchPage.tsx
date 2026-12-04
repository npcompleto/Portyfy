import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlbumCard, ArtistCard, CardGrid } from "../components/Cards";
import TrackList from "../components/TrackList";
import { api } from "../lib/api";
import { ErrorMessage, PageSection } from "./common";

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get("q") ?? "");
  const term = useDebounced(text.trim(), 250);

  useEffect(() => {
    setParams(term ? { q: term } : {}, { replace: true });
  }, [term, setParams]);

  const q = useQuery({
    queryKey: ["search", term],
    queryFn: () => api.search(term),
    enabled: term.length > 0,
    placeholderData: keepPreviousData,
  });
  const r = q.data;
  const empty = r && !r.tracks.length && !r.albums.length && !r.artists.length;

  return (
    <>
      <div className="px-6 pt-2 pb-6">
        <label className="relative block max-w-md">
          <Search className="absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-muted" />
          <input
            autoFocus
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Cosa vuoi ascoltare?"
            aria-label="Cerca"
            className="w-full rounded-full bg-elevated py-3 pr-4 pl-11 text-sm text-white placeholder:text-muted focus:ring-2 focus:ring-white focus:outline-none"
          />
        </label>
      </div>
      {!term && (
        <p className="px-6 text-muted">Cerca brani, album e artisti nella tua libreria.</p>
      )}
      {q.error && <ErrorMessage error={q.error} />}
      {term && empty && (
        <p className="px-6 text-muted">Nessun risultato per “{term}”.</p>
      )}
      {term && r && (
        <>
          {r.tracks.length > 0 && (
            <PageSection title="Brani">
              <TrackList tracks={r.tracks} />
            </PageSection>
          )}
          {r.artists.length > 0 && (
            <PageSection title="Artisti">
              <CardGrid>
                {r.artists.map((a) => (
                  <ArtistCard key={a.id} artist={a} />
                ))}
              </CardGrid>
            </PageSection>
          )}
          {r.albums.length > 0 && (
            <PageSection title="Album">
              <CardGrid>
                {r.albums.map((a) => (
                  <AlbumCard key={a.id} album={a} />
                ))}
              </CardGrid>
            </PageSection>
          )}
        </>
      )}
    </>
  );
}
