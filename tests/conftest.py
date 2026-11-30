import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine

ROOT = Path(__file__).resolve().parent.parent

# Point the app at throwaway stores before it is imported. TEST_DATABASE_URL runs the suite
# on Postgres and TEST_REDIS_URL on Redis (CI does both); otherwise SQLite and memory.
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "sqlite:///./test_scissors.sqlite")
TEST_REDIS_URL = os.environ.get("TEST_REDIS_URL", "")
os.environ["DATABASE_URL"] = TEST_DATABASE_URL
os.environ["REDIS_URL"] = TEST_REDIS_URL
# Generous limits so ordinary tests never trip them; rate-limit tests lower them.
os.environ["RATE_LIMIT_CREATE"] = "1000/minute"
os.environ["RATE_LIMIT_CREATE_USER"] = "1000/minute"
os.environ["RATE_LIMIT_MANAGE"] = "1000/minute"
os.environ["RATE_LIMIT_QR"] = "1000/minute"
os.environ["GITHUB_CLIENT_ID"] = "test-client-id"
os.environ["GITHUB_CLIENT_SECRET"] = "test-client-secret"
os.environ["SECRET_KEY"] = "test-secret-key"
# A stand-in for the frontend's static export, so these tests don't need a Node build.
os.environ["WEB_DIR"] = str(ROOT / "tests" / "web")

from app.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services.auth import SESSION_COOKIE, GitHubProfile, SignInFailed  # noqa: E402


class FakeGitHub:
    """Stands in for GitHub. A code like "user-42-octocat" signs in GitHub user 42."""

    async def fetch_profile(self, code: str, redirect_uri: str) -> GitHubProfile:
        if not code.startswith("user-"):
            raise SignInFailed("GitHub didn't accept the sign-in; please try again")
        _, github_id, login = code.split("-", 2)
        return GitHubProfile(
            id=int(github_id),
            login=login,
            name=login.title(),
            avatar_url=f"https://avatars.example/{github_id}",
        )


def alembic_config() -> Config:
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", get_settings().database_url)
    return config


@pytest.fixture()
def migrated_db() -> Iterator[Config]:
    """A database built by the migrations, exactly as production gets it."""
    config = alembic_config()
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    yield config
    command.downgrade(config, "base")


@pytest.fixture()
def sync_engine(migrated_db: Config) -> Iterator[Engine]:
    """A plain synchronous engine for tests to inspect the database directly."""
    engine = create_engine(get_settings().database_url)
    yield engine
    engine.dispose()


@pytest.fixture()
def client(migrated_db: Config) -> Iterator[TestClient]:
    with TestClient(app, follow_redirects=False) as test_client:
        # Redis outlives a test; start every test with an empty cache and fresh limits.
        test_client.portal.call(app.state.cache.clear)  # type: ignore[union-attr]
        test_client.portal.call(app.state.limiter.reset)  # type: ignore[union-attr]
        app.state.github = FakeGitHub()
        yield test_client


def sign_in(client: TestClient, github_id: int, login: str) -> str:
    """Go through the GitHub sign-in flow; return the session token and sign the client out.

    Use `as_user(client, token)` to act as that user, `as_user(client, None)` for anonymous.
    """
    client.cookies.clear()
    start = client.get("/auth/github/login", params={"next": "/links"})
    assert start.status_code == 303, start.text
    state = start.headers["location"].split("state=")[1].split("&")[0]
    done = client.get(
        "/auth/github/callback", params={"code": f"user-{github_id}-{login}", "state": state}
    )
    assert done.status_code == 303, done.text
    token = client.cookies.get(SESSION_COOKIE)
    assert token
    client.cookies.clear()
    return token


def as_user(client: TestClient, token: str | None) -> TestClient:
    client.cookies.clear()
    if token:
        client.cookies.set(SESSION_COOKIE, token)
    return client


def pytest_sessionfinish(session: pytest.Session, exitstatus: int) -> None:
    if TEST_DATABASE_URL.startswith("sqlite"):
        for suffix in ("", "-wal", "-shm"):
            Path(f"test_scissors.sqlite{suffix}").unlink(missing_ok=True)
