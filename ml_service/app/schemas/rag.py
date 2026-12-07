from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field


class IngestRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    sessionId: str = Field(..., pattern=r"^[0-9a-fA-F-]{36}$")
    filename: str = Field(..., min_length=1, max_length=255)
    text: str = Field(..., min_length=1)


class IngestResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    sessionId: str
    chunkCount: int
    embeddingModel: str


class RetrieveRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    sessionId: str = Field(..., pattern=r"^[0-9a-fA-F-]{36}$")
    query: str = Field(..., min_length=1, max_length=2000)
    topK: int = Field(default=4, ge=1, le=20)
    minScore: Optional[float] = Field(default=None)


class ChunkResult(BaseModel):
    id: int
    text: str
    score: float
    position: int


class RetrieveResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    sessionId: str
    chunks: List[ChunkResult]


class DeleteResponse(BaseModel):
    deleted: bool
