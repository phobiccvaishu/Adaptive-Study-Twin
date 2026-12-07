"""Per-student learning-style model.

This is the part of the Study Twin that *learns how you study*. It is a
hierarchical Bayesian multi-armed bandit, trained online from your own
behaviour, with no external model or API involved:

* Every teaching style (see ``styles.py``) is an arm with a Beta(alpha, beta)
  belief about "how well does this style work for this student?".
* Beliefs exist at two levels: overall for the student, and per subject
  (maths may need worked examples while history works best as stories).
  A subject with little data borrows strength from the student's overall
  belief, which in turn starts from the population average of all students.
* Each answer is taught in a style chosen by Thompson sampling, so the twin
  mostly uses what works but keeps testing alternatives.
* Signals update the beliefs: thumbs up/down, quiz accuracy after being
  taught (the strongest signal), confusion follow-ups, and explicit requests
  ("can you show me a diagram?").
* Old evidence decays slowly so the model follows you as your habits change.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

import numpy as np

from app.learner.styles import STYLE_NAMES

# --- Hyper-parameters -------------------------------------------------------

# How strongly the student-level belief acts as a prior for a new subject.
SUBJECT_PRIOR_STRENGTH = 4.0
# How strongly the population average acts as a prior for a new student.
POPULATION_PRIOR_STRENGTH = 2.0
# Per-update multiplicative decay of past evidence (allows preferences to drift).
DECAY = 0.985
# Weight of each signal type (quiz outcomes say the most about real learning).
SIGNAL_WEIGHTS = {
    "thumbs": 1.0,
    "quiz": 2.0,
    "confusion": 1.0,
    "explicit": 1.5,
    "onboarding": 1.5,
}

_USER_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_POPULATION_FILE = "_population.json"


def validate_user_id(user_id: str) -> str:
    if not isinstance(user_id, str) or not _USER_ID_RE.match(user_id):
        raise ValueError("invalid_user_id")
    return user_id


def subject_key(subject: Optional[str]) -> Optional[str]:
    if not subject:
        return None
    key = re.sub(r"[^a-z0-9]+", "-", subject.strip().lower()).strip("-")
    return key[:48] or None


# --- Implicit signal detection from chat messages -------------------------

_STYLE_CUES: Dict[str, List[str]] = {
    "visual": [r"\bdiagram", r"\bdraw\b", r"\bvisuali[sz]e", r"\bpicture\b", r"\bchart\b",
               r"\bflow ?chart", r"\btable\b", r"\bshow me\b", r"\bmind ?map"],
    "practical": [r"\bexample", r"\bpractice\b", r"\bexercise", r"\bproblem to (try|solve)",
                  r"\bworked\b", r"\bhands[- ]on\b", r"\bsolve\b"],
    "analogy": [r"\banalog", r"\breal[- ]world\b", r"\breal life\b", r"\blike i'?m (five|5)\b",
                r"\beli5\b", r"\bmetaphor", r"\bstory\b"],
    "socratic": [r"\bquiz me\b", r"\bask me\b", r"\bguide me\b", r"\bhelp me figure"],
    "stepwise": [r"\bstep[- ]by[- ]step\b", r"\bsteps\b", r"\bbreak (it )?down\b", r"\bslowly\b",
                 r"\bsimpl(e|er|y|ify)\b", r"\bfrom scratch\b", r"\bbasics\b"],
    "textual": [r"\bnotes\b", r"\bdefin(e|ition)", r"\bsummar", r"\bin detail\b", r"\bdetailed\b"],
}
_CONFUSION_CUES = [
    r"\bdon'?t (get|understand)\b", r"\bdidn'?t (get|understand)\b", r"\bconfus",
    r"\bnot clear\b", r"\bstill (lost|unclear|don'?t)\b", r"\bmakes no sense\b",
    r"\blost me\b", r"\bwhat\?+$", r"\bhuh\b", r"\bexplain again\b", r"\bi'?m lost\b",
]


def detect_style_request(message: Optional[str]) -> Optional[str]:
    if not message:
        return None
    text = message.lower()
    best, best_hits = None, 0
    for style, patterns in _STYLE_CUES.items():
        hits = sum(1 for p in patterns if re.search(p, text))
        if hits > best_hits:
            best, best_hits = style, hits
    return best


def detect_confusion(message: Optional[str]) -> bool:
    if not message:
        return False
    text = message.lower().strip()
    return any(re.search(p, text) for p in _CONFUSION_CUES)


# --- Belief containers -------------------------------------------------------

def _fresh_counts() -> Dict[str, List[float]]:
    # Evidence only (no prior); priors are added at read time.
    return {s: [0.0, 0.0] for s in STYLE_NAMES}


@dataclass
class UserModel:
    user_id: str
    overall: Dict[str, List[float]] = field(default_factory=_fresh_counts)
    subjects: Dict[str, Dict[str, List[float]]] = field(default_factory=dict)
    onboarding: Dict[str, float] = field(default_factory=dict)
    interactions: int = 0
    last_style: Optional[str] = None
    last_subject: Optional[str] = None
    updated_at: float = field(default_factory=time.time)

    def to_json(self) -> dict:
        return {
            "user_id": self.user_id,
            "overall": self.overall,
            "subjects": self.subjects,
            "onboarding": self.onboarding,
            "interactions": self.interactions,
            "last_style": self.last_style,
            "last_subject": self.last_subject,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_json(cls, data: dict) -> "UserModel":
        m = cls(user_id=data["user_id"])
        m.overall.update({k: list(v) for k, v in data.get("overall", {}).items() if k in STYLE_NAMES})
        for subj, counts in data.get("subjects", {}).items():
            c = _fresh_counts()
            c.update({k: list(v) for k, v in counts.items() if k in STYLE_NAMES})
            m.subjects[subj] = c
        m.onboarding = {k: float(v) for k, v in data.get("onboarding", {}).items() if k in STYLE_NAMES}
        m.interactions = int(data.get("interactions", 0))
        m.last_style = data.get("last_style")
        m.last_subject = data.get("last_subject")
        m.updated_at = float(data.get("updated_at", time.time()))
        return m


class StyleLearner:
    """Stores one ``UserModel`` per student on disk and answers queries."""

    def __init__(self, data_dir: str, seed: Optional[int] = None):
        self.data_dir = data_dir
        os.makedirs(data_dir, exist_ok=True)
        self._lock = threading.RLock()
        self._rng = np.random.default_rng(seed)
        self._population = self._load_population()

    # ---------- persistence ----------
    def _path(self, user_id: str) -> str:
        return os.path.join(self.data_dir, f"{validate_user_id(user_id)}.json")

    def _load_population(self) -> Dict[str, List[float]]:
        path = os.path.join(self.data_dir, _POPULATION_FILE)
        counts = _fresh_counts()
        if os.path.exists(path):
            with open(path, "r", encoding="utf-8") as f:
                counts.update({k: list(v) for k, v in json.load(f).items() if k in STYLE_NAMES})
        return counts

    def _save_population(self) -> None:
        self._atomic_write(os.path.join(self.data_dir, _POPULATION_FILE), self._population)

    @staticmethod
    def _atomic_write(path: str, payload: dict) -> None:
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f)
        os.replace(tmp, path)

    def load(self, user_id: str) -> UserModel:
        path = self._path(user_id)
        with self._lock:
            if os.path.exists(path):
                with open(path, "r", encoding="utf-8") as f:
                    return UserModel.from_json(json.load(f))
            return UserModel(user_id=user_id)

    def save(self, model: UserModel) -> None:
        model.updated_at = time.time()
        with self._lock:
            self._atomic_write(self._path(model.user_id), model.to_json())

    def delete(self, user_id: str) -> bool:
        path = self._path(user_id)
        with self._lock:
            if os.path.exists(path):
                os.remove(path)
                return True
        return False

    # ---------- beliefs ----------
    def _population_prior(self) -> Dict[str, Tuple[float, float]]:
        out = {}
        for s in STYLE_NAMES:
            a, b = self._population[s]
            mean = (a + 1.0) / (a + b + 2.0)
            out[s] = (1.0 + mean * POPULATION_PRIOR_STRENGTH, 1.0 + (1 - mean) * POPULATION_PRIOR_STRENGTH)
        return out

    def _overall_posterior(self, m: UserModel) -> Dict[str, Tuple[float, float]]:
        prior = self._population_prior()
        post = {}
        for s in STYLE_NAMES:
            pa, pb = prior[s]
            a, b = m.overall[s]
            post[s] = (pa + a + m.onboarding.get(s, 0.0), pb + b)
        return post

    def posterior(self, m: UserModel, subject: Optional[str] = None) -> Dict[str, Tuple[float, float]]:
        overall = self._overall_posterior(m)
        key = subject_key(subject)
        if not key or key not in m.subjects:
            return overall
        post = {}
        for s in STYLE_NAMES:
            oa, ob = overall[s]
            mean = oa / (oa + ob)
            a, b = m.subjects[key][s]
            post[s] = (mean * SUBJECT_PRIOR_STRENGTH + a, (1 - mean) * SUBJECT_PRIOR_STRENGTH + b)
        return post

    @staticmethod
    def _means(post: Dict[str, Tuple[float, float]]) -> Dict[str, float]:
        return {s: a / (a + b) for s, (a, b) in post.items()}

    # ---------- public API ----------
    def recommend(self, user_id: str, subject: Optional[str] = None, message: Optional[str] = None) -> dict:
        with self._lock:
            m = self.load(user_id)
            post = self.posterior(m, subject)
            means = self._means(post)
            best = max(means, key=means.get)

            requested = detect_style_request(message)
            confused = detect_confusion(message)

            if confused and m.last_style:
                # The last explanation did not land: learn from it, and switch style.
                self._apply(m, m.last_style, 0.15, "confusion", m.last_subject)
                post = self.posterior(m, subject)
                means = self._means(post)
                best = max(means, key=means.get)

            if requested:
                style, reason, explored = requested, "explicit_request", False
                self._apply(m, requested, 1.0, "explicit", subject)
            else:
                candidates = {s: self._rng.beta(a, b) for s, (a, b) in post.items()}
                if confused and m.last_style in candidates and len(candidates) > 1:
                    candidates.pop(m.last_style)
                style = max(candidates, key=candidates.get)
                explored = style != best
                reason = "switch_after_confusion" if confused else ("exploring" if explored else "best_match")

            m.interactions += 1
            m.last_style = style
            m.last_subject = subject_key(subject)
            self.save(m)

            evidence = sum(a + b for a, b in m.overall.values())
            return {
                "style": style,
                "reason": reason,
                "explored": explored,
                "confused": confused,
                "bestStyle": best,
                "scores": {s: round(v, 4) for s, v in means.items()},
                "confidence": round(min(1.0, evidence / 30.0), 3),
            }

    def _apply(self, m: UserModel, style: str, reward: float, signal: str, subject: Optional[str]) -> None:
        if style not in STYLE_NAMES:
            raise ValueError("unknown_style")
        reward = float(min(1.0, max(0.0, reward)))
        weight = SIGNAL_WEIGHTS.get(signal, 1.0)

        def update(counts: Dict[str, List[float]]):
            for s in STYLE_NAMES:
                counts[s][0] *= DECAY
                counts[s][1] *= DECAY
            counts[style][0] += reward * weight
            counts[style][1] += (1.0 - reward) * weight

        update(m.overall)
        key = subject_key(subject)
        if key:
            update(m.subjects.setdefault(key, _fresh_counts()))
        # Population evidence is not decayed: it is a slow, long-run average.
        self._population[style][0] += reward * weight * 0.1
        self._population[style][1] += (1.0 - reward) * weight * 0.1
        self._save_population()

    def feedback(self, user_id: str, style: str, reward: float, signal: str = "thumbs",
                 subject: Optional[str] = None) -> dict:
        with self._lock:
            m = self.load(user_id)
            self._apply(m, style, reward, signal, subject)
            self.save(m)
            return self.profile(user_id)

    def onboarding(self, user_id: str, answers: List[str]) -> dict:
        """Cold start from the onboarding questionnaire (each answer names a style)."""
        with self._lock:
            m = self.load(user_id)
            m.onboarding = {}
            for style in answers:
                if style in STYLE_NAMES:
                    m.onboarding[style] = m.onboarding.get(style, 0.0) + SIGNAL_WEIGHTS["onboarding"]
            self.save(m)
            return self.profile(user_id)

    def profile(self, user_id: str) -> dict:
        with self._lock:
            m = self.load(user_id)
            overall = self._means(self.posterior(m))
            ranked = sorted(overall, key=overall.get, reverse=True)
            subjects = {}
            for key in m.subjects:
                means = self._means(self.posterior(m, key))
                subjects[key] = {"best": max(means, key=means.get),
                                 "scores": {s: round(v, 4) for s, v in means.items()}}
            evidence = sum(a + b for a, b in m.overall.values())
            return {
                "userId": user_id,
                "primaryStyle": ranked[0],
                "ranking": ranked,
                "scores": {s: round(v, 4) for s, v in overall.items()},
                "subjects": subjects,
                "interactions": m.interactions,
                "evidence": round(evidence, 2),
                "confidence": round(min(1.0, evidence / 30.0), 3),
                "lastStyle": m.last_style,
            }
