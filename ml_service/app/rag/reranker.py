"""
reranker.py
Optional CrossEncoder reranker loaded only when ML_RERANK=true.
"""

from typing import List, Tuple
from sentence_transformers import CrossEncoder
from app.config import settings


class Reranker:
    _instance = None

    def __init__(self, model_name: str = None):
        self.model_name = model_name or settings.rerank_model
        self._model = None

    @classmethod
    def get_instance(cls) -> "Reranker":
        if cls._instance is None:
            cls._instance = Reranker()
        return cls._instance

    @property
    def model(self) -> CrossEncoder:
        if self._model is None:
            self._model = CrossEncoder(self.model_name)
        return self._model

    def rerank(self, query: str, passages: List[str]) -> List[float]:
        """
        Scores query-passage pairs using the CrossEncoder.
        Returns list of float scores.
        """
        if not passages:
            return []
        pairs: List[Tuple[str, str]] = [(query, p) for p in passages]
        scores = self.model.predict(pairs, show_progress_bar=False)
        return [float(s) for s in scores]
