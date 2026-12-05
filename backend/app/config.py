import secrets
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class MockUser(BaseModel):
    username: str
    display_name: str
    groups: list[str] = Field(default_factory=list)


DEFAULT_MOCK_USERS = [
    MockUser(username="alice", display_name="Alice", groups=["portyfy_admins", "portyfy_users"]),
    MockUser(username="bob", display_name="Bob", groups=["portyfy_users"]),
    MockUser(username="carla", display_name="Carla", groups=["portyfy_users"]),
]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PORTYFY_", env_file=".env", extra="ignore")

    # "mock" = autenticazione simulata (sviluppo locale), "kanidm" = OIDC reale
    auth_mode: Literal["mock", "kanidm"] = "mock"

    music_dir: Path = Path("./music")
    data_dir: Path = Path("./data")
    frontend_dist: Path | None = None

    secret_key: str | None = None
    cookie_secure: bool = False
    session_max_age: int = 60 * 60 * 24 * 30

    # URL pubblico dell'app (usato per il redirect OIDC)
    public_url: str = "http://localhost:8000"

    # Kanidm
    kanidm_url: str = ""
    kanidm_client_id: str = "portyfy"
    kanidm_client_secret: str = ""
    kanidm_scopes: str = "openid profile email groups"

    # Gruppi Kanidm -> ruoli
    user_group: str = "portyfy_users"
    admin_group: str = "portyfy_admins"

    mock_users: list[MockUser] = Field(default_factory=lambda: list(DEFAULT_MOCK_USERS))

    scan_on_startup: bool = True

    # Testi
    lrclib_url: str = "https://lrclib.net"
    # scrive anche un file .lrc accanto al brano quando un testo viene scelto/modificato
    lyrics_save_files: bool = False
    # cerca il testo su LRCLIB a fine download
    lyrics_fetch_after_download: bool = True

    # Volume: analisi EBU R128 (ffmpeg) dei brani senza tag ReplayGain
    loudness_analyze_after_download: bool = True

    # Transcodifica per client a bassa banda (?quality=normal|low)
    transcode_cache_mb: int = 1024

    # Operatività
    log_level: str = "INFO"
    # "text" leggibile, "json" una riga JSON per evento (Loki, Elasticsearch…)
    log_format: Literal["text", "json"] = "text"
    # registra ogni richiesta HTTP (metodo, percorso, stato, durata)
    log_requests: bool = True
    # backup automatico del database: ogni N ore (0 = disattivato), copie conservate
    backup_interval_hours: float = 24
    backup_keep: int = 7
    # cartella dei backup (default: data_dir/backups); meglio un disco diverso dal database
    backup_path: Path | None = None
    # intestazioni di sicurezza (CSP, X-Frame-Options, HSTS con cookie_secure…)
    security_headers: bool = True
    # limite di richieste per IP e minuto su login e funzioni costose (0 = nessun limite)
    rate_limit_auth: int = 20
    rate_limit_expensive: int = 60

    # Download (yt-dlp)
    download_concurrency: int = 2
    # qualità VBR di LAME: 0 = migliore (~245 kbps), 9 = peggiore
    download_mp3_quality: str = "0"
    download_max_playlist: int = 200
    download_search_results: int = 10
    # file cookie in formato Netscape (video con limiti d'età, ecc.)
    ytdlp_cookies_file: Path | None = None

    @property
    def database_url(self) -> str:
        return f"sqlite:///{self.data_dir / 'portyfy.db'}"

    @property
    def covers_dir(self) -> Path:
        return self.data_dir / "covers"

    @property
    def backup_dir(self) -> Path:
        return self.backup_path or self.data_dir / "backups"

    @property
    def transcode_dir(self) -> Path:
        return self.data_dir / "transcode"

    @property
    def tmp_dir(self) -> Path:
        return self.data_dir / "tmp"

    @property
    def kanidm_metadata_url(self) -> str:
        base = self.kanidm_url.rstrip("/")
        return f"{base}/oauth2/openid/{self.kanidm_client_id}/.well-known/openid-configuration"

    def resolved_secret_key(self) -> str:
        """Chiave per firmare i cookie: da env oppure generata e salvata in data_dir."""
        if self.secret_key:
            return self.secret_key
        path = self.data_dir / "secret_key"
        if path.exists():
            return path.read_text().strip()
        key = secrets.token_urlsafe(48)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(key)
        path.chmod(0o600)
        return key


@lru_cache
def get_settings() -> Settings:
    return Settings()
