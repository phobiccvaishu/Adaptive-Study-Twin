from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.learner import get_learner
from app.learner.model import StyleLearner, validate_user_id
from app.learner.onboarding import QUESTIONS
from app.learner.styles import STYLES, instructions_for

router = APIRouter(tags=["learner"])


class RecommendRequest(BaseModel):
    userId: str
    subject: Optional[str] = Field(default=None, max_length=200)
    message: Optional[str] = Field(default=None, max_length=8000)


class FeedbackRequest(BaseModel):
    userId: str
    style: str
    reward: float = Field(ge=0.0, le=1.0)
    signal: Literal["thumbs", "quiz", "confusion", "explicit"] = "thumbs"
    subject: Optional[str] = Field(default=None, max_length=200)


class OnboardingRequest(BaseModel):
    userId: str
    answers: List[str] = Field(max_length=20)


def _check_user(user_id: str) -> str:
    try:
        return validate_user_id(user_id)
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid_user_id")


@router.get("/styles")
def list_styles():
    return {name: {"label": s["label"], "description": s["description"]} for name, s in STYLES.items()}


@router.get("/onboarding/questions")
def onboarding_questions():
    return QUESTIONS


@router.post("/recommend")
def recommend(body: RecommendRequest, learner: StyleLearner = Depends(get_learner)):
    _check_user(body.userId)
    rec = learner.recommend(body.userId, body.subject, body.message)
    rec["instructions"] = instructions_for(rec["style"])
    rec["label"] = STYLES[rec["style"]]["label"]
    return rec


@router.post("/feedback")
def feedback(body: FeedbackRequest, learner: StyleLearner = Depends(get_learner)):
    _check_user(body.userId)
    if body.style not in STYLES:
        raise HTTPException(status_code=422, detail="unknown_style")
    return learner.feedback(body.userId, body.style, body.reward, body.signal, body.subject)


@router.post("/onboarding")
def onboarding(body: OnboardingRequest, learner: StyleLearner = Depends(get_learner)):
    _check_user(body.userId)
    return learner.onboarding(body.userId, body.answers)


@router.get("/profile/{user_id}")
def profile(user_id: str, learner: StyleLearner = Depends(get_learner)):
    _check_user(user_id)
    return learner.profile(user_id)


@router.delete("/profile/{user_id}")
def delete_profile(user_id: str, learner: StyleLearner = Depends(get_learner)):
    _check_user(user_id)
    return {"deleted": learner.delete(user_id)}
