"""Refuse cookie-authenticated writes that come from another site.

The session cookie is SameSite=Lax, so browsers already leave it off cross-site POSTs. This
is the second lock: a write that carries the cookie and an Origin header must come from this
site itself, or from an origin listed in TRUSTED_ORIGINS. Requests without an Origin (curl,
scripts) aren't browsers acting for a signed-in person, so they pass.
"""

from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse, PlainTextResponse

from .api.errors import error_json, is_api
from .config import get_settings
from .services.auth import SESSION_COOKIE

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def is_cross_site_write(request: Request) -> bool:
    if request.method not in UNSAFE_METHODS or SESSION_COOKIE not in request.cookies:
        return False
    origin = request.headers.get("origin")
    if origin is None:
        return False
    own_origin = f"{request.url.scheme}://{request.url.netloc}".lower()
    allowed = {own_origin} | get_settings().trusted_origin_set
    return origin.rstrip("/").lower() not in allowed


def install_origin_check(app: FastAPI) -> None:
    @app.middleware("http")
    async def origin_check(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if is_cross_site_write(request):
            message = "Cross-site request refused"
            if is_api(request):
                response: JSONResponse | PlainTextResponse = error_json(
                    403, "cross_site_request", message
                )
            else:
                response = PlainTextResponse(message, status_code=403)
            return response
        return await call_next(request)
