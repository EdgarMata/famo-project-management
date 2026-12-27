"""Public read models. Storage paths stay internal."""

from datetime import date, datetime
from typing import Annotated, Literal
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
    workspace_id: str
    reference: str
    project_id: str | None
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
    project_id: str | None = Field(default=None, min_length=1, max_length=500)
    name: str = Field(min_length=1, max_length=180)
    category: str = Field(default="", max_length=100)
    description: str = Field(default="", max_length=10000)
    dimensions: str = Field(default="", max_length=120)


class ArticleRead(ReadModel):
    id: UUID
    reference: str
    project_id: str | None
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


class RevisionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    revision_code: str = Field(min_length=1, max_length=32)


class RevisionRead(ReadModel):
    id: UUID
    article_id: UUID
    revision_code: str
    status: str
    supersedes_id: UUID | None
    created_by: UUID | None
    created_at: datetime
    approved_by: UUID | None
    approved_at: datetime | None
    snapshot: dict | None


Units = Annotated[int, Field(strict=True, gt=0, le=2147483647)]


class Occurrence(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, from_attributes=True)

    id: UUID
    parent_id: UUID | None = None
    child_revision_id: UUID | None = None
    kind: Literal["assembly", "part", "hardware"]
    name: str = Field(min_length=1, max_length=180)
    reference: str = Field(default="", max_length=80)
    material: str = Field(default="", max_length=140)
    finish: str = Field(default="", max_length=140)
    quantity: Units
    raw_length: Units | None = None
    raw_width: Units | None = None
    raw_thickness: Units | None = None
    cut_length: Units | None = None
    cut_width: Units | None = None
    cut_thickness: Units | None = None


class BomWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: int = Field(strict=True, ge=0)
    lines: list[Occurrence]


class Branch(BaseModel):
    article_id: UUID
    revision_code: str
    project_id: str | None
    lines: list[Occurrence]


class TemplateOccurrence(Occurrence):
    quantity: Units | None


class BomRead(BomWrite):
    lines: list[Occurrence | TemplateOccurrence]
    branches: dict[UUID, Branch]
    template: bool = False
