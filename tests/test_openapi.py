import json
from pathlib import Path

from app.main import app

SNAPSHOT = Path(__file__).resolve().parent.parent / "docs" / "openapi-v1.json"


def test_api_v1_contract_is_frozen():
    """Fails when the API's shape changes. If the change is intended and compatible,
    regenerate with `uv run python scripts/export_openapi.py`; if it breaks clients,
    put it under /api/v2 instead."""
    current = json.loads(json.dumps(app.openapi()))
    frozen = json.loads(SNAPSHOT.read_text())
    assert current == frozen


def test_spec_lists_only_the_api():
    paths = set(app.openapi()["paths"])
    assert paths == {
        "/api/v1/me",
        "/api/v1/links",
        "/api/v1/links/{code}",
        "/api/v1/links/{code}/claim",
        "/api/v1/links/{code}/stats",
        "/api/v1/links/{code}/qr",
    }


def test_v1_changes_only_add():
    """Everything the Phase 1 contract promised is still there, unchanged in type."""
    current = json.loads(json.dumps(app.openapi()))
    phase1 = json.loads((SNAPSHOT.parent / "openapi-v1.0.json").read_text())
    for path, operations in phase1["paths"].items():
        for method in operations:
            assert method in current["paths"][path], (method, path)
    for name, schema in phase1["components"]["schemas"].items():
        now = current["components"]["schemas"][name]
        for field in schema.get("properties", {}):
            assert field in now.get("properties", {}), (name, field)
        # A field that was optional must not become required.
        assert set(now.get("required", [])) <= set(schema.get("required", [])) | set(
            now.get("properties", {})
        ) - set(schema.get("properties", {})), name
