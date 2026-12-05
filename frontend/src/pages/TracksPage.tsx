import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import PlayButton from "../components/PlayButton";
import TrackList from "../components/TrackList";
import { api } from "../lib/api";
import { plural } from "../lib/format";
import { usePlayer } from "../lib/player";
import { SortSelect } from "./AlbumsPage";
import { EmptyLibrary, ErrorMessage, Loading, PageSection } from "./common";

const PAGE = 200;
const sorts = [
  { value: "title", label: "Titolo" },
  { value: "artist", label: "Artista" },
  { value: "recent", label: "Aggiunti di recente" },
];

export default function TracksPage() {
  const [sort, setSort] = useState("title");
  const playTracks = usePlayer((s) => s.playTracks);
  const q = useInfiniteQuery({
    queryKey: ["tracks", sort],
    queryFn: ({ pageParam }) => api.tracks({ sort, limit: PAGE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
  const tracks = q.data?.pages.flatMap((p) => p.items) ?? [];
  const total = q.data?.pages[0]?.total ?? 0;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 bg-gradient-to-b from-indigo-900/60 to-transparent px-4 pt-8 pb-6 sm:px-6">
        <div>
          <p className="text-sm font-semibold">Libreria</p>
          <h1 className="text-3xl font-black sm:text-5xl">Tutti i brani</h1>
          <p className="mt-2 text-sm text-muted">{plural(total, "brano", "brani")}</p>
        </div>
        <SortSelect value={sort} onChange={setSort} options={sorts} />
      </div>
      {q.isPending && <Loading />}
      {q.error && <ErrorMessage error={q.error} />}
      {q.data && total === 0 && <EmptyLibrary />}
      {tracks.length > 0 && (
        <PageSection>
          <PlayButton size="lg" onClick={() => playTracks(tracks)} className="mb-6" />
          <TrackList tracks={tracks} />
          {q.hasNextPage && (
            <button
              type="button"
              onClick={() => q.fetchNextPage()}
              disabled={q.isFetchingNextPage}
              className="mx-auto mt-6 block rounded-full border border-white/30 px-6 py-2 text-sm font-semibold hover:border-white"
            >
              {q.isFetchingNextPage ? "Caricamento…" : "Mostra altri"}
            </button>
          )}
        </PageSection>
      )}
    </>
  );
}
