# SafeLanding

Real-Time Biomechanical Movement Screening & Injury Prevention Engine

Built by Team Axiom, SafeLanding uses on-device 33-point computer vision and a FastAPI biomechanical scoring engine to identify risky lower-limb movement patterns, store athlete accounts, and generate plain-word corrective exercise routines with interactive AI coaching.

---

## Overview

Non-contact ACL tears, patellofemoral pain, and lower-limb overuse injuries are often preceded by measurable movement faults such as dynamic knee valgus (inward knee collapse), bilateral pelvic asymmetry, and stiff landing mechanics. Clinical motion-capture labs are expensive and inaccessible to most amateur athletes and local clubs.

SafeLanding turns a standard webcam or phone camera into a preventive screening tool:

* **No Wearable Sensors:** Requires only a camera positioned 2 to 3 meters away with full head-to-toe visibility.
* **On-Device Video Privacy:** Video frames are processed locally in the browser and never uploaded to external servers. Only extracted joint angles are sent to the backend for scoring.
* **Persistent Athlete Accounts:** Stores registered athlete and clinician profiles in a local SQLite database with an in-app accounts registry view.
* **Actionable Corrective Plans:** Translates joint angles into plain-language physiotherapy feedback, step-by-step exercise guides, and interactive Q&A in English, Hindi, and Tamil.

---

## Key Features

* **Athlete & Coach Portal (`backend/auth.py`):** Supports account registration, login, and quick guest demo mode, backed by a SQLite database (`safelanding_users.db`) with SHA-256 password hashing and a live Accounts DB directory view.
* **Stabilized 33-Point Pose Tracking:** Uses MediaPipe Pose (`modelComplexity: 1`) paired with an Exponential Moving Average (EMA, `alpha = 0.52`) landmark filter to eliminate frame-to-frame skeleton jitter during squats and jump landings.
* **Real-Time Alignment Overlay:** Renders a composite canvas stream with dynamic color-coded knee alignment rings (green for optimal tracking, amber for mild drift, red for high valgus strain), alongside a live HUD tracking knee valgus, knee flexion, trunk lean, and completed reps.
* **Unlimited User-Controlled Recording:** Replaces fixed countdown timers with an open-ended stopwatch and local `MediaRecorder` capture, allowing athletes to perform sets at their own pace until clicking Finish Screening.
* **Plain-Word Exercise Library (`backend/exercises.py`):** Serves an 8-exercise physiotherapy guide (`glute-bridge`, `wall-sit`, `single-leg-balance`, `slow-squat`, `soft-landing-practice`, `side-lying-leg-raise`, `step-down`, and `calf-raise`) with target sets and step-by-step instructions written for everyday users.
* **Interactive AI Follow-Up Coach (`backend/followup.py`):** Allows athletes to ask follow-up questions about their results in English (`en-IN`), Hindi (`hi-IN`), or Tamil (`ta-IN`) via Gemini 2.5 Flash, with pain-aware safety guardrails and deterministic offline responses.
* **Kinematic Report & Export:** Generates a 4-metric summary, a session-wide joint angle trajectory graph, a joint-by-joint clinical reference table, a downloadable `.webm` annotated skeleton replay, voice playback via ElevenLabs or browser TTS, and print-to-PDF support.

---

## System Architecture

1. **Browser Frontend (`frontend/`):** Handles user login/registration, captures 4K/HD webcam input, runs MediaPipe Pose detection, smooths the 33 landmarks via EMA filtering, draws the composite skeleton overlay, records the local `.webm` replay, and computes peak valgus angle, bilateral hip load split, minimum knee flexion, and trunk inclination.
2. **FastAPI Backend (`backend/`):** Modular API routers mounted in `backend/main.py`:
   * `auth.py` — User registration, authentication, and SQLite account listing.
   * `main.py` — Kinematic risk classification (`LOW RISK`, `MODERATE RISK`, `HIGH RISK`) and multilingual TTS synthesis.
   * `exercises.py` — Structured library of 8 lower-limb corrective exercises with plain-word steps.
   * `followup.py` — Gemini 2.5 Flash follow-up Q&A endpoint with offline physiotherapy rule fallbacks.

---

## Biomechanical Scoring Thresholds

SafeLanding evaluates Bodyweight Squats, Drop Jump Landings, and Single-Leg Squats against standard lower-limb screening thresholds:

* **Frontal Knee Valgus:** Low Risk under 10.0 deg | Moderate Risk 10.0 to 17.9 deg | High Risk 18.0 deg or higher (medial knee collapse; primary marker of non-contact ACL strain).
* **Bilateral Load Asymmetry:** Low Risk under 8% delta | Moderate Risk 8% to 15% delta | High Risk 16% delta or higher (indicates single-side compensation or hip abductor weakness).
* **Eccentric Knee Flexion:** Low Risk 95 to 145 deg | Moderate Risk over 145 deg | High Risk over 155 deg (measures shock absorption during landing deceleration).
* **Trunk Forward Lean:** Low Risk under 25 deg | Moderate Risk 25 to 30 deg | High Risk over 30 deg (monitors torso control and anterior knee load).

---

## Repository Structure

* `backend/main.py` — Main FastAPI application mounting all routers and implementing `/`, `/analyze`, and `/tts`.
* `backend/auth.py` — SQLite account storage and endpoints (`/auth/register`, `/auth/login`, `/auth/accounts`).
* `backend/exercises.py` — Plain-word corrective exercise library (`/exercises`, `/exercises/{exercise_id}`).
* `backend/followup.py` — Gemini-powered follow-up coaching endpoint (`/followup`) with pain-safety rules and offline fallback.
* `backend/requirements.txt` — Python package requirements (`fastapi`, `uvicorn`, `google-genai`, `httpx`, `python-dotenv`, `pydantic`).
* `frontend/html/index.html` — Four-stage web interface (Account Login/Register, Movement Setup, Live Camera Screening, Biomechanical Risk Report) plus the Accounts DB drawer.
* `frontend/css/style.css` — Responsive dark-mode stylesheet, telemetry HUD layout, clinical table styling, and print stylesheet.
* `frontend/javascript/app.js` — Account auth client, MediaPipe initialization, EMA landmark smoother, composite video recorder, trajectory chart renderer, exercise step loader, and Q&A handler.
* `Start_SafeLanding.bat` — Windows batch script that starts the Uvicorn backend on port `8000` (`--app-dir backend`) and launches the frontend in the default browser.

---

## Setup and Usage

### Windows One-Click Launch

1. Open File Explorer and navigate to `C:\Users\LENOVO\SafeLanding` (or use your Desktop shortcut).
2. Double-click `Start_SafeLanding.bat` to start the FastAPI server on `http://127.0.0.1:8000` and open `frontend/html/index.html` in your browser.
3. Confirm the top-right header displays the green **FastAPI AI Engine Online** status badge.

### Manual Setup

1. Install Python dependencies: `pip install -r backend/requirements.txt`
2. Start the FastAPI server: `python -m uvicorn main:app --app-dir backend --reload --host 0.0.0.0 --port 8000`
3. Open `frontend/html/index.html` in Chrome or Edge. Interactive Swagger API documentation is available at `http://127.0.0.1:8000/docs`.

### Optional API Configuration

Create `backend/.env` with `GEMINI_API_KEY` and `ELEVENLABS_API_KEY` to enable live generative coaching and neural voice synthesis. If `backend/.env` is omitted, SafeLanding runs using its built-in physiotherapy rule engine and native browser speech synthesis.

---

## API Endpoints

* **`POST /auth/register` & `POST /auth/login`:** Creates or authenticates an athlete account in `backend/safelanding_users.db`.
* **`GET /auth/accounts`:** Returns all registered user accounts stored in the SQLite database.
* **`POST /analyze`:** Accepts extracted kinematic angles (`movement`, `valgus_angle`, `left_pct`, `right_pct`, `knee_flexion`, `language`) and returns risk classification, joint notes, and coaching feedback.
* **`GET /exercises` & `GET /exercises/{exercise_id}`:** Returns the plain-word corrective exercise library with sets and step-by-step instructions.
* **`POST /followup`:** Accepts a user question, `risk_level`, `movement`, and `language` and returns a concise, pain-safe coaching response.
* **`POST /tts`:** Accepts coaching text and a language code (`en-IN`, `hi-IN`, or `ta-IN`) and returns base64-encoded MP3 audio when an ElevenLabs API key is configured.

---

## Privacy and Medical Disclaimer

All video streams and recorded `.webm` files remain strictly on the local device. SafeLanding is an educational movement screening tool and does not provide medical diagnoses. Athletes experiencing joint pain or receiving a High Risk result should consult a licensed physiotherapist.
