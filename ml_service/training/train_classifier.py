"""
train_classifier.py
Trains the baseline TF-IDF + Logistic Regression diagram intent classifier.
Evaluates on the hand-authored test set.
Enforces macro-F1 >= 0.85.
Saves model artifact and metadata.
"""

import os
import sys
import json
from datetime import datetime, timezone
import joblib

from sklearn.pipeline import Pipeline, FeatureUnion
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GridSearchCV, StratifiedKFold
from sklearn.metrics import classification_report, f1_score, confusion_matrix


def load_jsonl(filepath: str):
    texts = []
    labels = []
    with open(filepath, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                item = json.loads(line)
                texts.append(item["text"].strip().lower())
                labels.append(item["label"].strip())
    return texts, labels


def train():
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    train_path = os.path.join(base_dir, "data", "diagram_intents.jsonl")
    test_path = os.path.join(base_dir, "data", "diagram_intents_test.jsonl")
    artifacts_dir = os.path.join(base_dir, "artifacts")
    os.makedirs(artifacts_dir, exist_ok=True)

    artifact_joblib = os.path.join(artifacts_dir, "diagram_classifier_tfidf.joblib")
    artifact_meta = os.path.join(artifacts_dir, "diagram_classifier_tfidf.meta.json")

    print(f"Loading train data from: {train_path}")
    X_train, y_train = load_jsonl(train_path)
    print(f"Loading test data from:  {test_path}")
    X_test, y_test = load_jsonl(test_path)

    print(f"Train samples: {len(X_train)} | Test samples: {len(X_test)}")

    # Pipeline: FeatureUnion(TfidfVectorizer(word, 1-2), TfidfVectorizer(char_wb, 3-5))
    features = FeatureUnion([
        ("word_tfidf", TfidfVectorizer(
            analyzer="word",
            ngram_range=(1, 2),
            sublinear_tf=True,
            min_df=2
        )),
        ("char_tfidf", TfidfVectorizer(
            analyzer="char_wb",
            ngram_range=(3, 5),
            sublinear_tf=True,
            min_df=2
        )),
    ])

    base_pipeline = Pipeline([
        ("features", features),
        ("clf", LogisticRegression(class_weight="balanced", max_iter=2000, random_state=42))
    ])

    # 5-fold CV over C values [0.5, 1, 2, 5, 10]
    param_grid = {
        "clf__C": [0.5, 1.0, 2.0, 5.0, 10.0]
    }
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    grid = GridSearchCV(
        base_pipeline,
        param_grid=param_grid,
        cv=cv,
        scoring="f1_macro",
        n_jobs=-1,
        verbose=1
    )

    print("\nStarting Cross-Validation over C values [0.5, 1, 2, 5, 10]...")
    grid.fit(X_train, y_train)

    best_model = grid.best_estimator_
    best_c = grid.best_params_["clf__C"]
    print(f"Best C parameter: {best_c} (CV Macro F1: {grid.best_score_:.4f})")

    # Evaluate on the hand-authored test set
    y_pred = best_model.predict(X_test)
    macro_f1 = float(f1_score(y_test, y_pred, average="macro"))
    labels = sorted(list(set(y_train)))

    print("\n" + "=" * 60)
    print("TEST EVALUATION REPORT (Hand-Authored Test Set)")
    print("=" * 60)
    print(classification_report(y_test, y_pred, digits=4))

    print("\nConfusion Matrix (labels in alphabetical order):")
    print(labels)
    cm = confusion_matrix(y_test, y_pred, labels=labels)
    print(cm)

    # Check for misclassifications
    misclassified = []
    for text, true_lbl, pred_lbl in zip(X_test, y_test, y_pred):
        if true_lbl != pred_lbl:
            misclassified.append((text, true_lbl, pred_lbl))

    if misclassified:
        print(f"\nMisclassified Examples ({len(misclassified)} total):")
        for text, true_lbl, pred_lbl in misclassified:
            print(f"  - '{text}': TRUE={true_lbl}, PREDICTED={pred_lbl}")
    else:
        print("\nAll test examples classified correctly!")

    print(f"\nTest Macro-F1: {macro_f1:.4f}")

    if macro_f1 < 0.85:
        print(f"\n[FATAL] Macro-F1 ({macro_f1:.4f}) is below required 0.85 threshold!", file=sys.stderr)
        sys.exit(1)

    # Save model artifact
    joblib.dump(best_model, artifact_joblib)
    print(f"\nModel artifact saved to: {artifact_joblib}")

    # Save metadata
    meta = {
        "version": datetime.now(timezone.utc).isoformat(),
        "backend": "tfidf",
        "labels": labels,
        "best_params": grid.best_params_,
        "trained_rows": len(X_train),
        "test_rows": len(X_test),
        "metrics": {
            "test_macro_f1": macro_f1,
            "cv_best_macro_f1": float(grid.best_score_)
        }
    }
    with open(artifact_meta, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"Metadata saved to:       {artifact_meta}")
    print("=" * 60)


if __name__ == "__main__":
    train()
