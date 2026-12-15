import os

os.environ.setdefault("APP_SECRET_KEY", "test-secret-key-with-at-least-thirty-two-chars")

from fastapi.testclient import TestClient

from app.main import app


def test_live_probe_does_not_require_database_or_redis() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "alive"}
