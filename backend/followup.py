import os
from fastapi import APIRouter
from pydantic import BaseModel
from dotenv import load_dotenv

ENV_PATH = os.path.join(os.path.dirname(__file__), ".env")
load_dotenv(dotenv_path=ENV_PATH)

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


def offline_coach_reply(req: FollowUpRequest) -> str:
    q = req.question.lower()
    if any(word in q for word in ["pain", "hurt", "sharp", "ache", "swell", "sore"]):
        return (
            "If you feel sharp pain or discomfort around your joint, stop the exercise right away. "
            "Rest the area and consult a licensed physiotherapist before resuming training."
        )
    if any(word in q for word in ["cave", "inward", "valgus", "wobble", "collapse"]):
        return (
            "Knees usually drift inward when the outer hip muscles tire faster than the thighs. "
            "Focus on pushing your knees gently outward over your middle toes and practice the Glute Bridge and Side-Lying Leg Raise."
        )
    if any(word in q for word in ["sport", "play", "play?", "game", "match", "run"]):
        if "HIGH" in req.risk_level.upper():
            return (
                "Because your screening showed a High Risk pattern, pause high-impact cutting and jumping sports for 1 to 2 weeks. "
                "Complete your daily corrective exercises first and re-screen before returning to full matches."
            )
        return (
            "You can continue light training, provided you stay completely pain-free and warm up with Glute Bridges first. "
            "Focus on soft, controlled knee alignment during every landing and change of direction."
        )
    return (
        f"For your {req.movement} screening ({req.risk_level}), focus on slow, controlled repetitions while keeping your kneecaps aligned over your toes. "
        "Follow the step-by-step exercises above 4 to 5 days a week and re-test in 14 days."
    )


@router.post("/followup")
def answer_question(req: FollowUpRequest):
    if not GEMINI_API_KEY:
        return {"answer": offline_coach_reply(req), "fallback": True}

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
            return {"answer": offline_coach_reply(req), "fallback": True}
        return {"answer": answer_text, "fallback": False}
    except Exception:
        return {"answer": offline_coach_reply(req), "fallback": True}


if __name__ == "__main__":
    import uvicorn
    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(router)
    uvicorn.run(app, port=8002)
