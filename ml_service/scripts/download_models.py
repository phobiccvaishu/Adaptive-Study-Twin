import os
import sys

# Ensure ml_service directory is on sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.config import settings
from sentence_transformers import SentenceTransformer


def download():
    print(f"Ensuring HF_HOME directory exists: {settings.HF_HOME}")
    os.makedirs(settings.HF_HOME, exist_ok=True)
    os.environ["HF_HOME"] = settings.HF_HOME
    os.environ["SENTENCE_TRANSFORMERS_HOME"] = settings.HF_HOME

    print(f"Downloading/loading embedding model '{settings.EMBED_MODEL}' into '{settings.HF_HOME}'...")
    model = SentenceTransformer(settings.EMBED_MODEL, cache_folder=settings.HF_HOME)
    test_vec = model.encode(["Adaptive Study Twin offline test"], normalize_embeddings=True)
    print(f"Model successfully loaded. Test vector shape: {test_vec.shape}")


if __name__ == "__main__":
    download()
