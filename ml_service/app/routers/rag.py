import re
from fastapi import APIRouter, HTTPException, Path
from app.config import settings
from app.rag.chunker import chunk_text
from app.rag.embedder import embedder
from app.rag.store import store, validate_session_id
from app.schemas.rag import (
    IngestRequest,
    IngestResponse,
    RetrieveRequest,
    RetrieveResponse,
    DeleteResponse,
)

router = APIRouter(prefix="", tags=["rag"])


@router.post("/ingest", response_model=IngestResponse)
async def ingest_document(body: IngestRequest):
    if len(body.text) > settings.RAG_MAX_TEXT_CHARS:
        raise HTTPException(status_code=413, detail="text_too_large")

    chunks = chunk_text(
        body.text,
        chunk_words=settings.RAG_CHUNK_WORDS,
        overlap_words=settings.RAG_OVERLAP_WORDS,
    )
    if not chunks:
        raise HTTPException(status_code=422, detail="no_chunks_produced")

    chunk_texts = [c["text"] for c in chunks]
    vectors = embedder.embed_passages(chunk_texts)
    store.ingest(body.sessionId, body.filename, chunks, vectors)

    return IngestResponse(
        sessionId=body.sessionId,
        chunkCount=len(chunks),
        embeddingModel=settings.EMBED_MODEL,
    )


@router.post("/retrieve", response_model=RetrieveResponse)
async def retrieve_passages(body: RetrieveRequest):
    if not store.exists(body.sessionId):
        raise HTTPException(status_code=404, detail="session_not_found")

    top_k = min(body.topK, settings.RAG_TOP_K_MAX)
    effective_min_score = body.minScore if body.minScore is not None else settings.RAG_MIN_SCORE
    qvec = embedder.embed_query(body.query)
    results = store.search(body.sessionId, qvec, top_k=top_k)
    filtered = [r for r in results if r["score"] >= effective_min_score]

    return RetrieveResponse(
        sessionId=body.sessionId,
        chunks=filtered,
    )


@router.delete("/{sessionId}", response_model=DeleteResponse)
async def delete_session(
    sessionId: str = Path(..., pattern=r"^[0-9a-fA-F-]{36}$", description="Session UUID to delete")
):
    try:
        validate_session_id(sessionId)
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid_session_id")

    deleted = store.delete(sessionId)
    return DeleteResponse(deleted=deleted)
