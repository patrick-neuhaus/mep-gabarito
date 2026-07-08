import base64
import binascii
import io
import json
import logging
import os
from typing import Any
from uuid import uuid4

import structlog
from fastapi import Body, Depends, FastAPI, File, Form, Header, HTTPException, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry import trace
from PIL import Image, UnidentifiedImageError
from prometheus_client import Counter, Histogram
from prometheus_fastapi_instrumentator import Instrumentator
from pydantic import ValidationError
from sqlalchemy import Select, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.coords import parse_items
from app.db import get_session
from app.export_png import collect_tile_boxes, dedup_export_boxes, render_export_png
from app.gemini_premark import premark_tile_with_gemini
from app.models import Dataset, Gabarito, Tile
from app.schemas import (
    DatasetCreate,
    DatasetOut,
    GabaritoIn,
    GabaritoOut,
    Item,
    TileDetail,
    TileGabaritoPatch,
    TilesUploadIn,
    TilesUploadOut,
    TileSummary,
)


def configure_logging() -> None:
    logging.basicConfig(format="%(message)s", level=logging.INFO)
    structlog.configure(
        processors=[
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
        cache_logger_on_first_use=True,
    )


configure_logging()


def frontend_origins() -> list[str]:
    origins = [
        origin.strip()
        for origin in os.environ.get("FRONTEND_ORIGINS", "http://localhost:5173").split(",")
        if origin.strip()
    ]
    return origins or ["http://localhost:5173"]


app = FastAPI(title="mep-gabarito")
app.add_middleware(
    CORSMiddleware,
    allow_origins=frontend_origins(),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
FastAPIInstrumentor.instrument_app(app)
Instrumentator().instrument(app).expose(app, endpoint="/metrics")
logger = structlog.get_logger(__name__)
tracer = trace.get_tracer(__name__)
gabaritos_closed_total = Counter("gabaritos_closed_total", "Total de gabaritos fechados com sucesso.")
gabarito_items = Histogram("gabarito_items", "Quantidade de itens editados por gabarito.")
MAX_TILES = 500


def require_api_key(x_api_key: str | None = Header(default=None)) -> None:
    expected = os.environ.get("API_KEY")
    if expected and x_api_key != expected:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid api key")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/datasets", response_model=DatasetOut, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_api_key)])
def create_dataset(payload: DatasetCreate, session: Session = Depends(get_session)) -> DatasetOut:
    existing = session.scalars(select(Dataset).where(Dataset.name == payload.name)).one_or_none()
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="dataset already exists")

    dataset = Dataset(
        id=uuid4(),
        name=payload.name,
        planta=payload.planta,
        andar=payload.andar,
        tile_w=payload.tile_w,
        tile_h=payload.tile_h,
        overlap=payload.overlap,
    )

    with tracer.start_as_current_span("datasets.create"):
        session.add(dataset)
        try:
            session.commit()
        except IntegrityError as error:
            session.rollback()
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="dataset already exists") from error
        session.refresh(dataset)

    logger.info("dataset_created", dataset_name=dataset.name, tile_w=dataset.tile_w, tile_h=dataset.tile_h, overlap=dataset.overlap)
    return _dataset_out(dataset, tile_count=0, ia_count=0)


@app.post(
    "/datasets/upload",
    response_model=DatasetOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_api_key)],
)
def upload_dataset(
    name: str = Form(...),
    tile_side: int = Form(...),
    overlap: int = Form(...),
    image: UploadFile = File(...),
    legend: UploadFile = File(...),
    session: Session = Depends(get_session),
) -> DatasetOut:
    dataset_name = _validate_dataset_name(name)
    _validate_upload_params(tile_side, overlap)
    legend_json = _read_legend_json(legend)
    existing = session.scalars(select(Dataset).where(Dataset.name == dataset_name)).one_or_none()
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="dataset already exists")

    source_png = image.file.read()
    source_image = _open_png(source_png)
    x_starts = _axis_starts(source_image.width, tile_side, overlap)
    y_starts = _axis_starts(source_image.height, tile_side, overlap)
    tile_count = len(x_starts) * len(y_starts)
    if tile_count > MAX_TILES:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="image creates too many tiles")

    dataset = Dataset(
        id=uuid4(),
        name=dataset_name,
        tile_w=tile_side,
        tile_h=tile_side,
        overlap=overlap,
        legend_json=legend_json,
        source_png=source_png,
    )

    with tracer.start_as_current_span("datasets.upload"):
        session.add(dataset)
        for row, offset_y in enumerate(y_starts):
            for col, offset_x in enumerate(x_starts):
                width = min(tile_side, source_image.width - offset_x)
                height = min(tile_side, source_image.height - offset_y)
                tile_image = source_image.crop((offset_x, offset_y, offset_x + width, offset_y + height))
                session.add(
                    Tile(
                        id=uuid4(),
                        dataset_id=dataset.id,
                        row=row,
                        col=col,
                        offset_x=offset_x,
                        offset_y=offset_y,
                        image_width=width,
                        image_height=height,
                        image_png=_encode_png(tile_image),
                        gabarito_items=[],
                        ia_items=None,
                    )
                )
        try:
            session.commit()
        except IntegrityError as error:
            session.rollback()
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="dataset already exists") from error
        session.refresh(dataset)

    logger.info(
        "dataset_uploaded",
        dataset_name=dataset.name,
        tile_side=tile_side,
        overlap=overlap,
        tile_count=tile_count,
    )
    return _dataset_out(dataset, tile_count=tile_count, ia_count=0)


@app.get("/datasets", response_model=list[DatasetOut])
def list_datasets(session: Session = Depends(get_session)) -> list[DatasetOut]:
    rows = session.execute(_dataset_counts_stmt().order_by(Dataset.name)).all()
    return [_dataset_out(dataset, tile_count, ia_count) for dataset, tile_count, ia_count in rows]


@app.get("/datasets/{name}")
def get_dataset(name: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    dataset_out = _get_dataset_out_or_404(session, name)
    tiles = session.scalars(
        select(Tile)
        .join(Dataset)
        .where(Dataset.name == name)
        .order_by(Tile.row.asc(), Tile.col.asc())
    ).all()

    return {
        "dataset": dataset_out,
        "tiles": [_tile_summary(tile) for tile in tiles],
    }


@app.get("/datasets/{name}/tiles/{row}/{col}", response_model=TileDetail)
def get_tile_detail(name: str, row: int, col: int, session: Session = Depends(get_session)) -> TileDetail:
    tile = _get_tile_or_404(session, name, row, col)
    return _tile_detail(tile)


@app.get("/datasets/{name}/tiles/{row}/{col}/image")
def get_tile_image(name: str, row: int, col: int, session: Session = Depends(get_session)) -> Response:
    tile = _get_tile_or_404(session, name, row, col)
    return Response(
        content=tile.image_png,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@app.post(
    "/datasets/{name}/tiles/{row}/{col}/premark",
    response_model=TileDetail,
    dependencies=[Depends(require_api_key)],
)
def premark_tile(name: str, row: int, col: int, session: Session = Depends(get_session)) -> TileDetail:
    tile = _get_tile_or_404(session, name, row, col)
    if tile.gabarito_items:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="tile already marked")
    if tile.dataset.legend_json is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="dataset legend_json is missing")

    try:
        gabarito_items = premark_tile_with_gemini(tile.image_png, tile.dataset.legend_json)
    except RuntimeError as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(error)) from error
    except (json.JSONDecodeError, ValueError) as error:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="gemini returned invalid JSON") from error
    except Exception as error:
        # ponytail: chamada externa (Gemini) — qualquer falha (quota/429/safety/rede) vira
        # 502 com a razao legivel + log, em vez de 500 mudo. Observabilidade da fila.
        logger.error("premark_failed", dataset_name=name, row=row, col=col, error=str(error))
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"gemini falhou: {error}") from error

    with tracer.start_as_current_span("datasets.tiles.premark"):
        tile.gabarito_items = gabarito_items
        session.commit()
        session.refresh(tile)

    logger.info("tile_premarked", dataset_name=name, row=row, col=col, count=len(gabarito_items))
    return _tile_detail(tile)


@app.get("/datasets/{name}/export.png")
def export_dataset_png(name: str, session: Session = Depends(get_session)) -> Response:
    dataset = _get_dataset_model_or_404(session, name)
    if dataset.source_png is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="dataset nao criado via upload; source_png ausente",
        )

    tiles = session.scalars(
        select(Tile)
        .where(Tile.dataset_id == dataset.id)
        .order_by(Tile.row.asc(), Tile.col.asc())
    ).all()
    with tracer.start_as_current_span("datasets.export_png"):
        boxes = dedup_export_boxes(collect_tile_boxes(list(tiles)))
        png = render_export_png(dataset.source_png, boxes)
    logger.info(
        "dataset_exported",
        dataset_name=name,
        raw_boxes=sum(len(tile.gabarito_items) for tile in tiles),
        boxes=len(boxes),
    )
    return Response(content=png, media_type="image/png")


@app.patch(
    "/datasets/{name}/tiles/{row}/{col}/gabarito",
    response_model=TileDetail,
    dependencies=[Depends(require_api_key)],
)
def patch_tile_gabarito(
    name: str,
    row: int,
    col: int,
    payload: TileGabaritoPatch,
    session: Session = Depends(get_session),
) -> TileDetail:
    tile = _get_tile_or_404(session, name, row, col)
    gabarito_items = _normalize_tile_items(
        payload.gabarito_items,
        default_status="confirmado",
        row=row,
        col=col,
        source="gabarito",
    )

    with tracer.start_as_current_span("datasets.tiles.patch_gabarito"):
        tile.gabarito_items = gabarito_items
        session.commit()
        session.refresh(tile)

    logger.info("tile_gabarito_patched", dataset_name=name, row=row, col=col, count=len(gabarito_items))
    return _tile_detail(tile)


@app.post("/datasets/{name}/tiles", response_model=TilesUploadOut, dependencies=[Depends(require_api_key)])
def upload_dataset_tiles(
    name: str,
    payload: TilesUploadIn,
    session: Session = Depends(get_session),
) -> TilesUploadOut:
    dataset = _get_dataset_model_or_404(session, name)
    inserted = 0
    updated = 0

    with tracer.start_as_current_span("datasets.tiles.upsert"):
        for tile_payload in payload.tiles:
            image_png = _decode_png_b64(tile_payload.image_b64, tile_payload.row, tile_payload.col)
            gabarito_items = _normalize_tile_items(
                tile_payload.gabarito_items,
                default_status="confirmado",
                row=tile_payload.row,
                col=tile_payload.col,
                source="gabarito",
            )
            ia_items = (
                None
                if tile_payload.ia_items is None
                else _normalize_tile_items(
                    tile_payload.ia_items,
                    default_status="ia",
                    row=tile_payload.row,
                    col=tile_payload.col,
                    source="ia",
                )
            )

            existing = session.scalars(
                select(Tile).where(
                    Tile.dataset_id == dataset.id,
                    Tile.row == tile_payload.row,
                    Tile.col == tile_payload.col,
                )
            ).one_or_none()

            values = {
                "image_width": tile_payload.image_width,
                "image_height": tile_payload.image_height,
                "image_png": image_png,
                "gabarito_items": gabarito_items,
                "ia_items": ia_items,
            }

            if existing is None:
                session.add(
                    Tile(
                        id=uuid4(),
                        dataset_id=dataset.id,
                        row=tile_payload.row,
                        col=tile_payload.col,
                        offset_x=0,
                        offset_y=0,
                        **values,
                    )
                )
                inserted += 1
            else:
                # Preserva IA existente quando o re-upload nao trouxe IA (gabarito-only).
                if tile_payload.ia_items is None:
                    values.pop("ia_items")
                for key, value in values.items():
                    setattr(existing, key, value)
                updated += 1

        session.commit()

    logger.info("dataset_tiles_uploaded", dataset_name=name, inserted=inserted, updated=updated)
    return TilesUploadOut(inserted=inserted, updated=updated)


@app.delete("/datasets/{name}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_api_key)])
def delete_dataset(name: str, session: Session = Depends(get_session)) -> Response:
    dataset = _get_dataset_model_or_404(session, name)
    with tracer.start_as_current_span("datasets.delete"):
        session.delete(dataset)
        session.commit()
    logger.info("dataset_deleted", dataset_name=name)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.post("/gabaritos", response_model=GabaritoOut, status_code=status.HTTP_201_CREATED)
def create_gabarito(
    body: dict[str, Any] = Body(...),
    session: Session = Depends(get_session),
) -> GabaritoOut:
    try:
        payload = GabaritoIn.model_validate(body)
    except ValidationError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=_format_errors(error.errors())) from error

    with tracer.start_as_current_span("gabaritos.validate_items"):
        source_items = _canonical_items(payload.source_items)
        edited_items = _canonical_items(payload.edited_items)

    gabarito = Gabarito(
        id=uuid4(),
        image_name=payload.image_name,
        image_width=payload.image_width,
        image_height=payload.image_height,
        model_id=payload.model_id,
        source_items=source_items,
        edited_items=edited_items,
        status="fechado",
    )

    with tracer.start_as_current_span("gabaritos.persist"):
        session.add(gabarito)
        session.commit()
        session.refresh(gabarito)

    gabaritos_closed_total.inc()
    gabarito_items.observe(len(edited_items))
    logger.info(
        "gabarito_closed",
        gabarito_id=str(gabarito.id),
        image_name=payload.image_name,
        source_items=len(source_items),
        edited_items=len(edited_items),
    )

    return GabaritoOut(id=str(gabarito.id))


def _canonical_items(items: list[Item]) -> list[dict[str, Any]]:
    raw_items = [item.model_dump(mode="json") for item in items]
    valid_items, ignored_items = parse_items({"result": raw_items})
    if ignored_items:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=ignored_items)
    return valid_items


def _decode_png_b64(value: str, row: int, col: int) -> bytes:
    encoded = value.split(",", 1)[1] if value.startswith("data:") and "," in value else value
    try:
        image_png = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"tile {row}_{col}: image_b64 is not valid base64",
        ) from error

    if not image_png.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"tile {row}_{col}: image_b64 must be a PNG",
        )
    return image_png


def _validate_dataset_name(value: str) -> str:
    name = value.strip()
    if name == "" or any(ch in name for ch in "/\\%") or ".." in name:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="invalid dataset name")
    return name


def _validate_upload_params(tile_side: int, overlap: int) -> None:
    if not 500 <= tile_side <= 2000:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="tile_side must be between 500 and 2000")
    if not 50 <= overlap <= 200:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="overlap must be between 50 and 200")
    if overlap >= tile_side:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="overlap must be smaller than tile_side")


def _open_png(source_png: bytes) -> Image.Image:
    if not source_png.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="image must be a PNG")
    try:
        loaded = Image.open(io.BytesIO(source_png))
        loaded.load()
    except (UnidentifiedImageError, OSError) as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="image must be a valid PNG") from error
    return loaded


def _read_legend_json(legend: UploadFile) -> Any:
    if legend.filename is not None and not legend.filename.lower().endswith(".json"):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="legend must be a .json file")

    try:
        value = json.loads(legend.file.read())
    except (json.JSONDecodeError, UnicodeDecodeError, ValueError) as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="legend must be valid JSON") from error

    if value in ({}, [], "", None):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="legend must be non-empty JSON")
    return value


def _axis_starts(dim: int, tile_side: int, overlap: int) -> list[int]:
    if dim <= tile_side:
        return [0]

    stride = tile_side - overlap
    starts: list[int] = []
    start = 0
    while start + tile_side < dim:
        starts.append(start)
        start += stride

    last = max(0, dim - tile_side)
    # ponytail: fecha a borda com um tile curto; sem isso sobra faixa descoberta.
    if not starts or last != starts[-1]:
        starts.append(last)
    return starts


def _encode_png(image: Image.Image) -> bytes:
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def _normalize_tile_items(
    raw_items: list[dict[str, Any]],
    *,
    default_status: str,
    row: int,
    col: int,
    source: str,
) -> list[dict[str, Any]]:
    valid_items, ignored_items = parse_items(raw_items, default_status=default_status)
    if ignored_items:
        logger.warning(
            "tile_items_ignored",
            row=row,
            col=col,
            source=source,
            ignored=len(ignored_items),
        )
    return valid_items


def _dataset_counts_stmt() -> Select[tuple[Dataset, int, int]]:
    return (
        select(
            Dataset,
            func.count(Tile.id).label("tile_count"),
            func.count(Tile.id).filter(Tile.ia_items.is_not(None)).label("ia_count"),
        )
        .outerjoin(Tile, Tile.dataset_id == Dataset.id)
        .group_by(
            Dataset.id,
            Dataset.name,
            Dataset.planta,
            Dataset.andar,
            Dataset.tile_w,
            Dataset.tile_h,
            Dataset.overlap,
            Dataset.legend_json,
            Dataset.created_at,
        )
    )


def _get_dataset_out_or_404(session: Session, name: str) -> DatasetOut:
    row = session.execute(_dataset_counts_stmt().where(Dataset.name == name)).one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="dataset not found")
    dataset, tile_count, ia_count = row
    return _dataset_out(dataset, tile_count, ia_count)


def _get_dataset_model_or_404(session: Session, name: str) -> Dataset:
    dataset = session.scalars(select(Dataset).where(Dataset.name == name)).one_or_none()
    if dataset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="dataset not found")
    return dataset


def _dataset_out(dataset: Dataset, tile_count: int, ia_count: int) -> DatasetOut:
    return DatasetOut(
        name=dataset.name,
        planta=dataset.planta,
        andar=dataset.andar,
        tile_w=dataset.tile_w,
        tile_h=dataset.tile_h,
        overlap=dataset.overlap,
        tile_count=int(tile_count or 0),
        ia_count=int(ia_count or 0),
    )


def _tile_summary(tile: Tile) -> TileSummary:
    ia_items = tile.ia_items
    gabarito_items = tile.gabarito_items
    tile_status = (
        "vazio"
        if len(gabarito_items) == 0
        else "pre_marcado"
        if all(item.get("status") == "ia" for item in gabarito_items)
        else "revisado"
    )
    return TileSummary(
        row=tile.row,
        col=tile.col,
        image_width=tile.image_width,
        image_height=tile.image_height,
        has_gabarito=True,
        has_ia=ia_items is not None,
        gabarito_count=len(gabarito_items),
        ia_count=0 if ia_items is None else len(ia_items),
        status=tile_status,
    )


def _tile_detail(tile: Tile) -> TileDetail:
    return TileDetail(
        row=tile.row,
        col=tile.col,
        image_width=tile.image_width,
        image_height=tile.image_height,
        gabarito_items=tile.gabarito_items,
        ia_items=tile.ia_items,
    )


def _get_tile_or_404(session: Session, name: str, row: int, col: int) -> Tile:
    tile = session.scalars(
        select(Tile)
        .join(Dataset)
        .where(Dataset.name == name, Tile.row == row, Tile.col == col)
    ).one_or_none()
    if tile is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="tile not found")
    return tile


def _format_errors(errors: list[dict[str, Any]]) -> list[dict[str, Any]]:
    formatted = []
    for error in errors:
        loc = error.get("loc", ())
        entry: dict[str, Any] = {
            "path": ".".join(str(part) for part in loc),
            "message": error.get("msg", "invalid value"),
        }
        if loc:
            entry["field"] = loc[0]
        for part in loc:
            if isinstance(part, int):
                entry["index"] = part
                break
        formatted.append(entry)
    return formatted
