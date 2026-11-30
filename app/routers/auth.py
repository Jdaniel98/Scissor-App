"""GitHub sign-in, sign-out, and the session cookie."""

import secrets
from typing import Literal

from fastapi import APIRouter, Request
from fastapi.responses import RedirectResponse, Response

from ..config import get_settings
from ..deps import DbSession
from ..services.auth import (
    SESSION_COOKIE,
    STATE_COOKIE,
    STATE_TTL_SECONDS,
    AuthService,
    GitHubClient,
    SignInFailed,
    SignInUnavailable,
    github_authorize_url,
    make_state_cookie,
    read_state_cookie,
    safe_next,
)

# Readable by the frontend's JavaScript, unlike the session cookie. It carries no secret: it
# only says "a session cookie was set", so signed-out pages can skip asking /api/v1/me.
HINT_COOKIE = "scissor_signed_in"

auth_router = APIRouter(tags=["Auth"], include_in_schema=False)


def secure_cookies(request: Request) -> bool:
    # https in production (Render's proxy says so via X-Forwarded-Proto); plain http locally.
    return request.url.scheme == "https"


SignInProblem = Literal["unavailable", "cancelled", "failed"]


def sign_in_error(problem: SignInProblem) -> RedirectResponse:
    """Back to the dashboard, which explains what went wrong and offers to try again."""
    return RedirectResponse(f"/links?signin={problem}", status_code=303)


@auth_router.get("/login")
async def login(next: str | None = None) -> RedirectResponse:
    return RedirectResponse(f"/auth/github/login?next={safe_next(next)}", status_code=303)


@auth_router.get("/auth/github/login")
async def github_login(request: Request, next: str | None = None) -> Response:
    settings = get_settings()
    github: GitHubClient | None = request.app.state.github
    if github is None or not settings.github_sign_in_enabled:
        return sign_in_error("unavailable")

    state = secrets.token_urlsafe(24)
    redirect_uri = str(request.url_for("github_callback"))
    response = RedirectResponse(
        github_authorize_url(settings.github_client_id, redirect_uri, state), status_code=303
    )
    response.set_cookie(
        STATE_COOKIE,
        make_state_cookie(state, safe_next(next), request.app.state.secret_key),
        max_age=STATE_TTL_SECONDS,
        httponly=True,
        secure=secure_cookies(request),
        # Lax still sends it on GitHub's top-level redirect back to us.
        samesite="lax",
        path="/auth/github",
    )
    return response


@auth_router.get("/auth/github/callback", name="github_callback")
async def github_callback(
    request: Request,
    session: DbSession,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
) -> Response:
    github: GitHubClient | None = request.app.state.github
    if github is None:
        return sign_in_error("unavailable")
    if error:
        return sign_in_error("cancelled")

    try:
        next_path = read_state_cookie(
            request.cookies.get(STATE_COOKIE), state, request.app.state.secret_key
        )
        if not code:
            raise SignInFailed("GitHub didn't send a sign-in code; please try again")
        profile = await github.fetch_profile(code, str(request.url_for("github_callback")))
    except SignInUnavailable:
        return sign_in_error("unavailable")
    except SignInFailed:
        return sign_in_error("failed")

    auth = AuthService(session)
    user = await auth.upsert_user(profile)
    token = await auth.start_session(user, get_settings().session_days)

    response = RedirectResponse(next_path, status_code=303)
    response.delete_cookie(STATE_COOKIE, path="/auth/github")
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=get_settings().session_days * 86400,
        httponly=True,
        secure=secure_cookies(request),
        samesite="lax",
        path="/",
    )
    response.set_cookie(
        HINT_COOKIE,
        "1",
        max_age=get_settings().session_days * 86400,
        secure=secure_cookies(request),
        samesite="lax",
        path="/",
    )
    return response


@auth_router.post("/auth/logout")
async def logout(request: Request, session: DbSession) -> RedirectResponse:
    await AuthService(session).end_session(request.cookies.get(SESSION_COOKIE))
    response = RedirectResponse("/", status_code=303)
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.delete_cookie(HINT_COOKIE, path="/")
    return response
