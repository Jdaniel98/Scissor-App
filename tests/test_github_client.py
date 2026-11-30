"""The real GitHub client, against a mocked network."""

import asyncio

import httpx
import pytest

from app.services.auth import (
    GITHUB_TOKEN_URL,
    GITHUB_USER_URL,
    HttpGitHubClient,
    SignInFailed,
    SignInUnavailable,
)


def client_with(handler):
    return HttpGitHubClient("id", "secret", transport=httpx.MockTransport(handler))


def test_exchanges_the_code_and_reads_the_profile():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == GITHUB_TOKEN_URL:
            seen["form"] = dict(httpx.QueryParams(request.content.decode()))
            return httpx.Response(200, json={"access_token": "gho_test"})
        assert str(request.url) == GITHUB_USER_URL
        seen["auth"] = request.headers["authorization"]
        return httpx.Response(
            200, json={"id": 42, "login": "octocat", "name": None, "avatar_url": "https://a/42"}
        )

    profile = asyncio.run(client_with(handler).fetch_profile("the-code", "https://x/cb"))
    assert (profile.id, profile.login, profile.name) == (42, "octocat", None)
    assert seen["form"] == {
        "client_id": "id",
        "client_secret": "secret",
        "code": "the-code",
        "redirect_uri": "https://x/cb",
    }
    assert seen["auth"] == "Bearer gho_test"


def test_refused_code():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"error": "bad_verification_code"})

    with pytest.raises(SignInFailed):
        asyncio.run(client_with(handler).fetch_profile("old-code", "https://x/cb"))


def test_github_unreachable():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    with pytest.raises(SignInUnavailable):
        asyncio.run(client_with(handler).fetch_profile("code", "https://x/cb"))
