import logging
from typing import Any
from uuid import uuid4

import structlog
from fastapi import Body, Depends, FastAPI, HTTPException, status
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry import trace
from prometheus_client import Counter, Histogram
from prometheus_fastapi_instrumentator import Instrumentator
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.coords import parse_items
from app.db import get_session
from app.models import Gabarito
from app.schemas import GabaritoIn, GabaritoOut, Item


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

app = FastAPI(title="mep-gabarito")
FastAPIInstrumentor.instrument_app(app)
Instrumentator().instrument(app).expose(app, endpoint="/metrics")
logger = structlog.get_logger(__name__)
tracer = trace.get_tracer(__name__)
gabaritos_closed_total = Counter("gabaritos_closed_total", "Total de gabaritos fechados com sucesso.")
gabarito_items = Histogram("gabarito_items", "Quantidade de itens editados por gabarito.")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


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
