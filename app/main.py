import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from .api.errors import install_error_handlers
from .api.v1 import router as api_v1_router
from .config import get_settings
from .database.db import engine
from .routers.auth import auth_router
from .routers.url import url_router
from .security import install_origin_check
from .services.auth import HttpGitHubClient
from .services.cache import build_cache
from .services.ratelimit import RateLimiter


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    app.state.cache = build_cache(settings.redis_url, settings.redirect_cache_ttl)
    app.state.limiter = RateLimiter(settings.redis_url)
    # Without SECRET_KEY, in-flight sign-ins break on restart; fine locally, not in production.
    app.state.secret_key = settings.secret_key or secrets.token_hex(32)
    app.state.github = (
        HttpGitHubClient(settings.github_client_id, settings.github_client_secret)
        if settings.github_sign_in_enabled
        else None
    )
    yield
    await app.state.cache.close()
    await engine.dispose()


# The schema is managed by Alembic: run `alembic upgrade head` before starting the app.
app = FastAPI(
    title="Scissor",
    version="1.1.0",
    summary="Short links with click stats and QR codes.",
    description=(
        "Create a link with `POST /api/v1/links`. Signed in (with GitHub, at `/login`), "
        "the link is yours: list, edit and delete your links with your session. Every link "
        "also gets an `edit_key`, shown once: send it as `Authorization: Bearer <edit_key>` "
        "to manage that link without signing in. Errors always look like "
        '`{"error": {"code": ..., "message": ...}}`.'
    ),
    lifespan=lifespan,
)

install_error_handlers(app)
install_origin_check(app)
app.mount("/static", StaticFiles(directory=str(Path(__file__).parent / "static")), name="static")
app.include_router(api_v1_router)
app.include_router(auth_router)
app.include_router(url_router)
