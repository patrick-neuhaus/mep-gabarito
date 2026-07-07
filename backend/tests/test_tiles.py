from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.db import get_session
from app.main import _axis_starts, app
from app.models import Tile


def _item(**overrides):
    item = {
        "id": "item-1",
        "text": "I-25x25",
        "type": "rectangular",
        "cor": "blue",
        "categoria": None,
        "ambiguous": False,
        "status": "confirmado",
        "bbox_2d": [388, 252, 417, 301],
    }
    item.update(overrides)
    return item


class FakeScalarResult:
    def __init__(self, value):
        self._value = value

    def one_or_none(self):
        return self._value


class FakeSession:
    def __init__(self, tile):
        self._tile = tile
        self.committed = False
        self.refreshed = False

    def scalars(self, _stmt):
        return FakeScalarResult(self._tile)

    def commit(self):
        self.committed = True

    def refresh(self, _model):
        self.refreshed = True


def _make_tile():
    return Tile(
        id=uuid4(),
        dataset_id=uuid4(),
        row=1,
        col=0,
        image_width=1200,
        image_height=1200,
        image_png=b"",
        gabarito_items=[_item()],
        ia_items=None,
    )


def test_patch_tile_gabarito_overwrites_items():
    tile = _make_tile()
    captured = {}

    def override_get_session():
        session = FakeSession(tile)
        captured["session"] = session
        yield session

    app.dependency_overrides[get_session] = override_get_session
    try:
        client = TestClient(app)
        new_items = [_item(id="d1", text="I-30x30", status="corrigido", bbox_2d=[100, 100, 200, 200])]
        response = client.patch(
            "/datasets/Amazon/tiles/1/0/gabarito",
            json={"gabarito_items": new_items},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert len(body["gabarito_items"]) == 1
    assert body["gabarito_items"][0]["text"] == "I-30x30"
    assert body["gabarito_items"][0]["status"] == "corrigido"
    # Contrato de coordenada: bbox canonico em floats normalizados 0-1000.
    assert body["gabarito_items"][0]["bbox_2d"] == [100.0, 100.0, 200.0, 200.0]
    assert body["ia_items"] is None

    session = captured["session"]
    assert session.committed is True
    assert session.refreshed is True
    # A lista foi sobrescrita in-place no tile.
    assert tile.gabarito_items[0]["text"] == "I-30x30"


def test_patch_tile_gabarito_404_when_tile_missing():
    def override_get_session():
        yield FakeSession(None)

    app.dependency_overrides[get_session] = override_get_session
    try:
        client = TestClient(app)
        response = client.patch(
            "/datasets/Amazon/tiles/9/9/gabarito",
            json={"gabarito_items": []},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 404


def test_patch_tile_gabarito_drops_invalid_bbox():
    tile = _make_tile()

    def override_get_session():
        yield FakeSession(tile)

    app.dependency_overrides[get_session] = override_get_session
    try:
        client = TestClient(app)
        payload = {
            "gabarito_items": [
                _item(id="ok", bbox_2d=[10, 10, 20, 20]),
                _item(id="bad", bbox_2d=[0, 10, 1001, 20]),  # fora de 0-1000 -> ignorado
            ]
        }
        response = client.patch("/datasets/Amazon/tiles/1/0/gabarito", json=payload)
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    # Item invalido cai fora (parse_items tolerante), o valido persiste.
    assert len(body["gabarito_items"]) == 1
    assert body["gabarito_items"][0]["id"] == "ok"


@pytest.mark.parametrize(
    ("dim", "tile_side", "overlap"),
    [
        (499, 500, 100),
        (500, 500, 100),
        (501, 500, 100),
        (1375, 500, 100),
        (1301, 500, 100),
    ],
)
def test_axis_starts_cover_full_dimension_without_out_of_bounds(dim, tile_side, overlap):
    starts = _axis_starts(dim, tile_side, overlap)
    stride = tile_side - overlap

    assert starts[0] == 0
    assert starts == sorted(set(starts))

    covered = [False] * dim
    for start in starts:
        width = min(tile_side, dim - start)
        assert start >= 0
        assert width > 0
        assert start + width <= dim
        for pixel in range(start, start + width):
            covered[pixel] = True

    assert all(covered)

    for left, right in zip(starts, starts[1:]):
        advance = right - left
        assert advance > 0
        # ponytail: o fechamento final pode ser menor que stride para nao deixar faixa descoberta.
        if right + tile_side < dim:
            assert advance == stride
