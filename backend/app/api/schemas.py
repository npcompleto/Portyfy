from pydantic import BaseModel


class Ref(BaseModel):
    id: int
    name: str


class TrackOut(BaseModel):
    id: int
    title: str
    artist: Ref
    album: Ref
    album_artist: Ref
    track_no: int | None
    disc_no: int | None
    duration: float
    year: int | None
    genre: str | None
    cover_url: str | None
    stream_url: str


class AlbumOut(BaseModel):
    id: int
    title: str
    artist: Ref
    year: int | None
    cover_url: str | None
    track_count: int = 0


class AlbumDetail(AlbumOut):
    tracks: list[TrackOut]
    duration: float


class ArtistOut(BaseModel):
    id: int
    name: str
    cover_url: str | None
    album_count: int = 0


class ArtistDetail(ArtistOut):
    albums: list[AlbumOut]
    tracks: list[TrackOut]


class Page[T](BaseModel):
    items: list[T]
    total: int


class SearchResult(BaseModel):
    tracks: list[TrackOut]
    albums: list[AlbumOut]
    artists: list[ArtistOut]
