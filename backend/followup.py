import os
from fastapi import APIRouter
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()
router = APIRouter(tags=["followup"])
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()

SAFE_REPLY = (
    "I can't answer that right now. If you feel pain or are unsure, "
    "stop the exercise and see a physiotherapist."
)

LANGUAGE_NAMES = {
    "en-IN": "English",
    "hi-IN": "Hindi",
    "ta-IN": "Tamil",
}


class FollowUpRequest(BaseModel):
    question: str
    risk_level: str
    movement: str
    language: str = "en-IN"


@router.post("/followup")
def answer_question(req: FollowUpRequest):
    if not GEMINI_API_KEY:
        return {"answer": SAFE_REPLY, "fallback": True}

    target_lang = LANGUAGE_NAMES.get(req.language, "English")
    prompt = (
        f"You are a supportive sports movement coach helping an athlete understand their "
        f"{req.movement} screening result (Risk Level: {req.risk_level}).\n"
        f"User question: \"{req.question}\"\n\n"
        f"Strict rules:\n"
        f"1. Reply in {target_lang}.\n"
        f"2. Keep your answer to 2 or 3 short, plain-word sentences that a non-gym-goer easily understands.\n"
        f"3. NEVER name, diagnose, or guess any medical condition or specific injury.\n"
        f"4. If the question mentions pain, soreness, swelling, or sharp discomfort, advise stopping the exercise and consulting a licensed physiotherapist."
    )

    try:
        from google import genai

        client = genai.Client(api_key=GEMINI_API_KEY)
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
        )
        answer_text = (response.text or "").strip()
        if not answer_text:
            return {"answer": SAFE_REPLY, "fallback": True}
        return {"answer": answer_text, "fallback": False}
    except Exception:
        return {"answer": SAFE_REPLY, "fallback": True}


if __name__ == "__main__":
    import uvicorn
    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(router)
    uvicorn.run(app, port=8002)