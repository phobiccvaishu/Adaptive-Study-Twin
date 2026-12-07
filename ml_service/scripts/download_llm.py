"""One-time download of the open-weights tutor model into ml_service/models/hf_cache.

After this, the tutor runs fully offline: no API key, no usage limits.

    python scripts/download_llm.py                         # default (LLM_MODEL)
    python scripts/download_llm.py Qwen/Qwen2.5-0.5B-Instruct   # smaller / faster
    python scripts/download_llm.py --test                  # download + test answer
"""

import os
import sys
import time

# Allow network for this script even if the service runs offline.
os.environ["HF_HUB_OFFLINE"] = "0"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.config import settings  # noqa: E402


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    model_id = args[0] if args else settings.LLM_MODEL
    from huggingface_hub import snapshot_download

    print(f"Downloading {model_id} into {settings.HF_HOME} ...")
    snapshot_download(
        repo_id=model_id,
        cache_dir=settings.HF_HOME,
        allow_patterns=["*.json", "*.safetensors", "*.txt", "*.model", "tokenizer*", "merges.txt"],
    )
    print("Done.")
    if model_id != settings.LLM_MODEL:
        print(f"Set LLM_MODEL={model_id} in your environment to use this model.")

    if "--test" in sys.argv:
        settings.LLM_MODEL = model_id
        from app.llm.engine import LocalLLM

        llm = LocalLLM()
        t = time.time()
        res = llm.chat([{"role": "user", "content": "In two sentences, what is photosynthesis?"}],
                       max_tokens=80, temperature=0)
        print(f"\nTest answer ({res['tokens']} tokens, {time.time() - t:.1f}s incl. load):\n{res['content']}")


if __name__ == "__main__":
    main()
