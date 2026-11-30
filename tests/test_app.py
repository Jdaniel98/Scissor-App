"""The pages (the frontend's static export, here a fixture in tests/web) and the redirect."""

from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.models import URL, Click
from app.services import links as link_service
from app.services.links import CODE_LENGTH, generate_code, is_valid_custom_code


def create(client, url="https://example.com/a/long/path", code=None):
    body = {"url": url}
    if code is not None:
        body["code"] = code
    return client.post("/api/v1/links", json=body)


def title(response) -> str:
    return response.text.split("<title>")[1].split("</title>")[0]


# -- pages ---------------------------------------------------------------------------------


def test_pages_are_served_from_the_export(client):
    for path, page in [("/", "index"), ("/links", "links"), ("/links/anything", "links/_")]:
        response = client.get(path)
        assert response.status_code == 200, path
        assert response.headers["content-type"].startswith("text/html")
        assert title(response) == f"fixture:{page}", path
        assert response.headers["cache-control"] == "no-cache"
        assert response.headers["x-frame-options"] == "DENY"
        head = client.head(path)
        assert head.status_code == 200 and head.content == b"", path


def test_old_addresses_redirect(client):
    assert client.get("/account").headers["location"] == "/links"
    old = client.get("/analytics/launch-day")
    assert old.status_code == 308
    assert old.headers["location"] == "/links/launch-day"


def test_export_files_are_served_but_never_html(client):
    for path in ["/icon.svg", "/index.txt", "/links/_/__next._tree.txt"]:
        assert client.get(path).status_code == 200, path
    # .html files only answer through their routes, with the right status code.
    for path in ["/gone.html", "/404.html", "/links/_.html", "/missing.txt", "/a/b/c"]:
        response = client.get(path)
        assert response.status_code == 404, path
        assert title(response) == "fixture:404", path


def test_export_files_cannot_escape_the_export(client):
    for path in ["/..%2Fapp%2Fmain.py", "/links/..%2F..%2Fpyproject.toml", "/%2e%2e/README.md"]:
        assert client.get(path).status_code == 404, path


def test_hashed_assets_are_cached_forever(client):
    response = client.get("/_next/static/chunks/app.js")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert client.get("/_next/static/chunks/nope.js").status_code == 404


def test_unknown_api_paths_stay_json(client):
    response = client.get("/api/v1/nothing-here")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


def test_missing_build_says_how_to_build_it(client, monkeypatch, tmp_path):
    monkeypatch.setattr(get_settings(), "web_dir", str(tmp_path))
    home = client.get("/")
    assert home.status_code == 503
    assert "npm run build" in home.text
    assert client.get("/nope123").status_code == 404


# -- the redirect --------------------------------------------------------------------------


def test_link_redirects_and_counts_clicks(client):
    assert create(client, code="docs-link").status_code == 201
    redirect = client.get("/docs-link")
    assert redirect.status_code == 302
    assert redirect.headers["location"] == "https://example.com/a/long/path"


def test_generated_code_shape(client):
    code = generate_code()
    assert len(code) == CODE_LENGTH and code.isalnum()
    assert len(create(client).json()["code"]) == CODE_LENGTH


def test_generated_code_retries_on_collision(client, monkeypatch):
    create(client, code="abcdef")
    codes = iter(["abcdef", "ghijkl"])
    monkeypatch.setattr(link_service, "generate_code", lambda: next(codes))
    assert create(client).json()["code"] == "ghijkl"


def test_gives_up_when_no_free_code(client, monkeypatch):
    create(client, code="same00")
    monkeypatch.setattr(link_service, "generate_code", lambda: "same00")
    response = create(client)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "no_free_code"


def test_reserved_and_malformed_custom_links_rejected(client):
    reserved = ["urls", "analytics", "api", "links", "gone", "_next", "index", "404"]
    for bad in [*reserved, "a", "has/slash", "has.dot", "x" * 33]:
        assert create(client, code=bad).status_code == 400, bad
    assert not is_valid_custom_code("LINKS")
    assert is_valid_custom_code("my_link-1")


def test_clicks_are_counted_per_link(client, sync_engine):
    create(client, url="https://example.com/one", code="one")
    create(client, url="https://example.com/two", code="two")
    for _ in range(3):
        client.get("/one")
    client.get("/two")
    with Session(sync_engine) as db:
        counts = dict(db.execute(select(URL.short_url, URL.clicks)).all())  # type: ignore[arg-type]
    assert counts == {"one": 3, "two": 1}


def test_concurrent_clicks_are_all_counted(client, sync_engine):
    create(client, code="busy")
    with ThreadPoolExecutor(max_workers=8) as pool:
        statuses = list(pool.map(lambda _: client.get("/busy").status_code, range(40)))
    assert statuses == [302] * 40

    with Session(sync_engine) as db:
        link = db.scalars(select(URL).where(URL.short_url == "busy")).one()
        events = db.scalar(select(func.count()).select_from(Click).where(Click.url_id == link.id))
    assert link.clicks == 40
    assert events == 40


def test_head_redirects_without_counting(client, sync_engine):
    create(client, code="peek")
    response = client.head("/peek")
    assert response.status_code == 302
    assert response.headers["location"] == "https://example.com/a/long/path"
    with Session(sync_engine) as db:
        assert db.scalars(select(URL.clicks).where(URL.short_url == "peek")).one() == 0


def test_unknown_link_is_the_not_found_page(client):
    response = client.get("/nope123")
    assert response.status_code == 404
    assert title(response) == "fixture:404"
    assert client.head("/nope123").status_code == 404
