from __future__ import annotations

from numbers import Real
from typing import Literal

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
