export interface Ref {
  id: number;
  name: string;
}

export interface Track {
  id: number;
  title: string;
  artist: Ref;
  album: Ref;
  album_artist: Ref;
  track_no: number | null;
  disc_no: number | null;
  duration: number;
  year: number | null;
  genre: string | null;
  cover_url: string | null;
  stream_url: string;
  bitrate?: number | null;
  gain?: {
    track_gain: number | null;
    track_peak: number | null;
    album_gain: number | null;
    album_peak: number | null;
  } | null;
}

export interface TrackEdit {
  title?: string;
  artist?: string;
  album_artist?: string;
  album?: string;
  track_no?: number | null;
  disc_no?: number | null;
  year?: number | null;
  genre?: string | null;
}

export interface AlbumEdit {
  title?: string;
  artist?: string;
  year?: number | null;
  genre?: string | null;
}

export interface Album {
  id: number;
  title: string;
  artist: Ref;
  year: number | null;
  cover_url: string | null;
  track_count: number;
}

export interface AlbumDetail extends Album {
  tracks: Track[];
  duration: number;
}

export interface Artist {
  id: number;
  name: string;
  cover_url: string | null;
  album_count: number;
}

export interface ArtistDetail extends Artist {
  albums: Album[];
  tracks: Track[];
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface SearchResult {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
}

export interface User {
  id: number;
  username: string;
  display_name: string;
  email: string | null;
  is_admin: boolean;
}

export interface AuthConfig {
  mode: "mock" | "kanidm";
  mock_users: { username: string; display_name: string; is_admin: boolean }[];
}

export interface LibraryStatus {
  running: boolean;
  tracks: number;
  albums: number;
  artists: number;
  last_result: {
    added: number;
    updated: number;
    removed: number;
    unchanged: number;
    errors: string[];
    seconds: number;
  } | null;
  loudness: {
    running: boolean;
    total: number;
    done: number;
    analyzed: number;
    failed: number;
    finished_at: string | null;
  };
  loudness_missing: number;
}

export interface MetadataSuggestion {
  title: string;
  artist: string;
  album: string;
  year: number | null;
}

export interface LookupEntry {
  video_id: string;
  url: string;
  title: string;
  channel: string;
  duration: number | null;
  thumbnail: string | null;
  suggestion: MetadataSuggestion;
  existing: "in_library" | "queued" | null;
}

export type JobStatus =
  | "queued"
  | "downloading"
  | "converting"
  | "tagging"
  | "done"
  | "failed"
  | "canceled";

export interface DownloadJob extends MetadataSuggestion {
  id: number;
  video_id: string;
  url: string;
  source_title: string;
  thumbnail: string | null;
  status: JobStatus;
  progress: number | null;
  error: string | null;
  track_id: number | null;
  album_id: number | null;
  requested_by: string;
  created_at: string;
  finished_at: string | null;
}

export interface DownloadItem extends MetadataSuggestion {
  video_id: string;
  url: string;
  source_title: string;
  thumbnail: string | null;
}

export interface LyricLine {
  time: number;
  text: string;
}

export type LyricsSource = "manual" | "lrclib" | "lrc_file" | "embedded";

export interface Lyrics {
  track_id: number;
  found: boolean;
  source: LyricsSource | null;
  synced: boolean;
  instrumental: boolean;
  lines: LyricLine[];
  plain: string;
  raw: string;
  offset_ms: number;
  lrclib_id: number | null;
  error: string | null;
}

export interface LyricsCandidate {
  id: number;
  track: string;
  artist: string;
  album: string;
  duration: number;
  instrumental: boolean;
  synced: boolean;
  preview: string;
}

export interface LyricsBulkStatus {
  running: boolean;
  total: number;
  done: number;
  found: number;
  error: string | null;
  finished_at: string | null;
}

export type RuleField =
  | "title"
  | "artist"
  | "album"
  | "genre"
  | "year"
  | "added_days"
  | "plays"
  | "last_played_days"
  | "liked";
export type RuleOp = "contains" | "not_contains" | "is" | "is_not" | "gte" | "lte";

export interface SmartRule {
  field: RuleField;
  op: RuleOp;
  value: string | number | boolean;
}

export interface SmartRules {
  match: "all" | "any";
  rules: SmartRule[];
  sort: "random" | "recent" | "plays" | "title" | "artist" | "year";
  limit: number | null;
}

export interface Playlist {
  id: number;
  name: string;
  description: string;
  smart: boolean;
  rules: SmartRules | null;
  track_count: number;
  duration: number;
  covers: string[];
  updated_at: string;
}

export interface PlaylistEntry {
  entry_id: number | null;
  added_at: string | null;
  track: Track;
}

export interface PlaylistDetail extends Playlist {
  entries: PlaylistEntry[];
}

export interface LibraryIds {
  tracks: number[];
  albums: number[];
  artists: number[];
}

export interface HistoryItem {
  played_at: string;
  track: Track;
}

export interface Stats {
  days: number;
  plays: number;
  minutes: number;
  top_tracks: { track: Track; plays: number }[];
  top_artists: { artist: Artist; plays: number }[];
}

export interface SavedPlayerState {
  tracks: Track[];
  index: number;
  position: number;
}

export interface Disk {
  path: string;
  total: number;
  used: number;
  free: number;
}

export interface BackupInfo {
  name: string;
  size: number;
  created_at: string;
}

export interface SystemStatus {
  version: string;
  python: string;
  ytdlp: string | null;
  ffmpeg: string | null;
  auth_mode: string;
  uptime_seconds: number;
  storage: {
    music: Disk | null;
    data: Disk | null;
    database_bytes: number;
    covers_bytes: number;
    transcode_cache_bytes: number;
    transcode_cache_limit_bytes: number;
    backups_bytes: number;
  };
  library: {
    tracks: number;
    albums: number;
    artists: number;
    users: number;
    playlists: number;
    lyrics: number;
    duration_seconds: number;
  };
  jobs: {
    scan: { running: boolean };
    downloads: { active: number; by_status: Record<string, number> };
    lyrics: { running: boolean; done: number; total: number };
    loudness: { running: boolean; done: number; total: number };
  };
  backups: {
    interval_hours: number;
    keep: number;
    latest: BackupInfo | null;
    count: number;
    last_error: string | null;
  };
}
