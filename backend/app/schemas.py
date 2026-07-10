from __future__ import annotations

from numbers import Real
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


ItemType = Literal["rectangular", "circular"]
ItemStatus = Literal["ia", "confirmado", "corrigido", "novo"]


class Item(BaseModel):
    id: str
    text: str
    type: ItemType
    cor: str | None = None
    categoria: str | None = None
    ambiguous: bool
    status: ItemStatus
    bbox_2d: list[float]

    @field_validator("id", "text")
    @classmethod
    def require_non_empty_string(cls, value: str) -> str:
        if value.strip() == "":
            raise ValueError("must not be empty")
        return value

    @field_validator("bbox_2d", mode="before")
    @classmethod
    def validate_bbox(cls, value: object) -> list[float]:
        if not isinstance(value, (list, tuple)) or len(value) != 4:
            raise ValueError("bbox_2d must contain four numbers")
        if not all(isinstance(part, Real) and not isinstance(part, bool) for part in value):
            raise ValueError("bbox_2d must contain four numbers")

        bbox = [float(part) for part in value]
        y_min, x_min, y_max, x_max = bbox

        if not all(0 <= part <= 1000 for part in bbox):
            raise ValueError("bbox_2d values must be between 0 and 1000")
        if y_max <= y_min:
            raise ValueError("bbox_2d yMax must be greater than yMin")
        if x_max <= x_min:
            raise ValueError("bbox_2d xMax must be greater than xMin")

        return bbox


class GabaritoIn(BaseModel):
    image_name: str
    image_width: int = Field(gt=0)
    image_height: int = Field(gt=0)
    model_id: str | None = None
    source_items: list[Item]
    edited_items: list[Item]

    @field_validator("image_name")
    @classmethod
    def require_image_name(cls, value: str) -> str:
        if value.strip() == "":
            raise ValueError("must not be empty")
        return value


class GabaritoOut(BaseModel):
    id: str


class DatasetOut(BaseModel):
    name: str
    planta: str | None
    andar: str | None
    tile_w: int
    tile_h: int
    overlap: int
    tile_count: int
    ia_count: int


class DatasetCreate(BaseModel):
    name: str
    tile_w: int = Field(gt=0)
    tile_h: int = Field(gt=0)
    overlap: int = Field(ge=0)
    planta: str | None = None
    andar: str | None = None

    @field_validator("name")
    @classmethod
    def require_dataset_name(cls, value: str) -> str:
        name = value.strip()
        if name == "":
            raise ValueError("must not be empty")
        if any(ch in name for ch in "/\\%") or ".." in name:
            raise ValueError("nome de dataset nao pode conter / \\ % ou ..")
        return name


class TileSummary(BaseModel):
    row: int
    col: int
    image_width: int
    image_height: int
    has_gabarito: bool
    has_ia: bool
    gabarito_count: int
    ia_count: int
    status: str


class TileDetail(BaseModel):
    row: int
    col: int
    image_width: int
    image_height: int
    gabarito_items: list[dict[str, Any]]
    ia_items: list[dict[str, Any]] | None


class TileGabaritoPatch(BaseModel):
    gabarito_items: list[dict[str, Any]]


class TileUpload(BaseModel):
    row: int = Field(ge=0)
    col: int = Field(ge=0)
    image_width: int = Field(gt=0)
    image_height: int = Field(gt=0)
    image_b64: str = Field(max_length=12_000_000)  # ~9 MB de PNG decodificado; tile real ~200 KB
    gabarito_items: list[dict[str, Any]]
    ia_items: list[dict[str, Any]] | None = None


class TilesUploadIn(BaseModel):
    tiles: list[TileUpload] = Field(min_length=1, max_length=50)


class TilesUploadOut(BaseModel):
    inserted: int
    updated: int
