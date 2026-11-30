"""Run Scissor for the browser tests (Playwright, Lighthouse): the built frontend from web/out,
a fresh SQLite database, and a stand-in for GitHub's sign-in. Never used in production.

    uv run python scripts/e2e_server.py        # http://127.0.0.1:8765

Sign in as GitHub user 42 "octocat" by finishing the OAuth flow with the code "user-42-octocat":
GET /auth/github/login (keeps the state cookie), then
GET /auth/github/callback?code=user-42-octocat&state=<state from the login redirect>.
"""

import os
import sys
import tempfile
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from alembic import command
from alembic.config import Config
from fastapi import FastAPI

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

DB = Path(tempfile.mkdtemp(prefix="scissor-e2e-")) / "e2e.sqlite"
os.environ.update(
    DATABASE_URL=f"sqlite:///{DB}",
    REDIS_URL="",
    GITHUB_CLIENT_ID="e2e-client",
    GITHUB_CLIENT_SECRET="e2e-secret",
    SECRET_KEY="e2e-secret-key",
    RATE_LIMIT_CREATE="1000/minute",
    RATE_LIMIT_CREATE_USER="1000/minute",
    RATE_LIMIT_MANAGE="1000/minute",
    RATE_LIMIT_QR="1000/minute",
)

from app.main import app  # noqa: E402
from app.services.auth import GitHubProfile, SignInFailed  # noqa: E402


class FakeGitHub:
    """A code like "user-42-octocat" signs in GitHub user 42, login "octocat"."""

    async def fetch_profile(self, code: str, redirect_uri: str) -> GitHubProfile:
        if not code.startswith("user-"):
            raise SignInFailed("GitHub didn't accept the sign-in; please try again")
        _, github_id, login = code.split("-", 2)
        return GitHubProfile(id=int(github_id), login=login, name=login.title(), avatar_url=None)


def main() -> None:
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", os.environ["DATABASE_URL"])
    command.upgrade(config, "head")

    original = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        async with original(application):
            application.state.github = FakeGitHub()
            print("e2e server ready", flush=True)  # what lighthouserc.json waits for
            yield

    app.router.lifespan_context = lifespan
    uvicorn.run(
        app, host="127.0.0.1", port=int(os.environ.get("PORT", "8765")), log_level="warning"
    )


if __name__ == "__main__":
    main()
