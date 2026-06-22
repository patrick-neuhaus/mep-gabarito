from uuid import UUID

from fastapi.testclient import TestClient

from app.db import get_session
from app.main import app


def _item(**overrides):
    item = {
        "id": "item-1",
        "text": "I-25x25",
        "type": "rectangular",
        "cor": "blue",
        "categoria": None,
        "ambiguous": False,
        "status": "ia",
        "bbox_2d": [388, 252, 417, 301],
    }
    item.update(overrides)
    return item


def _payload(**overrides):
    payload = {
        "image_name": "Pedaco Amazon 14P.png",
        "image_width": 1900,
        "image_height": 839,
        "model_id": "gemini-3.5-flash",
        "source_items": [_item()],
        "edited_items": [_item(status="confirmado")],
    }
    payload.update(overrides)
    return payload


class FakeSession:
    def __init__(self):
        self.added = []
        self.committed = False
        self.refreshed = False

    def add(self, model):
        self.added.append(model)

    def commit(self):
        self.committed = True

    def refresh(self, model):
        self.refreshed = True


def test_post_gabaritos_persists_and_returns_id():
    captured = {}

    def override_get_session():
        session = FakeSession()
        captured["session"] = session
        yield session

    app.dependency_overrides[get_session] = override_get_session
    try:
        client = TestClient(app)
        response = client.post("/gabaritos", json=_payload())
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 201
    response_body = response.json()
    UUID(response_body["id"])

    session = captured["session"]
    assert session.committed is True
    assert session.refreshed is True
    assert len(session.added) == 1
    persisted = session.added[0]
    assert str(persisted.id) == response_body["id"]
    assert persisted.image_name == "Pedaco Amazon 14P.png"
    assert persisted.image_width == 1900
    assert persisted.image_height == 839
    assert persisted.model_id == "gemini-3.5-flash"
    assert persisted.status == "fechado"
    assert persisted.source_items[0]["bbox_2d"] == [388.0, 252.0, 417.0, 301.0]
    assert persisted.edited_items[0]["status"] == "confirmado"


def test_post_gabaritos_rejects_invalid_bbox():
    client = TestClient(app)
    payload = _payload(edited_items=[_item(bbox_2d=[0, 10, 1001, 20])])

    response = client.post("/gabaritos", json=payload)

    assert response.status_code == 422
