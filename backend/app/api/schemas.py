from pydantic import BaseModel, Field


class Ref(BaseModel):
    id: int
    name: str


class Gain(BaseModel):
    track_gain: float | None = None
    track_peak: float | None = None
    album_gain: float | None = None
    album_peak: float | None = None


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
    bitrate: int | None = None
    gain: Gain | None = None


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


class TrackEdit(BaseModel):
    """Modifiche ai tag di un brano: solo i campi presenti vengono scritti."""

    title: str | None = Field(None, max_length=500)
    artist: str | None = Field(None, max_length=500)
    album_artist: str | None = Field(None, max_length=500)
    album: str | None = Field(None, max_length=500)
    track_no: int | None = Field(None, ge=0, le=9999)
    disc_no: int | None = Field(None, ge=0, le=999)
    year: int | None = Field(None, ge=0, le=9999)
    genre: str | None = Field(None, max_length=200)


class AlbumEdit(BaseModel):
    """Modifiche applicate a tutti i brani dell'album."""

    title: str | None = Field(None, max_length=500)
    artist: str | None = Field(None, max_length=500)
    year: int | None = Field(None, ge=0, le=9999)
    genre: str | None = Field(None, max_length=200)
