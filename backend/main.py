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
GEMINI_TIMEOUT_MS = 10_000  # google-genai HttpOptions.timeout is in milliseconds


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
        f"Left/Right side-to-side lean: {req.left_pct}%/{req.right_pct}% (from hip height: the higher "
        f"number is the side the person leaned toward, with that hip dropping lower). This figure is a "
        f"side-to-side lean, NOT body weight: never describe it as weight on a leg or as a weight split. "
        f"Min knee flexion: {req.knee_flexion}°. "
        f"Risk level: {risk_level}. Write in {target_lang}.\n"
        f"Return ONLY valid JSON with keys: "
        f'"advice" (2 plain-language sentences explaining the movement fault and safety reminder) and '
        f'"exercises" (array of 3 short corrective exercise strings with sets and reps).'
    )

    try:
        from google import genai
        from google.genai import types
        client = genai.Client(
            api_key=GEMINI_API_KEY,
            http_options=types.HttpOptions(timeout=GEMINI_TIMEOUT_MS),
        )
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                http_options=types.HttpOptions(timeout=GEMINI_TIMEOUT_MS),
            ),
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
        "Your knees fell a lot inward toward each other as you bent. This puts extra strain on your knees."
        if req.valgus_angle >= 18.0
        else "Your knees drifted a little inward as you bent."
        if req.valgus_angle >= 10.0
        else "Your knees stayed nicely in line over your toes."
    )
    # left_pct/right_pct come from hip height: the higher number is the side
    # whose hip sat lower, i.e. the side the person leaned toward.
    lean_side = "left" if req.left_pct > req.right_pct else "right"
    leaned = asymmetry >= 8
    balance_note = (
        f"You leaned toward your {lean_side} side as you moved, and your {lean_side} hip dropped lower than the other."
        if leaned
        else "You stayed level from side to side as you moved."
    )
    stiffness_note = (
        "You landed with fairly straight legs. Bend your knees more as you land to soften the impact."
        if req.knee_flexion > 145
        else "You bent your hips and knees well to soften the landing."
    )

    # 2. Try Gemini API for tailored coaching; fall back to fixed plain-word advice
    ai_output = generate_gemini_coaching(req, risk_level)
    if ai_output and "advice" in ai_output and "exercises" in ai_output:
        advice = ai_output["advice"]
        exercises = ai_output["exercises"]
    else:
        knee_part = (
            f"Your knees fell inward a lot ({req.valgus_angle}°)"
            if req.valgus_angle >= 18.0
            else f"Your knees drifted inward a little ({req.valgus_angle}°)"
            if req.valgus_angle >= 10.0
            else f"Your knees stayed well in line ({req.valgus_angle}°)"
        )
        lean_part = (
            f"you leaned toward your {lean_side} side, with your {lean_side} hip dropping lower"
            if leaned
            else "you stayed level from side to side"
        )
        if risk_level == "HIGH RISK":
            advice = (
                f"{knee_part} and {lean_part}. Take a break from jumping and hard sports for now, "
                f"do the gentle exercises below, and see a physiotherapist if anything hurts."
            )
            exercises = [
                "Wall Sit — 3 holds of 30 seconds (gently push your knees outward)",
                "Hip Lift (Bridge) — 3 sets of 12 (hold 2 seconds at the top)",
                "Single-Leg Balance, holding a chair — 3 holds of 25 seconds per leg",
            ]
        elif risk_level == "MODERATE RISK":
            advice = (
                f"{knee_part} and {lean_part}. Doing the exercises below for the next 2 weeks "
                f"will make your hips stronger and help keep your knees in line and your hips level."
            )
            exercises = [
                "Hip Lift (Bridge) — 3 sets of 12 (keep your knees in line with your toes)",
                "Slow Squat — 3 sets of 8 (take 3 seconds to go down)",
                "Single-Leg Balance — 3 holds of 30 seconds per leg",
            ]
        else:
            advice = (
                f"{knee_part} and {lean_part}. Keep practicing balancing on one leg "
                f"and landing softly to stay strong."
            )
            exercises = [
                "Slow Squat — 3 sets of 10",
                "Soft Landing Practice — 3 sets of 6 small hops (hold each landing for 2 seconds)",
                "Stand on One Leg and Reach Forward — 2 sets of 8 per side",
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
from auth import router as auth_router
app.include_router(auth_router)
from exercises import router as exercises_router
app.include_router(exercises_router)
from followup import router as followup_router
app.include_router(followup_router)
