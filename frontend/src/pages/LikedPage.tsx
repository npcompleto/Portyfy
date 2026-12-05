import { useQuery } from "@tanstack/react-query";
import PlayButton from "../components/PlayButton";
import { LikedCover } from "../components/personal/PlaylistCover";
import TrackList from "../components/TrackList";
import { api } from "../lib/api";
import { plural } from "../lib/format";
import { usePlayer } from "../lib/player";
import type { User } from "../lib/types";
import { ErrorMessage, Loading, PageSection } from "./common";

export default function LikedPage({ user }: { user: User }) {
  const q = useQuery({ queryKey: ["likes"], queryFn: api.likes });
  const playTracks = usePlayer((s) => s.playTracks);
  const tracks = q.data ?? [];
  return (
    <>
      <div className="flex flex-col items-center gap-6 bg-gradient-to-b text-center sm:flex-row sm:items-end sm:text-left from-indigo-800/70 to-transparent px-4 pt-8 pb-6 sm:px-6">
        <LikedCover className="w-40 shrink-0 shadow-2xl sm:w-48 shadow-black/60" />
        <div>
          <p className="text-sm font-semibold">Playlist</p>
          <h1 className="my-2 text-3xl font-black sm:text-5xl">Brani che ti piacciono</h1>
          <p className="text-sm text-muted">
            {user.display_name} · {plural(tracks.length, "brano", "brani")}
          </p>
        </div>
      </div>
      {q.isPending && <Loading />}
      {q.error && <ErrorMessage error={q.error} />}
      {q.data && (
        <PageSection>
          {tracks.length === 0 ? (
            <p className="py-8 text-muted">
              Premi il cuore accanto a un brano per ritrovarlo qui.
            </p>
          ) : (
            <>
              <PlayButton size="lg" onClick={() => playTracks(tracks)} className="mb-6" />
              <TrackList tracks={tracks} />
            </>
          )}
        </PageSection>
      )}
    </>
  );
}
