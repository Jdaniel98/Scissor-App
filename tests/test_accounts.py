"""Sign-in, sessions, ownership, and the Phase 2 gate: accounts can't reach each other's links."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.models import URL, AuthSession, User
from app.main import app
from app.routers import url as url_routes
from tests.conftest import as_user, sign_in


def create(client, url="https://example.com/page", code=None):
    body = {"url": url}
    if code is not None:
        body["code"] = code
    return client.post("/api/v1/links", json=body)


def key(edit_key):
    return {"Authorization": f"Bearer {edit_key}"}


def error_code(response):
    return response.json()["error"]["code"]


# -- signing in and out --------------------------------------------------------------------


def test_sign_in_with_github(client, sync_engine):
    start = client.get("/auth/github/login", params={"next": "/account"})
    assert start.status_code == 303
    location = start.headers["location"]
    assert location.startswith("https://github.com/login/oauth/authorize?")
    assert "client_id=test-client-id" in location
    assert "redirect_uri=http%3A%2F%2Ftestserver%2Fauth%2Fgithub%2Fcallback" in location

    token = sign_in(client, 101, "ada")
    as_user(client, token)
    me = client.get("/api/v1/me").json()
    assert me["login"] == "ada" and me["name"] == "Ada"
    assert "Your links" in client.get("/account").text

    with Session(sync_engine) as db:
        user = db.scalars(select(User)).one()
        session = db.scalars(select(AuthSession)).one()
    assert user.github_id == 101
    assert token not in session.token_hash  # only the hash is stored


def test_signing_in_again_updates_the_profile(client, sync_engine):
    sign_in(client, 101, "ada")
    sign_in(client, 101, "ada-renamed")
    with Session(sync_engine) as db:
        users = db.scalars(select(User)).all()
    assert [u.login for u in users] == ["ada-renamed"]


def test_session_cookie_is_httponly_and_lax(client):
    start = client.get("/auth/github/login")
    state = start.headers["location"].split("state=")[1].split("&")[0]
    done = client.get("/auth/github/callback", params={"code": "user-5-eve", "state": state})
    cookie = next(c for c in done.headers.get_list("set-cookie") if "scissor_session=" in c)
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie or "samesite=lax" in cookie.lower()


@pytest.mark.parametrize(
    ("params", "set_cookie"),
    [
        ({"code": "user-1-x", "state": "forged"}, True),  # state doesn't match
        ({"code": "user-1-x", "state": "anything"}, False),  # no state cookie
        ({"code": "bad", "state": None}, True),  # GitHub refuses the code
        ({"error": "access_denied", "state": None}, True),  # user cancelled on GitHub
    ],
)
def test_failed_sign_ins_are_refused(client, params, set_cookie):
    start = client.get("/auth/github/login")
    state = start.headers["location"].split("state=")[1].split("&")[0]
    if not set_cookie:
        client.cookies.clear()
    params = {k: (state if v is None else v) for k, v in params.items()}
    response = client.get("/auth/github/callback", params=params)
    assert response.status_code == 400
    assert 'role="alert"' in response.text
    assert client.cookies.get("scissor_session") is None


def test_next_only_allows_paths_on_this_site(client):
    for evil in ["//evil.example", "https://evil.example/", "/\\evil.example"]:
        start = client.get("/auth/github/login", params={"next": evil})
        state = start.headers["location"].split("state=")[1].split("&")[0]
        done = client.get("/auth/github/callback", params={"code": "user-9-z", "state": state})
        assert done.headers["location"] == "/account", evil


def test_sign_in_off_when_not_configured(client):
    app.state.github = None
    response = client.get("/auth/github/login")
    assert response.status_code == 503
    assert "set up on this server" in response.text
    assert "Sign in with GitHub" not in response.text


def test_sign_out_ends_the_session(client):
    token = sign_in(client, 7, "grace")
    as_user(client, token)
    assert client.get("/api/v1/me").status_code == 200
    assert client.post("/auth/logout").status_code == 303

    as_user(client, token)  # the old token no longer works
    assert error_code(client.get("/api/v1/me")) == "sign_in_required"


def test_expired_session_is_ignored(client, sync_engine):
    token = sign_in(client, 7, "grace")
    with Session(sync_engine) as db:
        db.execute(update(AuthSession).values(expires_at=datetime.now(timezone.utc) - timedelta(1)))
        db.commit()
    as_user(client, token)
    assert client.get("/api/v1/me").status_code == 401


# -- owned and anonymous links -------------------------------------------------------------


def test_signed_in_links_are_owned_and_dont_expire(client):
    as_user(client, sign_in(client, 1, "ada"))
    body = create(client, code="mine").json()
    assert body["expires_at"] is None
    assert body["edit_key"]  # still issued, for scripts that don't sign in


def test_anonymous_links_expire_in_30_days(client):
    as_user(client, None)
    body = create(client, code="anon").json()
    # Python 3.10's fromisoformat doesn't accept a trailing "Z".
    expires = datetime.fromisoformat(body["expires_at"].replace("Z", "+00:00"))
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    delta = expires - datetime.now(timezone.utc)
    assert timedelta(days=29, hours=23) < delta <= timedelta(days=30)


def test_html_form_saves_to_your_account(client):
    as_user(client, sign_in(client, 1, "ada"))
    page = client.post("/shorten", data={"long_url": "https://example.com", "custom_url": "form1"})
    assert "Saved to" in page.text
    assert [i["code"] for i in client.get("/api/v1/links").json()["items"]] == ["form1"]

    as_user(client, None)
    page = client.post("/shorten", data={"long_url": "https://example.com", "custom_url": "form2"})
    assert "stops working on" in page.text


def test_list_search_sort_and_pages(client):
    as_user(client, sign_in(client, 1, "ada"))
    for code, url in [
        ("alpha", "https://a.example/"),
        ("beta", "https://b.example/"),
        ("gamma", "https://a.example/x"),
    ]:
        create(client, url=url, code=code)
    for _ in range(3):
        client.get("/beta")

    newest = client.get("/api/v1/links").json()
    assert [i["code"] for i in newest["items"]] == ["gamma", "beta", "alpha"]
    assert newest["total"] == 3

    found = client.get("/api/v1/links", params={"q": "A.EXAMPLE"}).json()
    assert {i["code"] for i in found["items"]} == {"alpha", "gamma"}

    top = client.get("/api/v1/links", params={"sort": "-clicks"}).json()
    assert top["items"][0]["code"] == "beta" and top["items"][0]["clicks"] == 3

    page = client.get("/api/v1/links", params={"limit": 2, "offset": 2}).json()
    assert [i["code"] for i in page["items"]] == ["alpha"] and page["total"] == 3

    assert client.get("/api/v1/links", params={"limit": 101}).status_code == 422


def test_listing_needs_sign_in(client):
    as_user(client, None)
    assert error_code(client.get("/api/v1/links")) == "sign_in_required"
    assert "Sign in with GitHub" in client.get("/account").text


# -- claiming ------------------------------------------------------------------------------


def test_claim_moves_an_anonymous_link_into_your_account(client):
    as_user(client, None)
    edit_key = create(client, code="stray").json()["edit_key"]

    as_user(client, sign_in(client, 1, "ada"))
    assert error_code(client.post("/api/v1/links/stray/claim")) == "edit_key_required"
    assert error_code(client.post("/api/v1/links/stray/claim", headers=key("wrong"))) == (
        "edit_key_invalid"
    )
    claimed = client.post("/api/v1/links/stray/claim", headers=key(edit_key))
    assert claimed.status_code == 200
    assert claimed.json()["expires_at"] is None
    assert [i["code"] for i in client.get("/api/v1/links").json()["items"]] == ["stray"]
    # Claiming again is harmless.
    assert client.post("/api/v1/links/stray/claim", headers=key(edit_key)).status_code == 200


def test_claim_needs_sign_in_and_an_unowned_link(client):
    as_user(client, sign_in(client, 1, "ada"))
    edit_key = create(client, code="adas").json()["edit_key"]

    as_user(client, None)
    assert error_code(client.post("/api/v1/links/adas/claim", headers=key(edit_key))) == (
        "sign_in_required"
    )
    as_user(client, sign_in(client, 2, "bob"))
    assert error_code(client.post("/api/v1/links/adas/claim", headers=key(edit_key))) == (
        "already_owned"
    )


# -- disabling and expiry ------------------------------------------------------------------


def test_disable_and_enable(client):
    as_user(client, sign_in(client, 1, "ada"))
    create(client, code="pause")
    assert client.get("/pause").status_code == 302  # now cached

    off = client.patch("/api/v1/links/pause", json={"disabled": True})
    assert off.json()["disabled"] is True
    gone = client.get("/pause")
    assert gone.status_code == 410
    assert "no longer available" in gone.text

    client.patch("/api/v1/links/pause", json={"disabled": False})
    assert client.get("/pause").status_code == 302


def test_expiry_set_cleared_and_enforced(client, monkeypatch):
    as_user(client, sign_in(client, 1, "ada"))
    create(client, code="timed")
    soon = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()

    assert client.patch("/api/v1/links/timed", json={"expires_at": soon}).status_code == 200
    assert client.get("/timed").status_code == 302

    later = datetime.now(timezone.utc).timestamp() + 7200
    monkeypatch.setattr(url_routes.time, "time", lambda: later)
    assert client.get("/timed").status_code == 410  # even from the cache

    cleared = client.patch("/api/v1/links/timed", json={"expires_at": None})
    assert cleared.json()["expires_at"] is None
    assert client.get("/timed").status_code == 302

    past = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    assert error_code(client.patch("/api/v1/links/timed", json={"expires_at": past})) == (
        "invalid_expiry"
    )


def test_patch_leaves_unsent_fields_alone(client):
    as_user(client, sign_in(client, 1, "ada"))
    create(client, code="keep")
    soon = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    client.patch("/api/v1/links/keep", json={"expires_at": soon, "disabled": True})
    body = client.patch("/api/v1/links/keep", json={"url": "https://example.org/"}).json()
    assert body["url"] == "https://example.org/"
    assert body["disabled"] is True and body["expires_at"] is not None


# -- the gate: two accounts can't reach each other's links --------------------------------


def test_accounts_cannot_see_or_change_each_others_links(client, sync_engine):
    ada = sign_in(client, 1, "ada")
    bob = sign_in(client, 2, "bob")

    as_user(client, ada)
    ada_key = create(client, url="https://ada.example/secret", code="ada-link").json()["edit_key"]
    client.get("/ada-link")
    as_user(client, bob)
    create(client, url="https://bob.example/", code="bob-link")

    # Bob, signed in, without Ada's key:
    as_user(client, bob)
    listed = client.get("/api/v1/links").json()
    assert [i["code"] for i in listed["items"]] == ["bob-link"] and listed["total"] == 1
    assert client.get("/api/v1/links", params={"q": "ada"}).json()["total"] == 0
    for method, path, body in [
        ("PATCH", "/api/v1/links/ada-link", {"url": "https://bob.example/hijack"}),
        ("PATCH", "/api/v1/links/ada-link", {"disabled": True}),
        ("DELETE", "/api/v1/links/ada-link", None),
        ("GET", "/api/v1/links/ada-link/stats", None),
    ]:
        response = client.request(method, path, json=body)
        assert response.status_code == 403 and error_code(response) == "forbidden", path
    assert error_code(client.post("/api/v1/links/ada-link/claim")) == "already_owned"
    assert client.get("/analytics/ada-link").status_code == 404
    assert "ada-link" not in client.get("/account").text
    assert client.get("/api/v1/me").json()["login"] == "bob"

    # Nobody signed in, without a key:
    as_user(client, None)
    assert client.get("/api/v1/links").status_code == 401
    assert error_code(client.patch("/api/v1/links/ada-link", json={"disabled": True})) == (
        "edit_key_required"
    )
    assert client.get("/analytics/ada-link").status_code == 404

    # Ada's link is untouched, and still fully hers.
    with Session(sync_engine) as db:
        link = db.scalars(select(URL).where(URL.short_url == "ada-link")).one()
        assert link.long_url == "https://ada.example/secret" and not link.disabled
    as_user(client, ada)
    assert client.get("/api/v1/links/ada-link/stats").json()["total_clicks"] == 1
    assert client.get("/analytics/ada-link").status_code == 200
    assert client.delete("/api/v1/links/ada-link").status_code == 204

    # The edit key is a deliberate second way in: whoever holds it can manage the link.
    as_user(client, bob)
    shared_key = create(client, code="shared").json()["edit_key"]
    as_user(client, ada)
    assert client.get("/api/v1/links/shared/stats", headers=key(shared_key)).status_code == 200
    assert error_code(client.get("/api/v1/links/shared/stats", headers=key(ada_key))) == (
        "edit_key_invalid"
    )


# -- cross-site protection -----------------------------------------------------------------


def test_cookie_writes_from_other_sites_are_refused(client):
    as_user(client, sign_in(client, 1, "ada"))
    evil = {"Origin": "https://evil.example"}
    refused = client.post("/api/v1/links", json={"url": "https://e.example"}, headers=evil)
    assert refused.status_code == 403 and error_code(refused) == "cross_site_request"
    assert client.post("/auth/logout", headers=evil).status_code == 403
    assert client.get("/api/v1/me").status_code == 200  # still signed in

    same = {"Origin": "http://testserver"}
    assert (
        client.post("/api/v1/links", json={"url": "https://e.example"}, headers=same).status_code
        == 201
    )


def test_trusted_origins_setting(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "trusted_origins", "https://scissor.vercel.app/")
    as_user(client, sign_in(client, 1, "ada"))
    ok = client.post(
        "/api/v1/links",
        json={"url": "https://e.example"},
        headers={"Origin": "https://scissor.vercel.app"},
    )
    assert ok.status_code == 201


def test_anonymous_requests_from_other_sites_are_fine(client):
    as_user(client, None)
    response = client.post(
        "/api/v1/links", json={"url": "https://e.example"}, headers={"Origin": "https://x.example"}
    )
    assert response.status_code == 201


# -- rate limits per account ---------------------------------------------------------------


def test_signed_in_users_have_their_own_budget(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "rate_limit_create_user", "2/minute")
    ada, bob = sign_in(client, 1, "ada"), sign_in(client, 2, "bob")
    as_user(client, ada)
    assert [create(client).status_code for _ in range(3)] == [201, 201, 429]
    as_user(client, bob)  # same IP, separate budget
    assert create(client).status_code == 201
