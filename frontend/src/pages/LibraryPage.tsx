import { Activity, Disc3, History, ListMusic, Mic2, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import LibraryTools from "../components/LibraryTools";
import PlaylistCover, { LikedCover } from "../components/personal/PlaylistCover";
import { NewPlaylistDialog } from "../components/personal/PlaylistDialogs";
import { plural } from "../lib/format";
import { usePlaylists } from "../lib/personal";
import type { User } from "../lib/types";
import { PageSection } from "./common";

const sections = [
  { to: "/tracks", label: "Brani", icon: ListMusic },
  { to: "/albums", label: "Album", icon: Disc3 },
  { to: "/artists", label: "Artisti", icon: Mic2 },
  { to: "/history", label: "Cronologia", icon: History },
];

function Entry({ to, cover, title, subtitle }: {
  to: string;
  cover: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  return (
    <Link to={to} className="flex items-center gap-3 rounded-md p-2 hover:bg-white/10">
      <div className="w-14 shrink-0">{cover}</div>
      <div className="min-w-0">
        <div className="truncate font-semibold">{title}</div>
        <div className="truncate text-sm text-muted">{subtitle}</div>
      </div>
    </Link>
  );
}

/** "La tua libreria": il contenuto della sidebar, per gli schermi piccoli. */
export default function LibraryPage({ user }: { user: User }) {
  const playlists = usePlaylists();
  const [creating, setCreating] = useState(false);
  return (
    <PageSection>
      <div className="flex items-center justify-between pt-4 pb-4">
        <h1 className="text-2xl font-bold">La tua libreria</h1>
        <button
          type="button"
          aria-label="Crea playlist"
          onClick={() => setCreating(true)}
          className="rounded-full p-2 text-muted hover:bg-white/10 hover:text-white"
        >
          <Plus className="h-6 w-6" />
        </button>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-2">
        {sections.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="flex items-center gap-3 rounded-md bg-white/10 p-3 font-semibold hover:bg-white/20"
          >
            <Icon className="h-5 w-5" />
            {label}
          </Link>
        ))}
      </div>
      <Entry
        to="/liked"
        title="Brani che ti piacciono"
        subtitle="Playlist"
        cover={<LikedCover className="w-full" />}
      />
      {playlists.data?.map((p) => (
        <Entry
          key={p.id}
          to={`/playlists/${p.id}`}
          title={p.name}
          subtitle={`${p.smart ? "Playlist intelligente" : "Playlist"} · ${plural(p.track_count, "brano", "brani")}`}
          cover={<PlaylistCover playlist={p} className="w-full" />}
        />
      ))}
      {user.is_admin && (
        <Link
          to="/status"
          className="mt-6 flex items-center gap-3 rounded-md bg-white/10 p-3 font-semibold hover:bg-white/20"
        >
          <Activity className="h-5 w-5" /> Stato del sistema e backup
        </Link>
      )}
      <div className="mt-8 border-t border-white/10 pt-4">
        <LibraryTools user={user} />
      </div>
      {creating && <NewPlaylistDialog onClose={() => setCreating(false)} />}
    </PageSection>
  );
}
