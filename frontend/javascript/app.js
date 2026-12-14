const API_BASE_URL = "http://localhost:8000";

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
const resTag = document.getElementById("stream-resolution");
const hudValgus = document.getElementById("hud-valgus");
const hudFlex = document.getElementById("hud-flex");

let pose = null;
let rawStream = null;
let animFrameId = null;
let countdownInterval = null;
let isRecording = false;
let isSendingFrame = false;
let latestLandmarks = null;

let mediaRecorder = null;
let recordedChunks = [];
let recordedVideoUrl = null;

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

async function speakCue(text, useElevenLabs = false) {
  captionEl.textContent = `"${text}"`;

  if (useElevenLabs) {
    try {
      const res = await fetch(`${API_BASE_URL}/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language: langSelect.value }),
      });
      const data = await res.json();
      if (data.audio_base64) {
        const audio = new Audio(`data:audio/mpeg;base64,${data.audio_base64}`);
        audio.play();
        return;
      }
    } catch (_) {
      // Fallback to native browser speech synthesis
    }
  }

  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = langSelect.value;
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
  }
}

function calculateAngle(a, b, c) {
  const radians =
    Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let angle = Math.abs((radians * 180.0) / Math.PI);
  if (angle > 180.0) angle = 360.0 - angle;
  return angle;
}

function onPoseResults(results) {
  isSendingFrame = false;
  latestLandmarks = results.poseLandmarks || null;

  if (latestLandmarks) {
    statusPill.textContent = "● 33-Point Skeleton Locked";
    statusPill.style.color = "#22c55e";

    const lm = latestLandmarks;
    const lHip = lm[23], rHip = lm[24],
          lKnee = lm[25], rKnee = lm[26],
          lAnkle = lm[27], rAnkle = lm[28];

    if (lKnee.visibility > 0.45 && rKnee.visibility > 0.45 && lAnkle.visibility > 0.45) {
      sessionStats.framesTracked++;

      const leftKneeAngle = calculateAngle(lHip, lKnee, lAnkle);
      const rightKneeAngle = calculateAngle(rHip, rKnee, rAnkle);
      const valgusDrift = Math.max(
        Math.abs(180 - leftKneeAngle),
        Math.abs(180 - rightKneeAngle)
      );
      const avgFlexion = (leftKneeAngle + rightKneeAngle) / 2;

      hudValgus.textContent = `${valgusDrift.toFixed(1)}°`;
      hudFlex.textContent = `${Math.round(avgFlexion)}°`;

      if (valgusDrift > sessionStats.maxValgusDeviation && valgusDrift < 65) {
        sessionStats.maxValgusDeviation = valgusDrift;
      }
      if (avgFlexion < sessionStats.minKneeFlexion && avgFlexion > 45) {
        sessionStats.minKneeFlexion = avgFlexion;
      }

      sessionStats.leftHipDropSum += lHip.y;
      sessionStats.rightHipDropSum += rHip.y;

      if (valgusDrift > 18 && sessionStats.framesTracked % 50 === 0) {
        speakCue("Keep your knees pushed outward over your toes!");
      }
    }
  } else {
    statusPill.textContent = "● Step back into frame";
    statusPill.style.color = "#f59e0b";
  }
}

function renderCompositeLoop() {
  if (!isRecording) return;

  const vw = webcamEl.videoWidth;
  const vh = webcamEl.videoHeight;

  if (vw && vh) {
    if (canvasEl.width !== vw || canvasEl.height !== vh) {
      canvasEl.width = vw;
      canvasEl.height = vh;
      resTag.textContent = `${vw} × ${vh}`;
    }

    const ctx = canvasEl.getContext("2d");
    ctx.save();
    ctx.translate(vw, 0);
    ctx.scale(-1, 1);

    ctx.drawImage(webcamEl, 0, 0, vw, vh);

    if (latestLandmarks) {
      const lineScale = Math.max(3, Math.round(vw / 320));
      const dotScale = Math.max(5, Math.round(vw / 220));

      drawConnectors(ctx, latestLandmarks, POSE_CONNECTIONS, {
        color: "#38bdf8",
        lineWidth: lineScale,
      });
      drawLandmarks(ctx, latestLandmarks, {
        color: "#ffffff",
        fillColor: "#ff5722",
        lineWidth: 2,
        radius: dotScale,
      });
    }
    ctx.restore();

    if (pose && !isSendingFrame && webcamEl.readyState >= 2) {
      isSendingFrame = true;
      pose.send({ image: webcamEl }).catch(() => {
        isSendingFrame = false;
      });
    }
  }

  animFrameId = requestAnimationFrame(renderCompositeLoop);
}

function startCanvasRecording() {
  recordedChunks = [];
  if (recordedVideoUrl) {
    URL.revokeObjectURL(recordedVideoUrl);
    recordedVideoUrl = null;
  }

  const canvasStream = canvasEl.captureStream(30);
  const mimeTypes = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  const selectedMime = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || "";

  try {
    mediaRecorder = selectedMime
      ? new MediaRecorder(canvasStream, { mimeType: selectedMime, videoBitsPerSecond: 8000000 })
      : new MediaRecorder(canvasStream);

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };
    mediaRecorder.start(250);
  } catch (err) {
    console.warn("MediaRecorder unavailable:", err);
  }
}

async function startCamera() {
  resetSessionStats();
  latestLandmarks = null;
  showScreen("camera");
  statusPill.textContent = "● Requesting 4K / HD Stream...";
  speakCue("Step back 2 meters so your full body is visible.");

  try {
    if (!pose) {
      pose = new Pose({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
      });
      pose.setOptions({
        modelComplexity: 0,
        smoothLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      pose.onResults(onPoseResults);
    }

    rawStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        frameRate: { ideal: 60, min: 30 },
      },
      audio: false,
    });

    webcamEl.srcObject = rawStream;
    await webcamEl.play();

    isRecording = true;
    renderCompositeLoop();
    startCanvasRecording();
  } catch (err) {
    captionEl.textContent =
      "Camera blocked or unavailable — click 'Stop Recording & Generate Report' for sample output.";
  }

  let seconds = 10;
  timerEl.textContent = `00:${seconds}`;
  clearInterval(countdownInterval);
  countdownInterval = setInterval(() => {
    seconds--;
    if (seconds > 0) {
      timerEl.textContent = seconds < 10 ? `00:0${seconds}` : `00:${seconds}`;
      if (seconds === 5) speakCue("Perform your movement smoothly and land softly.");
    } else {
      clearInterval(countdownInterval);
      timerEl.textContent = "DONE";
      speakCue("Recording complete! Tap Stop Recording to view your video and report.");
    }
  }, 1000);
}

function stopCameraAndRecording() {
  return new Promise((resolve) => {
    isRecording = false;
    clearInterval(countdownInterval);
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }

    const finalizeHardwareStop = () => {
      if (rawStream) {
        rawStream.getTracks().forEach((t) => t.stop());
        rawStream = null;
      }
      resolve();
    };

    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.onstop = () => {
        const blob = new Blob(recordedChunks, { type: "video/webm" });
        if (blob.size > 0) {
          recordedVideoUrl = URL.createObjectURL(blob);
        }
        finalizeHardwareStop();
      };
      mediaRecorder.stop();
    } else {
      finalizeHardwareStop();
    }
  });
}

function styleRiskBadge(badgeEl, riskLevel) {
  badgeEl.textContent = riskLevel;
  if (riskLevel === "HIGH RISK") {
    badgeEl.style.background = "rgba(239, 68, 68, 0.15)";
    badgeEl.style.color = "#ef4444";
    badgeEl.style.borderColor = "rgba(239, 68, 68, 0.4)";
  } else if (riskLevel === "MODERATE RISK") {
    badgeEl.style.background = "rgba(245, 158, 11, 0.15)";
    badgeEl.style.color = "#f59e0b";
    badgeEl.style.borderColor = "rgba(245, 158, 11, 0.4)";
  } else {
    badgeEl.style.background = "rgba(34, 197, 94, 0.15)";
    badgeEl.style.color = "#22c55e";
    badgeEl.style.borderColor = "rgba(34, 197, 94, 0.4)";
  }
}

async function generateReport(useLiveMetrics) {
  await stopCameraAndRecording();

  const movement = movementSelect.value;
  const titles = {
    squat: "BODYWEIGHT SQUAT REPORT",
    jump: "DROP JUMP LANDING REPORT",
    "single-leg": "SINGLE-LEG SQUAT REPORT",
  };
  document.getElementById("result-movement-label").textContent = titles[movement];

  const replayContainer = document.getElementById("recording-container");
  const playbackEl = document.getElementById("recorded-playback");
  const downloadBtn = document.getElementById("btn-download-video");

  if (useLiveMetrics && recordedVideoUrl) {
    replayContainer.classList.remove("hidden");
    playbackEl.src = recordedVideoUrl;
    downloadBtn.href = recordedVideoUrl;
  } else {
    replayContainer.classList.add("hidden");
  }

  let kneeAngle, leftPct, rightPct, flexionAngle;

  if (useLiveMetrics && sessionStats.framesTracked > 12) {
    kneeAngle = parseFloat(sessionStats.maxValgusDeviation.toFixed(1));
    flexionAngle = Math.round(sessionStats.minKneeFlexion);

    const totalY = sessionStats.leftHipDropSum + sessionStats.rightHipDropSum;
    const rawDiff = ((sessionStats.leftHipDropSum - sessionStats.rightHipDropSum) / totalY) * 100;
    leftPct = Math.min(65, Math.max(35, Math.round(50 + rawDiff * 8)));
    rightPct = 100 - leftPct;
  } else {
    kneeAngle = movement === "jump" ? 16.8 : 14.2;
    leftPct = 55;
    rightPct = 45;
    flexionAngle = movement === "jump" ? 152 : 138;
  }

  document.getElementById("metric-knee").textContent = `${kneeAngle}°`;
  document.getElementById("metric-balance").textContent = `${leftPct}% / ${rightPct}%`;
  document.getElementById("metric-stiffness").textContent = `${flexionAngle}° Flex`;

  const badgeEl = document.getElementById("risk-badge");

  // Send measured angles to FastAPI backend (POST /analyze)
  try {
    const response = await fetch(`${API_BASE_URL}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        movement,
        valgus_angle: kneeAngle,
        left_pct: leftPct,
        right_pct: rightPct,
        knee_flexion: flexionAngle,
        language: langSelect.value,
      }),
    });

    if (!response.ok) throw new Error("Backend returned non-200");
    const report = await response.json();

    styleRiskBadge(badgeEl, report.risk_level);
    document.getElementById("metric-knee-note").textContent = report.knee_note;
    document.getElementById("metric-balance-note").textContent = report.balance_note;
    document.getElementById("metric-stiffness-note").textContent = report.stiffness_note;
    document.getElementById("advice-text").textContent = report.advice;
    document.getElementById("exercise-list").innerHTML = report.exercises
      .map((ex) => `<li>${ex}</li>`)
      .join("");
  } catch (err) {
    // Offline local fallback if FastAPI isn't started yet
    const fallbackRisk =
      kneeAngle >= 18 || Math.abs(leftPct - rightPct) >= 16
        ? "HIGH RISK"
        : kneeAngle >= 10 || Math.abs(leftPct - rightPct) >= 8
        ? "MODERATE RISK"
        : "LOW RISK";

    styleRiskBadge(badgeEl, fallbackRisk);
    document.getElementById("metric-knee-note").textContent =
      kneeAngle >= 12 ? "Inward knee drift detected during bend" : "Good knee-over-toe tracking";
    document.getElementById("metric-balance-note").textContent =
      Math.abs(leftPct - rightPct) >= 8
        ? `${Math.abs(leftPct - rightPct)}% side-to-side asymmetry`
        : "Balanced left/right load distribution";
    document.getElementById("metric-stiffness-note").textContent =
      flexionAngle > 145
        ? "Stiff landing — bend knees deeper to absorb shock"
        : "Healthy hip and knee shock absorption";
    document.getElementById("advice-text").textContent =
      `Your peak knee cave-in reached ${kneeAngle}° with a ${leftPct}/${rightPct} balance split. Strengthening hip abductors and practicing controlled knee alignment will reduce strain over the next 2 weeks.`;
    document.getElementById("exercise-list").innerHTML = [
      "Glute Bridges — 3 sets × 12 reps (keep knees aligned with toes)",
      "Slow Eccentric Squats — 3 sets × 8 reps (3-second controlled descent)",
      "Single-Leg Balance Hold — 3 sets × 30 seconds per leg",
    ]
      .map((ex) => `<li>${ex}</li>`)
      .join("");
  }

  showScreen("results");
}

// Event Listeners
document.getElementById("btn-start-camera").addEventListener("click", startCamera);
document.getElementById("btn-demo-mode").addEventListener("click", () => generateReport(false));
document.getElementById("btn-capture-analysis").addEventListener("click", () => generateReport(true));

document.getElementById("btn-cancel-camera").addEventListener("click", async () => {
  await stopCameraAndRecording();
  showScreen("setup");
});

document.getElementById("btn-speak-result").addEventListener("click", () => {
  speakCue(document.getElementById("advice-text").textContent, true);
});

document.getElementById("btn-retest").addEventListener("click", () => {
  showScreen("setup");
});
