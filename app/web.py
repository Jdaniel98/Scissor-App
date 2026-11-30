"""Serves the frontend: the static export of the Next.js app in web/.

Next writes one HTML file per page (index.html, links.html, links/_.html, 404.html,
gone.html) plus the files its client router fetches (*.txt) and the assets under _next/.
FastAPI owns the URLs, so it decides which file answers which path, and with what status.
"""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

from .config import get_settings

ROOT = Path(__file__).resolve().parent.parent

# Pages are cheap to re-fetch and change on every deploy; the hashed assets never change.
PAGE_HEADERS = {
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
}
IMMUTABLE = "public, max-age=31536000, immutable"

MISSING_BUILD = """<!doctype html><meta charset="utf-8"><title>Scissor</title>
<p>The frontend hasn't been built. Run <code>npm ci && npm run build</code> in <code>web/</code>,
or use <code>npm run dev</code> there while this server runs.</p>"""


def web_root() -> Path:
    configured = get_settings().web_dir
    return Path(configured) if configured else ROOT / "web" / "out"


def page(name: str, status_code: int = 200) -> Response:
    """One exported page: "index", "links", "links/_", "404" or "gone"."""
    path = web_root() / f"{name}.html"
    if not path.is_file():
        return HTMLResponse(MISSING_BUILD, status_code=503 if status_code < 400 else status_code)
    return FileResponse(path, status_code=status_code, media_type="text/html", headers=PAGE_HEADERS)


def not_found_page() -> Response:
    return page("404", 404)


def static_file(relative: str) -> Response | None:
    """A file from the export such as icon.svg or links/__next._tree.txt, if there is one.

    Only names with a dot qualify: short codes can't contain one, so these never shadow a link.
    """
    if "." not in relative.rsplit("/", 1)[-1]:
        return None
    root = web_root().resolve()
    path = (root / relative).resolve()
    if not path.is_relative_to(root) or not path.is_file() or path.suffix == ".html":
        return None
    return FileResponse(path, headers={"Cache-Control": "no-cache"})


class AssetFiles(StaticFiles):
    """_next/static: content-hashed file names, so browsers may keep them forever."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = IMMUTABLE
        return response


def mount_assets(app: FastAPI) -> None:
    app.mount(
        "/_next/static",
        AssetFiles(directory=str(web_root() / "_next" / "static"), check_dir=False),
        name="assets",
    )


def wants_html(request: Request) -> bool:
    return "text/html" in request.headers.get("accept", "")
