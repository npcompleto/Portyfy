import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AlbumCard, CardGrid } from "../components/Cards";
import { api } from "../lib/api";
import { EmptyLibrary, ErrorMessage, Loading, PageSection } from "./common";

const sorts = [
  { value: "title", label: "Titolo" },
  { value: "artist", label: "Artista" },
  { value: "year", label: "Anno" },
  { value: "recent", label: "Aggiunti di recente" },
];

export function SortSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      Ordina per
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md bg-elevated px-2 py-1 text-white"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function AlbumsPage() {
  const [sort, setSort] = useState("title");
  const q = useQuery({ queryKey: ["albums", sort], queryFn: () => api.albums({ sort }) });
  return (
    <>
      <div className="flex items-center justify-between px-6 pt-2 pb-6">
        <h1 className="text-3xl font-bold">Album</h1>
        <SortSelect value={sort} onChange={setSort} options={sorts} />
      </div>
      {q.isPending && <Loading />}
      {q.error && <ErrorMessage error={q.error} />}
      {q.data?.total === 0 && <EmptyLibrary />}
      {q.data && (
        <PageSection>
          <CardGrid>
            {q.data.items.map((a) => (
              <AlbumCard key={a.id} album={a} />
            ))}
          </CardGrid>
        </PageSection>
      )}
    </>
  );
}
