# SafeLanding
**Catching Injuries Before They Happen** | Team **Axiom** · VIT Chennai (Unscripted 2026 — Track 04)

## Overview
SafeLanding is a privacy-first, phone-camera movement screening web app that helps students, athletes, and gym beginners identify and fix risky movement patterns before they turn into injuries.

## The Problem
Most sports and gym injuries build up from subtle biomechanical faults—knees caving inward (valgus), left/right weight asymmetry, and stiff jump landings. College athletes and gym beginners rarely have access to sports physiotherapists and usually only get checked *after* an injury occurs.

## How It Works
1. **Setup:** Prop a smartphone 2–3 meters away; voice cues guide the user through three movements (squat, jump landing, single-leg squat).
2. **On-Device Pose Tracking:** MediaPipe tracks 33 body landmarks per frame directly on the phone—video never leaves the device.
3. **Risk Scoring & Coaching:** Measured joint angles are sent to the FastAPI backend, scored against physiotherapy screening rules, and passed to our fine-tuned Adaption model to generate plain-language risk explanations and a 2-week corrective exercise plan (with English, Hindi, and Tamil voice feedback).
4. **Progress Tracking:** Re-test weekly to track improvement. High-risk results or pain always direct the user to consult a physiotherapist.

## Tech Stack
- **Frontend:** HTML, CSS, JavaScript (Mobile web app—zero installation required)
- **Backend:** FastAPI (Python)
- **AI & Vision:** MediaPipe Pose (33-point tracking), fine-tuned Adaption model, Gemini API (clip quality verification & Q&A), ElevenLabs (multilingual voice cues)
- **Database:** Firebase (user authentication & weekly progress trends)

## Repository Structure
- `frontend/html/` — HTML templates
- `frontend/css/` — Stylesheets
- `frontend/javascript/` — Client-side logic & MediaPipe pose tracking
- `backend/` — FastAPI server & risk-scoring logic
- `README.md` — Project overview and documentation

## Team Axiom
- **Srijan Chattoraj** (Lead) — `26BCE5295`
- **Bhumika Kumari** — `26BCE5528`
- **Drishti Jhunjhunwala** — `26BCE5219`
- **Shibasis Chatterjee** — `26BCE5233`
- **Disha Maheshwari** — `26BCE5539`
