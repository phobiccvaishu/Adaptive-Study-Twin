import numpy as np
from typing import List, Optional
from sentence_transformers import SentenceTransformer
from app.config import settings


class Embedder:
    _instance: Optional["Embedder"] = None

    def __init__(self, model_name: Optional[str] = None):
        self.model_name = model_name or settings.EMBED_MODEL
        self._model: Optional[SentenceTransformer] = None

    @classmethod
    def get_instance(cls) -> "Embedder":
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    @property
    def model(self) -> SentenceTransformer:
        if self._model is None:
            self._model = SentenceTransformer(self.model_name, cache_folder=settings.HF_HOME)
        return self._model

    def is_loaded(self) -> bool:
        return self._model is not None

    def embed_passages(self, texts: List[str], batch_size: int = 32) -> np.ndarray:
        if not texts:
            return np.empty((0, 384), dtype=np.float32)
        embeddings = self.model.encode(
            texts,
            batch_size=batch_size,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        return np.asarray(embeddings, dtype=np.float32)

    def embed_query(self, query: str) -> np.ndarray:
        prefixed = f"Represent this sentence for searching relevant passages: {query}"
        embedding = self.model.encode(
            [prefixed],
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        return np.asarray(embedding, dtype=np.float32)


embedder = Embedder.get_instance()
