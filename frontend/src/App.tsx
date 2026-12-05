import { useQuery } from "@tanstack/react-query";
import { Route, Routes } from "react-router-dom";
import PlayerBar from "./components/PlayerBar";
import QueuePanel from "./components/QueuePanel";
import Sidebar from "./components/Sidebar";
import TopBar from "./components/TopBar";
import { ApiError, api } from "./lib/api";
import type { User } from "./lib/types";
import { usePlayer } from "./lib/player";
import { useAudioEngine } from "./lib/playback";
import { usePlayerSync } from "./lib/playerSync";
import { useShortcuts } from "./lib/shortcuts";
import { useTheme } from "./lib/theme";
import MobileNav from "./components/MobileNav";
import LibraryPage from "./pages/LibraryPage";
import StatusPage from "./pages/StatusPage";
import AlbumPage from "./pages/AlbumPage";
import AlbumsPage from "./pages/AlbumsPage";
import ArtistPage from "./pages/ArtistPage";
import ArtistsPage from "./pages/ArtistsPage";
import DownloadsPage from "./pages/DownloadsPage";
import HistoryPage from "./pages/HistoryPage";
import HomePage from "./pages/HomePage";
import LikedPage from "./pages/LikedPage";
import LoginPage from "./pages/LoginPage";
import LyricsPage from "./pages/LyricsPage";
import NotFound from "./pages/NotFound";
import PlaylistPage from "./pages/PlaylistPage";
import SearchPage from "./pages/SearchPage";
import TracksPage from "./pages/TracksPage";

export default function App() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me, retry: false });
  const showQueue = usePlayer((s) => s.showQueue);
  useTheme();

  if (me.isPending) {
    return <div className="grid h-full place-items-center text-muted">Caricamento…</div>;
  }
  if (me.error) {
    if (me.error instanceof ApiError && me.error.status === 401) return <LoginPage />;
    return (
      <div className="grid h-full place-items-center text-muted">
        Impossibile contattare il server: {me.error.message}
      </div>
    );
  }

  return <Shell user={me.data} showQueue={showQueue} />;
}

function Shell({ user, showQueue }: { user: User; showQueue: boolean }) {
  usePlayerSync();
  useAudioEngine();
  const help = useShortcuts();
  const me = { data: user };
  return (
    <div className="grid h-dvh grid-rows-[1fr_auto] bg-black md:gap-2 md:p-2">
      <div className="flex min-h-0 gap-2">
        <div className="hidden md:flex">
          <Sidebar user={me.data} />
        </div>
        <main className="relative min-w-0 flex-1 overflow-y-auto bg-bg md:rounded-lg">
          <TopBar user={me.data} />
          <Routes>
            <Route path="/" element={<HomePage user={me.data} />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/tracks" element={<TracksPage />} />
            <Route path="/albums" element={<AlbumsPage />} />
            <Route path="/albums/:id" element={<AlbumPage />} />
            <Route path="/artists" element={<ArtistsPage />} />
            <Route path="/artists/:id" element={<ArtistPage />} />
            <Route path="/lyrics" element={<LyricsPage />} />
            <Route path="/liked" element={<LikedPage user={me.data} />} />
            <Route path="/playlists/:id" element={<PlaylistPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/library" element={<LibraryPage user={me.data} />} />
            {me.data.is_admin && <Route path="/downloads" element={<DownloadsPage />} />}
            {me.data.is_admin && <Route path="/status" element={<StatusPage />} />}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
        {showQueue && <QueuePanel />}
      </div>
      <div className="z-30 space-y-1 md:space-y-0">
        <PlayerBar />
        <MobileNav user={me.data} />
      </div>
      {help}
    </div>
  );
}
