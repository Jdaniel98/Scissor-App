"""FastAPI dependencies shared by the HTML pages and the API."""

from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .database.db import get_session
from .database.models import User
from .services.auth import SESSION_COOKIE, AuthService
from .services.cache import LinkCache
from .services.errors import SignInRequired
from .services.links import LinkService
from .services.ratelimit import RateLimiter

DbSession = Annotated[AsyncSession, Depends(get_session)]


def get_cache(request: Request) -> LinkCache:
    cache: LinkCache = request.app.state.cache
    return cache


def get_limiter(request: Request) -> RateLimiter:
    limiter: RateLimiter = request.app.state.limiter
    return limiter


def own_hosts(request: Request) -> set[str]:
    hosts = set(get_settings().public_host_set)
    if request.url.hostname:
        hosts.add(request.url.hostname.lower())
    return hosts


async def current_user(request: Request, session: DbSession) -> User | None:
    """The signed-in user, from the session cookie, or None. Cached for the request."""
    if not hasattr(request.state, "user"):
        token = request.cookies.get(SESSION_COOKIE)
        request.state.user = await AuthService(session).user_for_token(token)
    user: User | None = request.state.user
    return user


CurrentUser = Annotated[User | None, Depends(current_user)]


async def require_user(user: CurrentUser) -> User:
    if user is None:
        raise SignInRequired("Sign in to see your links")
    return user


SignedInUser = Annotated[User, Depends(require_user)]


def get_link_service(
    request: Request,
    session: DbSession,
    cache: Annotated[LinkCache, Depends(get_cache)],
) -> LinkService:
    return LinkService(session, cache, own_hosts(request), get_settings().anonymous_link_days)


Links = Annotated[LinkService, Depends(get_link_service)]


def client_ip(request: Request) -> str:
    # Behind a proxy, uvicorn's --proxy-headers puts the forwarded client address here.
    return request.client.host if request.client else "unknown"


def rate_limit(
    scope: str, setting: str, user_setting: str | None = None
) -> Callable[..., Awaitable[None]]:
    """A dependency that counts the request against a Settings rule.

    Signed-in users are counted per account against `user_setting` (or `setting`), so a
    shared office IP doesn't throttle everyone; anonymous visitors are counted per IP.
    """

    async def dependency(request: Request, user: CurrentUser) -> None:
        settings = get_settings()
        if user is not None:
            rule: str = getattr(settings, user_setting or setting)
            key = f"user:{user.id}"
        else:
            rule = getattr(settings, setting)
            key = f"ip:{client_ip(request)}"
        await get_limiter(request).hit(rule, scope, key)

    return dependency
