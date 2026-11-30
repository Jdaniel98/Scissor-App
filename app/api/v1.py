"""Scissor API, version 1. Changing a shape here breaks clients: bump to /api/v2 instead.

Additions are fine (a new optional field, a new endpoint); renames and removals are not.
"""

from datetime import date, datetime
from enum import Enum
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from fastapi.security import APIKeyCookie, HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from ..database.models import URL
from ..deps import CurrentUser, Links, SignedInUser, rate_limit
from ..services.auth import SESSION_COOKIE
from ..services.links import UNSET, LinkSort
from ..utils import generate_qr_code, generate_qr_svg
from .errors import ErrorResponse

router = APIRouter(prefix="/api/v1", tags=["Links"])

edit_key_scheme = HTTPBearer(
    auto_error=False,
    scheme_name="EditKey",
    description="The `edit_key` returned once when the link was created.",
)
EditKey = Annotated[HTTPAuthorizationCredentials | None, Depends(edit_key_scheme)]

# Documents the browser session for /docs; the cookie itself is read by `current_user`.
session_scheme = APIKeyCookie(
    name=SESSION_COOKIE,
    auto_error=False,
    scheme_name="Session",
    description="Set by signing in with GitHub at /login.",
)
UsesSession = Depends(session_scheme)

ERRORS: dict[int | str, dict[str, object]] = {
    status.HTTP_400_BAD_REQUEST: {"model": ErrorResponse, "description": "Invalid input"},
    status.HTTP_401_UNAUTHORIZED: {
        "model": ErrorResponse,
        "description": "Not signed in, or no edit key",
    },
    status.HTTP_403_FORBIDDEN: {
        "model": ErrorResponse,
        "description": "Wrong edit key, or someone else's link",
    },
    status.HTTP_404_NOT_FOUND: {"model": ErrorResponse, "description": "No such link"},
    status.HTTP_409_CONFLICT: {"model": ErrorResponse, "description": "Conflict"},
    422: {"model": ErrorResponse, "description": "Request body or query is invalid"},
    status.HTTP_429_TOO_MANY_REQUESTS: {"model": ErrorResponse, "description": "Rate limited"},
}


def errors(*codes: int) -> dict[int | str, dict[str, object]]:
    # 422 is always possible, and always in our error format rather than FastAPI's default.
    return {code: ERRORS[code] for code in sorted({*codes, 422})}


# -- schemas ------------------------------------------------------------------------------


class LinkCreate(BaseModel):
    url: str = Field(description="Where the short link should go (http or https).")
    code: str | None = Field(
        default=None,
        description="Custom code: 3-32 letters, digits, hyphens or underscores. "
        "Leave out for a random 6-character code.",
    )


class LinkUpdate(BaseModel):
    url: str | None = Field(default=None, description="New destination for the short link.")
    disabled: bool | None = Field(
        default=None, description="Stop (true) or resume (false) redirecting."
    )
    expires_at: datetime | None = Field(
        default=None,
        description="When the link stops redirecting. Send null to make it never expire; "
        "leave out to keep the current expiry. Times without a zone are UTC.",
    )


class Link(BaseModel):
    code: str
    short_url: str
    url: str
    created_at: datetime | None
    expires_at: datetime | None = Field(
        default=None,
        description="When the link stops redirecting; null means never. Links made without "
        "signing in expire after 30 days unless claimed.",
    )
    disabled: bool = False


class CreatedLink(Link):
    edit_key: str = Field(
        description="Secret needed to edit, delete or see stats for this link without "
        "signing in. Shown only once: store it now."
    )


class OwnedLink(Link):
    clicks: int


class LinkList(BaseModel):
    items: list[OwnedLink]
    total: int = Field(description="Links matching the search, across all pages.")
    limit: int
    offset: int


class Me(BaseModel):
    id: int
    login: str = Field(description="GitHub username.")
    name: str | None
    avatar_url: str | None
    link_count: int = Field(default=0, description="How many links you own.")
    clicks_last_30_days: int = Field(
        default=0, description="Clicks on all your links over the last 30 UTC days, today included."
    )


class DayCount(BaseModel):
    date: date
    clicks: int


class LinkStats(BaseModel):
    code: str
    total_clicks: int
    last_clicked_at: datetime | None
    daily: list[DayCount] = Field(description="Clicks per UTC day for the last 30 days.")


class QRFormat(str, Enum):
    png = "png"
    svg = "svg"


def to_link(request: Request, link: URL) -> Link:
    return Link(
        code=link.short_url,
        short_url=str(request.base_url) + link.short_url,
        url=link.long_url,
        created_at=link.created_at,
        expires_at=link.expires_at,
        disabled=link.disabled,
    )


def to_owned(request: Request, link: URL) -> OwnedLink:
    return OwnedLink(**to_link(request, link).model_dump(), clicks=link.clicks or 0)


def key_of(credentials: HTTPAuthorizationCredentials | None) -> str | None:
    return credentials.credentials if credentials else None


# -- account ------------------------------------------------------------------------------


@router.get(
    "/me",
    response_model=Me,
    responses=errors(401),
    dependencies=[UsesSession],
    tags=["Account"],
    summary="The signed-in user",
)
async def me(user: SignedInUser, links: Links) -> Me:
    summary = await links.summary(user)
    return Me(
        id=user.id,
        login=user.login,
        name=user.name,
        avatar_url=user.avatar_url,
        link_count=summary.links,
        clicks_last_30_days=summary.recent_clicks,
    )


@router.get(
    "/links",
    response_model=LinkList,
    responses=errors(401, 429),
    dependencies=[UsesSession, Depends(rate_limit("manage", "rate_limit_manage"))],
    summary="Your links",
)
async def list_links(
    request: Request,
    links: Links,
    user: SignedInUser,
    q: Annotated[
        str | None, Query(max_length=200, description="Match against code or destination.")
    ] = None,
    sort: LinkSort = LinkSort.newest,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> LinkList:
    page = await links.list_for(user, q, sort, limit, offset)
    return LinkList(
        items=[to_owned(request, link) for link in page.items],
        total=page.total,
        limit=limit,
        offset=offset,
    )


# -- links --------------------------------------------------------------------------------


@router.post(
    "/links",
    status_code=status.HTTP_201_CREATED,
    response_model=CreatedLink,
    responses=errors(400, 409, 429),
    dependencies=[
        UsesSession,
        Depends(rate_limit("create", "rate_limit_create", "rate_limit_create_user")),
    ],
    summary="Create a short link",
    description="Signed in, the link is yours and never expires unless you set an expiry. "
    "Anonymous links expire after 30 days unless claimed.",
)
async def create_link(
    body: LinkCreate, request: Request, links: Links, user: CurrentUser
) -> CreatedLink:
    created = await links.create(body.url, body.code, owner=user)
    return CreatedLink(**to_link(request, created.link).model_dump(), edit_key=created.edit_key)


@router.get(
    "/links/{code}",
    response_model=Link,
    responses=errors(404),
    summary="Look up a short link",
)
async def get_link(code: str, request: Request, links: Links) -> Link:
    return to_link(request, await links.get(code))


@router.patch(
    "/links/{code}",
    response_model=Link,
    responses=errors(400, 401, 403, 404, 429),
    dependencies=[UsesSession, Depends(rate_limit("manage", "rate_limit_manage"))],
    summary="Change a short link",
    description="Change its destination, disable or re-enable it, or set its expiry. "
    "Needs the owner's session or the link's edit key.",
)
async def update_link(
    code: str, body: LinkUpdate, request: Request, links: Links, user: CurrentUser, key: EditKey
) -> Link:
    expires_at = body.expires_at if "expires_at" in body.model_fields_set else UNSET
    link = await links.update(
        code, user, key_of(key), url=body.url, disabled=body.disabled, expires_at=expires_at
    )
    return to_link(request, link)


@router.post(
    "/links/{code}/claim",
    response_model=OwnedLink,
    responses=errors(401, 403, 404, 409, 429),
    dependencies=[UsesSession, Depends(rate_limit("manage", "rate_limit_manage"))],
    summary="Move a link into your account",
    description="Needs a signed-in session and the link's edit key. The link stops expiring.",
)
async def claim_link(
    code: str, request: Request, links: Links, user: SignedInUser, key: EditKey
) -> OwnedLink:
    return to_owned(request, await links.claim(code, user, key_of(key)))


@router.delete(
    "/links/{code}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=errors(401, 403, 404, 429),
    dependencies=[UsesSession, Depends(rate_limit("manage", "rate_limit_manage"))],
    summary="Delete a short link and its click history",
)
async def delete_link(code: str, links: Links, user: CurrentUser, key: EditKey) -> Response:
    await links.delete(code, user, key_of(key))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/links/{code}/stats",
    response_model=LinkStats,
    responses=errors(401, 403, 404, 429),
    dependencies=[UsesSession, Depends(rate_limit("manage", "rate_limit_manage"))],
    summary="Click statistics for a short link",
)
async def link_stats(code: str, links: Links, user: CurrentUser, key: EditKey) -> LinkStats:
    stats = await links.stats(code, user, key_of(key))
    return LinkStats(
        code=stats.link.short_url,
        total_clicks=stats.total_clicks,
        last_clicked_at=stats.last_clicked_at,
        daily=[DayCount(date=d.day, clicks=d.clicks) for d in stats.daily],
    )


@router.get(
    "/links/{code}/qr",
    responses={
        200: {"content": {"image/png": {}, "image/svg+xml": {}}, "description": "QR code"},
        **errors(404, 429),
    },
    response_class=Response,
    dependencies=[Depends(rate_limit("qr", "rate_limit_qr"))],
    summary="QR code for a short link",
)
async def link_qr(
    code: str, request: Request, links: Links, format: QRFormat = QRFormat.png
) -> Response:
    link = await links.get(code)
    short_url = str(request.base_url) + link.short_url
    if format is QRFormat.svg:
        return Response(generate_qr_svg(short_url), media_type="image/svg+xml")
    return Response(generate_qr_code(short_url), media_type="image/png")
