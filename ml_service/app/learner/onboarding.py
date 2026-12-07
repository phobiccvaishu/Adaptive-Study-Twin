"""Short onboarding questionnaire used to give a new student's model a head start.

Every option maps to one teaching style; the selected styles become prior
pseudo-evidence in ``StyleLearner.onboarding``. Real behaviour quickly
outweighs these answers.
"""

QUESTIONS = [
    {
        "id": "q1",
        "question": "You need to learn how a car engine works. What helps most?",
        "options": [
            {"text": "A labelled diagram of the parts", "style": "visual"},
            {"text": "A clear written explanation", "style": "textual"},
            {"text": "Taking one apart (or a simulation)", "style": "practical"},
            {"text": "Comparing it to something I already know", "style": "analogy"},
        ],
    },
    {
        "id": "q2",
        "question": "When a topic feels hard, you prefer the teacher to...",
        "options": [
            {"text": "Break it into small steps", "style": "stepwise"},
            {"text": "Ask me questions until I get it", "style": "socratic"},
            {"text": "Show me a worked example", "style": "practical"},
            {"text": "Draw it out", "style": "visual"},
        ],
    },
    {
        "id": "q3",
        "question": "Before an exam, you usually...",
        "options": [
            {"text": "Re-read and rewrite my notes", "style": "textual"},
            {"text": "Solve past papers", "style": "practical"},
            {"text": "Make mind maps or charts", "style": "visual"},
            {"text": "Explain it to myself as a story", "style": "analogy"},
        ],
    },
    {
        "id": "q4",
        "question": "Which explanation would you rather read?",
        "options": [
            {"text": "1, 2, 3... one small idea at a time", "style": "stepwise"},
            {"text": "A short story that makes it click", "style": "analogy"},
            {"text": "A neat definition with key points", "style": "textual"},
            {"text": "A few questions that lead me to the answer", "style": "socratic"},
        ],
    },
    {
        "id": "q5",
        "question": "You remember things best when you...",
        "options": [
            {"text": "See them", "style": "visual"},
            {"text": "Do them", "style": "practical"},
            {"text": "Work them out yourself", "style": "socratic"},
            {"text": "Read and write them", "style": "textual"},
        ],
    },
]
