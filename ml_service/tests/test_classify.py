import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models.diagram_classifier import DiagramClassifier


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def test_health(client):
    res = client.get("/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["classifier_loaded"] is True


@pytest.mark.parametrize(
    "text,expected_route",
    [
        ("explain the OSI model layers", "mermaid"),
        ("structure of a chloroplast", "bio_svg"),
        ("insert into an AVL tree", "tree"),
        ("Wumpus World 4x4 agent", "wumpus_grid"),
        ("give me some study tips", "none"),
    ],
)
def test_classify_routes(client, text, expected_route):
    res = client.post("/v1/classify-diagram", json={"text": text})
    assert res.status_code == 200
    data = res.json()
    assert data["route"] == expected_route
    assert 0.0 <= data["confidence"] <= 1.0
    assert data["backend"] == "tfidf"
    assert isinstance(data["model_version"], str)


def test_probabilities_contract(client):
    res = client.post("/v1/classify-diagram", json={"text": "microservices architecture"})
    assert res.status_code == 200
    data = res.json()
    probs = data["probabilities"]
    expected_labels = {"mermaid", "bio_svg", "tree", "wumpus_grid", "none"}
    assert set(probs.keys()) == expected_labels
    total_prob = sum(probs.values())
    assert pytest.approx(total_prob, rel=1e-3) == 1.0


def test_validation_empty_text(client):
    res = client.post("/v1/classify-diagram", json={"text": ""})
    assert res.status_code == 422


def test_validation_too_long_text(client):
    too_long = "a" * 2001
    res = client.post("/v1/classify-diagram", json={"text": too_long})
    assert res.status_code == 422


def test_model_not_loaded_503(client):
    original_classifier = getattr(app.state, "classifier", None)
    try:
        unloaded_classifier = DiagramClassifier(artifact_path="nonexistent_artifact.joblib")
        unloaded_classifier.pipeline = None
        app.state.classifier = unloaded_classifier

        res = client.post("/v1/classify-diagram", json={"text": "hello"})
        assert res.status_code == 503
        assert res.json() == {"detail": "model_not_loaded"}
    finally:
        app.state.classifier = original_classifier


def test_confidence_threshold_fallback_to_none(client):
    original_classifier = getattr(app.state, "classifier", None)
    try:
        # Set threshold to 0.999 to force fallback to "none"
        high_threshold_classifier = DiagramClassifier(confidence_threshold=0.999)
        high_threshold_classifier.load()
        app.state.classifier = high_threshold_classifier

        res = client.post("/v1/classify-diagram", json={"text": "explain the OSI model layers"})
        assert res.status_code == 200
        data = res.json()
        assert data["route"] == "none"
        assert data["confidence"] < 0.999
        assert "mermaid" in data["probabilities"]
    finally:
        app.state.classifier = original_classifier
