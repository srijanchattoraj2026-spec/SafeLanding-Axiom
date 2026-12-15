const API_BASE_URL = "http://127.0.0.1:8000";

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
    maxValgusDeviation: 0,
    minKneeFlexion: 180,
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
      backendBadge.textContent = "● FastAPI AI Engine Online";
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
// ADMIN PORTAL (PROTECTED BY PASSWORD)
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
  if (!pw) return;
  fetchAdminAccounts(pw);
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
// BIOMECHANICAL POSE ENGINE & REPORT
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

function calculateAngle(a, b, c) {
  const radians =
    Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let angle = Math.abs((radians * 180.0) / Math.PI);
  if (angle > 180.0) angle = 360.0 - angle;
  return angle;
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

  if (lm) {
    statusPill.textContent = "● 33-Point Skeleton Locked (EMA Stabilized)";
    statusPill.style.color = "#22c55e";

    const lShoulder = lm[11], rShoulder = lm[12],
          lHip = lm[23], rHip = lm[24],
          lKnee = lm[25], rKnee = lm[26],
          lAnkle = lm[27], rAnkle = lm[28];

    if (lKnee.visibility > 0.55 && rKnee.visibility > 0.55 && lAnkle.visibility > 0.55) {
      sessionStats.framesTracked++;
      const leftKneeAngle = calculateAngle(lHip, lKnee, lAnkle);
      const rightKneeAngle = calculateAngle(rHip, rKnee, rAnkle);
      const valgusDrift = Math.max(
        Math.abs(180 - leftKneeAngle),
        Math.abs(180 - rightKneeAngle)
      );
      const avgFlexion = (leftKneeAngle + rightKneeAngle) / 2;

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

      hudValgus.textContent = `${valgusDrift.toFixed(1)}°`;
      hudValgus.style.color =
        valgusDrift >= 18 ? "#ef4444" : valgusDrift >= 10 ? "#f59e0b" : "#22c55e";
      hudFlex.textContent = `${Math.round(avgFlexion)}°`;
      hudTrunk.textContent = `${trunkLean}°`;

      if (avgFlexion < 145 && !sessionStats.inSquatPhase) {
        sessionStats.inSquatPhase = true;
      } else if (avgFlexion > 165 && sessionStats.inSquatPhase) {
        sessionStats.inSquatPhase = false;
        sessionStats.repCount++;
        hudReps.textContent = sessionStats.repCount;
      }

      if (valgusDrift > sessionStats.maxValgusDeviation && valgusDrift < 65) {
        sessionStats.maxValgusDeviation = valgusDrift;
      }
      if (avgFlexion < sessionStats.minKneeFlexion && avgFlexion > 45) {
        sessionStats.minKneeFlexion = avgFlexion;
      }
      if (trunkLean > sessionStats.maxTrunkLean) {
        sessionStats.maxTrunkLean = trunkLean;
      }

      sessionStats.leftHipDropSum += lHip.y;
      sessionStats.rightHipDropSum += rHip.y;

      if (sessionStats.framesTracked % 4 === 0 && sessionStats.angleHistory.length < 120) {
        sessionStats.angleHistory.push({
          valgus: Number(valgusDrift.toFixed(1)),
          flexion: Math.round(avgFlexion),
        });
      }

      if (valgusDrift > 18 && sessionStats.framesTracked % 55 === 0) {
        speakCue("Keep your knees pushed outward over your toes!");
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
      const currentValgus = parseFloat(hudValgus.textContent) || 0;
      const kneeColor =
        currentValgus >= 18 ? "#ef4444" : currentValgus >= 10 ? "#f59e0b" : "#22c55e";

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
  statusPill.textContent = "● Loading Precision Pose Model...";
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
      "Camera unavailable — click 'Finish Screening & Generate Report' for sample output.";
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
          { flexion: 175, valgus: 3.1 },
          { flexion: 152, valgus: 6.4 },
          { flexion: 118, valgus: 12.8 },
          { flexion: 104, valgus: 14.2 },
          { flexion: 132, valgus: 9.5 },
          { flexion: 172, valgus: 3.8 },
          { flexion: 148, valgus: 7.1 },
          { flexion: 108, valgus: 13.6 },
          { flexion: 174, valgus: 3.2 },
        ];

  const stepX = w / Math.max(1, data.length - 1);

  ctx.beginPath();
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 2.5;
  data.forEach((pt, i) => {
    const x = i * stepX;
    const norm = Math.min(1, Math.max(0, (pt.flexion - 40) / 145));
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
    const norm = Math.min(1, Math.max(0, pt.valgus / 35));
    const y = h - 18 - norm * (h - 36);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function populateClinicalTable(kneeAngle, asymmetry, flexionAngle, trunkLean) {
  const rows = [
    {
      param: "Frontal Knee Valgus (Cave-In)",
      val: `${kneeAngle}°`,
      ref: "< 10.0°",
      status: kneeAngle >= 18 ? ["High Strain", "status-high"] : kneeAngle >= 10 ? ["Mild Drift", "status-warn"] : ["Optimal", "status-ok"],
    },
    {
      param: "Bilateral Pelvic / Load Asymmetry",
      val: `${asymmetry}% delta`,
      ref: "< 8% delta",
      status: asymmetry >= 16 ? ["Imbalanced", "status-high"] : asymmetry >= 8 ? ["Slight Shift", "status-warn"] : ["Symmetric", "status-ok"],
    },
    {
      param: "Eccentric Knee Flexion Depth",
      val: `${flexionAngle}°`,
      ref: "95° – 135°",
      status: flexionAngle > 148 ? ["Stiff Landing", "status-warn"] : ["Good Absorption", "status-ok"],
    },
    {
      param: "Trunk Forward Inclination",
      val: `${trunkLean}°`,
      ref: "< 25°",
      status: trunkLean > 30 ? ["Excessive Lean", "status-warn"] : ["Controlled", "status-ok"],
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

async function renderStepByStepExercises(movement, kneeAngle, asymmetry) {
  const container = document.getElementById("exercise-cards");
  const targetIds =
    kneeAngle >= 12
      ? ["glute-bridge", "side-lying-leg-raise", "slow-squat"]
      : asymmetry >= 8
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
            <ol style="padding-left:1.25rem;color:var(--muted);font-size:0.86rem;line-height:1.55;display:grid;gap:0.3rem;">
              ${ex.steps.map((s) => `<li>${s}</li>`).join("")}
            </ol>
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
      </div>`;
  }
}

async function generateReport(useLiveMetrics) {
  await stopCameraAndRecording();

  const movement = movementSelect.value;
  const athleteName = athleteInput.value.trim() || currentUser.full_name;
  const titles = {
    squat: "BODYWEIGHT SQUAT BIOMECHANICAL REPORT",
    jump: "DROP JUMP LANDING BIOMECHANICAL REPORT",
    "single-leg": "SINGLE-LEG SQUAT STABILITY REPORT",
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

  let kneeAngle, leftPct, rightPct, flexionAngle, trunkLean, reps, durationText;

  if (useLiveMetrics && sessionStats.framesTracked > 12) {
    kneeAngle = parseFloat(sessionStats.maxValgusDeviation.toFixed(1));
    flexionAngle = Math.round(sessionStats.minKneeFlexion);
    trunkLean = sessionStats.maxTrunkLean;
    reps = Math.max(1, sessionStats.repCount);
    durationText = formatDuration(elapsedSeconds);

    const totalY = sessionStats.leftHipDropSum + sessionStats.rightHipDropSum;
    const rawDiff = ((sessionStats.leftHipDropSum - sessionStats.rightHipDropSum) / totalY) * 100;
    leftPct = Math.min(65, Math.max(35, Math.round(50 + rawDiff * 8)));
    rightPct = 100 - leftPct;
  } else {
    kneeAngle = movement === "jump" ? 16.8 : 14.2;
    leftPct = 55;
    rightPct = 45;
    flexionAngle = movement === "jump" ? 152 : 124;
    trunkLean = 18;
    reps = 3;
    durationText = "00:12";
  }

  const asymmetry = Math.abs(leftPct - rightPct);
  document.getElementById("report-meta-line").textContent =
    `Subject: ${athleteName} (${currentUser.user_id}) · Duration: ${durationText} · ${reps} Rep(s) Analyzed`;

  document.getElementById("metric-knee").textContent = `${kneeAngle}°`;
  document.getElementById("metric-balance").textContent = `${leftPct}% / ${rightPct}%`;
  document.getElementById("metric-stiffness").textContent = `${flexionAngle}°`;
  document.getElementById("metric-trunk").textContent = `${trunkLean}°`;

  renderAngleChart(useLiveMetrics ? sessionStats.angleHistory : []);
  populateClinicalTable(kneeAngle, asymmetry, flexionAngle, trunkLean);
  await renderStepByStepExercises(movement, kneeAngle, asymmetry);

  const badgeEl = document.getElementById("risk-badge");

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
    document.getElementById("metric-trunk-note").textContent =
      trunkLean > 30 ? "Excessive forward torso lean" : "Neutral upright trunk control";
    document.getElementById("advice-text").textContent = report.advice;
  } catch (err) {
    const fallbackRisk =
      kneeAngle >= 18 || asymmetry >= 16
        ? "HIGH RISK"
        : kneeAngle >= 10 || asymmetry >= 8
        ? "MODERATE RISK"
        : "LOW RISK";

    styleRiskBadge(badgeEl, fallbackRisk);
    document.getElementById("metric-knee-note").textContent =
      kneeAngle >= 12 ? "Inward knee drift detected during bend" : "Good knee-over-toe tracking";
    document.getElementById("metric-balance-note").textContent =
      asymmetry >= 8 ? `${asymmetry}% side-to-side asymmetry` : "Balanced left/right load distribution";
    document.getElementById("metric-stiffness-note").textContent =
      flexionAngle > 145 ? "Stiff landing — bend knees deeper" : "Healthy hip & knee shock absorption";
    document.getElementById("metric-trunk-note").textContent =
      trunkLean > 30 ? "Excessive forward torso lean" : "Neutral upright trunk control";
    document.getElementById("advice-text").textContent =
      `Your peak knee cave-in reached ${kneeAngle}° with a ${leftPct}/${rightPct} balance split and ${trunkLean}° trunk lean. Follow the step-by-step exercises below over the next 2 weeks to build hip and knee control.`;
  }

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
        question,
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

document.getElementById("btn-ask-coach").addEventListener("click", () => {
  const val = document.getElementById("qa-input").value.trim();
  if (val) answerCoachQuestion(val);
});

document.querySelectorAll(".chip-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const q = btn.getAttribute("data-q");
    document.getElementById("qa-input").value = q;
    answerCoachQuestion(q);
  });
});

document.getElementById("btn-retest").addEventListener("click", () => {
  showScreen("setup");
});
