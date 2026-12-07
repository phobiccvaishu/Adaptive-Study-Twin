import os
from dataclasses import dataclass
from typing import Optional

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Configure cache directories
DEFAULT_HF_HOME = os.path.join(BASE_DIR, "models", "hf_cache")
HF_HOME = os.getenv("HF_HOME", DEFAULT_HF_HOME)
os.environ.setdefault("HF_HOME", HF_HOME)
os.environ.setdefault("SENTENCE_TRANSFORMERS_HOME", HF_HOME)

# Check if model snapshot exists to enable offline mode
_model_cache_subdir = os.path.join(HF_HOME, "models--BAAI--bge-small-en-v1.5", "snapshots")
if os.path.exists(_model_cache_subdir) and os.listdir(_model_cache_subdir):
    os.environ.setdefault("HF_HUB_OFFLINE", "1")


@dataclass
class Settings:
    port: int = int(os.getenv("ML_PORT", "8000"))
    classifier_backend: str = os.getenv("ML_CLASSIFIER_BACKEND", "tfidf")
    confidence_threshold: float = float(os.getenv("ML_CONFIDENCE_THRESHOLD", "0.55"))
    internal_token: Optional[str] = os.getenv("ML_INTERNAL_TOKEN") or None

    # RAG Settings (Phase 2)
    EMBED_MODEL: str = os.getenv("EMBED_MODEL", "BAAI/bge-small-en-v1.5")
    RAG_DATA_DIR: str = os.getenv("RAG_DATA_DIR", os.path.join(BASE_DIR, "data", "rag"))
    RAG_CHUNK_WORDS: int = int(os.getenv("RAG_CHUNK_WORDS", "200"))
    RAG_OVERLAP_WORDS: int = int(os.getenv("RAG_OVERLAP_WORDS", "40"))
    RAG_MAX_TEXT_CHARS: int = int(os.getenv("RAG_MAX_TEXT_CHARS", "2000000"))
    RAG_TOP_K_MAX: int = int(os.getenv("RAG_TOP_K_MAX", "20"))
    RAG_MIN_SCORE: float = float(os.getenv("RAG_MIN_SCORE", "0.45"))
    HF_HOME: str = HF_HOME

    # Study-style learner (per-student bandit model)
    LEARNER_DATA_DIR: str = os.getenv("LEARNER_DATA_DIR", os.path.join(BASE_DIR, "data", "learner"))

    # Local LLM (runs on this machine; no API key)
    LLM_BACKEND: str = os.getenv("LLM_BACKEND", "transformers")  # transformers | llamacpp
    LLM_MODEL: str = os.getenv("LLM_MODEL", "Qwen/Qwen2.5-1.5B-Instruct")
    LLM_GGUF_PATH: str = os.getenv("LLM_GGUF_PATH", "")
    LLM_DTYPE: str = os.getenv("LLM_DTYPE", "float32")  # float32 | bfloat16
    LLM_CONTEXT: int = int(os.getenv("LLM_CONTEXT", "4096"))
    LLM_MAX_NEW_TOKENS: int = int(os.getenv("LLM_MAX_NEW_TOKENS", "700"))
    LLM_THREADS: int = int(os.getenv("LLM_THREADS", "0"))
    LLM_PRELOAD: bool = os.getenv("LLM_PRELOAD", "false").lower() == "true"

    # Aliases for backward compatibility
    @property
    def embed_model(self) -> str:
        return self.EMBED_MODEL

    @property
    def store_dir(self) -> str:
        return self.RAG_DATA_DIR

    @property
    def chunk_tokens(self) -> int:
        return self.RAG_CHUNK_WORDS

    @property
    def chunk_overlap(self) -> int:
        return self.RAG_OVERLAP_WORDS


settings = Settings()
