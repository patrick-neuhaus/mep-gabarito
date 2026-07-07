from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from uuid import uuid4

from app.config import settings
from app.coords import parse_items


REPO_ROOT = Path(__file__).resolve().parents[2]
F4_GEMINI_DIR = REPO_ROOT / "docs" / "f4-gemini"
PROMPT_PATH = F4_GEMINI_DIR / "prompt-deteccao-dutos.md"
SCHEMA_PATH = F4_GEMINI_DIR / "schema_output.md"


def map_gemini_detections_to_items(detections: Any) -> list[dict[str, Any]]:
    if not isinstance(detections, list):
        return []

    mapped: list[dict[str, Any]] = []
    for detection in detections:
        if not isinstance(detection, dict):
            continue

        duct_bbox = detection.get("duct_bbox_2d")
        if not _is_bbox_candidate(duct_bbox):
            continue

        mapped.append(
            {
                "id": str(uuid4()),
                "text": detection.get("text") if isinstance(detection.get("text"), str) else "",
                "type": detection.get("duct_type"),
                "cor": detection.get("color") if isinstance(detection.get("color"), str) else None,
                "ambiguous": False,
                "status": "ia",
                "bbox_2d": duct_bbox,
            }
        )

    valid_items, _ignored = parse_items(mapped, default_status="ia")
    return valid_items


def premark_tile_with_gemini(image_png: bytes, legend_json: Any) -> list[dict[str, Any]]:
    raw_response = _call_gemini(image_png=image_png, legend_json=legend_json)
    return map_gemini_detections_to_items(raw_response)


def _call_gemini(image_png: bytes, legend_json: Any) -> Any:
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    from google import genai
    from google.genai import types

    prompt = PROMPT_PATH.read_text(encoding="utf-8")
    response_schema = _load_schema(SCHEMA_PATH)
    legend_context = json.dumps(legend_json, ensure_ascii=False, separators=(",", ":"))

    client = genai.Client(api_key=settings.gemini_api_key)
    response = client.models.generate_content(
        model=settings.gemini_model,
        contents=[
            types.Part.from_bytes(data=image_png, mime_type="image/png"),
            f"{prompt}\n\nLEGEND_JSON:\n{legend_context}",
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=response_schema,
        ),
    )
    return json.loads(response.text or "[]")


def _load_schema(path: Path) -> dict[str, Any]:
    raw = path.read_text(encoding="utf-8").strip()
    if raw.startswith("```"):
        lines = raw.splitlines()
        raw = "\n".join(lines[1:-1])
    return json.loads(raw)


def _is_bbox_candidate(value: Any) -> bool:
    return isinstance(value, list | tuple) and len(value) == 4 and all(isinstance(part, int | float) and not isinstance(part, bool) for part in value)
