"""Local text-generation engine: runs an open-weights language model on this
machine, so the tutor needs no API key and has no usage limits.

Backends
--------
* ``transformers`` (default): uses PyTorch + Hugging Face transformers, which
  are already installed for the RAG embedder. Works on CPU.
* ``llamacpp``: uses ``llama-cpp-python`` with a quantised GGUF file. Roughly
  3-5x faster on CPU; install it and set ``LLM_GGUF_PATH`` to use it.

The weights are downloaded once with ``scripts/download_llm.py`` and then
everything runs offline.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from typing import Dict, List, Optional

from app.config import settings

log = logging.getLogger("llm")


class LLMUnavailable(RuntimeError):
    pass


def _model_cache_dir(model_id: str) -> str:
    return os.path.join(settings.HF_HOME, "models--" + model_id.replace("/", "--"))


class LocalLLM:
    def __init__(self):
        self.backend = settings.LLM_BACKEND
        self.model_id = settings.LLM_MODEL
        self._lock = threading.Lock()
        self._load_lock = threading.Lock()
        self._model = None
        self._tokenizer = None
        self.load_seconds: Optional[float] = None

    # ---------- status ----------
    def is_loaded(self) -> bool:
        return self._model is not None

    def is_downloaded(self) -> bool:
        if self.backend == "llamacpp":
            return bool(settings.LLM_GGUF_PATH) and os.path.exists(settings.LLM_GGUF_PATH)
        snap = os.path.join(_model_cache_dir(self.model_id), "snapshots")
        return os.path.isdir(snap) and bool(os.listdir(snap))

    def status(self) -> dict:
        return {
            "backend": self.backend,
            "model": settings.LLM_GGUF_PATH if self.backend == "llamacpp" else self.model_id,
            "downloaded": self.is_downloaded(),
            "loaded": self.is_loaded(),
            "loadSeconds": self.load_seconds,
        }

    # ---------- loading ----------
    def load(self) -> None:
        if self._model is not None:
            return
        with self._load_lock:
            if self._model is not None:
                return
            if not self.is_downloaded():
                raise LLMUnavailable(
                    "Local model not downloaded. Run: python scripts/download_llm.py"
                )
            start = time.time()
            if self.backend == "llamacpp":
                self._load_llamacpp()
            else:
                self._load_transformers()
            self.load_seconds = round(time.time() - start, 1)
            log.info("Loaded local LLM %s in %.1fs", self.status()["model"], self.load_seconds)

    def _load_transformers(self) -> None:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        if settings.LLM_THREADS > 0:
            torch.set_num_threads(settings.LLM_THREADS)
        self._tokenizer = AutoTokenizer.from_pretrained(self.model_id, cache_dir=settings.HF_HOME)
        dtype = torch.bfloat16 if settings.LLM_DTYPE == "bfloat16" else torch.float32
        self._model = AutoModelForCausalLM.from_pretrained(
            self.model_id, cache_dir=settings.HF_HOME, torch_dtype=dtype
        )
        self._model.eval()

    def _load_llamacpp(self) -> None:
        try:
            from llama_cpp import Llama
        except ImportError as e:  # pragma: no cover - optional dependency
            raise LLMUnavailable("llama-cpp-python is not installed") from e
        self._model = Llama(
            model_path=settings.LLM_GGUF_PATH,
            n_ctx=settings.LLM_CONTEXT,
            n_threads=settings.LLM_THREADS or None,
            verbose=False,
        )

    # ---------- generation ----------
    def chat(self, messages: List[Dict[str, str]], max_tokens: int = 512,
             temperature: float = 0.7) -> dict:
        self.load()
        max_tokens = max(16, min(int(max_tokens), settings.LLM_MAX_NEW_TOKENS))
        start = time.time()
        with self._lock:  # one generation at a time; CPU is the bottleneck anyway
            if self.backend == "llamacpp":
                content, n_tokens = self._chat_llamacpp(messages, max_tokens, temperature)
            else:
                content, n_tokens = self._chat_transformers(messages, max_tokens, temperature)
        elapsed = time.time() - start
        return {
            "content": content.strip(),
            "model": self.status()["model"],
            "tokens": n_tokens,
            "seconds": round(elapsed, 2),
        }

    def _chat_transformers(self, messages, max_tokens, temperature):
        import torch

        tok = self._tokenizer
        prompt = tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        inputs = tok(prompt, return_tensors="pt", truncation=True,
                     max_length=settings.LLM_CONTEXT - max_tokens)
        gen_kwargs = dict(max_new_tokens=max_tokens, pad_token_id=tok.eos_token_id,
                          repetition_penalty=1.08)
        if temperature > 0:
            gen_kwargs.update(do_sample=True, temperature=temperature, top_p=0.9)
        else:
            gen_kwargs.update(do_sample=False)
        with torch.inference_mode():
            out = self._model.generate(**inputs, **gen_kwargs)
        new_tokens = out[0][inputs["input_ids"].shape[1]:]
        return tok.decode(new_tokens, skip_special_tokens=True), int(new_tokens.shape[0])

    def _chat_llamacpp(self, messages, max_tokens, temperature):
        res = self._model.create_chat_completion(
            messages=messages, max_tokens=max_tokens, temperature=temperature, top_p=0.9
        )
        content = res["choices"][0]["message"]["content"] or ""
        return content, int(res.get("usage", {}).get("completion_tokens", 0))


_engine: Optional[LocalLLM] = None


def get_llm() -> LocalLLM:
    global _engine
    if _engine is None:
        _engine = LocalLLM()
    return _engine
