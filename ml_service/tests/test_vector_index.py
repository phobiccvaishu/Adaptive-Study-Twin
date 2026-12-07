"""The NumPy fallback must behave like faiss.IndexFlatIP, and the store must
work (including legacy .faiss-only sessions) when FAISS cannot be loaded."""

import json
import uuid

import numpy as np

from app.rag import store as store_mod
from app.rag import vector_index
from app.rag.store import SessionStore
from app.rag.vector_index import NumpyFlatIP


def _unit(rng, n, d=8):
    v = rng.normal(size=(n, d)).astype(np.float32)
    return v / np.linalg.norm(v, axis=1, keepdims=True)


def test_numpy_index_matches_bruteforce():
    rng = np.random.default_rng(0)
    vecs = _unit(rng, 50)
    idx = NumpyFlatIP(8)
    idx.add(vecs[:20])
    idx.add(vecs[20:])
    q = vecs[7:8]
    scores, ids = idx.search(q, 5)
    assert idx.ntotal == 50
    assert ids[0][0] == 7 and abs(scores[0][0] - 1.0) < 1e-5
    assert list(scores[0]) == sorted(scores[0], reverse=True)
    expected = np.argsort(-(vecs @ q[0]))[:5]
    assert list(ids[0]) == list(expected)


def test_store_without_faiss(tmp_path, monkeypatch):
    monkeypatch.setattr(store_mod, "get_faiss", lambda: None)
    monkeypatch.setattr(vector_index, "get_faiss", lambda: None)
    rng = np.random.default_rng(1)
    vecs = _unit(rng, 6)
    chunks = [{"id": i, "text": f"chunk {i}", "position": i} for i in range(6)]
    sid = str(uuid.uuid4())

    s = SessionStore(data_dir=str(tmp_path))
    s.ingest(sid, "notes.pdf", chunks, vecs)
    assert (tmp_path / f"{sid}.npy").exists()
    assert not (tmp_path / f"{sid}.faiss").exists()

    fresh = SessionStore(data_dir=str(tmp_path))  # load from disk, not the LRU cache
    res = fresh.search(sid, vecs[3], top_k=2)
    assert res[0]["id"] == 3 and len(res) == 2
    assert fresh.delete(sid) and not fresh.exists(sid)


def test_legacy_faiss_only_session_is_rebuilt(tmp_path, monkeypatch):
    monkeypatch.setattr(store_mod, "get_faiss", lambda: None)
    rng = np.random.default_rng(2)
    vecs = _unit(rng, 4)
    sid = str(uuid.uuid4())
    (tmp_path / f"{sid}.faiss").write_bytes(b"opaque legacy index")
    chunks = [{"id": i, "text": f"chunk {i}", "position": i} for i in range(4)]
    (tmp_path / f"{sid}.json").write_text(json.dumps({"filename": "a", "chunks": chunks}))

    class FakeEmbedder:
        def embed_passages(self, texts):
            return vecs[: len(texts)]

    import app.rag.embedder as emb_mod
    monkeypatch.setattr(emb_mod, "embedder", FakeEmbedder())

    s = SessionStore(data_dir=str(tmp_path))
    assert s.exists(sid)
    assert s.search(sid, vecs[2], top_k=1)[0]["id"] == 2
    assert (tmp_path / f"{sid}.npy").exists()  # cached for next time
