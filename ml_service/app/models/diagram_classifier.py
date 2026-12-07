import os
import json
from typing import Dict, Any, Optional
import joblib

LABEL_SET = ["mermaid", "bio_svg", "tree", "wumpus_grid", "none"]


class DiagramClassifier:
    """TF-IDF + LogisticRegression baseline diagram intent classifier."""

    def __init__(
        self,
        artifact_path: Optional[str] = None,
        meta_path: Optional[str] = None,
        confidence_threshold: float = 0.55,
    ):
        base_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        self.artifact_path = artifact_path or os.path.join(
            base_dir, "artifacts", "diagram_classifier_tfidf.joblib"
        )
        self.meta_path = meta_path or os.path.join(
            base_dir, "artifacts", "diagram_classifier_tfidf.meta.json"
        )
        self.confidence_threshold = confidence_threshold
        self.pipeline = None
        self.meta: Dict[str, Any] = {}
        self.backend = "tfidf"

    def is_loaded(self) -> bool:
        return self.pipeline is not None

    def load(self) -> None:
        if not os.path.exists(self.artifact_path):
            self.pipeline = None
            return
        self.pipeline = joblib.load(self.artifact_path)
        if os.path.exists(self.meta_path):
            try:
                with open(self.meta_path, "r", encoding="utf-8") as f:
                    self.meta = json.load(f)
            except Exception:
                self.meta = {}
        else:
            self.meta = {}

    def predict(self, text: str) -> Dict[str, Any]:
        if not self.is_loaded():
            raise RuntimeError("Model is not loaded")

        normalized = text.strip().lower()
        if not normalized:
            probs = {label: (1.0 if label == "none" else 0.0) for label in LABEL_SET}
            return {
                "route": "none",
                "confidence": 1.0,
                "probabilities": probs,
                "backend": self.backend,
                "model_version": self.meta.get("version", "unknown"),
            }

        probas = self.pipeline.predict_proba([normalized])[0]
        classes = list(self.pipeline.classes_)
        prob_dict = {cls: float(probas[idx]) for idx, cls in enumerate(classes)}

        for label in LABEL_SET:
            if label not in prob_dict:
                prob_dict[label] = 0.0

        max_label = max(prob_dict, key=prob_dict.get)
        max_prob = float(prob_dict[max_label])

        if max_prob < self.confidence_threshold:
            route = "none"
        else:
            route = max_label

        return {
            "route": route,
            "confidence": max_prob,
            "probabilities": prob_dict,
            "backend": self.backend,
            "model_version": self.meta.get("version", "unknown"),
        }


# Extension point for future backends (e.g., DeBERTa)
BACKENDS = {
    "tfidf": DiagramClassifier,
    # "transformer": TransformerDiagramClassifier,
}


def get_classifier(backend_name: str = "tfidf", **kwargs) -> DiagramClassifier:
    cls = BACKENDS.get(backend_name)
    if cls is None:
        raise ValueError(f"Unknown classifier backend: {backend_name}")
    return cls(**kwargs)
