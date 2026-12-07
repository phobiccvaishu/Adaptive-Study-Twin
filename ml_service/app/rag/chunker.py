import re
from typing import List, Dict, Any


def chunk_text(text: str, chunk_words: int = 200, overlap_words: int = 40) -> List[Dict[str, Any]]:
    """
    Splits text into chunks of approximately chunk_words length, carrying
    overlap_words into subsequent chunks.
    
    Returns:
        List of dicts: [{"id": int, "text": str, "position": int}]
    """
    if not text or not text.strip():
        return []

    # Normalize whitespace
    cleaned_text = re.sub(r'\s+', ' ', text).strip()
    if not cleaned_text:
        return []

    # Split into sentences using punctuation boundaries
    raw_sentences = re.split(r'(?<=[.!?])\s+', cleaned_text)
    sentences = [s.strip() for s in raw_sentences if s.strip()]
    if not sentences:
        return []

    # Hard-split any sentence longer than chunk_words
    processed_sentences: List[str] = []
    for s in sentences:
        words = s.split()
        if not words:
            continue
        if len(words) <= chunk_words:
            processed_sentences.append(s)
        else:
            for i in range(0, len(words), chunk_words):
                sub_slice = words[i:i + chunk_words]
                if sub_slice:
                    processed_sentences.append(" ".join(sub_slice))

    chunks: List[Dict[str, Any]] = []
    current_words: List[str] = []

    for s in processed_sentences:
        s_words = s.split()
        if not s_words:
            continue

        if current_words and (len(current_words) + len(s_words) > chunk_words):
            chunk_str = " ".join(current_words).strip()
            if chunk_str:
                chunk_id = len(chunks)
                chunks.append({
                    "id": chunk_id,
                    "text": chunk_str,
                    "position": chunk_id,
                })
            # Carry over the last overlap_words
            overlap = current_words[-overlap_words:] if len(current_words) >= overlap_words else current_words[:]
            current_words = overlap + s_words
        else:
            current_words.extend(s_words)

    if current_words:
        chunk_str = " ".join(current_words).strip()
        if chunk_str:
            chunk_id = len(chunks)
            chunks.append({
                "id": chunk_id,
                "text": chunk_str,
                "position": chunk_id,
            })

    return chunks
