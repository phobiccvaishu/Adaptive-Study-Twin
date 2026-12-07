"""Tests for the study-style learner and the learner / LLM HTTP routes.

These build a small FastAPI app from the routers directly (instead of
importing app.main) so they run without loading FAISS or the embedder.
"""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.learner import get_learner
from app.learner.model import StyleLearner, detect_confusion, detect_style_request
from app.llm.engine import LLMUnavailable, get_llm
from app.routers.learner import router as learner_router
from app.routers.llm import router as llm_router


@pytest.fixture
def learner(tmp_path):
    return StyleLearner(str(tmp_path), seed=0)


def test_cue_detection():
    assert detect_style_request("Can you draw a diagram of the heart?") == "visual"
    assert detect_style_request("give me a worked example please") == "practical"
    assert detect_style_request("explain it step by step") == "stepwise"
    assert detect_style_request("What is entropy?") is None
    assert detect_confusion("I still don't understand this")
    assert not detect_confusion("Great, that makes sense")


def test_model_learns_preferred_style(learner):
    # Simulated student: learns well from worked examples, poorly from notes.
    for _ in range(25):
        learner.feedback("u1", "practical", 0.9, "quiz", "maths")
        learner.feedback("u1", "textual", 0.2, "quiz", "maths")
    prof = learner.profile("u1")
    assert prof["primaryStyle"] == "practical"
    assert prof["scores"]["practical"] > prof["scores"]["textual"]

    picks = [learner.recommend("u1", "maths")["style"] for _ in range(40)]
    assert picks.count("practical") > len(picks) / 2


def test_subject_specific_preferences(learner):
    for _ in range(20):
        learner.feedback("u2", "practical", 1.0, "thumbs", "Maths")
        learner.feedback("u2", "analogy", 0.0, "thumbs", "Maths")
        learner.feedback("u2", "analogy", 1.0, "thumbs", "History")
        learner.feedback("u2", "practical", 0.0, "thumbs", "History")
    prof = learner.profile("u2")
    assert prof["subjects"]["maths"]["best"] == "practical"
    assert prof["subjects"]["history"]["best"] == "analogy"


def test_explicit_request_and_confusion_switch(learner):
    rec = learner.recommend("u3", message="show me a diagram of mitosis")
    assert rec["style"] == "visual" and rec["reason"] == "explicit_request"

    before = learner.profile("u3")["scores"]["visual"]
    rec = learner.recommend("u3", message="I'm confused, I don't understand")
    assert rec["confused"] is True
    assert rec["style"] != "visual"  # tries something different
    assert learner.profile("u3")["scores"]["visual"] < before


def test_onboarding_sets_prior_and_persists(tmp_path):
    a = StyleLearner(str(tmp_path), seed=1)
    a.onboarding("u4", ["visual", "visual", "visual", "stepwise"])
    assert a.profile("u4")["primaryStyle"] == "visual"
    b = StyleLearner(str(tmp_path), seed=2)  # fresh instance reads from disk
    assert b.profile("u4")["primaryStyle"] == "visual"
    assert b.delete("u4") is True


def test_rejects_bad_user_ids(learner):
    with pytest.raises(ValueError):
        learner.profile("../etc/passwd")


# ---------------- HTTP ----------------

class FakeLLM:
    def __init__(self, available=True):
        self.available = available

    def status(self):
        return {"backend": "fake", "downloaded": self.available, "loaded": self.available}

    def chat(self, messages, max_tokens, temperature):
        if not self.available:
            raise LLMUnavailable("Local model not downloaded")
        return {"content": "echo: " + messages[-1]["content"], "model": "fake", "tokens": 3, "seconds": 0.0}


@pytest.fixture
def client(tmp_path):
    app = FastAPI()
    app.include_router(learner_router, prefix="/ml/learner")
    app.include_router(llm_router, prefix="/ml/llm")
    shared = StyleLearner(str(tmp_path), seed=0)
    app.dependency_overrides[get_learner] = lambda: shared
    app.dependency_overrides[get_llm] = lambda: FakeLLM()
    return TestClient(app), app


def test_learner_routes(client):
    c, _ = client
    r = c.post("/ml/learner/recommend", json={"userId": "abc123", "subject": "Biology", "message": "Explain cells"})
    assert r.status_code == 200
    body = r.json()
    assert body["style"] in body["scores"] and body["instructions"]

    r = c.post("/ml/learner/feedback", json={"userId": "abc123", "style": body["style"], "reward": 1, "signal": "thumbs"})
    assert r.status_code == 200 and r.json()["userId"] == "abc123"

    assert c.post("/ml/learner/feedback", json={"userId": "abc123", "style": "nope", "reward": 1}).status_code == 422
    assert c.get("/ml/learner/profile/bad%20id").status_code == 422
    assert len(c.get("/ml/learner/onboarding/questions").json()) == 5


def test_llm_routes(client):
    c, app = client
    r = c.post("/ml/llm/chat", json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 200 and r.json()["content"] == "echo: hi"

    app.dependency_overrides[get_llm] = lambda: FakeLLM(available=False)
    r = c.post("/ml/llm/chat", json={"messages": [{"role": "user", "content": "hi"}]})
    assert r.status_code == 503
