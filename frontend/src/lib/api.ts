import type {
  Album,
  AlbumDetail,
  Artist,
  ArtistDetail,
  AuthConfig,
  DownloadItem,
  DownloadJob,
  HistoryItem,
  LibraryIds,
  LibraryStatus,
  LookupEntry,
  Lyrics,
  LyricsBulkStatus,
  LyricsCandidate,
  Page,
  Playlist,
  PlaylistDetail,
  SavedPlayerState,
  SmartRules,
  Stats,
  SearchResult,
  Track,
  TrackEdit,
  AlbumEdit,
  BackupInfo,
  SystemStatus,
  User,
} from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      /* risposta non JSON */
    }
    throw new ApiError(res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

const qs = (params: Record<string, string | number>) =>
  new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();

export const api = {
  authConfig: () => request<AuthConfig>("/api/auth/config"),
  me: () => request<User>("/api/auth/me"),
  mockLogin: (username: string) =>
    request<User>("/api/auth/mock/login", { method: "POST", body: JSON.stringify({ username }) }),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),

  tracks: (p: { sort?: string; limit?: number; offset?: number } = {}) =>
    request<Page<Track>>(`/api/tracks?${qs({ sort: "title", limit: 200, offset: 0, ...p })}`),
  albums: (p: { sort?: string; limit?: number } = {}) =>
    request<Page<Album>>(`/api/albums?${qs({ sort: "title", limit: 500, ...p })}`),
  album: (id: number) => request<AlbumDetail>(`/api/albums/${id}`),
  artists: () => request<Page<Artist>>("/api/artists?limit=1000"),
  artist: (id: number) => request<ArtistDetail>(`/api/artists/${id}`),
  search: (q: string) => request<SearchResult>(`/api/search?${qs({ q })}`),

  libraryStatus: () => request<LibraryStatus>("/api/library/status"),
  downloadsInfo: () =>
    request<{ ytdlp_version: string; concurrency: number; format: string }>(
      "/api/downloads/info",
    ),
  lookup: (query: string) =>
    request<{ entries: LookupEntry[] }>("/api/downloads/lookup", {
      method: "POST",
      body: JSON.stringify({ query }),
    }),
  enqueue: (items: DownloadItem[]) =>
    request<{ created: DownloadJob[]; skipped: { title: string; reason: string }[] }>(
      "/api/downloads",
      { method: "POST", body: JSON.stringify({ items }) },
    ),
  downloads: () => request<DownloadJob[]>("/api/downloads"),
  cancelDownload: (id: number) =>
    request<void>(`/api/downloads/${id}/cancel`, { method: "POST" }),
  retryDownload: (id: number) => request<void>(`/api/downloads/${id}/retry`, { method: "POST" }),
  removeDownload: (id: number) => request<void>(`/api/downloads/${id}`, { method: "DELETE" }),
  clearDownloads: () => request<void>("/api/downloads/clear", { method: "POST" }),

  lyrics: (trackId: number) => request<Lyrics>(`/api/tracks/${trackId}/lyrics`),
  searchLyrics: (trackId: number, q: string) =>
    request<LyricsCandidate[]>(`/api/tracks/${trackId}/lyrics/search?${qs({ q })}`),
  setLyrics: (trackId: number, text: string) =>
    request<Lyrics>(`/api/tracks/${trackId}/lyrics`, {
      method: "PUT",
      body: JSON.stringify({ text }),
    }),
  linkLyrics: (trackId: number, lrclibId: number) =>
    request<Lyrics>(`/api/tracks/${trackId}/lyrics/link`, {
      method: "POST",
      body: JSON.stringify({ lrclib_id: lrclibId }),
    }),
  setLyricsOffset: (trackId: number, offsetMs: number) =>
    request<void>(`/api/tracks/${trackId}/lyrics/offset`, {
      method: "PUT",
      body: JSON.stringify({ offset_ms: offsetMs }),
    }),
  resetLyrics: (trackId: number) =>
    request<Lyrics>(`/api/tracks/${trackId}/lyrics`, { method: "DELETE" }),
  lyricsStatus: () => request<LyricsBulkStatus>("/api/lyrics/status"),
  fetchMissingLyrics: () =>
    request<{ started: boolean }>("/api/lyrics/fetch-missing", { method: "POST" }),

  // --- dati personali
  libraryIds: () => request<LibraryIds>("/api/me/library"),
  likes: () => request<Track[]>("/api/me/likes"),
  setLike: (trackId: number, on: boolean) =>
    request<void>(`/api/me/likes/${trackId}`, { method: on ? "PUT" : "DELETE" }),
  savedAlbums: () => request<Album[]>("/api/me/albums"),
  setSavedAlbum: (albumId: number, on: boolean) =>
    request<void>(`/api/me/albums/${albumId}`, { method: on ? "PUT" : "DELETE" }),
  followedArtists: () => request<Artist[]>("/api/me/artists"),
  setFollowed: (artistId: number, on: boolean) =>
    request<void>(`/api/me/artists/${artistId}`, { method: on ? "PUT" : "DELETE" }),
  recordPlay: (trackId: number) =>
    request<void>("/api/me/history", {
      method: "POST",
      body: JSON.stringify({ track_id: trackId }),
    }),
  history: (limit = 50) => request<HistoryItem[]>(`/api/me/history?limit=${limit}`),
  recentAlbums: () => request<Album[]>("/api/me/recent"),
  stats: (days: number) => request<Stats>(`/api/me/stats?days=${days}`),
  playerState: () => request<SavedPlayerState>("/api/me/player"),
  savePlayerState: (
    state: { track_ids: number[]; index: number; position: number },
    keepalive = false,
  ) =>
    request<void>("/api/me/player", {
      method: "PUT",
      body: JSON.stringify(state),
      keepalive,
    }),

  // --- playlist
  playlists: () => request<Playlist[]>("/api/playlists"),
  playlist: (id: number) => request<PlaylistDetail>(`/api/playlists/${id}`),
  createPlaylist: (body: {
    name: string;
    description?: string;
    rules?: SmartRules | null;
    track_ids?: number[];
  }) => request<PlaylistDetail>("/api/playlists", { method: "POST", body: JSON.stringify(body) }),
  updatePlaylist: (
    id: number,
    body: { name?: string; description?: string; rules?: SmartRules },
  ) =>
    request<PlaylistDetail>(`/api/playlists/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deletePlaylist: (id: number) => request<void>(`/api/playlists/${id}`, { method: "DELETE" }),
  addToPlaylist: (id: number, trackIds: number[]) =>
    request<PlaylistDetail>(`/api/playlists/${id}/tracks`, {
      method: "POST",
      body: JSON.stringify({ track_ids: trackIds }),
    }),
  removeFromPlaylist: (id: number, entryId: number) =>
    request<PlaylistDetail>(`/api/playlists/${id}/entries/${entryId}`, { method: "DELETE" }),
  movePlaylistEntry: (id: number, entryId: number, to: number) =>
    request<PlaylistDetail>(`/api/playlists/${id}/entries/${entryId}/move`, {
      method: "POST",
      body: JSON.stringify({ to }),
    }),
  importPlaylist: (content: string, name?: string) =>
    request<{ playlist: Playlist; matched: number; unmatched: string[] }>(
      "/api/playlists/import",
      { method: "POST", body: JSON.stringify({ content, name }) },
    ),

  scan: () => request<{ started: boolean }>("/api/library/scan", { method: "POST" }),
  analyzeLoudness: () =>
    request<{ started: boolean }>("/api/library/loudness", { method: "POST" }),

  editTrack: (id: number, changes: TrackEdit) =>
    request<Track>(`/api/tracks/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
  editAlbum: (id: number, changes: AlbumEdit) =>
    request<{ album_id: number }>(`/api/albums/${id}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    }),
  replaceCover: (id: number, file: Blob) =>
    request<{ cover_url: string; embedded: number }>(`/api/albums/${id}/cover`, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type || "application/octet-stream" },
    }),

  systemStatus: () => request<SystemStatus>("/api/admin/status"),
  backups: () => request<BackupInfo[]>("/api/admin/backups"),
  createBackup: () => request<BackupInfo>("/api/admin/backups", { method: "POST" }),
  deleteBackup: (name: string) =>
    request<void>(`/api/admin/backups/${encodeURIComponent(name)}`, { method: "DELETE" }),

  radio: (
    seed: { track_id?: number; artist_id?: number; genre?: string },
    opts: { limit?: number; exclude?: number[] } = {},
  ) => {
    const params: Record<string, string | number> = { limit: opts.limit ?? 50 };
    for (const [k, v] of Object.entries(seed)) if (v != null) params[k] = v;
    if (opts.exclude?.length) params.exclude = opts.exclude.slice(-300).join(",");
    return request<Track[]>(`/api/radio?${qs(params)}`);
  },
};
