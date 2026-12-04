import type {
  Album,
  AlbumDetail,
  Artist,
  ArtistDetail,
  AuthConfig,
  DownloadItem,
  DownloadJob,
  LibraryStatus,
  LookupEntry,
  Lyrics,
  LyricsBulkStatus,
  LyricsCandidate,
  Page,
  SearchResult,
  Track,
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

  scan: () => request<{ started: boolean }>("/api/library/scan", { method: "POST" }),
};
