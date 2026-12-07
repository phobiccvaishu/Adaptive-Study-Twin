import pytest
from app.rag.chunker import chunk_text


def test_chunker_empty_input():
    assert chunk_text("") == []
    assert chunk_text("   \n\t   ") == []
    assert chunk_text(None) == []


def test_chunker_short_text():
    text = "This is a single short sentence for testing."
    chunks = chunk_text(text, chunk_words=200, overlap_words=40)
    assert len(chunks) == 1
    assert chunks[0]["id"] == 0
    assert chunks[0]["position"] == 0
    assert chunks[0]["text"] == text


def test_chunker_long_text_and_overlap():
    # Construct a 5000-word input consisting of numbered sentences
    sentences = [f"This is sentence number {i} discussing academic concept {i}." for i in range(1, 600)]
    text = " ".join(sentences)
    word_count = len(text.split())
    assert word_count >= 4000

    chunk_words = 150
    overlap_words = 30
    chunks = chunk_text(text, chunk_words=chunk_words, overlap_words=overlap_words)

    # Must yield more than 1 chunk
    assert len(chunks) > 1

    # Sequential IDs and positions
    for idx, c in enumerate(chunks):
        assert c["id"] == idx
        assert c["position"] == idx
        assert len(c["text"]) > 0

        # Chunk size <= chunk_words + sentence tolerance (e.g. up to 1.3x chunk_words)
        words = c["text"].split()
        assert len(words) <= chunk_words + 50

    # Overlap present between consecutive chunks
    for i in range(len(chunks) - 1):
        words_curr = chunks[i]["text"].split()
        words_next = chunks[i + 1]["text"].split()
        
        # Last overlap_words of current chunk should appear at the start of next chunk
        expected_overlap = words_curr[-overlap_words:]
        actual_overlap = words_next[:overlap_words]
        assert expected_overlap == actual_overlap


def test_chunker_hard_splits_long_sentence():
    # A single sentence with 500 words
    long_sentence = " ".join([f"word{i}" for i in range(500)]) + "."
    chunks = chunk_text(long_sentence, chunk_words=100, overlap_words=20)
    assert len(chunks) > 1
    for c in chunks:
        assert len(c["text"].split()) <= 150
