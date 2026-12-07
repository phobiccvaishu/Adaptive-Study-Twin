# ML Service - Diagram Intent Classifier Microservice

The `ml_service` is a high-performance local Python microservice built with **FastAPI** and **scikit-learn** to replace regex heuristics with a trained diagram intent classifier.

Target hardware: 16GB RAM, CPU (no paid/external API dependencies).

---

## 1. Directory Structure

```
ml_service/
├── app/
│   ├── __init__.py
│   ├── config.py              # Configuration & env settings
│   ├── main.py                # FastAPI app with lifespan & auth middleware
│   ├── schemas.py             # Pydantic v2 request/response contracts
│   ├── models/
│   │   ├── __init__.py
│   │   └── diagram_classifier.py  # Inference engine & TF-IDF model loader
│   └── routers/
│       ├── __init__.py
│       └── classify.py        # POST /v1/classify-diagram endpoint
├── artifacts/
│   ├── diagram_classifier_tfidf.joblib      # Serialized scikit-learn pipeline
│   └── diagram_classifier_tfidf.meta.json   # Model metadata and validation metrics
├── data/
│   ├── diagram_intents.jsonl        # Generated balanced training dataset
│   └── diagram_intents_test.jsonl   # Hand-authored held-out test dataset
├── training/
│   ├── build_dataset.py       # Deterministic dataset builder
│   └── train_classifier.py    # Training & evaluation pipeline with 5-fold CV
├── tests/
│   ├── __init__.py
│   └── test_classify.py       # pytest test suite
├── requirements.txt
├── .gitignore
└── README.md
```

---

## 2. Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `ML_PORT` | `8001` | Port on which the FastAPI microservice listens. |
| `ML_CLASSIFIER_BACKEND` | `tfidf` | Active model backend (`tfidf` implemented, extensible to `transformer`). |
| `ML_CONFIDENCE_THRESHOLD` | `0.55` | Confidence cutoff; max probability below this falls back to `"none"`. |
| `ML_INTERNAL_TOKEN` | *(None)* | Optional shared secret header `x-internal-token` required for non-health routes. |

---

## 3. Setup & Virtual Environment

1. Navigate to the `ml_service` directory:
   ```bash
   cd ml_service
   ```
2. Create and activate a Python virtual environment:
   ```bash
   python -m venv .venv
   # Windows PowerShell:
   .\.venv\Scripts\Activate.ps1
   # Linux/macOS:
   source .venv/bin/activate
   ```
3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```

---

## 4. Rebuild the Dataset

Generates synthetic balanced training data and held-out hand-authored test cases (zero exact-text overlap):
```bash
python training/build_dataset.py --seed 42
```
Outputs:
- `data/diagram_intents.jsonl` (4,180 training examples balanced across 5 labels)
- `data/diagram_intents_test.jsonl` (155 hand-authored test cases)

---

## 5. Retrain the Classifier

Fits a `FeatureUnion` of word (1-2) and character-wb (3-5) TF-IDF features with balanced Logistic Regression, running 5-fold cross-validation:
```bash
python training/train_classifier.py
```
Outputs:
- Artifact: `artifacts/diagram_classifier_tfidf.joblib`
- Metadata: `artifacts/diagram_classifier_tfidf.meta.json`
- Verification: Fails with non-zero exit code if held-out test macro-F1 < 0.85 (achieved: **0.9938**).

---

## 6. Run the Test Suite

Runs all test cases using `pytest` and FastAPI's `TestClient`:
```bash
pytest -q
```

---

## 7. Starting the Service

```bash
uvicorn app.main:app --port 8001
```

Health check:
```bash
curl http://127.0.0.1:8001/health
```
Response:
```json
{"status": "ok", "classifier_loaded": true}
```

---

## Study Twin model (no API keys)

The tutor runs entirely on your machine. There are two models:

### 1. Study-style learner (`app/learner/`), trained on you

A per-student Bayesian bandit that learns which of six teaching styles works best
for each student: `visual`, `textual`, `practical`, `analogy`, `socratic`, `stepwise`.

* Each answer is written in a style picked by Thompson sampling. It mostly uses the
  best style so far and sometimes tests others.
* It learns from thumbs up/down in the chat, **quiz accuracy** after a lesson (the
  strongest signal), confusion follow-ups ("I don't get it" lowers that style and
  switches to another), and explicit requests ("show me a diagram").
* Beliefs are kept per subject, so maths can favour worked examples while history
  favours stories. New subjects borrow from the student's overall profile, and new
  students borrow from the population average.
* Old evidence slowly decays, so the model keeps up as habits change.
* Data is stored in `data/learner/<userId>.json`.

| Endpoint | Purpose |
| :--- | :--- |
| `POST /ml/learner/recommend` | `{userId, subject?, message?}` → style + prompt instructions |
| `POST /ml/learner/feedback` | `{userId, style, reward 0..1, signal, subject?}` |
| `POST /ml/learner/onboarding` | `{userId, answers: [style, ...]}` cold start |
| `GET /ml/learner/onboarding/questions` | onboarding questionnaire |
| `GET /ml/learner/profile/{userId}` | what the model has learned |

### 2. Local language model (`app/llm/`)

An open-weights instruction model (default `Qwen/Qwen2.5-1.5B-Instruct`, Apache-2.0)
that runs on CPU with PyTorch. Download it once, then everything works offline:

```bash
.venv\Scripts\python scripts/download_llm.py --test
```

| Endpoint | Purpose |
| :--- | :--- |
| `POST /ml/llm/chat` | `{messages, maxTokens, temperature}` → `{content, tokens, seconds}` |
| `GET /ml/llm/status` | downloaded / loaded |

On CPU, expect a few tokens per second with the 1.5B model, so a full answer takes
about 30–90 seconds. For faster answers use `LLM_MODEL=Qwen/Qwen2.5-0.5B-Instruct`, or
install `llama-cpp-python` and point `LLM_BACKEND=llamacpp` / `LLM_GGUF_PATH` at a
quantised GGUF file.
