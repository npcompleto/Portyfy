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
}
