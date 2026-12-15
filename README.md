# SafeLanding · AI Movement & Knee Alignment Screening

**Team Axiom** · Edge-first, privacy-preserving movement screening built with **MediaPipe Pose (33-point 3D tracking)** and **FastAPI**.

---

## Core Capabilities

- **100% On-Device Video Processing:** Raw webcam frames never leave the user's browser—only numeric angles and summary scores reach the backend.
- **3D Knee Bend vs. Inward Knee Cave-In:** Uses MediaPipe `poseWorldLandmarks` for true 3D knee bend angles alongside frontal medial knee drift (less than 10° target) and side-to-side hip tilt.
- **Session Progress Tracking (`POST /sessions` & `GET /sessions/{user_id}`):** Compares each retest against the user's baseline test and displays plain-word progress summaries.
- **Plain-Word Movement Coach & Corrective Exercises (`GET /exercises`):** Step-by-step home drills with safety reminders, tailored to each athlete's movement pattern.
- **Multilingual Voice & AI Follow-Up (`POST /followup`, `POST /tts`):** Live voice cues and Q&A in English, Hindi (`hi-IN`), and Tamil (`ta-IN`).
- **Protected Admin & Physio Endpoints (`GET /auth/accounts`, `GET /physio/flagged`):** Salted `scrypt` account storage with `X-Admin-Password` authentication.

---

## Quick Start (Windows Local Demo)

1. Double-click **`Start_SafeLanding.bat`** in the project root, or run manually:
   cd backend
   pip install -r requirements.txt
   uvicorn main:app --reload --port 8000
2. Open `frontend/html/index.html` (or serve `frontend/` via `python -m http.server 5500` and open `http://127.0.0.1:5500/html/index.html`).

---

## Environment Variables (`backend/.env`)

GEMINI_API_KEY=your_gemini_api_key_here
ELEVENLABS_API_KEY=your_elevenlabs_api_key_here
ADMIN_PASSWORD=your_strong_admin_password

---

## Mobile Testing (HTTPS Required for Phone Camera)

Mobile browsers require `https://` for `getUserMedia`:
1. Deploy `backend/` to Render (`uvicorn main:app --host 0.0.0.0 --port $PORT`) with `ADMIN_PASSWORD` and `GEMINI_API_KEY` set in Render's environment variables.
2. Host `frontend/` on GitHub Pages (or Netlify/Vercel) and open:
   `https://your-frontend-url/html/index.html?api=https://your-render-url.onrender.com`
