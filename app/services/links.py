"""Everything Scissor does with links. Routes parse input and shape output; this decides."""

import hashlib
import hmac
import re
import secrets
import string
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from enum import Enum
from typing import Any

from sqlalchemy import asc, delete, desc, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ..database.models import URL, Click, User
from .cache import CachedLink, LinkCache
from .errors import (
    AlreadyOwned,
    CodeTaken,
    EditKeyInvalid,
    EditKeyRequired,
    InvalidCode,
    InvalidExpiry,
    LinkNotFound,
    NoFreeCode,
    NotOwner,
)
from .policy import check_destination

ALPHABET = string.ascii_letters + string.digits
CODE_LENGTH = 6
MAX_CODE_ATTEMPTS = 10
STATS_DAYS = 30

# Custom links: 3-32 letters, digits, hyphens or underscores
CUSTOM_CODE_PATTERN = re.compile(r"[A-Za-z0-9_-]{3,32}")

# Paths the app serves itself; a short link with one of these names could never be reached
RESERVED_CODES = {
    "_next",
    "_not-found",
    "404",
    "account",
    "analytics",
    "api",
    "auth",
    "docs",
    "download-qrcode",
    "gone",
    "index",
    "links",
    "favicon.ico",
    "login",
    "logout",
    "openapi.json",
    "qrcode",
    "redoc",
    "robots.txt",
    "shorten",
    "static",
    "url",
    "urls",
}


class _Unset(Enum):
    UNSET = "unset"


UNSET = _Unset.UNSET


class LinkSort(str, Enum):
    newest = "-created_at"
    oldest = "created_at"
    most_clicked = "-clicks"
    least_clicked = "clicks"


def generate_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LENGTH))


def is_valid_custom_code(code: str) -> bool:
    return bool(CUSTOM_CODE_PATTERN.fullmatch(code)) and code.lower() not in RESERVED_CODES


def new_edit_key() -> str:
    return secrets.token_urlsafe(24)


def hash_edit_key(key: str) -> str:
    # Keys are 192 random bits, so a fast hash is enough; nothing here can be brute-forced.
    return hashlib.sha256(key.encode()).hexdigest()


def utc(value: datetime) -> datetime:
    """SQLite returns naive datetimes, which are already UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def is_gone(link: URL, at: datetime | None = None) -> bool:
    at = at or now_utc()
    return link.disabled or (link.expires_at is not None and utc(link.expires_at) <= at)


@dataclass(frozen=True)
class CreatedLink:
    link: URL
    edit_key: str


@dataclass(frozen=True)
class DailyClicks:
    day: date
    clicks: int


@dataclass(frozen=True)
class LinkStats:
    link: URL
    total_clicks: int
    last_clicked_at: datetime | None
    daily: list[DailyClicks]


@dataclass(frozen=True)
class LinkPage:
    items: list[URL]
    total: int


@dataclass(frozen=True)
class AccountSummary:
    links: int
    recent_clicks: int


class LinkService:
    def __init__(
        self,
        session: AsyncSession,
        cache: LinkCache,
        own_hosts: set[str],
        anonymous_link_days: int = 30,
    ) -> None:
        self.session = session
        self.cache = cache
        self.own_hosts = own_hosts
        self.anonymous_link_days = anonymous_link_days

    # -- create -------------------------------------------------------------------------

    async def create(
        self, url: str, custom_code: str | None = None, owner: User | None = None
    ) -> CreatedLink:
        """Create a link. Every link gets an edit key; links made without signing in expire."""
        destination = check_destination(url, self.own_hosts)
        edit_key = new_edit_key()
        fields: dict[str, Any] = {
            "long_url": destination,
            "edit_key_hash": hash_edit_key(edit_key),
            "owner_id": owner.id if owner else None,
            "expires_at": None if owner else now_utc() + timedelta(days=self.anonymous_link_days),
        }

        custom_code = (custom_code or "").strip()
        if custom_code:
            if not is_valid_custom_code(custom_code):
                raise InvalidCode(
                    "Custom link must be 3-32 letters, digits, hyphens or underscores, "
                    "and not a reserved name"
                )
            link = await self._insert(custom_code, fields)
            if link is None:
                raise CodeTaken("Custom link already in use")
            return CreatedLink(link, edit_key)

        for _ in range(MAX_CODE_ATTEMPTS):
            link = await self._insert(generate_code(), fields)
            if link is not None:
                return CreatedLink(link, edit_key)
        raise NoFreeCode("Could not generate a free short link; try again")

    async def _insert(self, code: str, fields: Mapping[str, Any]) -> URL | None:
        """Insert a link; None if the code is taken.

        The unique constraint on `short_url` decides, so two requests racing for one code
        can't both win and neither gets a 500.
        """
        link = URL(short_url=code, clicks=0, disabled=False, **fields)
        self.session.add(link)
        try:
            await self.session.commit()
        except IntegrityError:
            await self.session.rollback()
            return None
        return link

    # -- read ---------------------------------------------------------------------------

    async def get(self, code: str) -> URL:
        link = await self.session.scalar(select(URL).where(URL.short_url == code))
        if link is None:
            raise LinkNotFound("Short link not found")
        return link

    async def resolve(self, code: str) -> CachedLink:
        """Where a short code points, from the cache when possible. Callers check is_gone."""
        cached = await self.cache.get(code)
        if cached is not None:
            return cached
        link = await self.get(code)
        cached = CachedLink(
            id=link.id,
            url=link.long_url,
            expires_at=utc(link.expires_at).timestamp() if link.expires_at else None,
            disabled=link.disabled,
        )
        await self.cache.set(code, cached)
        return cached

    async def list_for(
        self,
        user: User,
        query: str | None = None,
        sort: LinkSort = LinkSort.newest,
        limit: int = 20,
        offset: int = 0,
    ) -> LinkPage:
        """A user's own links, never anyone else's."""
        conditions = [URL.owner_id == user.id]
        if query:
            pattern = f"%{query.strip().lower()}%"
            conditions.append(
                or_(func.lower(URL.short_url).like(pattern), func.lower(URL.long_url).like(pattern))
            )
        order = {
            LinkSort.newest: (desc(URL.created_at), desc(URL.id)),
            LinkSort.oldest: (asc(URL.created_at), asc(URL.id)),
            LinkSort.most_clicked: (desc(URL.clicks), desc(URL.id)),
            LinkSort.least_clicked: (asc(URL.clicks), asc(URL.id)),
        }[sort]
        total = await self.session.scalar(select(func.count()).select_from(URL).where(*conditions))
        rows = await self.session.scalars(
            select(URL).where(*conditions).order_by(*order).limit(limit).offset(offset)
        )
        return LinkPage(items=list(rows), total=total or 0)

    async def summary(self, user: User) -> AccountSummary:
        """How many links a user has, and how many clicks they got over the stats window."""
        start = datetime.combine(
            (now_utc() - timedelta(days=STATS_DAYS - 1)).date(), datetime.min.time()
        )
        links = await self.session.scalar(
            select(func.count()).select_from(URL).where(URL.owner_id == user.id)
        )
        clicks = await self.session.scalar(
            select(func.count())
            .select_from(Click)
            .join(URL, Click.url_id == URL.id)
            .where(URL.owner_id == user.id, Click.created_at >= start)
        )
        return AccountSummary(links=links or 0, recent_clicks=clicks or 0)

    async def stats(self, code: str, user: User | None, edit_key: str | None) -> LinkStats:
        link = await self.get_managed(code, user, edit_key)
        start_day = (now_utc() - timedelta(days=STATS_DAYS - 1)).date()

        stamps = await self.session.scalars(
            select(Click.created_at).where(
                Click.url_id == link.id,
                Click.created_at >= datetime.combine(start_day, datetime.min.time()),
            )
        )
        per_day: dict[date, int] = {}
        for stamp in stamps:
            if stamp is None:
                continue
            day = utc(stamp).date()
            per_day[day] = per_day.get(day, 0) + 1

        last_clicked_at = await self.session.scalar(
            select(func.max(Click.created_at)).where(Click.url_id == link.id)
        )
        daily = [
            DailyClicks(day, per_day.get(day, 0))
            for day in (start_day + timedelta(days=i) for i in range(STATS_DAYS))
        ]
        return LinkStats(
            link=link,
            total_clicks=link.clicks or 0,
            last_clicked_at=utc(last_clicked_at) if last_clicked_at else None,
            daily=daily,
        )

    # -- managing a link ----------------------------------------------------------------

    async def get_managed(self, code: str, user: User | None, edit_key: str | None) -> URL:
        """The link, if this caller may manage it: its owner, or anyone with its edit key."""
        link = await self.get(code)
        if user is not None and link.owner_id == user.id:
            return link
        if edit_key:
            if link.edit_key_hash is not None and hmac.compare_digest(
                link.edit_key_hash, hash_edit_key(edit_key)
            ):
                return link
            raise EditKeyInvalid("Edit key doesn't match this link")
        if user is not None:
            raise NotOwner("This link belongs to someone else")
        raise EditKeyRequired("Sign in as the link's owner or send its edit key")

    async def update(
        self,
        code: str,
        user: User | None,
        edit_key: str | None,
        *,
        url: str | None = None,
        disabled: bool | None = None,
        expires_at: datetime | _Unset | None = UNSET,
    ) -> URL:
        link = await self.get_managed(code, user, edit_key)
        if url is not None:
            link.long_url = check_destination(url, self.own_hosts)
        if disabled is not None:
            link.disabled = disabled
        if expires_at is not UNSET:
            if expires_at is not None:
                expires_at = utc(expires_at)
                if expires_at <= now_utc():
                    raise InvalidExpiry("Expiry must be in the future")
            link.expires_at = expires_at
        await self.session.commit()
        await self.cache.delete(code)
        return link

    async def claim(self, code: str, user: User, edit_key: str | None) -> URL:
        """Move a link into `user`'s account. Owned links don't expire unless asked to."""
        link = await self.get(code)
        if link.owner_id == user.id:
            return link
        if link.owner_id is not None:
            raise AlreadyOwned("This link already belongs to an account")
        if not edit_key:
            raise EditKeyRequired("Send the link's edit key to claim it")
        if link.edit_key_hash is None or not hmac.compare_digest(
            link.edit_key_hash, hash_edit_key(edit_key)
        ):
            raise EditKeyInvalid("Edit key doesn't match this link")
        link.owner_id = user.id
        link.expires_at = None
        await self.session.commit()
        await self.cache.delete(code)
        return link

    async def delete(self, code: str, user: User | None, edit_key: str | None) -> None:
        link = await self.get_managed(code, user, edit_key)
        await self.session.execute(delete(Click).where(Click.url_id == link.id))
        await self.session.delete(link)
        await self.session.commit()
        await self.cache.delete(code)

    # -- clicks -------------------------------------------------------------------------

    async def record_click(self, link_id: int) -> None:
        # Increment in SQL so concurrent clicks can't overwrite each other.
        await self.session.execute(
            update(URL).where(URL.id == link_id).values(clicks=func.coalesce(URL.clicks, 0) + 1)
        )
        self.session.add(Click(url_id=link_id))
        await self.session.commit()
