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


def _offline_coach_reply(req: FollowUpRequest) -> str:
    q = (req.question or "").lower()
    risk = (req.risk_level or "MODERATE").upper()
    mov = (req.movement or "squat/landing").lower()
    lang = req.language or "en-IN"

    if any(k in q for k in ("pain", "hurt", "swell", "sharp", "ache", "दर्द", "வலி")):
        replies = {
            "en-IN": (
                "Stop the exercise right away if you feel sharp pain, joint locking, or swelling—never push through knee pain. "
                "Rest the joint and consult a licensed physiotherapist before returning to impact or jumping drills."
            ),
            "hi-IN": "यदि आपको तेज़ दर्द या सूजन महसूस हो, तो तुरंत व्यायाम रोक दें। घुटने के दर्द के साथ कभी अभ्यास न करें और फिजियोथेरेपिस्ट से सलाह लें।",
            "ta-IN": "கூர்மையான வலி அல்லது வீக்கம் ஏற்பட்டால் உடனடியாக பயிற்சியை நிறுத்துங்கள். வலியுடன் விளையாட வேண்டாம்; பிசியோதெரபிஸ்டை அணுகவும்.",
        }
    elif any(k in q for k in ("sport", "play", "match", "practice", "game", "खेल", "விளையா")):
        if risk == "HIGH":
            en = (
                f"Because your {mov} check showed a HIGH risk pattern, pause full-speed cutting and jumping until your knee alignment steadies. "
                "Stick to controlled hip and balance drills first, and check in with a physiotherapist if you feel any discomfort."
            )
        else:
            en = (
                f"With a {risk} risk result on your {mov} test, you can keep doing light, controlled training while avoiding sudden max-effort cuts until your knee tracks steadily over your toes. "
                "Stop immediately if you feel any knee pain or instability."
            )
        replies = {
            "en-IN": en,
            "hi-IN": f"आपके {mov} परीक्षण में {risk} जोखिम स्तर आया है। नियंत्रित अभ्यास जारी रखें, लेकिन जब तक घुटनों का संतुलन स्थिर न हो जाए, तेज़ कूद से बचें।",
            "ta-IN": f"உங்கள் {mov} சோதனையில் {risk} ஆபத்து நிலை உள்ளது. கட்டுப்படுத்தப்பட்ட பயிற்சிகளை மட்டும் செய்யவும்; வலி ஏற்பட்டால் உடனே நிறுத்தவும்.",
        }
    elif any(k in q for k in ("cave", "inward", "valgus", "knee", "knees", "घुटने", "முட்டி")):
        replies = {
            "en-IN": (
                f"Inward knee cave-in during a {mov} usually happens when your outer hip muscles fatigue or your ankles feel tight, letting the thigh roll inward. "
                "Focus on gently pressing your knees outward in line with your middle toes and landing softly with bent hips and knees."
            ),
            "hi-IN": f"{mov} के दौरान घुटनों का अंदर की ओर झुकना अक्सर कूल्हे की मांसपेशियों की कमज़ोरी या टखने की जकड़न से होता है। घुटनों को पंजों की सीध में रखकर अभ्यास करें।",
            "ta-IN": f"{mov} செய்யும்போது முட்டிகள் உள்நோக்கிச் சாய்வது இடுப்பு தசை பலவீனம் அல்லது கணுக்கால் இறுக்கத்தால் ஏற்படுகிறது. முட்டிகளை கால் விரல்களுக்கு நேராக வைத்து பயிற்சி செய்யவும்.",
        }
    else:
        replies = {
            "en-IN": (
                f"For your {mov} ({risk} risk level), focus on slow, controlled reps where your knees stay aligned over your second and third toes and your hips sit back smoothly. "
                "Practice the 3 corrective drills above three times a week, and stop right away if any movement causes pain."
            ),
            "hi-IN": f"अपने {mov} ({risk} जोखिम) को सुधारने के लिए धीमे और नियंत्रित दोहराव करें और घुटनों को पंजों की सीध में रखें। दर्द होने पर तुरंत रुकें।",
            "ta-IN": f"உங்கள் {mov} ({risk} நிலை) சீராக, முட்டிகளை கால் விரல்களுக்கு நேராக வைத்து மெதுவாகப் பயிற்சி செய்யவும். வலி ஏற்பட்டால் நிறுத்தவும்.",
        }

    return replies.get(lang, replies["en-IN"])


@router.post("/followup")
def answer_question(req: FollowUpRequest):
    if not GEMINI_API_KEY or GEMINI_API_KEY in ("your_gemini_api_key_here", "paste_your_gemini_api_key_here"):
        return {"answer": _offline_coach_reply(req), "fallback": True}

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
            return {"answer": _offline_coach_reply(req), "fallback": True}
        return {"answer": answer_text, "fallback": False}
    except Exception:
        return {"answer": _offline_coach_reply(req), "fallback": True}


if __name__ == "__main__":
    import uvicorn
    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(router)
    uvicorn.run(app, port=8002)
