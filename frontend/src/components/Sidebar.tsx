import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Disc3,
  Download,
  History,
  Home,
  ListMusic,
  Mic2,
  Plus,
  Search,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { usePlaylists } from "../lib/personal";
import LibraryTools from "./LibraryTools";
import { NewPlaylistDialog } from "./personal/PlaylistDialogs";
import PlaylistCover, { LikedCover } from "./personal/PlaylistCover";
import { api } from "../lib/api";
import { isActive, useDownloads } from "../lib/downloads";
import { plural } from "../lib/format";
import type { User } from "../lib/types";

const nav = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/search", label: "Cerca", icon: Search },
];
const library = [
  { to: "/tracks", label: "Brani", icon: ListMusic },
  { to: "/albums", label: "Album", icon: Disc3 },
  { to: "/artists", label: "Artisti", icon: Mic2 },
  { to: "/history", label: "Cronologia", icon: History },
];

function CollectionLink({
  to,
  title,
  subtitle,
  cover,
}: {
  to: string;
  title: string;
  subtitle: string;
  cover: React.ReactNode;
}) {
  return (
    <NavLink
      to={to}
      title={title}
      className={({ isActive }) =>
        `flex items-center gap-3 rounded-md p-2 transition hover:bg-white/10 ${isActive ? "bg-white/10" : ""}`
      }
    >
      <div className="w-12 shrink-0">{cover}</div>
      <div className="hidden min-w-0 lg:block">
        <div className="truncate text-sm font-semibold">{title}</div>
        <div className="truncate text-xs text-muted">{subtitle}</div>
      </div>
    </NavLink>
  );
}

function Item({
  to,
  label,
  icon: Icon,
  end,
  badge,
}: (typeof nav)[number] & { badge?: number }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `flex items-center gap-4 rounded-md px-3 py-2 font-semibold transition ${
          isActive ? "text-white" : "text-muted hover:text-white"
        }`
      }
    >
      <Icon className="h-6 w-6" />
      <span className="hidden lg:inline">{label}</span>
      {!!badge && (
        <span className="ml-auto hidden rounded-full bg-accent px-2 text-xs font-bold text-black lg:inline">
          {badge}
        </span>
      )}
    </NavLink>
  );
}

export default function Sidebar({ user }: { user: User }) {
  const qc = useQueryClient();
  const downloads = useDownloads(user.is_admin);
  const playlists = usePlaylists();
  const [creating, setCreating] = useState(false);
  const activeDownloads = downloads.data?.filter(isActive).length ?? 0;
  const status = useQuery({
    queryKey: ["library-status"],
    queryFn: api.libraryStatus,
    refetchInterval: (q) =>
      q.state.data?.running || q.state.data?.loudness?.running ? 1500 : 30_000,
  });

  // al termine di una scansione ricarica i dati della libreria
  const wasRunning = useRef(false);
  const running = status.data?.running ?? false;
  useEffect(() => {
    if (wasRunning.current && !running) {
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "me" });
    }
    wasRunning.current = running;
  }, [running, qc]);

  return (
    <aside className="flex min-h-0 w-20 shrink-0 flex-col gap-2 lg:w-72">
      <nav className="rounded-lg bg-bg p-3">
        <div className="mb-2 flex items-center gap-2 px-3 py-2 text-xl font-bold tracking-tight">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-black">
            ♪
          </span>
          <span className="hidden lg:inline">Portyfy</span>
        </div>
        {nav.map((n) => (
          <Item key={n.to} {...n} />
        ))}
        {user.is_admin && (
          <Item to="/downloads" label="Scarica" icon={Download} badge={activeDownloads} />
        )}
        {user.is_admin && <Item to="/status" label="Stato" icon={Activity} />}
      </nav>
      <nav className="flex min-h-0 flex-1 flex-col rounded-lg bg-bg p-3">
        <div className="hidden px-3 py-2 text-sm font-semibold text-muted lg:block">
          La tua libreria
        </div>
        {library.map((n) => (
          <Item key={n.to} {...n} />
        ))}
        <div className="mt-3 flex items-center justify-between border-t border-white/10 px-3 pt-3">
          <span className="hidden text-sm font-semibold text-muted lg:inline">Playlist</span>
          <button
            type="button"
            onClick={() => setCreating(true)}
            title="Crea playlist"
            aria-label="Crea playlist"
            className="rounded-full p-1 text-muted hover:bg-white/10 hover:text-white"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-1 min-h-0 flex-1 overflow-y-auto">
          <CollectionLink
            to="/liked"
            title="Brani che ti piacciono"
            subtitle="Playlist"
            cover={<LikedCover className="w-full" />}
          />
          {playlists.data?.map((p) => (
            <CollectionLink
              key={p.id}
              to={`/playlists/${p.id}`}
              title={p.name}
              subtitle={`${p.smart ? "Playlist intelligente" : "Playlist"} · ${plural(p.track_count, "brano", "brani")}`}
              cover={<PlaylistCover playlist={p} className="w-full" />}
            />
          ))}
        </div>
        {creating && <NewPlaylistDialog onClose={() => setCreating(false)} />}
        <div className="hidden border-t border-white/10 px-3 pt-3 lg:block">
          <LibraryTools user={user} />
        </div>
      </nav>
    </aside>
  );
}
