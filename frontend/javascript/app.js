const screens = {
  setup: document.getElementById("screen-setup"),
  camera: document.getElementById("screen-camera"),
  results: document.getElementById("screen-results"),
};

const movementSelect = document.getElementById("movement-select");
const langSelect = document.getElementById("lang-select");
const webcamEl = document.getElementById("webcam");
const canvasEl = document.getElementById("pose-overlay");
const captionEl = document.getElementById("voice-caption");
const timerEl = document.getElementById("timer-display");

let mediaStream = null;
let countdownInterval = null;

// Sample biomechanical reports per movement (ready to be replaced by FastAPI response)
const MOVEMENT_REPORTS = {
  squat: {
    label: "BODYWEIGHT SQUAT REPORT",
    risk: "MODERATE RISK",
    knee: "14.2°",
    kneeNote: "Slight inward drift on left knee",
    balance: "56% / 44%",
    balanceNote: "12% weight shift to right side",
    stiffness: "138° Flex",
    stiffnessNote: "Good hip depth, watch knee tracking",
    advice:
      "Your left knee drifts slightly inward at the bottom of your squat, and you favor your right leg. Strengthening your glutes and keeping knees aligned over your second toe will reduce joint stress.",
    exercises: [
      "Glute Bridges — 3 sets × 12 reps (push knees gently outward)",
      "Slow Tempo Squats — 3 sets × 8 reps (3-second descent)",
      "Clamshells — 2 sets × 15 reps per side",
    ],
  },
  jump: {
    label: "DROP JUMP LANDING REPORT",
    risk: "MODERATE RISK",
    knee: "16.8°",
    kneeNote: "Knee valgus spike at initial ground contact",
    balance: "53% / 47%",
    balanceNote: "Symmetrical takeoff, slight right landing bias",
    stiffness: "152° Flex",
    stiffnessNote: "Stiff landing — bend knees deeper on impact",
    advice:
      "You land with relatively straight knees, sending higher impact forces into your knee joint. Focus on landing softly like a spring with hips pushed back.",
    exercises: [
      "Soft Stick Landings — 3 sets × 6 jumps (hold landing 2 seconds)",
      "Wall Sit Holds — 3 sets × 35 seconds",
      "Lateral Band Walks — 3 sets × 12 steps each way",
    ],
  },
  "single-leg": {
    label: "SINGLE-LEG SQUAT REPORT",
    risk: "MODERATE RISK",
    knee: "15.5°",
    kneeNote: "Pelvic drop and knee inward collapse on left",
    balance: "61% / 39%",
    balanceNote: "Noticeable left-side stability deficit",
    stiffness: "141° Flex",
    stiffnessNote: "Controlled descent speed",
    advice:
      "Your left hip drops slightly during single-leg balance, causing the knee to cave inward. Single-leg stability drills will protect your knee during cutting and running.",
    exercises: [
      "Single-Leg Balance Reach — 3 sets × 8 reaches per leg",
      "Step-Downs from Low Step — 3 sets × 10 reps per leg",
      "Side Plank — 2 sets × 25 seconds per side",
    ],
  },
};

function showScreen(name) {
  Object.values(screens).forEach((s) => s.classList.add("hidden"));
  screens[name].classList.remove("hidden");
}

function speakCue(text) {
  captionEl.textContent = `"${text}"`;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = langSelect.value;
    utterance.rate = 1.0;
    window.speechSynthesis.speak(utterance);
  }
}

function drawGuideOverlay() {
  const ctx = canvasEl.getContext("2d");
  canvasEl.width = canvasEl.clientWidth || 360;
  canvasEl.height = canvasEl.clientHeight || 480;
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

  // Draw subtle alignment frame & vertical centerline
  ctx.strokeStyle = "rgba(255, 87, 34, 0.75)";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.strokeRect(24, 24, canvasEl.width - 48, canvasEl.height - 48);

  ctx.beginPath();
  ctx.moveTo(canvasEl.width / 2, 24);
  ctx.lineTo(canvasEl.width / 2, canvasEl.height - 24);
  ctx.stroke();
}

async function startCamera() {
  showScreen("camera");
  drawGuideOverlay();
  speakCue("Step back 2 meters. Keep your knees out and perform 3 slow reps.");

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" },
      audio: false,
    });
    webcamEl.srcObject = mediaStream;
  } catch (err) {
    captionEl.textContent =
      "Camera permission blocked or unavailable — click 'Finish & Analyze Angles' to preview results.";
  }

  let seconds = 5;
  timerEl.textContent = `00:0${seconds}`;
  clearInterval(countdownInterval);
  countdownInterval = setInterval(() => {
    seconds--;
    if (seconds > 0) {
      timerEl.textContent = `00:0${seconds}`;
      if (seconds === 2) speakCue("Good pace. Land softly and keep chest up.");
    } else {
      clearInterval(countdownInterval);
      timerEl.textContent = "READY";
      speakCue("Recording complete. Tap Finish to view your angle report.");
    }
  }, 1000);
}

function stopCamera() {
  clearInterval(countdownInterval);
  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }
}

function renderResults() {
  stopCamera();
  const selected = movementSelect.value;
  const data = MOVEMENT_REPORTS[selected];

  document.getElementById("result-movement-label").textContent = data.label;
  document.getElementById("risk-badge").textContent = data.risk;
  document.getElementById("metric-knee").textContent = data.knee;
  document.getElementById("metric-knee-note").textContent = data.kneeNote;
  document.getElementById("metric-balance").textContent = data.balance;
  document.getElementById("metric-balance-note").textContent = data.balanceNote;
  document.getElementById("metric-stiffness").textContent = data.stiffness;
  document.getElementById("metric-stiffness-note").textContent = data.stiffnessNote;
  document.getElementById("advice-text").textContent = data.advice;

  const listEl = document.getElementById("exercise-list");
  listEl.innerHTML = data.exercises.map((item) => `<li>${item}</li>`).join("");

  showScreen("results");
}

// Event Listeners
document.getElementById("btn-start-camera").addEventListener("click", startCamera);
document.getElementById("btn-demo-mode").addEventListener("click", renderResults);
document.getElementById("btn-capture-analysis").addEventListener("click", renderResults);

document.getElementById("btn-cancel-camera").addEventListener("click", () => {
  stopCamera();
  showScreen("setup");
});

document.getElementById("btn-speak-result").addEventListener("click", () => {
  const text = document.getElementById("advice-text").textContent;
  speakCue(text);
});

document.getElementById("btn-retest").addEventListener("click", () => {
  showScreen("setup");
});
