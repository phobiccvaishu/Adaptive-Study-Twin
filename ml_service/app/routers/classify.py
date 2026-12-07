from fastapi import APIRouter, HTTPException, Depends, Request
from app.schemas import ClassifyDiagramRequest, ClassifyDiagramResponse

router = APIRouter(prefix="/v1", tags=["classification"])


@router.post("/classify-diagram", response_model=ClassifyDiagramResponse)
async def classify_diagram(payload: ClassifyDiagramRequest, request: Request):
    classifier = getattr(request.app.state, "classifier", None)
    if classifier is None or not classifier.is_loaded():
        raise HTTPException(status_code=503, detail="model_not_loaded")

    result = classifier.predict(payload.text)
    return result
