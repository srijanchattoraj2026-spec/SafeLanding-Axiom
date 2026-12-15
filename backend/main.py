import os
import base64
from typing import List, Optional
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
import httpx

load_dotenv()

app = FastAPI(title="SafeLanding Biomechanical API", version="1.0.0")

# Enable CORS so frontend/html/index.html can call http://localhost:8000 cleanly
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY", "").strip()


class AnalysisRequest(BaseModel):
    movement: str  # "squat", "jump", or "single-leg"
    valgus_angle: float
    left_pct: int
    right_pct: int
    knee_flexion: int
    language: str = "en-IN"  # "en-IN", "hi-IN", or "ta-IN"


class AnalysisResponse(BaseModel):
    risk_level: str
    knee_note: str
    balance_note: str
    stiffness_note: str
    advice: str
    exercises: List[str]


class FollowUpRequest(BaseModel):
    question: str
    risk_level: str
    movement: str
    language: str = "en-IN"


class TTSRequest(BaseModel):
    text: str
    language: str = "en-IN"


def generate_gemini_coaching(req: AnalysisRequest, risk_level: str) -> Optional[dict]:
    if not GEMINI_API_KEY or GEMINI_API_KEY == "your_gemini_api_key_here":
        return None

    lang_map = {"en-IN": "English", "hi-IN": "Hindi", "ta-IN": "Tamil"}
    target_lang = lang_map.get(req.language, "English")

    prompt = (
        f"You are a sports physiotherapist assistant for SafeLanding. Never diagnose an injury. "
        f"Movement: {req.movement}. Peak knee cave-in (valgus): {req.valgus_angle}°. "
        f"Left/Right balance: {req.left_pct}%/{req.right_pct}%. Min knee flexion: {req.knee_flexion}°. "
        f"Risk level: {risk_level}. Write in {target_lang}.\n"
        f"Return ONLY valid JSON with keys: "
        f'"advice" (2 plain-language sentences explaining the movement fault and safety reminder) and '
        f'"exercises" (array of 3 short corrective exercise strings with sets and reps).'
    )

    try:
        from google import genai
        client = genai.Client(api_key=GEMINI_API_KEY)
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
            config={"response_mime_type": "application/json"},
        )
        import json
        return json.loads(response.text)
    except Exception as e:
        print("Gemini fallback triggered:", e)
        return None


@app.get("/")
def health_check():
    return {"status": "SafeLanding FastAPI backend running", "team": "Axiom"}


@app.post("/analyze", response_model=AnalysisResponse)
def analyze_movement(req: AnalysisRequest):
    asymmetry = abs(req.left_pct - req.right_pct)

    # 1. Rule-based biomechanical risk scoring
    if req.valgus_angle >= 18.0 or asymmetry >= 16:
        risk_level = "HIGH RISK"
    elif req.valgus_angle >= 10.0 or asymmetry >= 8 or req.knee_flexion > 148:
        risk_level = "MODERATE RISK"
    else:
        risk_level = "LOW RISK"

    knee_note = (
        "Significant inward knee collapse — high ACL/patellar load"
        if req.valgus_angle >= 18.0
        else "Mild inward knee drift during bend"
        if req.valgus_angle >= 10.0
        else "Healthy knee-over-toe tracking"
    )
    balance_note = (
        f"{asymmetry}% side-to-side load shift"
        if asymmetry >= 8
        else "Balanced bilateral load distribution"
    )
    stiffness_note = (
        "Stiff landing — bend knees deeper to absorb impact"
        if req.knee_flexion > 145
        else "Good hip and knee shock absorption"
    )

    # 2. Try Gemini API for tailored coaching; fallback to deterministic physio rules
    ai_output = generate_gemini_coaching(req, risk_level)
    if ai_output and "advice" in ai_output and "exercises" in ai_output:
        advice = ai_output["advice"]
        exercises = ai_output["exercises"]
    else:
        if risk_level == "HIGH RISK":
            advice = (
                f"High inward knee angle ({req.valgus_angle}°) and {req.left_pct}%/{req.right_pct}% "
                f"side imbalance detected. Pause high-impact jumps and consult a physiotherapist if you feel pain."
            )
            exercises = [
                "Isometric Wall Sit with Band — 3 sets × 30 sec (press knees gently outward)",
                "Glute Bridges — 3 sets × 12 reps (slow 2-second hold at top)",
                "Supported Single-Leg Balance — 3 sets × 25 sec per leg",
            ]
        elif risk_level == "MODERATE RISK":
            advice = (
                f"Your peak knee cave-in reached {req.valgus_angle}° with a {req.left_pct}/{req.right_pct} balance split. "
                f"Strengthening hip abductors and practicing controlled knee alignment will reduce strain over the next 2 weeks."
            )
            exercises = [
                "Glute Bridges — 3 sets × 12 reps (keep knees aligned over toes)",
                "Slow Eccentric Squats — 3 sets × 8 reps (3-second controlled descent)",
                "Single-Leg Balance Hold — 3 sets × 30 seconds per leg",
            ]
        else:
            advice = (
                f"Solid overall alignment ({req.valgus_angle}° deviation, {req.left_pct}/{req.right_pct} balance). "
                f"Keep building single-leg control and soft landing habits to stay injury-free."
            )
            exercises = [
                "Bodyweight Tempo Squats — 3 sets × 10 reps",
                "Soft Stick Jump Landings — 3 sets × 6 reps (hold landing 2 sec)",
                "Single-Leg Reach — 2 sets × 8 reps per side",
            ]

    return AnalysisResponse(
        risk_level=risk_level,
        knee_note=knee_note,
        balance_note=balance_note,
        stiffness_note=stiffness_note,
        advice=advice,
        exercises=exercises,
    )


@app.post("/tts")
async def synthesize_voice(req: TTSRequest):
    if not ELEVENLABS_API_KEY or ELEVENLABS_API_KEY == "your_elevenlabs_api_key_here":
        return {"audio_base64": None, "fallback": True}

    # Multilingual v2 supports English, Hindi, and Tamil
    voice_id = "21m00Tcm4TlvDq8ikWAM"
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    headers = {
        "xi-api-key": ELEVENLABS_API_KEY,
        "Content-Type": "application/json",
    }
    payload = {
        "text": req.text,
        "model_id": "eleven_multilingual_v2",
        "voice_settings": {"stability": 0.5, "similarity_boost": 0.75},
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.post(url, headers=headers, json=payload)
            if res.status_code == 200:
                b64 = base64.b64encode(res.content).decode("utf-8")
                return {"audio_base64": b64, "fallback": False}
    except Exception as e:
        print("ElevenLabs fallback triggered:", e)

    return {"audio_base64": None, "fallback": True}
from history import router as history_router
app.include_router(history_router)

from exercises import router as exercises_router
from followup import router as followup_router
from auth import router as auth_router

app.include_router(exercises_router)
app.include_router(followup_router)
app.include_router(auth_router)
