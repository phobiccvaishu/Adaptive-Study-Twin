"""Vector index backends for the RAG store.

FAISS is used when it can be loaded. When it cannot (not installed, or its
native DLL is blocked, e.g. by Windows Smart App Control), an exact NumPy
inner-product index is used instead. Both give identical results for the
flat index this project uses; for the few hundred chunks of a study
document NumPy is just as fast.

Set RAG_USE_FAISS=false to force the NumPy backend.
"""

from __future__ import annotations

import logging
import os
from typing import Optional, Tuple

import numpy as np

log = logging.getLogger("rag")

_faiss = None
_faiss_checked = False
_faiss_error: Optional[str] = None


def get_faiss():
    """Returns the faiss module, or None if it is unavailable. Never raises."""
    global _faiss, _faiss_checked, _faiss_error
    if _faiss_checked:
        return _faiss
    _faiss_checked = True
    if os.getenv("RAG_USE_FAISS", "true").lower() == "false":
        _faiss_error = "disabled by RAG_USE_FAISS=false"
        return None
    try:
        import faiss  # noqa: WPS433 (deliberately lazy)

        _faiss = faiss
    except (ImportError, OSError) as e:
        _faiss_error = str(e)
        log.warning("FAISS unavailable (%s); using NumPy vector search instead.", e)
    return _faiss


def backend_name() -> str:
    return "faiss" if get_faiss() is not None else "numpy"


def backend_error() -> Optional[str]:
    get_faiss()
    return _faiss_error


class NumpyFlatIP:
    """Drop-in for the subset of faiss.IndexFlatIP the store uses."""

    def __init__(self, dim: int, vectors: Optional[np.ndarray] = None):
        self.d = dim
        self._vectors = np.empty((0, dim), dtype=np.float32) if vectors is None \
            else np.ascontiguousarray(vectors, dtype=np.float32).reshape(-1, dim)

    @property
    def ntotal(self) -> int:
        return int(self._vectors.shape[0])

    @property
    def vectors(self) -> np.ndarray:
        return self._vectors

    def add(self, vectors: np.ndarray) -> None:
        vectors = np.asarray(vectors, dtype=np.float32).reshape(-1, self.d)
        self._vectors = np.vstack([self._vectors, vectors])

    def search(self, queries: np.ndarray, k: int) -> Tuple[np.ndarray, np.ndarray]:
        queries = np.asarray(queries, dtype=np.float32).reshape(-1, self.d)
        scores = queries @ self._vectors.T
        k = min(k, self.ntotal)
        idx = np.argsort(-scores, axis=1, kind="stable")[:, :k]
        return np.take_along_axis(scores, idx, axis=1), idx


def new_index(dim: int):
    faiss = get_faiss()
    return faiss.IndexFlatIP(dim) if faiss is not None else NumpyFlatIP(dim)


def index_vectors(index) -> np.ndarray:
    """All stored vectors of either backend, as float32 (n, d)."""
    if isinstance(index, NumpyFlatIP):
        return index.vectors
    if index.ntotal == 0:
        return np.empty((0, index.d), dtype=np.float32)
    return index.reconstruct_n(0, index.ntotal)
