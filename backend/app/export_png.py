from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from app.coords import norm_to_px
from app.models import Tile

EXPORT_BG_WHITE_BLEND = 0.60
EXPORT_BOX_COLOR = (255, 0, 170, 230)
EXPORT_BOX_OUTLINE = (24, 24, 24, 255)
EXPORT_BOX_WIDTH = 4
EXPORT_OUTLINE_WIDTH = 8
EXPORT_LABEL_PADDING = 3
EXPORT_LABEL_OFFSET = 4
DEDUP_IOU_THRESHOLD = 0.60
DEDUP_CONTAINMENT_THRESHOLD = 0.70


@dataclass(frozen=True)
class ExportBox:
    x0: float
    y0: float
    x1: float
    y1: float
    type: str
    tag: str
    ambiguous: bool

    @property
    def area(self) -> float:
        return max(0.0, self.x1 - self.x0) * max(0.0, self.y1 - self.y0)


def collect_tile_boxes(tiles: list[Tile]) -> list[ExportBox]:
    boxes: list[ExportBox] = []
    for tile in tiles:
        for item in tile.gabarito_items:
            box = _tile_item_to_export_box(tile, item)
            if box is not None:
                boxes.append(box)
    return boxes


def dedup_export_boxes(boxes: list[ExportBox]) -> list[ExportBox]:
    accepted: list[ExportBox] = []
    # ponytail: O(n^2) greedy; spatial hash por celula so se a planta ficar densa.
    for candidate in sorted(boxes, key=lambda box: box.area, reverse=True):
        for index, existing in enumerate(accepted):
            if not _should_merge(candidate, existing):
                continue
            accepted[index] = _merge_boxes(existing, candidate)
            break
        else:
            accepted.append(candidate)
    return accepted


def render_export_png(source_png: bytes, boxes: list[ExportBox]) -> bytes:
    source = Image.open(io.BytesIO(source_png))
    source.load()
    background = source.convert("L").convert("RGBA")
    white = Image.new("RGBA", background.size, (255, 255, 255, 255))
    canvas = Image.blend(background, white, EXPORT_BG_WHITE_BLEND)
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.load_default()

    for box in boxes:
        rect = _rounded_rect(box)
        draw.rectangle(rect, outline=EXPORT_BOX_OUTLINE, width=EXPORT_OUTLINE_WIDTH)
        draw.rectangle(rect, outline=EXPORT_BOX_COLOR, width=EXPORT_BOX_WIDTH)
        _draw_label(draw, font, canvas.size, box)

    output = io.BytesIO()
    canvas.convert("RGB").save(output, format="PNG")
    return output.getvalue()


def _tile_item_to_export_box(tile: Tile, item: dict[str, Any]) -> ExportBox | None:
    bbox = item.get("bbox_2d")
    if not isinstance(bbox, list) or len(bbox) != 4:
        return None

    x0, y0, x1, y1 = norm_to_px(bbox, tile.image_width, tile.image_height)
    x0 += tile.offset_x
    x1 += tile.offset_x
    y0 += tile.offset_y
    y1 += tile.offset_y
    if x1 <= x0 or y1 <= y0:
        return None

    tag = item.get("text")
    box_type = item.get("type")
    return ExportBox(
        x0=x0,
        y0=y0,
        x1=x1,
        y1=y1,
        type=box_type if isinstance(box_type, str) else "rectangular",
        tag=tag if isinstance(tag, str) and tag else "sem-tag",
        ambiguous=bool(item.get("ambiguous")),
    )


def _should_merge(a: ExportBox, b: ExportBox) -> bool:
    if a.type != b.type:
        return False
    return _iou(a, b) >= DEDUP_IOU_THRESHOLD or _containment(a, b) >= DEDUP_CONTAINMENT_THRESHOLD


def _merge_boxes(a: ExportBox, b: ExportBox) -> ExportBox:
    if b.area > a.area:
        a, b = b, a
    if a.area == b.area and a.tag != b.tag:
        return ExportBox(a.x0, a.y0, a.x1, a.y1, a.type, a.tag, True)
    return a


def _iou(a: ExportBox, b: ExportBox) -> float:
    intersection = _intersection_area(a, b)
    union = a.area + b.area - intersection
    return 0.0 if union <= 0 else intersection / union


def _containment(a: ExportBox, b: ExportBox) -> float:
    smaller = min(a.area, b.area)
    return 0.0 if smaller <= 0 else _intersection_area(a, b) / smaller


def _intersection_area(a: ExportBox, b: ExportBox) -> float:
    x0 = max(a.x0, b.x0)
    y0 = max(a.y0, b.y0)
    x1 = min(a.x1, b.x1)
    y1 = min(a.y1, b.y1)
    return max(0.0, x1 - x0) * max(0.0, y1 - y0)


def _rounded_rect(box: ExportBox) -> tuple[int, int, int, int]:
    return (round(box.x0), round(box.y0), round(box.x1), round(box.y1))


def _draw_label(
    draw: ImageDraw.ImageDraw,
    font: ImageFont.ImageFont,
    image_size: tuple[int, int],
    box: ExportBox,
) -> None:
    label = box.tag
    text_box = draw.textbbox((0, 0), label, font=font)
    text_w = text_box[2] - text_box[0]
    text_h = text_box[3] - text_box[1]
    x = round(box.x1) + EXPORT_LABEL_OFFSET
    if x + text_w + EXPORT_LABEL_PADDING * 2 > image_size[0]:
        x = max(0, round(box.x0) - text_w - EXPORT_LABEL_PADDING * 2 - EXPORT_LABEL_OFFSET)
    y = max(0, min(round(box.y0), image_size[1] - text_h - EXPORT_LABEL_PADDING * 2))
    bg = (
        x,
        y,
        x + text_w + EXPORT_LABEL_PADDING * 2,
        y + text_h + EXPORT_LABEL_PADDING * 2,
    )
    draw.rectangle(bg, fill=EXPORT_BOX_OUTLINE)
    draw.text((x + EXPORT_LABEL_PADDING, y + EXPORT_LABEL_PADDING), label, font=font, fill=EXPORT_BOX_COLOR)
