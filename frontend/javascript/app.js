// Auto-detect local vs cloud backend URL (supports ?api=https://your-backend.onrender.com)
const urlApiOverride = new URLSearchParams(window.location.search).get("api");
if (urlApiOverride) {
  localStorage.setItem("SAFELANCING_API_URL", urlApiOverride.replace(/\/$/, ""));
}
const DEFAULT_CLOUD_API = ""; // Paste your Render URL here once deployed (e.g. "https://safelanding-api.onrender.com")
const isLocalHost =
  window.location.hostname === "127.0.0.1" ||
  window.location.hostname === "localhost" ||
  window.location.protocol === "file:";

const API_BASE_URL =
  localStorage.getItem("SAFELANCING_API_URL") ||
  (isLocalHost ? "http://127.0.0.1:8000" : DEFAULT_CLOUD_API || "http://127.0.0.1:8000");

const screens = {
  admin: document.getElementById("screen-admin"),
  auth: document.getElementById("screen-auth"),
  setup: document.getElementById("screen-setup"),
  camera: document.getElementById("screen-camera"),
  results: document.getElementById("screen-results"),
};

let previousScreen = "auth";
let unlockedAdminPassword = "";

let currentUser = {
  user_id: "guest_athlete",
  full_name: "Guest Athlete",
  email: "guest@safelanding.local",
  sport: "General Fitness",
};

let currentRiskLevel = "MODERATE RISK";

const athleteInput = document.getElementById("athlete-name");
const movementSelect = document.getElementById("movement-select");
const langSelect = document.getElementById("lang-select");
const webcamEl = document.getElementById("webcam");
const canvasEl = document.getElementById("pose-overlay");
const captionEl = document.getElementById("voice-caption");
const timerEl = document.getElementById("timer-display");
const statusPill = document.getElementById("live-status");
const resTag = document.getElementById("stream-resolution");
const backendBadge = document.getElementById("backend-status-badge");
const userPill = document.getElementById("user-pill");

const hudValgus = document.getElementById("hud-valgus");
const hudFlex = document.getElementById("hud-flex");
const hudTrunk = document.getElementById("hud-trunk");
const hudReps = document.getElementById("hud-reps");

let pose = null;
let rawStream = null;
let animFrameId = null;
let elapsedInterval = null;
let elapsedSeconds = 0;
let isRecording = false;
let isSendingFrame = false;

let smoothedLandmarks = null;
const EMA_ALPHA = 0.52;

let mediaRecorder = null;
let recordedChunks = [];
let recordedVideoUrl = null;
let sessionStats = {};

function resetSessionStats() {
  sessionStats = {
    framesTracked: 0,
    maxCaveInAngle: 0,
    minKneeBend: 180,
    maxTrunkLean: 0,
    leftHipDropSum: 0,
    rightHipDropSum: 0,
    repCount: 0,
    inSquatPhase: false,
    angleHistory: [],
  };
}

async function checkBackendHealth() {
  try {
    const res = await fetch(`${API_BASE_URL}/`);
    if (res.ok) {
      backendBadge.textContent = "● AI Coach Online";
      backendBadge.className = "backend-badge online";
      return;
    }
  } catch (_) {}
  backendBadge.textContent = "● Offline Edge Mode";
  backendBadge.className = "backend-badge offline";
}
checkBackendHealth();

function showScreen(name) {
  Object.entries(screens).forEach(([key, el]) => {
    if (!el.classList.contains("hidden") && key !== "admin") {
      previousScreen = key;
    }
    el.classList.add("hidden");
  });
  screens[name].classList.remove("hidden");
}

function enterAppAsUser(userObj) {
  currentUser = userObj;
  athleteInput.value = userObj.full_name;
  userPill.textContent = `👤 ${userObj.full_name} (${userObj.sport})`;
  userPill.classList.remove("hidden");
  showScreen("setup");
}

// ==========================================
// ADMIN PORTAL
// ==========================================
async function fetchAdminAccounts(pw) {
  const errEl = document.getElementById("admin-error");
  const lockBox = document.getElementById("admin-lock-box");
  const dataBox = document.getElementById("admin-data-box");
  const listBox = document.getElementById("accounts-list-box");
  const countLabel = document.getElementById("admin-count-label");

  errEl.classList.add("hidden");

  try {
    const res = await fetch(`${API_BASE_URL}/auth/accounts`, {
      headers: { "X-Admin-Password": pw },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "Access Denied: Invalid admin password.");
    }

    unlockedAdminPassword = pw;
    lockBox.classList.add("hidden");
    dataBox.classList.remove("hidden");
    countLabel.textContent = `${data.total_accounts} Registered Account(s)`;

    if (!data.accounts || data.accounts.length === 0) {
      listBox.innerHTML = "<p>No athlete accounts registered yet.</p>";
      return;
    }

    listBox.innerHTML = `
      <table class="clinical-table">
        <thead>
          <tr>
            <th>#</th>
            <th>User ID</th>
            <th>Full Name</th>
            <th>Email Address</th>
            <th>Primary Sport</th>
            <th>Registered On</th>
          </tr>
        </thead>
        <tbody>
          ${data.accounts
            .map(
              (a) => `
              <tr>
                <td style="font-family:'JetBrains Mono',monospace;">${a.id}</td>
                <td style="font-family:'JetBrains Mono',monospace;color:var(--cyan);">${a.user_id}</td>
                <td><strong>${a.full_name}</strong></td>
                <td>${a.email}</td>
                <td>${a.sport}</td>
                <td style="color:var(--muted);">${a.created_at.replace("T", " ").slice(0, 19)} UTC</td>
              </tr>`
            )
            .join("")}
        </tbody>
      </table>`;
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
}

document.getElementById("btn-open-admin").addEventListener("click", () => {
  showScreen("admin");
  if (unlockedAdminPassword) {
    fetchAdminAccounts(unlockedAdminPassword);
  }
});

document.getElementById("btn-unlock-admin").addEventListener("click", () => {
  const pw = document.getElementById("admin-password-input").value;
  if (pw) fetchAdminAccounts(pw);
});

document.getElementById("admin-password-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const pw = document.getElementById("admin-password-input").value;
    if (pw) fetchAdminAccounts(pw);
  }
});

document.getElementById("btn-refresh-admin").addEventListener("click", () => {
  if (unlockedAdminPassword) fetchAdminAccounts(unlockedAdminPassword);
});

document.getElementById("btn-lock-admin").addEventListener("click", () => {
  unlockedAdminPassword = "";
  document.getElementById("admin-password-input").value = "";
  document.getElementById("admin-data-box").classList.add("hidden");
  document.getElementById("admin-lock-box").classList.remove("hidden");
});

document.getElementById("btn-exit-admin").addEventListener("click", () => {
  showScreen(previousScreen || "auth");
});

// ==========================================
// USER REGISTRATION & LOGIN
// ==========================================
document.getElementById("btn-register").addEventListener("click", async () => {
  const errEl = document.getElementById("auth-error");
  errEl.classList.add("hidden");
  const full_name = document.getElementById("auth-name").value.trim();
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-password").value;
  const sport = document.getElementById("auth-sport").value;

  if (!full_name || !email || !password) {
    errEl.textContent = "Please fill in your full name, email, and password.";
    errEl.classList.remove("hidden");
    return;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ full_name, email, password, sport }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Registration failed");
    enterAppAsUser(data);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
});

document.getElementById("btn-login").addEventListener("click", async () => {
  const errEl = document.getElementById("auth-error");
  errEl.classList.add("hidden");
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-password").value;

  if (!email || !password) {
    errEl.textContent = "Please enter your email and password.";
    errEl.classList.remove("hidden");
    return;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Invalid credentials");
    enterAppAsUser(data);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
});

document.getElementById("btn-guest").addEventListener("click", () => {
  enterAppAsUser({
    user_id: "guest_demo",
    full_name: "Demo Athlete",
    email: "demo@safelanding.local",
    sport: "Football / Futsal",
  });
});

document.getElementById("btn-switch-account").addEventListener("click", () => {
  showScreen("auth");
});

// ==========================================
// 3D KNEE BEND VS. FRONTAL KNEE CAVE-IN MATH
// ==========================================
function formatDuration(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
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
    } catch (_) {}
  }
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = langSelect.value;
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
  }
}

// 3D angle using poseWorldLandmarks (x, y, z in meters) so deep squats measure true flexion
function calculateAngle3D(a, b, c) {
  const v1 = { x: a.x - b.x, y: a.y - b.y, z: (a.z || 0) - (b.z || 0) };
  const v2 = { x: c.x - b.x, y: c.y - b.y, z: (c.z || 0) - (b.z || 0) };
  const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
  const mag1 = Math.hypot(v1.x, v1.y, v1.z);
  const mag2 = Math.hypot(v2.x, v2.y, v2.z);
  if (mag1 < 1e-6 || mag2 < 1e-6) return 180;
  const cosTheta = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
  return (Math.acos(cosTheta) * 180.0) / Math.PI;
}

// Medial knee cave-in: how far the knee sits INWARD of the hip-to-ankle line (in degrees)
function calculateMedialCaveInDeg(hip, knee, ankle, isLeftLeg) {
  const dy = ankle.y - hip.y;
  if (Math.abs(dy) < 0.05) return 0;
  const t = Math.max(0, Math.min(1, (knee.y - hip.y) / dy));
  const lineXAtKnee = hip.x + t * (ankle.x - hip.x);
  // In image coordinates, body midline sits between left hip (larger x) and right hip (smaller x)
  const inwardShift = isLeftLeg ? lineXAtKnee - knee.x : knee.x - lineXAtKnee;
  if (inwardShift <= 0) return 0; // Knee is aligned or pushed outward (healthy)
  const shinLen = Math.hypot(ankle.x - knee.x, ankle.y - knee.y) || 0.2;
  return Math.min(45, (Math.atan2(inwardShift, shinLen) * 180.0) / Math.PI);
}

function smoothLandmarksEMA(rawLandmarks) {
  if (!rawLandmarks) {
    smoothedLandmarks = null;
    return null;
  }
  if (!smoothedLandmarks || smoothedLandmarks.length !== rawLandmarks.length) {
    smoothedLandmarks = rawLandmarks.map((pt) => ({ ...pt }));
    return smoothedLandmarks;
  }
  for (let i = 0; i < rawLandmarks.length; i++) {
    const raw = rawLandmarks[i];
    const prev = smoothedLandmarks[i];
    if ((raw.visibility || 0) < 0.35 || (prev.visibility || 0) < 0.35) {
      smoothedLandmarks[i] = { ...raw };
    } else {
      smoothedLandmarks[i] = {
        x: EMA_ALPHA * raw.x + (1 - EMA_ALPHA) * prev.x,
        y: EMA_ALPHA * raw.y + (1 - EMA_ALPHA) * prev.y,
        z: EMA_ALPHA * raw.z + (1 - EMA_ALPHA) * prev.z,
        visibility: raw.visibility,
      };
    }
  }
  return smoothedLandmarks;
}

function onPoseResults(results) {
  isSendingFrame = false;
  const lm = smoothLandmarksEMA(results.poseLandmarks || null);
  const wlm = results.poseWorldLandmarks || lm;

  if (lm && wlm) {
    statusPill.textContent = "● 33-Point Skeleton Locked";
    statusPill.style.color = "#22c55e";

    const lShoulder = lm[11], rShoulder = lm[12],
          lHip = lm[23], rHip = lm[24],
          lKnee = lm[25], rKnee = lm[26],
          lAnkle = lm[27], rAnkle = lm[28];

    if (lKnee.visibility > 0.55 && rKnee.visibility > 0.55 && lAnkle.visibility > 0.55) {
      sessionStats.framesTracked++;

      // 1. True 3D Knee Bend (180° = standing straight, ~95° = deep squat)
      const leftKneeBend = calculateAngle3D(wlm[23], wlm[25], wlm[27]);
      const rightKneeBend = calculateAngle3D(wlm[24], wlm[26], wlm[28]);
      const avgKneeBend = (leftKneeBend + rightKneeBend) / 2;

      // 2. True Medial Knee Cave-In (inward deviation from hip-ankle line)
      const leftCaveIn = calculateMedialCaveInDeg(lHip, lKnee, lAnkle, true);
      const rightCaveIn = calculateMedialCaveInDeg(rHip, rKnee, rAnkle, false);
      const peakFrameCaveIn = Math.max(leftCaveIn, rightCaveIn);

      // 3. Torso Forward Lean
      const midShoulderX = (lShoulder.x + rShoulder.x) / 2;
      const midShoulderY = (lShoulder.y + rShoulder.y) / 2;
      const midHipX = (lHip.x + rHip.x) / 2;
      const midHipY = (lHip.y + rHip.y) / 2;
      const trunkLean = Math.min(
        60,
        Math.round(
          Math.abs(Math.atan2(midShoulderX - midHipX, midHipY - midShoulderY) * (180 / Math.PI))
        )
      );

      hudValgus.textContent = `${peakFrameCaveIn.toFixed(1)}°`;
      hudValgus.style.color =
        peakFrameCaveIn >= 18 ? "#ef4444" : peakFrameCaveIn >= 10 ? "#f59e0b" : "#22c55e";
      hudFlex.textContent = `${Math.round(avgKneeBend)}°`;
      hudTrunk.textContent = `${trunkLean}°`;

      if (avgKneeBend < 145 && !sessionStats.inSquatPhase) {
        sessionStats.inSquatPhase = true;
      } else if (avgKneeBend > 165 && sessionStats.inSquatPhase) {
        sessionStats.inSquatPhase = false;
        sessionStats.repCount++;
        hudReps.textContent = sessionStats.repCount;
      }

      if (peakFrameCaveIn > sessionStats.maxCaveInAngle && peakFrameCaveIn < 45) {
        sessionStats.maxCaveInAngle = peakFrameCaveIn;
      }
      if (avgKneeBend < sessionStats.minKneeBend && avgKneeBend > 45) {
        sessionStats.minKneeBend = avgKneeBend;
      }
      if (trunkLean > sessionStats.maxTrunkLean) {
        sessionStats.maxTrunkLean = trunkLean;
      }

      sessionStats.leftHipDropSum += lHip.y;
      sessionStats.rightHipDropSum += rHip.y;

      if (sessionStats.framesTracked % 4 === 0 && sessionStats.angleHistory.length < 120) {
        sessionStats.angleHistory.push({
          caveIn: Number(peakFrameCaveIn.toFixed(1)),
          bend: Math.round(avgKneeBend),
        });
      }

      if (peakFrameCaveIn > 18 && sessionStats.framesTracked % 55 === 0) {
        speakCue("Keep your knees pushed outward over your middle toes!");
      }
    }
  } else {
    statusPill.textContent = "● Step back so head-to-toe is visible";
    statusPill.style.color = "#f59e0b";
  }
}

function drawJointRing(ctx, landmark, vw, vh, color, radius) {
  if (!landmark || (landmark.visibility || 0) < 0.5) return;
  const x = landmark.x * vw;
  const y = landmark.y * vh;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(3, radius * 0.22);
  ctx.stroke();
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

    if (!smoothedLandmarks) {
      ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
      ctx.lineWidth = Math.max(3, vw / 400);
      ctx.setLineDash([18, 12]);
      ctx.strokeRect(vw * 0.25, vh * 0.08, vw * 0.5, vh * 0.84);
      ctx.setLineDash([]);
    }

    if (smoothedLandmarks) {
      const lineScale = Math.max(3, Math.round(vw / 320));
      const dotScale = Math.max(5, Math.round(vw / 220));
      const currentCaveIn = parseFloat(hudValgus.textContent) || 0;
      const kneeColor =
        currentCaveIn >= 18 ? "#ef4444" : currentCaveIn >= 10 ? "#f59e0b" : "#22c55e";

      drawConnectors(ctx, smoothedLandmarks, POSE_CONNECTIONS, {
        color: "#38bdf8",
        lineWidth: lineScale,
      });
      drawLandmarks(ctx, smoothedLandmarks, {
        color: "#ffffff",
        fillColor: "#ff5722",
        lineWidth: 2,
        radius: dotScale,
      });

      drawJointRing(ctx, smoothedLandmarks[25], vw, vh, kneeColor, dotScale * 2.4);
      drawJointRing(ctx, smoothedLandmarks[26], vw, vh, kneeColor, dotScale * 2.4);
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
  const mimeTypes = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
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
  smoothedLandmarks = null;
  elapsedSeconds = 0;
  timerEl.textContent = "00:00";
  hudReps.textContent = "0";
  hudValgus.textContent = "0.0°";
  hudFlex.textContent = "180°";
  hudTrunk.textContent = "0°";

  showScreen("camera");
  statusPill.textContent = "● Loading 3D Pose Model...";
  speakCue("Step back 2 meters. Perform your reps at your own pace, then click Finish.");

  try {
    if (!pose) {
      pose = new Pose({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
      });
      pose.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        minDetectionConfidence: 0.65,
        minTrackingConfidence: 0.65,
      });
      pose.onResults(onPoseResults);
    }

    rawStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 1920 },
        height: { ideal: 1080 },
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
      "Camera unavailable — click 'Finish Check & See Results' for sample output.";
  }

  clearInterval(elapsedInterval);
  elapsedInterval = setInterval(() => {
    elapsedSeconds++;
    timerEl.textContent = formatDuration(elapsedSeconds);
  }, 1000);
}

function stopCameraAndRecording() {
  return new Promise((resolve) => {
    isRecording = false;
    clearInterval(elapsedInterval);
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
        if (blob.size > 0) recordedVideoUrl = URL.createObjectURL(blob);
        finalizeHardwareStop();
      };
      mediaRecorder.stop();
    } else {
      finalizeHardwareStop();
    }
  });
}

function styleRiskBadge(badgeEl, riskLevel) {
  currentRiskLevel = riskLevel;
  badgeEl.textContent = riskLevel;
  if (riskLevel === "HIGH RISK") {
    badgeEl.style.background = "rgba(239, 68, 68, 0.16)";
    badgeEl.style.color = "#ef4444";
    badgeEl.style.borderColor = "rgba(239, 68, 68, 0.45)";
  } else if (riskLevel === "MODERATE RISK") {
    badgeEl.style.background = "rgba(245, 158, 11, 0.16)";
    badgeEl.style.color = "#f59e0b";
    badgeEl.style.borderColor = "rgba(245, 158, 11, 0.45)";
  } else {
    badgeEl.style.background = "rgba(34, 197, 94, 0.16)";
    badgeEl.style.color = "#22c55e";
    badgeEl.style.borderColor = "rgba(34, 197, 94, 0.45)";
  }
}

function renderAngleChart(history) {
  const chart = document.getElementById("angle-chart");
  const ctx = chart.getContext("2d");
  const w = chart.width;
  const h = chart.height;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  [0.25, 0.5, 0.75].forEach((ratio) => {
    ctx.beginPath();
    ctx.moveTo(0, h * ratio);
    ctx.lineTo(w, h * ratio);
    ctx.stroke();
  });

  const data =
    history.length >= 4
      ? history
      : [
          { bend: 175, caveIn: 2.1 },
          { bend: 150, caveIn: 5.4 },
          { bend: 112, caveIn: 11.8 },
          { bend: 98, caveIn: 13.4 },
          { bend: 128, caveIn: 8.5 },
          { bend: 172, caveIn: 2.8 },
          { bend: 145, caveIn: 6.1 },
          { bend: 102, caveIn: 12.6 },
          { bend: 174, caveIn: 2.2 },
        ];

  const stepX = w / Math.max(1, data.length - 1);

  ctx.beginPath();
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 2.5;
  data.forEach((pt, i) => {
    const x = i * stepX;
    const norm = Math.min(1, Math.max(0, (pt.bend - 40) / 145));
    const y = h - 18 - norm * (h - 36);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.beginPath();
  ctx.strokeStyle = "#ff5722";
  ctx.lineWidth = 2.5;
  data.forEach((pt, i) => {
    const x = i * stepX;
    const norm = Math.min(1, Math.max(0, pt.caveIn / 30));
    const y = h - 18 - norm * (h - 36);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function populateClinicalTable(caveInAngle, hipLeanDelta, bendAngle, trunkLean) {
  const rows = [
    {
      param: "Inward Knee Drift (Cave-In)",
      val: `${caveInAngle}°`,
      ref: "< 10.0°",
      status: caveInAngle >= 18 ? ["High Drift", "status-high"] : caveInAngle >= 10 ? ["Mild Drift", "status-warn"] : ["Straight Line", "status-ok"],
    },
    {
      param: "Side-to-Side Hip Tilt",
      val: `${hipLeanDelta}% tilt`,
      ref: "< 8% tilt",
      status: hipLeanDelta >= 16 ? ["Uneven Hips", "status-high"] : hipLeanDelta >= 8 ? ["Slight Tilt", "status-warn"] : ["Level Hips", "status-ok"],
    },
    {
      param: "Deepest Knee Bend (3D)",
      val: `${bendAngle}°`,
      ref: "90° – 135°",
      status: bendAngle > 148 ? ["Shallow Bend", "status-warn"] : ["Good Depth", "status-ok"],
    },
    {
      param: "Forward Torso Lean",
      val: `${trunkLean}°`,
      ref: "< 25°",
      status: trunkLean > 30 ? ["Too Far Forward", "status-warn"] : ["Steady Posture", "status-ok"],
    },
  ];

  document.getElementById("clinical-table-body").innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td><strong>${r.param}</strong></td>
        <td style="font-family:'JetBrains Mono',monospace;">${r.val}</td>
        <td style="color:var(--muted);">${r.ref}</td>
        <td><span class="status-tag ${r.status[1]}">${r.status[0]}</span></td>
      </tr>`
    )
    .join("");
}

async function renderStepByStepExercises(movement, caveInAngle, hipLeanDelta) {
  const container = document.getElementById("exercise-cards");
  const targetIds =
    caveInAngle >= 12
      ? ["glute-bridge", "side-lying-leg-raise", "slow-squat"]
      : hipLeanDelta >= 8
      ? ["single-leg-balance", "step-down", "glute-bridge"]
      : movement === "jump"
      ? ["soft-landing-practice", "wall-sit", "calf-raise"]
      : ["slow-squat", "wall-sit", "single-leg-balance"];

  try {
    const res = await fetch(`${API_BASE_URL}/exercises`);
    if (!res.ok) throw new Error("Exercises endpoint unavailable");
    const library = await res.json();

    container.innerHTML = targetIds
      .map((id) => {
        const ex = library[id];
        if (!ex) return "";
        return `
          <div style="background:rgba(7,9,14,0.65);border:1px solid var(--border);border-radius:12px;padding:0.95rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.45rem;flex-wrap:wrap;gap:0.4rem;">
              <strong style="color:var(--text);font-size:0.95rem;">${ex.name}</strong>
              <span class="mono-tag" style="color:var(--cyan);">${ex.sets} · Helps with ${ex.helps_with}</span>
            </div>
            <ol style="padding-left:1.25rem;color:var(--muted);font-size:0.86rem;line-height:1.55;display:grid;gap:0.3rem;margin-bottom:0.55rem;">
              ${ex.steps.map((s) => `<li>${s}</li>`).join("")}
            </ol>
            <p style="font-size:0.8rem;color:#f59e0b;margin:0;">⚠️ <strong>Safety:</strong> ${ex.safety || "Move slowly and stop if you feel any joint pain."}</p>
          </div>`;
      })
      .join("");
  } catch (_) {
    container.innerHTML = `
      <div style="background:rgba(7,9,14,0.65);border:1px solid var(--border);border-radius:12px;padding:0.95rem;">
        <strong style="color:var(--text);">Glute Bridge (3 sets of 12)</strong>
        <ol style="padding-left:1.25rem;color:var(--muted);font-size:0.86rem;margin-top:0.4rem;">
          <li>Lie on your back with knees bent and feet flat on the floor.</li>
          <li>Push through your heels and lift your hips until your body is a straight line.</li>
          <li>Hold for 2 seconds, then lower slowly.</li>
        </ol>
        <p style="font-size:0.8rem;color:#f59e0b;margin-top:0.4rem;">⚠️ <strong>Safety:</strong> Keep your lower back relaxed; stop if you feel pinching.</p>
      </div>`;
  }
}

async function recordSessionTrend(movement, riskLevel, caveInAngle, leftHipPct, rightHipPct, bendAngle) {
  const trendText = document.getElementById("trend-text");
  const trendTag = document.getElementById("trend-count-tag");
  try {
    const res = await fetch(`${API_BASE_URL}/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: currentUser.user_id,
        movement,
        valgus_angle: caveInAngle,
        left_pct: leftHipPct,
        right_pct: rightHipPct,
        knee_flexion: bendAngle,
        risk_level: riskLevel,
      }),
    });
    if (!res.ok) throw new Error("Trend endpoint unavailable");
    const data = await res.json();
    const count = (data.sessions && data.sessions.length) || 1;
    trendTag.textContent = `Test #${count}`;
    if (data.trend && data.trend.summary) {
      trendText.textContent = data.trend.summary;
    } else {
      trendText.textContent = "Baseline test saved! Complete a second test of this movement to see how your knee control improves.";
    }
  } catch (_) {
    trendTag.textContent = "Local Session";
    trendText.textContent = "Connect to the backend server to track your progress across multiple sessions.";
  }
}

async function generateReport(useLiveMetrics) {
  await stopCameraAndRecording();

  const movement = movementSelect.value;
  const athleteName = athleteInput.value.trim() || currentUser.full_name;
  const titles = {
    squat: "BODYWEIGHT SQUAT MOVEMENT REPORT",
    jump: "DROP JUMP LANDING MOVEMENT REPORT",
    "single-leg": "SINGLE-LEG SQUAT MOVEMENT REPORT",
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

  let caveInAngle, leftHipPct, rightHipPct, bendAngle, trunkLean, reps, durationText;

  if (useLiveMetrics && sessionStats.framesTracked > 12) {
    caveInAngle = parseFloat(sessionStats.maxCaveInAngle.toFixed(1));
    bendAngle = Math.round(sessionStats.minKneeBend);
    trunkLean = sessionStats.maxTrunkLean;
    reps = Math.max(1, sessionStats.repCount);
    durationText = formatDuration(elapsedSeconds);

    const totalY = sessionStats.leftHipDropSum + sessionStats.rightHipDropSum;
    const rawDiff = ((sessionStats.leftHipDropSum - sessionStats.rightHipDropSum) / totalY) * 100;
    leftHipPct = Math.min(65, Math.max(35, Math.round(50 + rawDiff * 8)));
    rightHipPct = 100 - leftHipPct;
  } else {
    caveInAngle = movement === "jump" ? 15.4 : 13.2;
    leftHipPct = 54;
    rightHipPct = 46;
    bendAngle = movement === "jump" ? 148 : 104;
    trunkLean = 18;
    reps = 3;
    durationText = "00:12";
  }

  const hipLeanDelta = Math.abs(leftHipPct - rightHipPct);
  document.getElementById("report-meta-line").textContent =
    `Subject: ${athleteName} (${currentUser.user_id}) · Duration: ${durationText} · ${reps} Rep(s) Checked`;

  document.getElementById("metric-knee").textContent = `${caveInAngle}°`;
  document.getElementById("metric-balance").textContent = `${leftHipPct}% / ${rightHipPct}%`;
  document.getElementById("metric-stiffness").textContent = `${bendAngle}°`;
  document.getElementById("metric-trunk").textContent = `${trunkLean}°`;

  renderAngleChart(useLiveMetrics ? sessionStats.angleHistory : []);
  populateClinicalTable(caveInAngle, hipLeanDelta, bendAngle, trunkLean);
  await renderStepByStepExercises(movement, caveInAngle, hipLeanDelta);

  const badgeEl = document.getElementById("risk-badge");
  let finalRisk = "MODERATE RISK";

  try {
    const response = await fetch(`${API_BASE_URL}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        movement,
        valgus_angle: caveInAngle,
        left_pct: leftHipPct,
        right_pct: rightHipPct,
        knee_flexion: bendAngle,
        language: langSelect.value,
      }),
    });

    if (!response.ok) throw new Error("Backend returned non-200");
    const report = await response.json();
    finalRisk = report.risk_level;

    styleRiskBadge(badgeEl, finalRisk);
    document.getElementById("metric-knee-note").textContent =
      caveInAngle >= 10 ? "Knees drifted inward during bend" : "Knees stayed lined up with toes";
    document.getElementById("metric-balance-note").textContent =
      hipLeanDelta >= 8 ? `${hipLeanDelta}% side-to-side hip tilt` : "Hips stayed level side-to-side";
    document.getElementById("metric-stiffness-note").textContent =
      bendAngle > 145 ? "Shallow bend — bend knees deeper" : "Deep, smooth knee bend";
    document.getElementById("metric-trunk-note").textContent =
      trunkLean > 30 ? "Upper body leaned too far forward" : "Steady upright upper body";
    document.getElementById("advice-text").textContent = report.advice;
  } catch (err) {
    finalRisk =
      caveInAngle >= 18 || hipLeanDelta >= 16
        ? "HIGH RISK"
        : caveInAngle >= 10 || hipLeanDelta >= 8
        ? "MODERATE RISK"
        : "LOW RISK";

    styleRiskBadge(badgeEl, finalRisk);
    document.getElementById("metric-knee-note").textContent =
      caveInAngle >= 10 ? "Knees drifted inward during bend" : "Knees stayed lined up with toes";
    document.getElementById("metric-balance-note").textContent =
      hipLeanDelta >= 8 ? `${hipLeanDelta}% side-to-side hip tilt` : "Hips stayed level side-to-side";
    document.getElementById("metric-stiffness-note").textContent =
      bendAngle > 145 ? "Shallow bend — bend knees deeper" : "Deep, smooth knee bend";
    document.getElementById("metric-trunk-note").textContent =
      trunkLean > 30 ? "Upper body leaned too far forward" : "Steady upright upper body";
    document.getElementById("advice-text").textContent =
      `Your peak knee cave-in reached ${caveInAngle}° with a ${leftHipPct}/${rightHipPct} side-to-side hip tilt and a ${bendAngle}° knee bend. Practice the step-by-step exercises below 4 times a week to build stronger hip and knee control.`;
  }

  await recordSessionTrend(movement, finalRisk, caveInAngle, leftHipPct, rightHipPct, bendAngle);

  document.getElementById("qa-answer").classList.add("hidden");
  showScreen("results");
}

async function answerCoachQuestion(question) {
  const ansEl = document.getElementById("qa-answer");
  ansEl.textContent = "Thinking...";
  ansEl.classList.remove("hidden");

  try {
    const res = await fetch(`${API_BASE_URL}/followup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: question.slice(0, 500),
        risk_level: currentRiskLevel,
        movement: movementSelect.value,
        language: langSelect.value,
      }),
    });
    const data = await res.json();
    ansEl.textContent = data.answer;
  } catch (_) {
    ansEl.textContent =
      "I can't answer that right now. If you feel pain or are unsure, stop the exercise and see a physiotherapist.";
  }
}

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

document.getElementById("btn-print-report").addEventListener("click", () => {
  window.print();
});

const qaInputEl = document.getElementById("qa-input");
const qaCharCountEl = document.getElementById("qa-char-count");
qaInputEl.addEventListener("input", () => {
  qaCharCountEl.textContent = `${qaInputEl.value.length} / 500`;
});

document.getElementById("btn-ask-coach").addEventListener("click", () => {
  const val = qaInputEl.value.trim();
  if (val) answerCoachQuestion(val);
});

document.querySelectorAll(".chip-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const q = btn.getAttribute("data-q");
    qaInputEl.value = q;
    qaCharCountEl.textContent = `${q.length} / 500`;
    answerCoachQuestion(q);
  });
});

document.getElementById("btn-retest").addEventListener("click", () => {
  showScreen("setup");
});
