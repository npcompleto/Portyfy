import { useQuery } from "@tanstack/react-query";
import { ArtistCard, CardGrid } from "../components/Cards";
import { api } from "../lib/api";
import { EmptyLibrary, ErrorMessage, Loading, PageSection } from "./common";

export default function ArtistsPage() {
  const q = useQuery({ queryKey: ["artists"], queryFn: api.artists });
  return (
    <>
      <h1 className="px-6 pt-2 pb-6 text-3xl font-bold">Artisti</h1>
      {q.isPending && <Loading />}
      {q.error && <ErrorMessage error={q.error} />}
      {q.data?.total === 0 && <EmptyLibrary />}
      {q.data && (
        <PageSection>
          <CardGrid>
            {q.data.items.map((a) => (
              <ArtistCard key={a.id} artist={a} />
            ))}
          </CardGrid>
        </PageSection>
      )}
    </>
  );
}
