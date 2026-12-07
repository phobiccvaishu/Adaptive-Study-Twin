from typing import List, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.llm.engine import LLMUnavailable, LocalLLM, get_llm

router = APIRouter(tags=["llm"])


class Message(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(max_length=20000)


class ChatRequest(BaseModel):
    messages: List[Message] = Field(min_length=1, max_length=40)
    maxTokens: int = Field(default=512, ge=16, le=4096)
    temperature: float = Field(default=0.7, ge=0.0, le=2.0)


@router.get("/status")
def status(llm: LocalLLM = Depends(get_llm)):
    return llm.status()


# Plain `def` so FastAPI runs the (blocking, CPU-heavy) generation in a worker thread.
@router.post("/chat")
def chat(body: ChatRequest, llm: LocalLLM = Depends(get_llm)):
    try:
        return llm.chat([m.model_dump() for m in body.messages], body.maxTokens, body.temperature)
    except LLMUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))
