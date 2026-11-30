from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """App configuration, read from environment variables or a `.env` file."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Any SQLAlchemy URL. Postgres: postgresql+psycopg://user:pass@host:5432/db
    database_url: str = "sqlite:///./scissors.sqlite"

    # Redis for the redirect cache and rate limits. Empty = keep both in process memory,
    # which is fine for local runs and tests but not for more than one server.
    redis_url: str = ""

    # Rate limits in the `limits` notation ("20/minute", "1000/day"). Anonymous visitors are
    # counted per IP; signed-in users per account.
    rate_limit_create: str = "10/minute"
    rate_limit_create_user: str = "60/minute"
    rate_limit_manage: str = "60/minute"
    rate_limit_qr: str = "60/minute"

    # Links made without signing in stop redirecting after this many days unless claimed.
    anonymous_link_days: int = 30

    # Signs the short-lived OAuth state cookie. Set a long random value in production
    # (render.yaml generates one); empty means a new random key on every start.
    secret_key: str = ""

    # GitHub OAuth app (github.com/settings/developers). Sign-in is off while these are empty.
    github_client_id: str = ""
    github_client_secret: str = ""

    # How long a sign-in lasts.
    session_days: int = 30

    # Other origins allowed to send cookie-authenticated writes, comma-separated. The
    # frontend is served from this app's own origin, so this is usually empty.
    trusted_origins: str = ""

    # The frontend's static export (`npm run build` in web/). Empty means web/out in the repo,
    # which is also where the Docker image puts it.
    web_dir: str = ""

    # Seconds a code-to-URL mapping stays in the redirect cache.
    redirect_cache_ttl: int = 86400

    # Extra hostnames this app is served on (comma-separated), besides the one a request
    # arrives on. Links pointing at any of them are refused, so the app can't loop on itself.
    public_hosts: str = ""

    @field_validator("database_url")
    @classmethod
    def use_psycopg_driver(cls, url: str) -> str:
        """Point plain Postgres URLs at the psycopg 3 driver this app installs.

        Hosts such as Render hand out `postgres://` or `postgresql://` URLs, which SQLAlchemy
        would otherwise route to psycopg2.
        """
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url.removeprefix(prefix)
        return url

    @property
    def async_database_url(self) -> str:
        """The same database through an asyncio driver (psycopg 3 does both)."""
        if self.database_url.startswith("sqlite://"):
            return "sqlite+aiosqlite://" + self.database_url.removeprefix("sqlite://")
        return self.database_url

    @property
    def public_host_set(self) -> set[str]:
        return {h.strip().lower() for h in self.public_hosts.split(",") if h.strip()}

    @property
    def trusted_origin_set(self) -> set[str]:
        return {o.strip().rstrip("/").lower() for o in self.trusted_origins.split(",") if o.strip()}

    @property
    def github_sign_in_enabled(self) -> bool:
        return bool(self.github_client_id and self.github_client_secret)


@lru_cache
def get_settings() -> Settings:
    return Settings()
