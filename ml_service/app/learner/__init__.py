from typing import Optional

from app.config import settings
from app.learner.model import StyleLearner

_learner: Optional[StyleLearner] = None


def get_learner() -> StyleLearner:
    global _learner
    if _learner is None:
        _learner = StyleLearner(settings.LEARNER_DATA_DIR)
    return _learner
