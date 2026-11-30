"""Sign-in with GitHub and the sessions that follow it."""

import base64
import hashlib
import hmac
import json
import secrets
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Protocol
from urllib.parse import urlencode

import httpx
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database.models import AuthSession, User
from .errors import ServiceError

SESSION_COOKIE = "scissor_session"
STATE_COOKIE = "scissor_oauth"
STATE_TTL_SECONDS = 600

GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize"
GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token"
GITHUB_USER_URL = "https://api.github.com/user"


class SignInFailed(ServiceError):
    status_code = 400
    code = "sign_in_failed"


class SignInUnavailable(ServiceError):
    status_code = 503
    code = "sign_in_unavailable"


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def safe_next(path: str | None) -> str:
    """Only same-site paths: '/account' is fine, '//evil.example' and 'https://...' aren't."""
    if path and path.startswith("/") and not path.startswith("//") and "\\" not in path:
        return path
    return "/account"


# -- OAuth state ------------------------------------------------------------------------
# The state travels to GitHub and back in the URL, and is kept in a short-lived signed
# cookie on our side; a callback whose state doesn't match the cookie is refused.


def _sign(payload: bytes, key: str) -> str:
    return hmac.new(key.encode(), payload, hashlib.sha256).hexdigest()


def make_state_cookie(state: str, next_path: str, key: str) -> str:
    payload = json.dumps({"s": state, "n": next_path, "e": int(time.time()) + STATE_TTL_SECONDS})
    encoded = base64.urlsafe_b64encode(payload.encode()).decode()
    return f"{encoded}.{_sign(encoded.encode(), key)}"


def read_state_cookie(cookie: str | None, state: str | None, key: str) -> str:
    """Return the `next` path if the cookie is genuine, fresh and matches `state`."""
    if not cookie or not state or "." not in cookie:
        raise SignInFailed("Sign-in expired or was started elsewhere; please try again")
    encoded, signature = cookie.rsplit(".", 1)
    if not hmac.compare_digest(signature, _sign(encoded.encode(), key)):
        raise SignInFailed("Sign-in expired or was started elsewhere; please try again")
    data = json.loads(base64.urlsafe_b64decode(encoded.encode()))
    if data["e"] < time.time() or not hmac.compare_digest(str(data["s"]), state):
        raise SignInFailed("Sign-in expired or was started elsewhere; please try again")
    return safe_next(str(data["n"]))


def github_authorize_url(client_id: str, redirect_uri: str, state: str) -> str:
    # No scopes: the public profile is all Scissor needs.
    query = urlencode(
        {"client_id": client_id, "redirect_uri": redirect_uri, "state": state, "scope": ""}
    )
    return f"{GITHUB_AUTHORIZE_URL}?{query}"


# -- talking to GitHub ------------------------------------------------------------------


@dataclass(frozen=True)
class GitHubProfile:
    id: int
    login: str
    name: str | None
    avatar_url: str | None


class GitHubClient(Protocol):
    async def fetch_profile(self, code: str, redirect_uri: str) -> GitHubProfile: ...


class HttpGitHubClient:
    def __init__(
        self,
        client_id: str,
        client_secret: str,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.client_id = client_id
        self.client_secret = client_secret
        self.transport = transport  # tests pass a mock; production uses the network

    async def fetch_profile(self, code: str, redirect_uri: str) -> GitHubProfile:
        async with httpx.AsyncClient(timeout=10, transport=self.transport) as http:
            try:
                token_response = await http.post(
                    GITHUB_TOKEN_URL,
                    data={
                        "client_id": self.client_id,
                        "client_secret": self.client_secret,
                        "code": code,
                        "redirect_uri": redirect_uri,
                    },
                    headers={"Accept": "application/json"},
                )
                token = token_response.json().get("access_token")
                if not token:
                    raise SignInFailed("GitHub didn't accept the sign-in; please try again")
                # The token is used once, here, and never stored.
                user_response = await http.get(
                    GITHUB_USER_URL,
                    headers={
                        "Authorization": f"Bearer {token}",
                        "Accept": "application/vnd.github+json",
                    },
                )
                user_response.raise_for_status()
            except httpx.HTTPError as exc:
                raise SignInUnavailable("Couldn't reach GitHub; please try again") from exc
        data = user_response.json()
        return GitHubProfile(
            id=int(data["id"]),
            login=str(data["login"]),
            name=data.get("name"),
            avatar_url=data.get("avatar_url"),
        )


# -- users and sessions -----------------------------------------------------------------


class AuthService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def upsert_user(self, profile: GitHubProfile) -> User:
        user = await self.session.scalar(select(User).where(User.github_id == profile.id))
        if user is None:
            user = User(github_id=profile.id, login=profile.login)
            self.session.add(user)
        user.login = profile.login
        user.name = profile.name
        user.avatar_url = profile.avatar_url
        await self.session.commit()
        return user

    async def start_session(self, user: User, days: int) -> str:
        """Create a session and return the token for the cookie (shown nowhere else)."""
        token = secrets.token_urlsafe(32)
        self.session.add(
            AuthSession(
                user_id=user.id,
                token_hash=hash_token(token),
                expires_at=datetime.now(timezone.utc) + timedelta(days=days),
            )
        )
        await self.session.commit()
        return token

    async def user_for_token(self, token: str | None) -> User | None:
        if not token:
            return None
        return await self.session.scalar(
            select(User)
            .join(AuthSession, AuthSession.user_id == User.id)
            .where(
                AuthSession.token_hash == hash_token(token),
                AuthSession.expires_at > datetime.now(timezone.utc),
            )
        )

    async def end_session(self, token: str | None) -> None:
        if token:
            await self.session.execute(
                delete(AuthSession).where(AuthSession.token_hash == hash_token(token))
            )
            await self.session.commit()
