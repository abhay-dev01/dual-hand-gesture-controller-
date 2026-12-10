import { FilesetResolver, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs";
import { GestureController, HAND_CONNECTIONS } from "./gesture-engine.js";

const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";

// DOM references
const webcamBtn = document.getElementById("webcamBtn");
const simBtn = document.getElementById("simBtn");
const stopBtn = document.getElementById("stopBtn");
const swapHandsToggle = document.getElementById("swapHandsToggle");
const sensitivitySlider = document.getElementById("sensitivitySlider");
const sensitivityVal = document.getElementById("sensitivityVal");

const statusLed = document.getElementById("statusLed");
const statusText = document.getElementById("statusText");
const stagePlaceholder = document.getElementById("stagePlaceholder");
const video = document.getElementById("webcamVideo");
const canvas = document.getElementById("hudCanvas");
const ctx = canvas.getContext("2d");

const mediaStateBadge = document.getElementById("mediaStateBadge");
const eqBars = document.getElementById("eqBars");
const trackTitle = document.getElementById("trackTitle");
const trackArtist = document.getElementById("trackArtist");
const volBarFill = document.getElementById("volBarFill");
const volLabel = document.getElementById("volLabel");
const muteBtn = document.getElementById("muteBtn");

const playgroundArea = document.getElementById("playgroundArea");
const virtualCursor = document.getElementById("virtualCursor");
const cursorCoords = document.getElementById("cursorCoords");
const targetBtnA = document.getElementById("targetBtnA");
const targetBtnB = document.getElementById("targetBtnB");
const countAEl = document.getElementById("countA");
const countBEl = document.getElementById("countB");
const draggableChip = document.getElementById("draggableChip");
const scrollFeed = document.getElementById("scrollFeed");
const actionLog = document.getElementById("actionLog");
const clearLogBtn = document.getElementById("clearLogBtn");
const desktopLink = document.getElementById("desktopLink");

if (window.location.hostname.endsWith(".github.io")) {
  const owner = window.location.hostname.split(".")[0];
  const repo = window.location.pathname.split("/").filter(Boolean)[0];
  if (owner && repo) {
    desktopLink.href = `https://github.com/${owner}/${repo}`;
    desktopLink.textContent = "View Source on GitHub";
  }
}

// Application state
let mode = "idle"; // "idle" | "webcam" | "simulator"
let rafId = null;
let mediaStream = null;
let handLandmarker = null;
let lastFrameTime = performance.now();
let fps = 0;

const trails = {
  Left: [],
  Right: []
};

// Virtual Media Deck state + lightweight Web Audio synth
const TRACKS = [
  { title: "Track 1 — Neon Horizon (Synth)", notes: [261.63, 329.63, 392.0, 523.25] },
  { title: "Track 2 — Ambient Wave (Pad)", notes: [220.0, 261.63, 329.63, 440.0] },
  { title: "Track 3 — Cyber Pulse (Arp)", notes: [293.66, 349.23, 440.0, 587.33] }
];

const mediaState = {
  playing: false,
  muted: false,
  volume: 60,
  trackIndex: 0
};

let audioCtx = null;
let gainNode = null;
let synthTimer = null;
let noteStep = 0;

function syncAudioGain() {
  if (gainNode && audioCtx) {
    const level = (mediaState.playing && !mediaState.muted) ? (mediaState.volume / 100) * 0.08 : 0;
    gainNode.gain.setTargetAtTime(level, audioCtx.currentTime, 0.04);
  }
}

function ensureAudioLoop() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    audioCtx = new AudioContextClass();
    gainNode = audioCtx.createGain();
    gainNode.gain.value = 0;
    gainNode.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  if (!synthTimer) {
    synthTimer = setInterval(() => {
      if (!mediaState.playing || mediaState.muted || !audioCtx || audioCtx.state !== "running") return;
      const osc = audioCtx.createOscillator();
      const env = audioCtx.createGain();
      const notes = TRACKS[mediaState.trackIndex].notes;
      osc.type = "triangle";
      osc.frequency.value = notes[noteStep % notes.length];
      noteStep++;
      env.gain.setValueAtTime(0.001, audioCtx.currentTime);
      env.gain.exponentialRampToValueAtTime(1.0, audioCtx.currentTime + 0.04);
      env.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.34);
      osc.connect(env);
      env.connect(gainNode);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.36);
    }, 380);
  }
  syncAudioGain();
}

function renderMediaDeck() {
  trackTitle.textContent = TRACKS[mediaState.trackIndex].title;
  trackArtist.textContent = mediaState.playing
    ? (mediaState.muted ? "Playing (Muted)" : "Web Audio Synth • Active")
    : "Web Audio Synthesizer • Ready";

  volBarFill.style.width = `${mediaState.volume}%`;
  volLabel.textContent = `${mediaState.volume}%`;
  muteBtn.textContent = mediaState.muted ? "Unmute" : "Mute";

  if (mediaState.muted) {
    mediaStateBadge.textContent = "MUTED";
    mediaStateBadge.className = "badge muted";
  } else if (mediaState.playing) {
    mediaStateBadge.textContent = "PLAYING";
    mediaStateBadge.className = "badge playing";
  } else {
    mediaStateBadge.textContent = "PAUSED";
    mediaStateBadge.className = "badge paused";
  }

  eqBars.classList.toggle("active", mediaState.playing && !mediaState.muted);
  syncAudioGain();
}

function handleMediaCommand(cmd) {
  switch (cmd) {
    case "play_pause":
      mediaState.playing = !mediaState.playing;
      if (mediaState.playing) ensureAudioLoop();
      break;
    case "stop_media":
      mediaState.playing = false;
      break;
    case "toggle_mute":
      mediaState.muted = !mediaState.muted;
      break;
    case "volume_up":
      mediaState.volume = Math.min(100, mediaState.volume + 5);
      break;
    case "volume_down":
      mediaState.volume = Math.max(0, mediaState.volume - 5);
      break;
    case "next_track":
      mediaState.trackIndex = (mediaState.trackIndex + 1) % TRACKS.length;
      noteStep = 0;
      break;
    case "prev_track":
      mediaState.trackIndex = (mediaState.trackIndex - 1 + TRACKS.length) % TRACKS.length;
      noteStep = 0;
      break;
  }
  renderMediaDeck();
}

// Playground state
let countA = 0;
let countB = 0;
let isDraggingChip = false;
let dragOffsetX = 0;

function triggerPlaygroundClick(x, y) {
  virtualCursor.classList.add("click-flash");
  setTimeout(() => virtualCursor.classList.remove("click-flash"), 160);

  const pgRect = playgroundArea.getBoundingClientRect();
  const absX = pgRect.left + x;
  const absY = pgRect.top + y;

  for (const [btn, kind] of [[targetBtnA, "A"], [targetBtnB, "B"]]) {
    const r = btn.getBoundingClientRect();
    if (absX >= r.left && absX <= r.right && absY >= r.top && absY <= r.bottom) {
      if (kind === "A") {
        countA++;
        countAEl.textContent = String(countA);
      } else {
        countB++;
        countBEl.textContent = String(countB);
      }
      btn.classList.add("hit");
      setTimeout(() => btn.classList.remove("hit"), 220);
    }
  }
}

function updateDraggableChip(x, y, actionType) {
  const pgRect = playgroundArea.getBoundingClientRect();
  const chipRect = draggableChip.getBoundingClientRect();
  const dragZoneRect = draggableChip.parentElement.getBoundingClientRect();

  if (actionType === "drag_start") {
    const absX = pgRect.left + x;
    const absY = pgRect.top + y;
    if (absX >= chipRect.left - 18 && absX <= chipRect.right + 18 &&
        absY >= chipRect.top - 18 && absY <= chipRect.bottom + 18) {
      isDraggingChip = true;
      dragOffsetX = absX - chipRect.left;
      draggableChip.classList.add("dragging");
    }
  } else if (actionType === "drag_end") {
    isDraggingChip = false;
    draggableChip.classList.remove("dragging");
  } else if (isDraggingChip) {
    const absX = pgRect.left + x;
    const maxLeft = dragZoneRect.width - chipRect.width - 8;
    const nextLeft = Math.max(8, Math.min(absX - dragZoneRect.left - dragOffsetX, maxLeft));
    draggableChip.style.left = `${nextLeft}px`;
  }
}

function appendLog(side, label) {
  const firstMuted = actionLog.querySelector("li.muted");
  if (firstMuted) firstMuted.remove();

  const li = document.createElement("li");
  const timeStr = new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const sideTag = document.createElement("span");
  sideTag.style.color = side === "Left" ? "#25ffc5" : "#ffd200";
  sideTag.style.fontWeight = "700";
  sideTag.textContent = `[${side}] ${label}`;

  const timeTag = document.createElement("span");
  timeTag.className = "mono small";
  timeTag.textContent = timeStr;

  li.append(sideTag, timeTag);
  actionLog.prepend(li);

  while (actionLog.children.length > 16) {
    actionLog.lastElementChild.remove();
  }
}

// Controller instance
const controller = new GestureController({
  playgroundWidth: playgroundArea.clientWidth || 420,
  playgroundHeight: playgroundArea.clientHeight || 270,
  onAction: (evt) => {
    if (evt.side === "Left") {
      handleMediaCommand(evt.type);
      appendLog("Left", evt.label);
      return;
    }

    if (evt.type === "cursor_move") {
      virtualCursor.classList.add("visible");
      virtualCursor.classList.toggle("dragging", Boolean(evt.dragging));
      virtualCursor.style.left = `${evt.x}px`;
      virtualCursor.style.top = `${evt.y}px`;
      cursorCoords.textContent = `x: ${evt.x}, y: ${evt.y}`;
      if (isDraggingChip) {
        updateDraggableChip(evt.x, evt.y, "cursor_move");
      }
    } else if (evt.type === "mouse_click") {
      triggerPlaygroundClick(evt.x, evt.y);
      appendLog("Right", evt.label);
    } else if (evt.type === "drag_start" || evt.type === "drag_end") {
      virtualCursor.classList.toggle("dragging", evt.type === "drag_start");
      updateDraggableChip(evt.x ?? 0, evt.y ?? 0, evt.type);
      appendLog("Right", evt.label);
    } else if (evt.type === "scroll") {
      scrollFeed.scrollTop += evt.deltaY;
      appendLog("Right", evt.label);
    }
  }
});

// HUD Drawing
function drawLandmarks(landmarks, handType) {
  const w = canvas.width;
  const h = canvas.height;
  const connColor = handType === "Left" ? "#00ffff" : "#ffd200";

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = connColor;
  for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
    const p1 = landmarks[startIdx];
    const p2 = landmarks[endIdx];
    if (!p1 || !p2) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * w, p1.y * h);
    ctx.lineTo(p2.x * w, p2.y * h);
    ctx.stroke();
  }

  for (let idx = 0; idx < landmarks.length; idx++) {
    const pt = landmarks[idx];
    const x = pt.x * w;
    const y = pt.y * h;
    const isTip = idx === 4 || idx === 8 || idx === 12 || idx === 16 || idx === 20;

    ctx.beginPath();
    ctx.arc(x, y, isTip ? 6 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = isTip ? connColor : "#ffffff";
    ctx.fill();
    if (isTip) {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    }
  }
}

function drawTrails() {
  for (const side of ["Left", "Right"]) {
    const trail = trails[side];
    if (trail.length < 2) continue;
    const color = side === "Left" ? "#00ffff" : "#ffd200";
    ctx.strokeStyle = color;
    for (let i = 1; i < trail.length; i++) {
      ctx.lineWidth = 1.5 + 4.5 * (i / trail.length);
      ctx.beginPath();
      ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
      ctx.lineTo(trail[i].x, trail[i].y);
      ctx.stroke();
    }
  }
}

function drawSciFiHud(confirmedGestures, nowMs) {
  const w = canvas.width;
  const h = canvas.height;

  // Tracking zone box (30% - 70%)
  const minX = 0.30 * w, maxX = 0.70 * w;
  const minY = 0.30 * h, maxY = 0.70 * h;
  ctx.strokeStyle = "#ff00ff";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(minX, minY, maxX - minX, maxY - minY);
  ctx.fillStyle = "#ff00ff";
  ctx.font = "12px Segoe UI, sans-serif";
  ctx.fillText("MOUSE TRACKING ZONE", minX + 8, minY + 18);

  // Left HUD panel
  ctx.fillStyle = "rgba(15, 15, 15, 0.72)";
  ctx.fillRect(12, 12, 315, 290);
  ctx.strokeStyle = "#00ffff";
  ctx.lineWidth = 1;
  ctx.strokeRect(12, 12, 315, 290);

  ctx.fillStyle = "#00ffff";
  ctx.font = "bold 14px Segoe UI, sans-serif";
  ctx.fillText("DUAL HAND CONTROLLER HUD", 22, 34);

  const leftActive = confirmedGestures.Left || "None";
  const rightActive = confirmedGestures.Right || "None";

  ctx.fillStyle = "#25ffc5";
  ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.fillText("LEFT HAND: SYSTEM MEDIA (CYAN)", 22, 58);

  const leftLegend = [
    ["Open Palm", "Play / Pause"],
    ["Fist", "Mute / Unmute"],
    ["Thumbs Up/Down", "Volume +/-"],
    ["Victory", "Next Track"],
    ["Pointing Up", "Prev Track"],
    ["Rock Sign", "Stop Media"]
  ];
  let y = 78;
  ctx.font = "12px Segoe UI, sans-serif";
  for (const [g, act] of leftLegend) {
    const active = leftActive === g || (g === "Thumbs Up/Down" && (leftActive === "Thumbs Up" || leftActive === "Thumbs Down"));
    ctx.fillStyle = active ? "#00ff66" : "#b8b8c2";
    ctx.fillText(`• ${g}: ${act}`, 24, y);
    y += 18;
  }

  ctx.fillStyle = "#ffd200";
  ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.fillText("RIGHT HAND: MOUSE & SCROLL (YELLOW)", 22, y + 8);
  y += 28;

  const rightLegend = [
    ["Pointing Up", "Air Mouse Cursor"],
    ["Pinch (Thumb+Mid)", "Click / Hold Drag"],
    ["Victory", "Smooth Scroll"]
  ];
  ctx.font = "12px Segoe UI, sans-serif";
  for (const [g, act] of rightLegend) {
    const active =
      (rightActive === "Pointing Up" && g === "Pointing Up") ||
      (rightActive === "Pointing Up" && controller.pinchStartTime > 0 && g.startsWith("Pinch")) ||
      (rightActive === "Victory" && g === "Victory");
    ctx.fillStyle = active ? "#00ff66" : "#b8b8c2";
    ctx.fillText(`• ${g}: ${act}`, 24, y);
    y += 18;
  }

  // FPS badge
  ctx.fillStyle = "#00ff66";
  ctx.font = "bold 15px monospace";
  ctx.fillText(`FPS: ${fps}`, w - 95, 32);

  // Bottom bar
  ctx.fillStyle = "rgba(15, 15, 15, 0.78)";
  ctx.fillRect(12, h - 54, w - 24, 42);
  ctx.strokeStyle = "#00ffff";
  ctx.strokeRect(12, h - 54, w - 24, 42);

  ctx.font = "bold 13px Segoe UI, sans-serif";
  ctx.fillStyle = "#25ffc5";
  ctx.fillText(`LEFT: ${leftActive.toUpperCase()}`, 26, h - 28);

  ctx.fillStyle = "#ffd200";
  ctx.fillText(`RIGHT (MOUSE): ${rightActive.toUpperCase()}`, 245, h - 28);

  if (nowMs - controller.lastTriggerTime < 1800) {
    ctx.fillStyle = "#00ff66";
    ctx.fillText(`ACTION: ${controller.lastTriggeredAction.toUpperCase()}`, 520, h - 28);
  }
}

// Synthetic hand generator for Simulator Mode (no webcam required)
function buildSyntheticHand({ cx, cy, indexOpen, middleOpen, ringOpen, pinkyOpen, thumbMode = "neutral", pinch = false, indexOffsetX = 0, indexOffsetY = 0 }) {
  const pts = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  // Wrist & Palm base
  pts[0] = { x: cx, y: cy + 0.12, z: 0 };
  pts[1] = { x: cx - 0.04, y: cy + 0.08, z: 0 };
  pts[2] = { x: cx - 0.06, y: cy + 0.03, z: 0 };
  pts[5] = { x: cx - 0.03, y: cy - 0.02, z: 0 };
  pts[9] = { x: cx, y: cy - 0.03, z: 0 };
  pts[13] = { x: cx + 0.03, y: cy - 0.02, z: 0 };
  pts[17] = { x: cx + 0.055, y: cy, z: 0 };

  // Thumb
  if (thumbMode === "up") {
    pts[2] = { x: cx - 0.04, y: cy + 0.02, z: 0 };
    pts[3] = { x: cx - 0.04, y: cy - 0.04, z: 0 };
    pts[4] = { x: cx - 0.04, y: cy - 0.10, z: 0 };
  } else if (thumbMode === "down") {
    pts[2] = { x: cx - 0.04, y: cy + 0.02, z: 0 };
    pts[3] = { x: cx - 0.04, y: cy + 0.08, z: 0 };
    pts[4] = { x: cx - 0.04, y: cy + 0.14, z: 0 };
  } else {
    pts[3] = { x: cx - 0.07, y: cy - 0.01, z: 0 };
    pts[4] = { x: cx - 0.08, y: cy - 0.04, z: 0 };
  }

  const placeFinger = (mcpIdx, baseX, baseY, open, dx = 0, dy = 0) => {
    pts[mcpIdx + 1] = { x: baseX, y: baseY - 0.04, z: 0 };
    if (open) {
      pts[mcpIdx + 2] = { x: baseX + dx * 0.5, y: baseY - 0.09 + dy * 0.5, z: 0 };
      pts[mcpIdx + 3] = { x: baseX + dx, y: baseY - 0.14 + dy, z: 0 };
    } else {
      pts[mcpIdx + 2] = { x: baseX, y: baseY + 0.01, z: 0 };
      pts[mcpIdx + 3] = { x: baseX, y: baseY + 0.04, z: 0 };
    }
  };

  placeFinger(5, cx - 0.03, cy - 0.02, indexOpen, indexOffsetX, indexOffsetY);
  placeFinger(9, cx, cy - 0.03, middleOpen);
  placeFinger(13, cx + 0.03, cy - 0.02, ringOpen);
  placeFinger(17, cx + 0.055, cy, pinkyOpen);

  if (pinch) {
    // Move thumb tip (4) and middle tip (12) within < 0.045 distance
    pts[4] = { x: cx - 0.01, y: cy + 0.01, z: 0 };
    pts[12] = { x: cx + 0.005, y: cy + 0.01, z: 0 };
  }
  return pts;
}

let simStartMs = 0;

function runSimulatorFrame(nowMs) {
  if (mode !== "simulator") return;
  const elapsed = (nowMs - simStartMs) / 1000;
  const cycle = elapsed % 12;

  fps = Math.round(1000 / Math.max(1, nowMs - lastFrameTime));
  lastFrameTime = nowMs;

  // Draw sci-fi grid backdrop
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#0b0e14";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(0, 229, 255, 0.07)";
  ctx.lineWidth = 1;
  for (let gx = 0; gx < w; gx += 40) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
  }
  for (let gy = 0; gy < h; gy += 40) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
  }

  // Left hand cycles through media gestures
  let leftPose;
  if (cycle < 2.2) {
    leftPose = buildSyntheticHand({ cx: 0.22, cy: 0.56, indexOpen: true, middleOpen: true, ringOpen: true, pinkyOpen: true });
  } else if (cycle < 4.4) {
    leftPose = buildSyntheticHand({ cx: 0.22, cy: 0.56, indexOpen: false, middleOpen: false, ringOpen: false, pinkyOpen: false, thumbMode: "up" });
  } else if (cycle < 6.6) {
    leftPose = buildSyntheticHand({ cx: 0.22, cy: 0.56, indexOpen: true, middleOpen: true, ringOpen: false, pinkyOpen: false });
  } else if (cycle < 8.8) {
    leftPose = buildSyntheticHand({ cx: 0.22, cy: 0.56, indexOpen: false, middleOpen: false, ringOpen: false, pinkyOpen: false });
  } else if (cycle < 10.5) {
    leftPose = buildSyntheticHand({ cx: 0.22, cy: 0.56, indexOpen: true, middleOpen: false, ringOpen: false, pinkyOpen: false });
  } else {
    leftPose = buildSyntheticHand({ cx: 0.22, cy: 0.56, indexOpen: true, middleOpen: false, ringOpen: false, pinkyOpen: true });
  }

  // Right hand moves inside 30%-70% zone, clicks Target A & B, drags chip, then scrolls
  let rightPose;
  if (cycle < 3.2) {
    // Move to Target A (~x=0.39, y=0.35) and quick-tap click
    const rx = 0.39 + 0.02 * Math.sin(cycle * 3.0);
    const shouldPinch = cycle > 2.2 && cycle < 2.42;
    rightPose = buildSyntheticHand({ cx: rx + 0.03, cy: 0.51, indexOpen: true, middleOpen: false, ringOpen: false, pinkyOpen: false, pinch: shouldPinch });
  } else if (cycle < 6.0) {
    // Move to Target B (~x=0.61, y=0.35) and quick-tap click
    const rx = 0.61 + 0.02 * Math.sin(cycle * 3.0);
    const shouldPinch = cycle > 4.6 && cycle < 4.82;
    rightPose = buildSyntheticHand({ cx: rx + 0.03, cy: 0.51, indexOpen: true, middleOpen: false, ringOpen: false, pinkyOpen: false, pinch: shouldPinch });
  } else if (cycle < 9.2) {
    // Drag chip across drag-zone (~y=0.415, x: 0.36 -> 0.62)
    if (cycle < 6.15) {
      draggableChip.style.left = "8px";
    }
    const t = Math.max(0, Math.min(1, (cycle - 6.3) / 2.6));
    const rx = 0.36 + t * 0.25;
    rightPose = buildSyntheticHand({ cx: rx + 0.03, cy: 0.575, indexOpen: true, middleOpen: false, ringOpen: false, pinkyOpen: false, pinch: cycle > 6.2 });
  } else {
    // Smooth scroll with Victory
    const ry = 0.52 + 0.08 * Math.sin((cycle - 9.2) * 3.5);
    rightPose = buildSyntheticHand({ cx: 0.55, cy: ry, indexOpen: true, middleOpen: true, ringOpen: false, pinkyOpen: false });
  }

  const handsData = [
    { landmarks: leftPose, handedness: "Left" },
    { landmarks: rightPose, handedness: "Right" }
  ];

  for (const { landmarks, handedness } of handsData) {
    drawLandmarks(landmarks, handedness);
    const tip = landmarks[8];
    trails[handedness].push({ x: tip.x * w, y: tip.y * h });
    if (trails[handedness].length > 15) trails[handedness].shift();
  }

  const confirmed = controller.processHands(handsData, nowMs);
  drawTrails();
  drawSciFiHud(confirmed, nowMs);

  ctx.fillStyle = "rgba(255, 210, 0, 0.9)";
  ctx.font = "bold 12px Segoe UI, sans-serif";
  ctx.fillText("SIMULATOR MODE (No Webcam Needed)", w - 255, 56);

  rafId = requestAnimationFrame(runSimulatorFrame);
}

// Webcam Loop with MediaPipe HandLandmarker
async function ensureLandmarker() {
  if (handLandmarker) return handLandmarker;
  setStatus("loading", "LOADING MODEL...");
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: MODEL_URL,
      delegate: "GPU"
    },
    runningMode: "VIDEO",
    numHands: 2
  });
  return handLandmarker;
}

function runWebcamFrame(nowMs) {
  if (mode !== "webcam") return;

  if (video.readyState >= 2) {
    fps = Math.round(1000 / Math.max(1, nowMs - lastFrameTime));
    lastFrameTime = nowMs;

    const w = canvas.width;
    const h = canvas.height;

    // Mirror video cleanly onto canvas
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, w, h);
    ctx.restore();

    const result = handLandmarker.detectForVideo(video, nowMs);
    const rawHandednesses = result.handednesses || result.handedness || [];
    const handsData = [];
    const seen = new Set();

    if (result.landmarks && result.landmarks.length > 0) {
      for (let i = 0; i < result.landmarks.length; i++) {
        const rawLm = result.landmarks[i];
        // Mirror X landmarks to match the mirrored canvas feed
        const mirroredLm = rawLm.map((pt) => ({ x: 1 - pt.x, y: pt.y, z: pt.z }));

        let label = rawHandednesses[i]?.[0]?.categoryName || "Right";
        // Match physical side on mirrored feed (optionally inverted via Swap toggle)
        if (swapHandsToggle.checked) {
          label = label === "Left" ? "Right" : "Left";
        }

        handsData.push({ landmarks: mirroredLm, handedness: label });
        seen.add(label);

        drawLandmarks(mirroredLm, label);
        const tip = mirroredLm[8];
        trails[label].push({ x: tip.x * w, y: tip.y * h });
        if (trails[label].length > 15) trails[label].shift();
      }
    }

    for (const side of ["Left", "Right"]) {
      if (!seen.has(side)) trails[side] = [];
    }

    const confirmed = controller.processHands(handsData, nowMs);
    drawTrails();
    drawSciFiHud(confirmed, nowMs);
  }

  rafId = requestAnimationFrame(runWebcamFrame);
}

function setStatus(state, label) {
  statusText.textContent = label;
  statusLed.className = "led";
  if (state === "active") statusLed.classList.add("active");
  else if (state === "loading") statusLed.classList.add("loading");
}

function stopAll() {
  mode = "idle";
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) track.stop();
    mediaStream = null;
  }
  video.srcObject = null;
  trails.Left = [];
  trails.Right = [];
  controller.reset();
  virtualCursor.classList.remove("visible", "dragging");
  stagePlaceholder.classList.remove("hidden");
  setStatus("offline", "OFFLINE");
  webcamBtn.disabled = false;
  simBtn.disabled = false;
  stopBtn.disabled = true;
}

async function startWebcam() {
  stopAll();
  try {
    controller.setPlaygroundSize(playgroundArea.clientWidth, playgroundArea.clientHeight);
    await ensureLandmarker();
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      audio: false
    });
    video.srcObject = mediaStream;
    await video.play();

    mode = "webcam";
    stagePlaceholder.classList.add("hidden");
    setStatus("active", "WEBCAM ACTIVE");
    webcamBtn.disabled = true;
    simBtn.disabled = false;
    stopBtn.disabled = false;
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(runWebcamFrame);
  } catch (err) {
    stopAll();
    appendLog("Right", `Webcam unavailable (${err.name || "Error"}). Try Simulator!`);
  }
}

function startSimulator() {
  stopAll();
  controller.setPlaygroundSize(playgroundArea.clientWidth, playgroundArea.clientHeight);
  mode = "simulator";
  simStartMs = performance.now();
  lastFrameTime = simStartMs;
  stagePlaceholder.classList.add("hidden");
  setStatus("active", "SIMULATOR ACTIVE");
  webcamBtn.disabled = false;
  simBtn.disabled = true;
  stopBtn.disabled = false;
  rafId = requestAnimationFrame(runSimulatorFrame);
}

// Event Wiring
webcamBtn.addEventListener("click", startWebcam);
simBtn.addEventListener("click", startSimulator);
stopBtn.addEventListener("click", stopAll);

sensitivitySlider.addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  controller.sensitivity = val;
  sensitivityVal.textContent = `${val.toFixed(1)}x`;
});

document.querySelectorAll("[data-media-cmd]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const cmd = btn.getAttribute("data-media-cmd");
    handleMediaCommand(cmd);
    appendLog("Left", `Manual: ${cmd}`);
  });
});

targetBtnA.addEventListener("click", () => {
  countA++;
  countAEl.textContent = String(countA);
});

targetBtnB.addEventListener("click", () => {
  countB++;
  countBEl.textContent = String(countB);
});

clearLogBtn.addEventListener("click", () => {
  actionLog.innerHTML = '<li class="muted">Waiting for gestures...</li>';
});

window.addEventListener("resize", () => {
  controller.setPlaygroundSize(playgroundArea.clientWidth, playgroundArea.clientHeight);
});

renderMediaDeck();
