"""Pages and the redirect itself. Pages are the frontend's static export (see web.py); the
link logic lives in services/links.py."""

import time
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse, Response

from ..database.db import SessionLocal
from ..deps import Links, get_cache
from ..services.cache import LinkCache
from ..services.errors import LinkNotFound
from ..services.links import LinkService
from ..web import not_found_page, page, static_file

url_router = APIRouter(tags=["Pages"], include_in_schema=False)

# Next's client router checks pages with HEAD before navigating.
PAGE_METHODS = ["GET", "HEAD"]


@url_router.api_route("/", methods=PAGE_METHODS)
async def home() -> Response:
    return page("index")


@url_router.api_route("/links", methods=PAGE_METHODS)
async def dashboard() -> Response:
    return page("links")


@url_router.api_route("/links/{code}", methods=PAGE_METHODS)
async def link_page(code: str) -> Response:
    # A dot means a file of the export (codes can't contain one); anything else is a code,
    # and one exported page serves them all, reading the code from the address bar.
    if "." in code:
        return static_file(f"links/{code}") or not_found_page()
    return page("links/_")


# Addresses from the server-rendered app, kept so old bookmarks still land somewhere.
@url_router.get("/account")
async def old_account() -> RedirectResponse:
    return RedirectResponse("/links", status_code=status.HTTP_308_PERMANENT_REDIRECT)


@url_router.get("/analytics/{code}")
async def old_analytics(code: str) -> RedirectResponse:
    return RedirectResponse(f"/links/{code}", status_code=status.HTTP_308_PERMANENT_REDIRECT)


async def record_click(link_id: int, cache: LinkCache) -> None:
    """Runs after the redirect has been sent, with its own session."""
    async with SessionLocal() as session:
        await LinkService(session, cache, set()).record_click(link_id)


@url_router.api_route("/{short_url}", methods=["GET", "HEAD"])
async def redirect_to_long_url(
    request: Request,
    short_url: str,
    links: Links,
    background: BackgroundTasks,
    cache: Annotated[LinkCache, Depends(get_cache)],
) -> Response:
    # icon.svg, index.txt and friends: never a short code, since codes can't contain a dot.
    if (file := static_file(short_url)) is not None:
        return file

    try:
        target = await links.resolve(short_url)
    except LinkNotFound:
        return not_found_page()

    if target.is_gone(time.time()):
        return page("gone", status.HTTP_410_GONE)

    # HEAD comes from link checkers and previewers, not people: answer it, don't count it.
    if request.method == "GET":
        background.add_task(record_click, target.id, cache)

    # 302, not 301: browsers would cache a 301 forever, so later clicks would go
    # uncounted and an edited destination would never take effect.
    return RedirectResponse(target.url, status_code=status.HTTP_302_FOUND)


# Must stay last. Deeper paths are either files of the export (the client router's *.txt
# files) or nothing at all.
@url_router.api_route("/{path:path}", methods=PAGE_METHODS)
async def export_file(path: str) -> Response:
    if path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not found")
    return static_file(path) or not_found_page()
