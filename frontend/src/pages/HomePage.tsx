import { useQuery } from "@tanstack/react-query";
import { AlbumCard, ArtistCard, CardGrid } from "../components/Cards";
import { api } from "../lib/api";
import type { User } from "../lib/types";
import { EmptyLibrary, ErrorMessage, Loading, PageSection } from "./common";

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return "Buonanotte";
  if (h < 13) return "Buongiorno";
  if (h < 18) return "Buon pomeriggio";
  return "Buonasera";
}

export default function HomePage({ user }: { user: User }) {
  const recent = useQuery({
    queryKey: ["albums", "recent"],
    queryFn: () => api.albums({ sort: "recent", limit: 12 }),
  });
  const artists = useQuery({ queryKey: ["artists"], queryFn: api.artists });

  return (
    <div className="bg-gradient-to-b from-emerald-900/40 to-transparent to-60%">
      <h1 className="px-6 pt-2 pb-6 text-3xl font-bold">
        {greeting()}, {user.display_name}
      </h1>
      {recent.isPending && <Loading />}
      {recent.error && <ErrorMessage error={recent.error} />}
      {recent.data?.total === 0 && <EmptyLibrary />}
      {!!recent.data?.items.length && (
        <PageSection title="Aggiunti di recente">
          <CardGrid>
            {recent.data.items.map((a) => (
              <AlbumCard key={a.id} album={a} />
            ))}
          </CardGrid>
        </PageSection>
      )}
      {!!artists.data?.items.length && (
        <PageSection title="Artisti">
          <CardGrid>
            {artists.data.items.slice(0, 12).map((a) => (
              <ArtistCard key={a.id} artist={a} />
            ))}
          </CardGrid>
        </PageSection>
      )}
    </div>
  );
}
