from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.config import settings
from app.models.diagram_classifier import get_classifier
from app.rag.embedder import embedder
from app.routers.classify import router as classify_router
from app.routers.rag import router as rag_router
from app.routers.learner import router as learner_router
from app.routers.llm import router as llm_router
from app.llm.engine import get_llm
from app.rag.vector_index import backend_name
import logging
import threading


@asynccontextmanager
async def lifespan(app: FastAPI):
    classifier = get_classifier(
        backend_name=settings.classifier_backend,
        confidence_threshold=settings.confidence_threshold,
    )
    classifier.load()
    app.state.classifier = classifier
    if settings.LLM_PRELOAD and get_llm().is_downloaded():
        # Warm the local LLM in the background so startup is not blocked.
        def _warm():
            try:
                get_llm().load()
            except Exception as e:  # pragma: no cover
                logging.getLogger("llm").warning("LLM preload failed: %s", e)
        threading.Thread(target=_warm, daemon=True).start()
    yield
    app.state.classifier = None


app = FastAPI(title="Adaptive Study Twin ML Service", version="1.0.0", lifespan=lifespan)


@app.middleware("http")
async def verify_internal_token(request: Request, call_next):
    # Allow health endpoints without auth token
    if request.url.path in ("/health", "/ml/health"):
        return await call_next(request)

    if settings.internal_token:
        token = request.headers.get("x-internal-token")
        if token != settings.internal_token:
            return JSONResponse(status_code=401, content={"detail": "unauthorized"})

    return await call_next(request)


def _get_health_payload(request: Request):
    classifier = getattr(request.app.state, "classifier", None)
    loaded = bool(classifier and classifier.is_loaded())
    return {
        "status": "ok",
        "classifier_loaded": loaded,
        "rag": {
            "model": settings.EMBED_MODEL,
            "loaded": embedder.is_loaded(),
            "vectorBackend": backend_name(),
        },
        "llm": get_llm().status(),
    }


@app.get("/health")
async def health(request: Request):
    return _get_health_payload(request)


@app.get("/ml/health")
async def ml_health(request: Request):
    return _get_health_payload(request)


# Include classification router (e.g. /v1/classify-diagram)
app.include_router(classify_router)

# Include RAG router under prefix /ml/rag
app.include_router(rag_router, prefix="/ml/rag")

# Study-style learner: /ml/learner/*
app.include_router(learner_router, prefix="/ml/learner")

# Local LLM: /ml/llm/*
app.include_router(llm_router, prefix="/ml/llm")
