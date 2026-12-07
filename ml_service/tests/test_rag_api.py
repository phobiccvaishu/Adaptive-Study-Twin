import uuid
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.config import settings

client = TestClient(app)


def generate_topic_text(topic_name: str, base_sentences: list[str], target_words: int = 300) -> str:
    """Repeats varied factual sentences until target word count is reached."""
    words = []
    idx = 0
    while len(words) < target_words:
        sentence = base_sentences[idx % len(base_sentences)]
        words.extend(sentence.split())
        idx += 1
    return " ".join(words)


@pytest.mark.slow
def test_rag_api_full_lifecycle():
    sid = str(uuid.uuid4())

    # Topic 1: Photosynthesis (~300 words)
    photosynthesis_sentences = [
        "Photosynthesis is a crucial biological process occurring in plants and cyanobacteria.",
        "Chloroplasts contain chlorophyll pigments that capture solar photons to synthesize carbohydrates.",
        "Light-dependent reactions on thylakoid membranes generate ATP and NADPH through photophosphorylation.",
        "The Calvin cycle utilizes carbon dioxide and the enzyme RuBisCO to produce glucose molecules.",
        "Water photolysis releases diatomic oxygen into the atmosphere while energizing electron transport chains."
    ]
    topic1 = generate_topic_text("photosynthesis", photosynthesis_sentences, 300)

    # Topic 2: TCP Handshake (~300 words)
    tcp_sentences = [
        "The Transmission Control Protocol relies on a three-way handshake to negotiate full-duplex communication.",
        "In the initial phase, the client transmits an active open SYN segment specifying the initial sequence number.",
        "The server allocates state buffers and responds with an acknowledgment and synchronization SYN-ACK packet.",
        "Finally, the client returns an ACK packet completing connection establishment before payload data transfers.",
        "This mechanism prevents stale connections, resolves duplicate requests, and negotiates maximum segment size."
    ]
    topic2 = generate_topic_text("tcp_handshake", tcp_sentences, 300)

    # Topic 3: Binary Search (~300 words)
    binary_search_sentences = [
        "Binary search is an optimal divide-and-conquer algorithm operating on sorted arrays and sequences.",
        "It examines the median element between left and right boundary indices at each iteration.",
        "If the query key is less than the middle element, the search boundary is halved to the lower interval.",
        "If the target exceeds the midpoint, the search interval shifts entirely to the upper partition.",
        "This logarithmic partitioning ensures a worst-case time complexity of O(log n) over ordered collections."
    ]
    topic3 = generate_topic_text("binary_search", binary_search_sentences, 300)

    # Combine into a 3-topic document (>900 words total)
    doc_text = f"{topic1}\n\n{topic2}\n\n{topic3}"

    # 1. Ingest synthetic 3-topic document
    ingest_res = client.post(
        "/ml/rag/ingest",
        json={
            "sessionId": sid,
            "filename": "three_topics_study_guide.txt",
            "text": doc_text,
        },
    )
    assert ingest_res.status_code == 200, ingest_res.text
    data = ingest_res.json()
    assert data["sessionId"] == sid
    # Assert chunkCount >= 3
    assert data["chunkCount"] >= 3, f"Expected chunkCount >= 3, got {data['chunkCount']}"
    assert data["embeddingModel"] == settings.EMBED_MODEL

    # 2. Retrieve for topic 1: Photosynthesis
    res1 = client.post(
        "/ml/rag/retrieve",
        json={
            "sessionId": sid,
            "query": "How do chloroplasts convert sunlight into chemical energy in photosynthesis?",
            "topK": 3,
        },
    )
    assert res1.status_code == 200
    chunks1 = res1.json()["chunks"]
    assert len(chunks1) > 0
    top1_text = chunks1[0]["text"].lower()
    assert "photosynthesis" in top1_text or "chloroplast" in top1_text

    # 3. Retrieve for topic 2: TCP handshake
    res2 = client.post(
        "/ml/rag/retrieve",
        json={
            "sessionId": sid,
            "query": "Explain how the TCP three-way handshake establishes a connection with SYN packets.",
            "topK": 3,
        },
    )
    assert res2.status_code == 200
    chunks2 = res2.json()["chunks"]
    assert len(chunks2) > 0
    top2_text = chunks2[0]["text"].lower()
    assert "tcp" in top2_text or "syn" in top2_text or "handshake" in top2_text

    # 4. Retrieve for topic 3: Binary search
    res3 = client.post(
        "/ml/rag/retrieve",
        json={
            "sessionId": sid,
            "query": "How does binary search divide a sorted array in logarithmic time?",
            "topK": 3,
        },
    )
    assert res3.status_code == 200
    chunks3 = res3.json()["chunks"]
    assert len(chunks3) > 0
    top3_text = chunks3[0]["text"].lower()
    assert "binary search" in top3_text or "sorted" in top3_text

    # Assert scores are descending
    for r in [chunks1, chunks2, chunks3]:
        scores = [c["score"] for c in r]
        assert scores == sorted(scores, reverse=True)

    # 5. Off-topic query: "recipe for chocolate cake" must return [] with default threshold
    res_offtopic = client.post(
        "/ml/rag/retrieve",
        json={
            "sessionId": sid,
            "query": "recipe for chocolate cake",
            "topK": 4,
        },
    )
    assert res_offtopic.status_code == 200
    offtopic_chunks = res_offtopic.json()["chunks"]
    assert offtopic_chunks == [], f"Expected [] for off-topic query, got {offtopic_chunks}"

    # 6. Assert 404 for unknown sessionId
    unknown_sid = str(uuid.uuid4())
    res_unknown = client.post(
        "/ml/rag/retrieve",
        json={
            "sessionId": unknown_sid,
            "query": "What is photosynthesis?",
            "topK": 2,
        },
    )
    assert res_unknown.status_code == 404
    assert res_unknown.json()["detail"] == "session_not_found"

    # 7. Assert 422 for a non-UUID sessionId
    res_invalid_retrieve = client.post(
        "/ml/rag/retrieve",
        json={
            "sessionId": "../../etc/passwd",
            "query": "test query",
        },
    )
    assert res_invalid_retrieve.status_code == 422

    res_invalid_ingest = client.post(
        "/ml/rag/ingest",
        json={
            "sessionId": "not-a-valid-uuid-format",
            "filename": "file.txt",
            "text": "Valid text here.",
        },
    )
    assert res_invalid_ingest.status_code == 422

    # 8. Assert re-ingest replaces previous chunks
    new_text = "Quantum computing uses qubits and superposition to perform high-speed computations."
    reingest_res = client.post(
        "/ml/rag/ingest",
        json={
            "sessionId": sid,
            "filename": "quantum.txt",
            "text": new_text,
        },
    )
    assert reingest_res.status_code == 200

    res_quantum = client.post(
        "/ml/rag/retrieve",
        json={
            "sessionId": sid,
            "query": "Tell me about quantum qubits and superposition.",
            "topK": 2,
        },
    )
    assert res_quantum.status_code == 200
    q_chunks = res_quantum.json()["chunks"]
    assert len(q_chunks) > 0
    assert "qubit" in q_chunks[0]["text"].lower()
    # Old document content should not be present
    assert "photosynthesis" not in q_chunks[0]["text"].lower()

    # 9. Assert DELETE works
    del_res = client.delete(f"/ml/rag/{sid}")
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True

    # Retrieve on deleted session should now return 404
    res_after_del = client.post(
        "/ml/rag/retrieve",
        json={
            "sessionId": sid,
            "query": "Any query",
            "topK": 2,
        },
    )
    assert res_after_del.status_code == 404

    # Delete again returns False
    del_res2 = client.delete(f"/ml/rag/{sid}")
    assert del_res2.status_code == 200
    assert del_res2.json()["deleted"] is False


def test_health_endpoints():
    res1 = client.get("/health")
    assert res1.status_code == 200
    data1 = res1.json()
    assert data1["status"] == "ok"
    assert "rag" in data1
    assert data1["rag"]["model"] == settings.EMBED_MODEL

    res2 = client.get("/ml/health")
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["status"] == "ok"
    assert "rag" in data2
    assert data2["rag"]["model"] == settings.EMBED_MODEL
