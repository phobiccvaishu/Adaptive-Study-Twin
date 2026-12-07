"""Teaching styles the Study Twin can use, and how each one is taught.

Each style is an "arm" of the per-user bandit in ``model.py``. The
instructions are injected into the tutor's system prompt so the local LLM
explains things the way this particular student learns best.
"""

from typing import Dict, List

STYLES: Dict[str, Dict[str, str]] = {
    "visual": {
        "label": "Visual",
        "description": "Diagrams, spatial layouts, tables and mental pictures.",
        "instructions": (
            "Teach VISUALLY. Describe the idea as a picture the student can see. "
            "Use a markdown table or an ASCII-style layout to show structure, "
            "group related parts spatially, and refer to shapes, flows and positions. "
            "Keep paragraphs short; let the layout carry the meaning."
        ),
    },
    "textual": {
        "label": "Reading / notes",
        "description": "Well-structured written explanations and definitions.",
        "instructions": (
            "Teach with CLEAR WRITTEN NOTES. Start with a precise definition, then "
            "explain in well-organised sections with ## headers, **bold** key terms "
            "and bullet points. End with a 3-line summary the student could copy into notes."
        ),
    },
    "practical": {
        "label": "Practice / worked examples",
        "description": "Learn by doing: worked examples and practice problems.",
        "instructions": (
            "Teach BY DOING. Give a one-paragraph idea, then a fully worked example "
            "solved step by step, then ONE short practice problem for the student "
            "to try (put the answer in a final line starting with 'Answer:')."
        ),
    },
    "analogy": {
        "label": "Stories & analogies",
        "description": "Real-world analogies and stories that make ideas stick.",
        "instructions": (
            "Teach THROUGH ANALOGY. Open with an everyday analogy or short story that "
            "maps onto the concept, explicitly map each part of the analogy to the real "
            "idea, then point out where the analogy breaks down."
        ),
    },
    "socratic": {
        "label": "Guided questions",
        "description": "Discovering the answer through guided questions.",
        "instructions": (
            "Teach SOCRATICALLY. Lead the student to the idea with a chain of 3-5 short "
            "guiding questions, each followed by a brief answer that builds on the last. "
            "Finish with one open question for the student to think about."
        ),
    },
    "stepwise": {
        "label": "Step-by-step",
        "description": "Small numbered steps, simplest version first.",
        "instructions": (
            "Teach STEP BY STEP. Break the idea into small numbered steps, starting from "
            "the simplest possible version. Each step is 1-3 sentences and adds exactly "
            "one new piece. Avoid jargon until it has been explained."
        ),
    },
}

STYLE_NAMES: List[str] = list(STYLES.keys())


def instructions_for(style: str) -> str:
    return STYLES.get(style, STYLES["textual"])["instructions"]
