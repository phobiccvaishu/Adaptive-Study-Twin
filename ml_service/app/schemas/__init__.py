from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field

from app.schemas.rag import (
    IngestRequest,
    IngestResponse,
    RetrieveRequest,
    RetrieveResponse,
    ChunkResult,
    DeleteResponse,
)

RouteType = Literal["mermaid", "bio_svg", "tree", "wumpus_grid", "none"]
BackendType = Literal["tfidf", "transformer"]


# --- Classification Schemas ---
class ClassifyDiagramRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000, description="Query text to classify")


class ClassifyDiagramResponse(BaseModel):
    route: RouteType
    confidence: float = Field(..., ge=0.0, le=1.0)
    probabilities: Dict[str, float]
    backend: BackendType
    model_version: str


__all__ = [
    "RouteType",
    "BackendType",
    "ClassifyDiagramRequest",
    "ClassifyDiagramResponse",
    "IngestRequest",
    "IngestResponse",
    "RetrieveRequest",
    "RetrieveResponse",
    "ChunkResult",
    "DeleteResponse",
]
