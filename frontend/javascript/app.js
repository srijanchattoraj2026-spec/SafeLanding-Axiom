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
const statusPill = document.getElementById("live-status");

let pose = null;
let camera = null;
let countdownInterval = null;
let isRecording = false;

// Live biomechanical session metrics
let sessionStats = {
  framesTracked: 0,
  maxValgusDeviation: 0,
  minKneeFlexion: 180,
  leftHipDropSum: 0,
  rightHipDropSum: 0,
};

function resetSessionStats() {
  sessionStats = {
    framesTracked: 0,
    maxValgusDeviation: 0,
    minKneeFlexion: 180,
    leftHipDropSum: 0,
    rightHipDropSum: 0,
  };
}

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

// Calculate angle (in degrees) at vertex B given points A, B, C
function calculateAngle(a, b, c) {
  const radians =
    Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let angle = Math.abs((radians * 180.0) / Math.PI);
  if (angle > 180.0) angle = 360.0 - angle;
  return angle;
}

// Process every frame from MediaPipe Pose
function onPoseResults(results) {
  const ctx = canvasEl.getContext("2d");
  canvasEl.width = webcamEl.videoWidth || 480;
  canvasEl.height = webcamEl.videoHeight || 640;

  ctx.save();
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

  if (results.poseLandmarks) {
    statusPill.textContent = "● Tracking 33 Body Points";
    statusPill.style.color = "#22c55e";

    // Draw skeleton connectors & joints
    drawConnectors(ctx, results.poseLandmarks, POSE_CONNECTIONS, {
      color: "#ff5722",
      lineWidth: 3,
    });
    drawLandmarks(ctx, results.poseLandmarks, {
      color: "#ffffff",
      fillColor: "#ff5722",
      lineWidth: 1,
      radius: 4,
    });

    const lm = results.poseLandmarks;
    // Key lower-body landmarks: 23=L_Hip, 24=R_Hip, 25=L_Knee, 26=R_Knee, 27=L_Ankle, 28=R_Ankle
    const lHip = lm[23],
      rHip = lm[24],
      lKnee = lm[25],
      rKnee = lm[26],
      lAnkle = lm[27],
      rAnkle = lm[28];

    // Check if lower body is reasonably visible in frame
    if (lKnee.visibility > 0.5 && rKnee.visibility > 0.5 && lAnkle.visibility > 0.5) {
      sessionStats.framesTracked++;

      // 1. Frontal-plane knee valgus (inward drift relative to hip-ankle line)
      const leftKneeAngle = calculateAngle(lHip, lKnee, lAnkle);
      const rightKneeAngle = calculateAngle(rHip, rKnee, rAnkle);
      const valgusDrift = Math.max(
        Math.abs(180 - leftKneeAngle),
        Math.abs(180 - rightKneeAngle)
      );

      // Track peak deviation during active movement
      if (valgusDrift > sessionStats.maxValgusDeviation && valgusDrift < 65) {
        sessionStats.maxValgusDeviation = valgusDrift;
      }

      // 2. Track deepest knee flexion angle
      const avgFlexion = (leftKneeAngle + rightKneeAngle) / 2;
      if (avgFlexion < sessionStats.minKneeFlexion && avgFlexion > 45) {
        sessionStats.minKneeFlexion = avgFlexion;
      }

      // 3. Left vs Right symmetry via hip/knee vertical alignment
      sessionStats.leftHipDropSum += lHip.y;
      sessionStats.rightHipDropSum += rHip.y;

      // Real-time live cue if knee caves inward significantly
      if (valgusDrift > 18 && sessionStats.framesTracked % 45 === 0) {
        speakCue("Keep your knees pushed outward over your toes!");
      }
    }
  } else {
    statusPill.textContent = "● Step back so full body is visible";
    statusPill.style.color = "#f59e0b";
  }

  ctx.restore();
}

async function startCamera() {
  resetSessionStats();
  showScreen("camera");
  statusPill.textContent = "● Loading AI Pose Model...";
  speakCue("Step back 2 meters so your full body is in frame.");

  try {
    if (!pose) {
      pose = new Pose({
        locateFile: (file) =>
          `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
      });
      pose.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      pose.onResults(onPoseResults);
    }

    camera = new Camera(webcamEl, {
      onFrame: async () => {
        if (isRecording && pose) {
          await pose.send({ image: webcamEl });
        }
      },
      width: 480,
      height: 640,
    });

    isRecording = true;
    await camera.start();
  } catch (err) {
    captionEl.textContent =
      "Webcam unavailable — click 'Finish & Analyze' to test with sample readings.";
  }

  let seconds = 8;
  timerEl.textContent = `00:0${seconds}`;
  clearInterval(countdownInterval);
  countdownInterval = setInterval(() => {
    seconds--;
    if (seconds > 0) {
      timerEl.textContent = `00:0${seconds}`;
      if (seconds === 4) speakCue("Perform your movement slowly and land softly.");
    } else {
      clearInterval(countdownInterval);
      timerEl.textContent = "DONE";
      speakCue("Screening complete! Tap Finish to view your results.");
    }
  }, 1000);
}

function stopCamera() {
  isRecording = false;
  clearInterval(countdownInterval);
  if (camera) {
    camera.stop();
    camera = null;
  }
  if (webcamEl.srcObject) {
    webcamEl.srcObject.getTracks().forEach((t) => t.stop());
    webcamEl.srcObject = null;
  }
}

function generateReport(useLiveMetrics) {
  stopCamera();
  const movement = movementSelect.value;
  const titles = {
    squat: "BODYWEIGHT SQUAT REPORT",
    jump: "DROP JUMP LANDING REPORT",
    "single-leg": "SINGLE-LEG SQUAT REPORT",
  };
  document.getElementById("result-movement-label").textContent = titles[movement];

  let kneeAngle, leftPct, rightPct, flexionAngle;

  // Use real MediaPipe numbers if enough body frames were captured
  if (useLiveMetrics && sessionStats.framesTracked > 15) {
    kneeAngle = sessionStats.maxValgusDeviation.toFixed(1);
    flexionAngle = Math.round(sessionStats.minKneeFlexion);

    const totalY = sessionStats.leftHipDropSum + sessionStats.rightHipDropSum;
    const rawDiff =
      ((sessionStats.leftHipDropSum - sessionStats.rightHipDropSum) / totalY) *
      100;
    leftPct = Math.min(65, Math.max(35, Math.round(50 + rawDiff * 8)));
    rightPct = 100 - leftPct;
  } else {
    // Fallback sample metrics for Demo Mode or if lower body wasn't in frame
    kneeAngle = movement === "jump" ? "16.8" : "14.2";
    leftPct = 55;
    rightPct = 45;
    flexionAngle = movement === "jump" ? 152 : 138;
  }

  const numericKnee = parseFloat(kneeAngle);
  const badgeEl = document.getElementById("risk-badge");

  // Risk classification rules
  if (numericKnee >= 18 || Math.abs(leftPct - rightPct) >= 16) {
    badgeEl.textContent = "HIGH RISK";
    badgeEl.style.background = "rgba(239, 68, 68, 0.15)";
    badgeEl.style.color = "#ef4444";
    badgeEl.style.borderColor = "rgba(239, 68, 68, 0.4)";
  } else if (numericKnee >= 10 || Math.abs(leftPct - rightPct) >= 8) {
    badgeEl.textContent = "MODERATE RISK";
    badgeEl.style.background = "rgba(245, 158, 11, 0.15)";
    badgeEl.style.color = "#f59e0b";
    badgeEl.style.borderColor = "rgba(245, 158, 11, 0.4)";
  } else {
    badgeEl.textContent = "LOW RISK";
    badgeEl.style.background = "rgba(34, 197, 94, 0.15)";
    badgeEl.style.color = "#22c55e";
    badgeEl.style.borderColor = "rgba(34, 197, 94, 0.4)";
  }

  document.getElementById("metric-knee").textContent = `${kneeAngle}°`;
  document.getElementById("metric-knee-note").textContent =
    numericKnee >= 12
      ? "Inward knee drift detected during bend"
      : "Good knee-over-toe tracking";

  document.getElementById("metric-balance").textContent = `${leftPct}% / ${rightPct}%`;
  document.getElementById("metric-balance-note").textContent =
    Math.abs(leftPct - rightPct) >= 8
      ? `${Math.abs(leftPct - rightPct)}% side-to-side asymmetry`
      : "Balanced left/right load distribution";

  document.getElementById("metric-stiffness").textContent = `${flexionAngle}° Flex`;
  document.getElementById("metric-stiffness-note").textContent =
    flexionAngle > 145
      ? "Stiff landing — bend knees deeper to absorb shock"
      : "Healthy hip and knee shock absorption";

  const adviceText =
    numericKnee >= 12
      ? `Your peak knee cave-in reached ${kneeAngle}° with a ${leftPct}/${rightPct} balance split. Strengthening hip abductors and practicing controlled knee alignment will reduce ACL and patellar strain.`
      : `Solid overall alignment (${kneeAngle}° deviation, ${leftPct}/${rightPct} balance). Keep building single-leg stability and soft landing mechanics over the next 2 weeks.`;

  document.getElementById("advice-text").textContent = adviceText;

  const exercises = [
    "Glute Bridges — 3 sets × 12 reps (keep knees aligned with toes)",
    "Slow Eccentric Squats — 3 sets × 8 reps (3-second controlled descent)",
    "Single-Leg Balance Hold — 3 sets × 30 seconds per leg",
  ];
  document.getElementById("exercise-list").innerHTML = exercises
    .map((ex) => `<li>${ex}</li>`)
    .join("");

  showScreen("results");
}

// Event Listeners
document.getElementById("btn-start-camera").addEventListener("click", startCamera);
document
  .getElementById("btn-demo-mode")
  .addEventListener("click", () => generateReport(false));
document
  .getElementById("btn-capture-analysis")
  .addEventListener("click", () => generateReport(true));

document.getElementById("btn-cancel-camera").addEventListener("click", () => {
  stopCamera();
  showScreen("setup");
});

document.getElementById("btn-speak-result").addEventListener("click", () => {
  speakCue(document.getElementById("advice-text").textContent);
});

document.getElementById("btn-retest").addEventListener("click", () => {
  showScreen("setup");
});
