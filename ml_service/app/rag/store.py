import collections
import json
import os
import re
import threading
from typing import Any, Dict, List, Optional, Tuple
import numpy as np

from app.config import settings
from app.rag.vector_index import NumpyFlatIP, get_faiss, index_vectors, new_index

SESSION_ID_REGEX = re.compile(r"^[0-9a-fA-F-]{36}$")


def validate_session_id(session_id: str) -> None:
    if not isinstance(session_id, str) or not SESSION_ID_REGEX.match(session_id):
        raise ValueError(f"Invalid sessionId format: {session_id}")


class SessionStore:
    def __init__(self, data_dir: Optional[str] = None, lru_capacity: int = 8):
        self.data_dir = data_dir or settings.RAG_DATA_DIR
        self.lru_capacity = lru_capacity
        self._lru_cache: collections.OrderedDict[str, Tuple[Any, Dict[str, Any]]] = collections.OrderedDict()
        self._session_locks: Dict[str, threading.Lock] = {}
        self._global_lock = threading.Lock()

    def _get_lock(self, session_id: str) -> threading.Lock:
        with self._global_lock:
            if session_id not in self._session_locks:
                self._session_locks[session_id] = threading.Lock()
            return self._session_locks[session_id]

    def _get_paths(self, session_id: str) -> Tuple[str, str]:
        index_path = os.path.join(self.data_dir, f"{session_id}.faiss")
        sidecar_path = os.path.join(self.data_dir, f"{session_id}.json")
        return index_path, sidecar_path

    def _npy_path(self, session_id: str) -> str:
        # Backend-independent copy of the vectors, readable with or without FAISS.
        return os.path.join(self.data_dir, f"{session_id}.npy")

    @staticmethod
    def _atomic_save_npy(path: str, vectors: np.ndarray) -> None:
        tmp = path + ".tmp"
        with open(tmp, "wb") as f:
            np.save(f, np.asarray(vectors, dtype=np.float32))
        os.replace(tmp, path)

    def _rebuild_from_sidecar(self, session_id: str, sidecar_data: Dict[str, Any]):
        """Legacy session saved only as .faiss while FAISS cannot load: re-embed its chunks."""
        from app.rag.embedder import embedder

        texts = [c.get("text", "") for c in sidecar_data.get("chunks", [])]
        vectors = embedder.embed_passages(texts)
        dim = vectors.shape[1] if len(vectors.shape) > 1 and vectors.shape[1] else 384
        self._atomic_save_npy(self._npy_path(session_id), vectors.reshape(-1, dim))
        return NumpyFlatIP(dim, vectors)

    def exists(self, session_id: str) -> bool:
        validate_session_id(session_id)
        with self._global_lock:
            if session_id in self._lru_cache:
                return True
        index_path, sidecar_path = self._get_paths(session_id)
        has_vectors = os.path.exists(index_path) or os.path.exists(self._npy_path(session_id))
        return has_vectors and os.path.exists(sidecar_path)

    def ingest(
        self,
        session_id: str,
        filename: str,
        chunks: List[Dict[str, Any]],
        vectors: np.ndarray,
    ) -> Dict[str, Any]:
        validate_session_id(session_id)
        os.makedirs(self.data_dir, exist_ok=True)
        lock = self._get_lock(session_id)

        with lock:
            dim = vectors.shape[1] if len(vectors.shape) > 1 else 384
            index = new_index(dim)
            if len(vectors) > 0:
                index.add(vectors.astype(np.float32))

            index_path, sidecar_path = self._get_paths(session_id)

            # Persist vectors: .npy always (works without FAISS), .faiss when FAISS is available.
            self._atomic_save_npy(self._npy_path(session_id), index_vectors(index))
            faiss = get_faiss()
            if faiss is not None:
                faiss.write_index(index, index_path)
            elif os.path.exists(index_path):
                os.remove(index_path)  # stale index from an earlier ingest

            # Persist sidecar JSON
            sidecar_data = {
                "filename": filename,
                "embedding_model": settings.EMBED_MODEL,
                "chunks": chunks,
            }
            with open(sidecar_path, "w", encoding="utf-8") as f:
                json.dump(sidecar_data, f, ensure_ascii=False)

            # Update LRU
            with self._global_lock:
                self._lru_cache[session_id] = (index, sidecar_data)
                self._lru_cache.move_to_end(session_id)
                if len(self._lru_cache) > self.lru_capacity:
                    self._lru_cache.popitem(last=False)

            return sidecar_data

    def _load_index_and_sidecar(self, session_id: str) -> Tuple[Any, Dict[str, Any]]:
        with self._global_lock:
            if session_id in self._lru_cache:
                self._lru_cache.move_to_end(session_id)
                return self._lru_cache[session_id]

        index_path, sidecar_path = self._get_paths(session_id)
        npy_path = self._npy_path(session_id)
        if not os.path.exists(sidecar_path) or not (os.path.exists(index_path) or os.path.exists(npy_path)):
            raise FileNotFoundError(f"Session {session_id} not found on disk")

        with open(sidecar_path, "r", encoding="utf-8") as f:
            sidecar_data = json.load(f)

        faiss = get_faiss()
        if faiss is not None and os.path.exists(index_path):
            index = faiss.read_index(index_path)
        elif os.path.exists(npy_path):
            vectors = np.load(npy_path)
            dim = vectors.shape[1] if vectors.ndim == 2 and vectors.shape[1] else 384
            if faiss is not None:
                index = faiss.IndexFlatIP(dim)
                if len(vectors):
                    index.add(vectors.reshape(-1, dim))
            else:
                index = NumpyFlatIP(dim, vectors)
        else:
            index = self._rebuild_from_sidecar(session_id, sidecar_data)

        with self._global_lock:
            self._lru_cache[session_id] = (index, sidecar_data)
            self._lru_cache.move_to_end(session_id)
            if len(self._lru_cache) > self.lru_capacity:
                self._lru_cache.popitem(last=False)

        return index, sidecar_data

    def search(self, session_id: str, qvec: np.ndarray, top_k: int = 4) -> List[Dict[str, Any]]:
        validate_session_id(session_id)
        if not self.exists(session_id):
            raise FileNotFoundError("session_not_found")

        lock = self._get_lock(session_id)
        with lock:
            index, sidecar_data = self._load_index_and_sidecar(session_id)

            if index.ntotal == 0:
                return []

            qvec_2d = qvec.reshape(1, -1).astype(np.float32)
            k = min(top_k, index.ntotal)
            distances, indices = index.search(qvec_2d, k)

            chunks = sidecar_data.get("chunks", [])
            results = []
            for score, idx in zip(distances[0], indices[0]):
                if 0 <= idx < len(chunks):
                    chunk_obj = chunks[idx]
                    results.append({
                        "id": chunk_obj.get("id", int(idx)),
                        "text": chunk_obj.get("text", ""),
                        "score": float(score),
                        "position": chunk_obj.get("position", int(idx)),
                    })

            # Sort descending by score
            results.sort(key=lambda x: x["score"], reverse=True)
            return results

    def delete(self, session_id: str) -> bool:
        validate_session_id(session_id)
        lock = self._get_lock(session_id)
        with lock:
            with self._global_lock:
                self._lru_cache.pop(session_id, None)

            index_path, sidecar_path = self._get_paths(session_id)
            deleted = False
            for path in (index_path, self._npy_path(session_id)):
                if os.path.exists(path):
                    os.remove(path)
                    deleted = True
            if os.path.exists(sidecar_path):
                os.remove(sidecar_path)
                deleted = True
            return deleted


store = SessionStore()
