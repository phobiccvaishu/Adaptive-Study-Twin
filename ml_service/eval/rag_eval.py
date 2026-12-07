"""
rag_eval.py
Retrieval-augmented grounding evaluation script:
- Ingests 3 synthetic study chapters into SessionStore.
- Evaluates Recall@4 and MRR for both dense retrieval (ML_RERANK=false) and CrossEncoder rerank (ML_RERANK=true).
- Evaluates out-of-scope queries (grounded=false classification accuracy).
- Exits non-zero if overall Recall@4 < 0.85 (with rerank false).
"""

import os
import sys
import json
import time

base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, base_dir)

from app.config import settings
from app.rag.chunker import chunk_text
from app.rag.embedder import Embedder
from app.rag.store import SessionStore
from app.rag.retriever import retrieve


def evaluate():
    eval_file = os.path.join(base_dir, "eval", "rag_eval_data.json")
    with open(eval_file, "r", encoding="utf-8") as f:
        data = json.load(f)

    store = SessionStore()
    embedder = Embedder.get_instance()

    print("=" * 65)
    print("PHASE 2: RAG RETRIEVAL & GROUNDING EVALUATION")
    print("=" * 65)

    # 1. Ingest documents
    print("\n[Step 1] Ingesting evaluation documents...")
    doc_meta = {}
    for doc in data["documents"]:
        doc_id = doc["id"]
        t0 = time.perf_counter()
        chunks = chunk_text(doc["text"], max_tokens=settings.chunk_tokens, overlap=settings.chunk_overlap)
        texts = [c["text"] for c in chunks]
        vectors = embedder.embed_documents(texts)
        store.ingest(doc_id, f"{doc_id}.txt", chunks, vectors)
        ms = int((time.perf_counter() - t0) * 1000)
        doc_meta[doc_id] = {"title": doc["title"], "num_chunks": len(chunks), "ms": ms}
        print(f"  - Ingested {doc_id} ('{doc['title'][:40]}...'): {len(chunks)} chunks in {ms}ms")

    # 2. Evaluate retrieval (both without and with reranking)
    modes = [("Dense Only (ML_RERANK=False)", False), ("CrossEncoder Rerank (ML_RERANK=True)", True)]
    results_by_mode = {}

    for mode_name, rerank_flag in modes:
        print(f"\n[Step 2] Evaluating: {mode_name}")
        overall_hits = 0
        overall_mrr_sum = 0.0
        total_queries = 0

        per_doc_stats = {}

        for doc in data["documents"]:
            doc_id = doc["id"]
            hits = 0
            mrr_sum = 0.0
            queries = doc["questions"]

            for q in queries:
                query_text = q["query"]
                expected_substr = q["expected"].lower()

                res = retrieve(doc_id, query_text, top_k=4, store=store, embedder=embedder, rerank_enabled=rerank_flag)
                retrieved_chunks = res["results"]

                rank = None
                for idx, c in enumerate(retrieved_chunks):
                    if expected_substr in c["text"].lower():
                        rank = idx + 1
                        break

                if rank is not None:
                    hits += 1
                    mrr_sum += 1.0 / rank

            num_q = len(queries)
            recall = hits / num_q
            mrr = mrr_sum / num_q
            per_doc_stats[doc_id] = {"recall@4": recall, "mrr": mrr, "total": num_q}

            overall_hits += hits
            overall_mrr_sum += mrr_sum
            total_queries += num_q

        overall_recall = overall_hits / total_queries
        overall_mrr = overall_mrr_sum / total_queries
        results_by_mode[mode_name] = {
            "overall_recall@4": overall_recall,
            "overall_mrr": overall_mrr,
            "per_doc": per_doc_stats,
        }

        print(f"  Overall Recall@4: {overall_recall:.4f} ({overall_hits}/{total_queries})")
        print(f"  Overall MRR:      {overall_mrr:.4f}")
        for doc_id, s in per_doc_stats.items():
            print(f"    - {doc_id:<22} Recall@4: {s['recall@4']:.4f} | MRR: {s['mrr']:.4f}")

    # 3. Evaluate Out-of-Scope Queries (grounded=false classification)
    print("\n[Step 3] Evaluating Out-of-Scope Detection (grounded=False thresholding)...")
    total_oos = 0
    correct_oos = 0
    per_doc_oos = {}

    for doc in data["documents"]:
        doc_id = doc["id"]
        doc_oos_hits = 0
        oos_queries = doc["out_of_scope"]

        for q in oos_queries:
            res = retrieve(doc_id, q, top_k=4, store=store, embedder=embedder, rerank_enabled=False)
            if not res["grounded"]:
                doc_oos_hits += 1

        acc = doc_oos_hits / len(oos_queries)
        per_doc_oos[doc_id] = {"accuracy": acc, "correct": doc_oos_hits, "total": len(oos_queries)}
        correct_oos += doc_oos_hits
        total_oos += len(oos_queries)

    oos_acc = correct_oos / total_oos
    print(f"  Overall Out-of-Scope Detection Accuracy: {oos_acc:.4f} ({correct_oos}/{total_oos})")
    for doc_id, s in per_doc_oos.items():
        print(f"    - {doc_id:<22} Correctly ungrounded: {s['correct']}/{s['total']} ({s['accuracy']*100:.1f}%)")

    # Clean up eval session stores
    for doc in data["documents"]:
        store.delete(doc["id"])

    dense_recall = results_by_mode["Dense Only (ML_RERANK=False)"]["overall_recall@4"]
    print("\n" + "=" * 65)
    print("EVALUATION CONCLUSION:")
    print(f"  Baseline Dense Recall@4: {dense_recall:.4f} (Required >= 0.85)")
    print(f"  CrossEncoder Recall@4:   {results_by_mode['CrossEncoder Rerank (ML_RERANK=True)']['overall_recall@4']:.4f}")
    print(f"  Out-of-Scope Accuracy:   {oos_acc:.4f}")
    print("=" * 65)

    if dense_recall < 0.85:
        print(f"[FATAL] Dense Recall@4 ({dense_recall:.4f}) fell below required 0.85 threshold!", file=sys.stderr)
        sys.exit(1)

    print("Retrieval benchmark PASSED successfully!")


if __name__ == "__main__":
    evaluate()
