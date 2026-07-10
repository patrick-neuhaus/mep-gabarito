import io
from uuid import uuid4

from fastapi.testclient import TestClient
from PIL import Image

from app.db import get_session
from app.export_png import collect_tile_boxes, dedup_export_boxes
from app.main import app
from app.models import Dataset, Tile


def _png(width=120, height=80, color=(90, 90, 90)):
    output = io.BytesIO()
    Image.new("RGB", (width, height), color).save(output, format="PNG")
    return output.getvalue()


def _item(tag, bbox, item_type="rectangular"):
    return {
        "id": tag,
        "text": tag,
        "type": item_type,
        "cor": "blue",
        "categoria": None,
        "ambiguous": False,
        "status": "confirmado",
        "bbox_2d": bbox,
    }


def _tile(row, col, offset_x, offset_y, width, height, items):
    return Tile(
        id=uuid4(),
        dataset_id=uuid4(),
        row=row,
        col=col,
        offset_x=offset_x,
        offset_y=offset_y,
        image_width=width,
        image_height=height,
        image_png=_png(width, height),
        gabarito_items=items,
        ia_items=None,
    )


def test_dedup_merges_same_duct_truncated_across_neighbor_tiles():
    full = _tile(0, 0, 0, 0, 100, 100, [_item("A", [100, 100, 500, 800])])
    truncated = _tile(0, 1, 20, 0, 100, 100, [_item("B", [100, 200, 500, 600])])

    boxes = collect_tile_boxes([full, truncated])
    assert 0.4 < _iou_for_test(boxes[0], boxes[1]) < 0.6
    deduped = dedup_export_boxes(boxes)

    assert len(deduped) == 1
    assert deduped[0].tag == "A"


def test_dedup_keeps_distinct_ducts_when_overlap_is_low():
    left = _tile(0, 0, 0, 0, 100, 100, [_item("A", [100, 100, 400, 400])])
    right = _tile(0, 0, 0, 0, 100, 100, [_item("B", [100, 600, 400, 900])])

    boxes = collect_tile_boxes([left, right])
    assert _iou_for_test(boxes[0], boxes[1]) == 0
    deduped = dedup_export_boxes(boxes)

    assert len(deduped) == 2
    assert {box.tag for box in deduped} == {"A", "B"}


class FakeScalarResult:
    def __init__(self, value):
        self._value = value

    def one_or_none(self):
        return self._value

    def all(self):
        return self._value


class FakeSession:
    def __init__(self, dataset, tiles):
        self.dataset = dataset
        self.tiles = tiles
        self.calls = 0

    def scalars(self, _stmt):
        self.calls += 1
        if self.calls == 1:
            return FakeScalarResult(self.dataset)
        return FakeScalarResult(self.tiles)


def test_export_png_returns_source_dimensions_and_draws_deduped_boxes():
    dataset_id = uuid4()
    dataset = Dataset(
        id=dataset_id,
        name="sample",
        tile_w=100,
        tile_h=100,
        overlap=20,
        source_png=_png(),
    )
    tiles = [
        _tile(0, 0, 0, 0, 100, 80, [_item("A", [100, 100, 400, 400])]),
        _tile(0, 1, 10, 0, 80, 80, [_item("B", [100, 0, 400, 375])]),
        _tile(0, 1, 40, 0, 80, 80, [_item("C", [500, 250, 800, 625])]),
    ]
    for tile in tiles:
        tile.dataset_id = dataset_id

    def override_get_session():
        yield FakeSession(dataset, tiles)

    app.dependency_overrides[get_session] = override_get_session
    try:
        response = TestClient(app).get("/datasets/sample/export.png")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    image = Image.open(io.BytesIO(response.content))
    assert image.size == (120, 80)
    magenta_pixels = sum(
        1
        for red, green, blue in image.convert("RGB").getdata()
        if red > 220 and green < 40 and blue > 120
    )
    assert magenta_pixels > 0
    assert len(dedup_export_boxes(collect_tile_boxes(tiles))) == 2


def test_export_png_422_for_legacy_dataset_without_source_png():
    dataset = Dataset(
        id=uuid4(),
        name="legacy",
        tile_w=100,
        tile_h=100,
        overlap=20,
        source_png=None,
    )

    def override_get_session():
        yield FakeSession(dataset, [])

    app.dependency_overrides[get_session] = override_get_session
    try:
        response = TestClient(app).get("/datasets/legacy/export.png")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422
    assert response.json()["detail"] == "dataset nao criado via upload; source_png ausente"


def _iou_for_test(a, b):
    x0 = max(a.x0, b.x0)
    y0 = max(a.y0, b.y0)
    x1 = min(a.x1, b.x1)
    y1 = min(a.y1, b.y1)
    intersection = max(0.0, x1 - x0) * max(0.0, y1 - y0)
    union = a.area + b.area - intersection
    return 0.0 if union <= 0 else intersection / union
