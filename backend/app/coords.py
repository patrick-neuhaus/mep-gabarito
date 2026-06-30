from __future__ import annotations

from numbers import Real
from typing import Any
from uuid import uuid4

BBOX_KEYS = ("bbox_2d", "box_2d", "tag_bbox_2d", "duct_bbox_2d", "bbox")
VALID_TYPES = {"rectangular", "circular"}
VALID_STATUSES = {"ia", "confirmado", "corrigido", "novo"}


def norm_to_px(bbox: list[float], w: float, h: float) -> tuple[float, float, float, float]:
    y_min, x_min, y_max, x_max = bbox
    x0 = x_min / 1000 * w
    y0 = y_min / 1000 * h
    x1 = x_max / 1000 * w
    y1 = y_max / 1000 * h
    return (x0, y0, x1, y1)


def px_to_norm(
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    w: float,
    h: float,
) -> list[float]:
    y_min = _round3(_clamp(y0 / h * 1000))
    x_min = _round3(_clamp(x0 / w * 1000))
    y_max = _round3(_clamp(y1 / h * 1000))
    x_max = _round3(_clamp(x1 / w * 1000))
    return [y_min, x_min, y_max, x_max]


def parse_items(data: Any, default_status: str = "ia") -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    raw_items = _extract_items(data)
    valid_items: list[dict[str, Any]] = []
    ignored: list[dict[str, Any]] = []

    for index, raw_item in enumerate(raw_items):
        if not isinstance(raw_item, dict):
            ignored.append({"index": index, "reason": "item_not_object", "item": raw_item})
            continue

        bbox_raw = _extract_bbox(raw_item)
        bbox, reason = _normalize_bbox(bbox_raw)
        if bbox is None:
            ignored.append({"index": index, "reason": reason, "item": raw_item})
            continue

        item_type = raw_item.get("type")
        status = raw_item.get("status")

        valid_items.append(
            {
                "id": raw_item.get("id") if _is_non_empty_string(raw_item.get("id")) else str(uuid4()),
                "text": raw_item.get("text") if isinstance(raw_item.get("text"), str) else "",
                "type": item_type if item_type in VALID_TYPES else "rectangular",
                "cor": raw_item.get("cor") if isinstance(raw_item.get("cor"), str) else None,
                "categoria": raw_item.get("categoria") if isinstance(raw_item.get("categoria"), str) else None,
                "ambiguous": raw_item.get("ambiguous") if isinstance(raw_item.get("ambiguous"), bool) else False,
                "status": status if status in VALID_STATUSES else default_status,
                "bbox_2d": bbox,
            }
        )

    return valid_items, ignored


def _extract_items(data: Any) -> list[Any]:
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for key in ("result", "items", "results", "segments"):
            value = data.get(key)
            if isinstance(value, list):
                return value
    return []


def _extract_bbox(item: dict[str, Any]) -> Any:
    for key in BBOX_KEYS:
        if key in item:
            return item[key]
    return None


def _normalize_bbox(value: Any) -> tuple[list[float] | None, str]:
    if not isinstance(value, list | tuple) or len(value) != 4:
        return None, "bbox_not_four_numbers"

    if not all(_is_number(part) for part in value):
        return None, "bbox_not_four_numbers"

    bbox = [float(part) for part in value]
    y_min, x_min, y_max, x_max = bbox

    if not all(0 <= part <= 1000 for part in bbox):
        return None, "bbox_out_of_range"
    if y_max <= y_min:
        return None, "bbox_invalid_y_order"
    if x_max <= x_min:
        return None, "bbox_invalid_x_order"

    return bbox, ""


def _is_number(value: Any) -> bool:
    return isinstance(value, Real) and not isinstance(value, bool)


def _is_non_empty_string(value: Any) -> bool:
    return isinstance(value, str) and value != ""


def _clamp(value: float) -> float:
    return min(1000, max(0, value))


def _round3(value: float) -> float:
    return round(value, 3)
