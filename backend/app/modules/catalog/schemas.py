"""Public read models. Storage paths stay internal."""

from datetime import date
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ReadModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class DocumentRead(ReadModel):
    id: UUID
    component_id: UUID | None
    kind: str
    name: str
    media_type: str


class MaterialRead(ReadModel):
    name: str
    cut_group: str
    kind: str


class ComponentRead(ReadModel):
    id: UUID
    code: str
    notes: str
    quantity: int
    material: MaterialRead
    final_length: int
    final_width: int
    final_thickness: int
    cut_length: int
    cut_width: int
    cut_thickness: int
    cnc_program: str
    cnc_module: str
    cnc: bool
    edge_c1: str
    edge_c2: str
    edge_l1: str
    edge_l2: str
    grain: str
    steps: list[str]


class ArticleCard(ReadModel):
    id: UUID
    reference: str
    name: str
    category: str
    description: str
    thumbnail: DocumentRead | None
    component_count: int
    search_terms: list[str]


class DrawingName(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(max_length=180)


class ArticleWrite(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    reference: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=180)
    category: str = Field(default="", max_length=100)
    description: str = Field(default="", max_length=10000)
    dimensions: str = Field(default="", max_length=120)


class ArticleRead(ReadModel):
    id: UUID
    reference: str
    name: str
    category: str
    description: str
    dimensions: str
    furniture_quantity: int
    list_date: date | None
    revision: str
    updated_on: date
    assembly_steps: list[str]
    components: list[ComponentRead]
    documents: list[DocumentRead]
