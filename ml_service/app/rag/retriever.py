"""
retriever.py
Executes dense semantic retrieval against the session store, with optional CrossEncoder reranking.
"""

from typing import Dict, Any, List
import numpy as np
from app.config import settings
from app.rag.embedder import Embedder
from app.rag.store import SessionStore
from app.rag.reranker import Reranker


def retrieve(
    session_id: str,
    query: str,
    top_k: int = 4,
    store: SessionStore = None,
    embedder: Embedder = None,
    rerank_enabled: bool = None,
) -> Dict[str, Any]:
    """
    Retrieves relevant passages for a session.
    1. Loads index and chunks from SessionStore.
    2. Embeds query with instruction prefix.
    3. Searches top max(20, top_k) via FAISS (IndexFlatIP).
    4. Evaluates grounded = (best dense cosine >= ML_GROUNDED_THRESHOLD).
    5. Optionally reranks candidates with CrossEncoder if enabled.
    6. Returns top_k items with metadata.
    """
    store = store or SessionStore()
    embedder = embedder or Embedder.get_instance()
    if rerank_enabled is None:
        rerank_enabled = settings.rerank

    index, chunks, _ = store.load(session_id)
    num_chunks = len(chunks)
    if num_chunks == 0:
        return {
            "grounded": False,
            "best_score": 0.0,
            "results": [],
            "reranked": False,
        }

    # Embed query
    query_vec = embedder.embed_query(query)  # Shape (1, 384)

    # Dense search top candidates
    dense_k = min(num_chunks, max(20, top_k))
    scores, indices = index.search(query_vec, dense_k)
    scores = scores[0]
    indices = indices[0]

    candidates: List[Dict[str, Any]] = []
    best_dense_score = float(scores[0]) if len(scores) > 0 else 0.0

    for score, idx in zip(scores, indices):
        if 0 <= idx < num_chunks:
            c = chunks[idx]
            candidates.append({
                "chunk_id": c["chunk_id"],
                "text": c["text"],
                "score": float(score),
                "start_char": c["start_char"],
                "end_char": c["end_char"],
                "heading": c.get("heading"),
            })

    grounded = bool(best_dense_score >= settings.grounded_threshold)

    is_reranked = False
    if rerank_enabled and candidates:
        try:
            reranker = Reranker.get_instance()
            passages = [c["text"] for c in candidates]
            rerank_scores = reranker.rerank(query, passages)
            for c, r_score in zip(candidates, rerank_scores):
                c["score"] = r_score

            candidates.sort(key=lambda x: x["score"], reverse=True)
            is_reranked = True
        except Exception as e:
            # Fall back to dense scores if reranker fails
            is_reranked = False

    final_results = candidates[:top_k]

    return {
        "grounded": grounded,
        "best_score": best_dense_score,
        "results": final_results,
        "reranked": is_reranked,
    }
