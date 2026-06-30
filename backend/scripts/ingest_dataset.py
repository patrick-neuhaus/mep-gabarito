from __future__ import annotations

import argparse
import json
import logging
import re
import sys
from collections.abc import Iterable
from pathlib import Path
from typing import Any
from uuid import uuid4

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import settings  # noqa: E402
from app.db import SessionLocal as DefaultSessionLocal  # noqa: E402
from app.models import Dataset, Tile  # noqa: E402

logger = logging.getLogger("ingest_dataset")
TILE_RE = re.compile(r"^(?P<row>\d+)_(?P<col>\d+)_gabarito\.png$", re.IGNORECASE)
VALID_TYPES = {"rectangular", "circular"}
VALID_STATUSES = {"ia", "confirmado", "corrigido", "novo"}


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    args = parse_args(argv)

    session_factory = build_session_factory(args.database_url)
    stats = {"inserted": 0, "updated": 0, "sem_ia": 0, "sem_gabarito": 0}

    with session_factory() as session:
        dataset = upsert_dataset(session, args)
        session.flush()

        for png_path in sorted(Path(args.gab_dir).glob("*_gabarito.png")):
            match = TILE_RE.match(png_path.name)
            if match is None:
                logger.warning("ignoring png with unexpected name: %s", png_path.name)
                continue

            row = int(match.group("row"))
            col = int(match.group("col"))
            prefix = f"{row}_{col}"
            gabarito_json = find_gabarito_json(Path(args.gab_dir), prefix)
            if gabarito_json is None:
                logger.warning("tile %s: missing gabarito json", prefix)
                stats["sem_gabarito"] += 1
                continue

            gab_payload = read_json(gabarito_json)
            gabarito_items = extract_result_items(gab_payload)
            image_width = int(read_number(gab_payload, "image_width", args.tile_w))
            image_height = int(read_number(gab_payload, "image_height", args.tile_h))
            normalized_gab, ignored_gab = normalize_items(gabarito_items, default_status="confirmado")
            if ignored_gab:
                logger.warning("tile %s: ignored %s invalid gabarito item(s)", prefix, ignored_gab)

            ia_path = Path(args.ia_dir) / f"{prefix}_ia.json"
            ia_items: list[dict[str, Any]] | None = None
            if ia_path.exists():
                normalized_ia, ignored_ia = normalize_items(read_json(ia_path), default_status="ia")
                ia_items = normalized_ia
                if ignored_ia:
                    logger.warning("tile %s: ignored %s invalid ia item(s)", prefix, ignored_ia)
            else:
                stats["sem_ia"] += 1

            existing = session.scalars(
                select(Tile).where(Tile.dataset_id == dataset.id, Tile.row == row, Tile.col == col)
            ).one_or_none()

            values = {
                "image_width": image_width,
                "image_height": image_height,
                "image_png": png_path.read_bytes(),
                "gabarito_items": normalized_gab,
                "ia_items": ia_items,
            }

            if existing is None:
                session.add(Tile(id=uuid4(), dataset_id=dataset.id, row=row, col=col, **values))
                stats["inserted"] += 1
            else:
                for key, value in values.items():
                    setattr(existing, key, value)
                stats["updated"] += 1

        session.commit()

    logger.info(
        "done dataset=%s inserted=%s updated=%s sem_ia=%s sem_gabarito=%s",
        args.name,
        stats["inserted"],
        stats["updated"],
        stats["sem_ia"],
        stats["sem_gabarito"],
    )
    return 0


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Ingest persisted compare dataset into Postgres.")
    parser.add_argument("--gab-dir", required=True)
    parser.add_argument("--ia-dir", required=True)
    parser.add_argument("--name", default="Amazon_14P_1200_125")
    parser.add_argument("--planta", default="Amazon")
    parser.add_argument("--andar", default="14P")
    parser.add_argument("--tile-w", type=int, default=1200)
    parser.add_argument("--tile-h", type=int, default=1200)
    parser.add_argument("--overlap", type=int, default=125)
    parser.add_argument("--database-url", default=settings.database_url)
    return parser.parse_args(argv)


def build_session_factory(database_url: str) -> sessionmaker[Session]:
    if database_url == settings.database_url:
        return DefaultSessionLocal
    engine = create_engine(database_url, pool_pre_ping=True)
    return sessionmaker(bind=engine, autoflush=False, autocommit=False)


def upsert_dataset(session: Session, args: argparse.Namespace) -> Dataset:
    dataset = session.scalars(select(Dataset).where(Dataset.name == args.name)).one_or_none()
    if dataset is None:
        dataset = Dataset(
            id=uuid4(),
            name=args.name,
            planta=args.planta,
            andar=args.andar,
            tile_w=args.tile_w,
            tile_h=args.tile_h,
            overlap=args.overlap,
        )
        session.add(dataset)
        return dataset

    dataset.planta = args.planta
    dataset.andar = args.andar
    dataset.tile_w = args.tile_w
    dataset.tile_h = args.tile_h
    dataset.overlap = args.overlap
    return dataset


def find_gabarito_json(gab_dir: Path, prefix: str) -> Path | None:
    matches = sorted(gab_dir.glob(f"{prefix}_overlay_gabarito*.json"))
    return matches[0] if matches else None


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as file:
        return json.load(file)


def extract_result_items(payload: Any) -> list[Any]:
    if isinstance(payload, dict) and isinstance(payload.get("result"), list):
        return payload["result"]
    if isinstance(payload, list):
        return payload
    return []


def read_number(payload: Any, key: str, default: int) -> float:
    if isinstance(payload, dict):
        value = payload.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return float(value)
    return float(default)


def normalize_items(raw_items: Any, default_status: str) -> tuple[list[dict[str, Any]], int]:
    if not isinstance(raw_items, list):
        return [], 0

    normalized: list[dict[str, Any]] = []
    ignored = 0
    for index, raw_item in enumerate(raw_items):
        if not isinstance(raw_item, dict):
            ignored += 1
            continue

        bbox = normalize_bbox(raw_item.get("bbox_2d"))
        if bbox is None:
            ignored += 1
            continue

        item = dict(raw_item)
        item["id"] = normalize_id(item.get("id"), index, default_status)
        item["text"] = "" if item.get("text") is None else str(item.get("text"))
        item["type"] = item.get("type") if item.get("type") in VALID_TYPES else "rectangular"
        item["cor"] = item.get("cor") if isinstance(item.get("cor"), str) else None
        item["categoria"] = item.get("categoria") if isinstance(item.get("categoria"), str) else None
        item["ambiguous"] = item.get("ambiguous") if isinstance(item.get("ambiguous"), bool) else False
        item["status"] = item.get("status") if item.get("status") in VALID_STATUSES else default_status
        item["bbox_2d"] = bbox
        normalized.append(item)

    return normalized, ignored


def normalize_bbox(value: Any) -> list[float] | None:
    if not isinstance(value, Iterable) or isinstance(value, (str, bytes)):
        return None
    parts = list(value)
    if len(parts) != 4:
        return None
    if not all(isinstance(part, (int, float)) and not isinstance(part, bool) for part in parts):
        return None
    return [float(part) for part in parts]


def normalize_id(value: Any, index: int, default_status: str) -> str:
    if isinstance(value, str) and value.strip():
        return value
    return f"{default_status}-{index}"


if __name__ == "__main__":
    raise SystemExit(main())
