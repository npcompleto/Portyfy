import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { LibraryIds } from "./types";

const EMPTY: LibraryIds = { tracks: [], albums: [], artists: [] };

export function useLibraryIds() {
  const q = useQuery({ queryKey: ["library-ids"], queryFn: api.libraryIds, staleTime: Infinity });
  const data = q.data ?? EMPTY;
  return {
    likedTracks: new Set(data.tracks),
    savedAlbums: new Set(data.albums),
    followedArtists: new Set(data.artists),
  };
}

type Kind = "tracks" | "albums" | "artists";

const call: Record<Kind, (id: number, on: boolean) => Promise<void>> = {
  tracks: api.setLike,
  albums: api.setSavedAlbum,
  artists: api.setFollowed,
};
const lists: Record<Kind, string> = {
  tracks: "likes",
  albums: "saved-albums",
  artists: "followed-artists",
};

/** Aggiunge/toglie dai preferiti con aggiornamento immediato dell'interfaccia. */
export function useToggleFavorite(kind: Kind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, on }: { id: number; on: boolean }) => call[kind](id, on),
    onMutate: async ({ id, on }) => {
      await qc.cancelQueries({ queryKey: ["library-ids"] });
      const prev = qc.getQueryData<LibraryIds>(["library-ids"]);
      qc.setQueryData<LibraryIds>(["library-ids"], (old) => {
        const base = old ?? EMPTY;
        const ids = base[kind].filter((x) => x !== id);
        return { ...base, [kind]: on ? [id, ...ids] : ids };
      });
      return { prev };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(["library-ids"], ctx?.prev),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["library-ids"] });
      qc.invalidateQueries({ queryKey: [lists[kind]] });
      // le playlist intelligenti possono dipendere dai "mi piace"
      if (kind === "tracks") qc.invalidateQueries({ queryKey: ["playlist"] });
    },
  });
}

export function usePlaylists() {
  return useQuery({ queryKey: ["playlists"], queryFn: api.playlists, staleTime: 60_000 });
}
