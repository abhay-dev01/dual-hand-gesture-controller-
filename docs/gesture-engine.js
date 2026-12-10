// Browser port of gesture_controller.py and MediaPipe landmark topology.

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [9, 10], [10, 11], [11, 12],
  [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17]
];

export function classifyGesture(landmarks) {
  if (!landmarks || landmarks.length < 21) {
    return "None";
  }

  const indexOpen = landmarks[8].y < landmarks[6].y;
  const middleOpen = landmarks[12].y < landmarks[10].y;
  const ringOpen = landmarks[16].y < landmarks[14].y;
  const pinkyOpen = landmarks[20].y < landmarks[18].y;

  const thumbUp = landmarks[4].y < landmarks[3].y && landmarks[3].y < landmarks[2].y;
  const thumbDown = landmarks[4].y > landmarks[3].y && landmarks[3].y > landmarks[2].y;

  if (thumbUp && !indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    return "Thumbs Up";
  }
  if (thumbDown && !indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    return "Thumbs Down";
  }
  if (indexOpen && middleOpen && ringOpen && pinkyOpen) {
    return "Open Palm";
  }
  if (!indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    return "Fist";
  }
  if (indexOpen && middleOpen && !ringOpen && !pinkyOpen) {
    return "Victory";
  }
  if (indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
    return "Pointing Up";
  }
  if (indexOpen && pinkyOpen && !middleOpen && !ringOpen) {
    return "Rock Sign";
  }

  return "Unknown";
}

export class GestureController {
  constructor({ historyLen = 5, rateLimitMs = 250, playgroundWidth = 420, playgroundHeight = 260, onAction = null } = {}) {
    this.historyLen = historyLen;
    this.rateLimitMs = rateLimitMs;
    this.playgroundWidth = playgroundWidth;
    this.playgroundHeight = playgroundHeight;
    this.onAction = onAction;

    this.gestureHistory = {
      Left: [],
      Right: []
    };

    this.lastCursorPos = null;
    this.mousePressed = false;
    this.pinchStartTime = 0;

    this.lastScrollY = null;
    this.smoothScrollDy = 0;
    this.sensitivity = 1.0;

    this.lastActionTimes = {
      volume_up: 0,
      volume_down: 0
    };

    this.currentConfirmedGestures = {
      Left: "None",
      Right: "None"
    };

    this.lastTriggeredAction = "None";
    this.lastTriggerTime = 0;
  }

  setPlaygroundSize(width, height) {
    if (width > 0 && height > 0) {
      this.playgroundWidth = width;
      this.playgroundHeight = height;
    }
  }

  reset() {
    this.gestureHistory.Left = [];
    this.gestureHistory.Right = [];
    this.currentConfirmedGestures = { Left: "None", Right: "None" };
    this.lastCursorPos = null;
    this.mousePressed = false;
    this.pinchStartTime = 0;
    this.lastScrollY = null;
    this.smoothScrollDy = 0;
  }

  _emit(side, type, label, payload = {}) {
    this.lastTriggeredAction = label;
    this.lastTriggerTime = performance.now();
    if (this.onAction) {
      this.onAction({ side, type, label, ...payload });
    }
  }

  processHands(handsData, nowMs = performance.now()) {
    const updatedHands = new Set();

    for (const { landmarks, handedness } of handsData) {
      if (handedness !== "Left" && handedness !== "Right") continue;

      updatedHands.add(handedness);
      const rawGesture = classifyGesture(landmarks);
      const queue = this.gestureHistory[handedness];
      queue.push(rawGesture);
      if (queue.length > this.historyLen) {
        queue.shift();
      }

      // Majority consensus over rolling window
      const counts = new Map();
      for (const g of queue) {
        counts.set(g, (counts.get(g) || 0) + 1);
      }
      let smoothedGesture = rawGesture;
      let maxCount = 0;
      for (const [g, count] of counts.entries()) {
        if (count > maxCount) {
          maxCount = count;
          smoothedGesture = g;
        }
      }

      const currentActive = this.currentConfirmedGestures[handedness];
      const requiredConsensus = (currentActive === "Pointing Up" || currentActive === "Victory") ? 4 : 3;
      const newConfirmed = maxCount >= requiredConsensus ? smoothedGesture : currentActive;

      const transitioned = newConfirmed !== currentActive;
      this.currentConfirmedGestures[handedness] = newConfirmed;

      if (handedness === "Left") {
        this._executeMediaAction(newConfirmed, transitioned, nowMs);
      } else {
        this._executeMouseNavigationAction(newConfirmed, landmarks, nowMs);
      }
    }

    for (const side of ["Left", "Right"]) {
      if (!updatedHands.has(side)) {
        this.gestureHistory[side] = [];
        this.currentConfirmedGestures[side] = "None";
        if (side === "Right") {
          if (this.mousePressed) {
            this.mousePressed = false;
            this._emit("Right", "drag_end", "Mouse Drag Release");
          }
          this.pinchStartTime = 0;
          this.lastCursorPos = null;
          this.lastScrollY = null;
          this.smoothScrollDy = 0;
        }
      }
    }

    return { ...this.currentConfirmedGestures };
  }

  _executeMediaAction(gesture, transitioned, nowMs) {
    if (gesture === "Open Palm" && transitioned) {
      this._emit("Left", "play_pause", "Play/Pause Media");
    } else if (gesture === "Fist" && transitioned) {
      this._emit("Left", "toggle_mute", "Toggle Mute");
    } else if (gesture === "Victory" && transitioned) {
      this._emit("Left", "next_track", "Next Track");
    } else if (gesture === "Pointing Up" && transitioned) {
      this._emit("Left", "prev_track", "Previous Track");
    } else if (gesture === "Rock Sign" && transitioned) {
      this._emit("Left", "stop_media", "Stop Media");
    } else if (gesture === "Thumbs Up") {
      if (nowMs - this.lastActionTimes.volume_up >= this.rateLimitMs) {
        this.lastActionTimes.volume_up = nowMs;
        this._emit("Left", "volume_up", "Volume Up");
      }
    } else if (gesture === "Thumbs Down") {
      if (nowMs - this.lastActionTimes.volume_down >= this.rateLimitMs) {
        this.lastActionTimes.volume_down = nowMs;
        this._emit("Left", "volume_down", "Volume Down");
      }
    }
  }

  _executeMouseNavigationAction(gesture, landmarks, nowMs) {
    if (gesture === "Pointing Up") {
      this.lastScrollY = null;
      this.smoothScrollDy = 0;

      const indexTip = landmarks[8];
      const minX = 0.30, maxX = 0.70;
      const minY = 0.30, maxY = 0.70;

      const targetX = Math.max(minX, Math.min(indexTip.x, maxX));
      const targetY = Math.max(minY, Math.min(indexTip.y, maxY));

      const scaledX = (targetX - minX) / (maxX - minX);
      const scaledY = (targetY - minY) / (maxY - minY);

      let screenX = Math.round(this.playgroundWidth / 2 + (scaledX - 0.5) * this.playgroundWidth * this.sensitivity);
      let screenY = Math.round(this.playgroundHeight / 2 + (scaledY - 0.5) * this.playgroundHeight * this.sensitivity);

      screenX = Math.max(0, Math.min(screenX, this.playgroundWidth - 1));
      screenY = Math.max(0, Math.min(screenY, this.playgroundHeight - 1));

      let smoothX, smoothY;
      if (!this.lastCursorPos) {
        smoothX = screenX;
        smoothY = screenY;
      } else {
        const dx = screenX - this.lastCursorPos.x;
        const dy = screenY - this.lastCursorPos.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 2.0) {
          smoothX = this.lastCursorPos.x;
          smoothY = this.lastCursorPos.y;
        } else {
          let alpha = 0.45;
          if (dist < 10.0) alpha = 0.08;
          else if (dist < 35.0) alpha = 0.20;

          smoothX = Math.round(alpha * screenX + (1 - alpha) * this.lastCursorPos.x);
          smoothY = Math.round(alpha * screenY + (1 - alpha) * this.lastCursorPos.y);
        }
      }
      this.lastCursorPos = { x: smoothX, y: smoothY };

      const isStabilizedFrame = this.pinchStartTime > 0 && !this.mousePressed && (nowMs - this.pinchStartTime < 120);
      if (!isStabilizedFrame && this.onAction) {
        this.onAction({
          side: "Right",
          type: "cursor_move",
          x: this.lastCursorPos.x,
          y: this.lastCursorPos.y,
          dragging: this.mousePressed
        });
      }

      // Pinch distance: thumb tip (4) to middle finger tip (12)
      const thumbTip = landmarks[4];
      const middleTip = landmarks[12];
      const distPinch = Math.hypot(
        thumbTip.x - middleTip.x,
        thumbTip.y - middleTip.y,
        (thumbTip.z || 0) - (middleTip.z || 0)
      );

      if (distPinch < 0.045) {
        if (this.pinchStartTime === 0) {
          this.pinchStartTime = nowMs;
        } else if ((nowMs - this.pinchStartTime > 350) && !this.mousePressed) {
          this.mousePressed = true;
          this._emit("Right", "drag_start", "Mouse Drag Start", {
            x: this.lastCursorPos.x,
            y: this.lastCursorPos.y
          });
        }
      } else if (this.pinchStartTime > 0) {
        if (this.mousePressed) {
          this.mousePressed = false;
          this._emit("Right", "drag_end", "Mouse Drag Release", {
            x: this.lastCursorPos.x,
            y: this.lastCursorPos.y
          });
        } else {
          this._emit("Right", "mouse_click", "Mouse Click", {
            x: this.lastCursorPos.x,
            y: this.lastCursorPos.y
          });
        }
        this.pinchStartTime = 0;
      }
    } else if (gesture === "Victory") {
      if (this.mousePressed) {
        this.mousePressed = false;
        this._emit("Right", "drag_end", "Mouse Drag Release");
      }
      this.lastCursorPos = null;
      this.pinchStartTime = 0;

      const ptY = (landmarks[8].y + landmarks[12].y) / 2.0;
      if (this.lastScrollY !== null) {
        const dy = ptY - this.lastScrollY;
        const alpha = 0.35;
        this.smoothScrollDy = alpha * dy + (1 - alpha) * this.smoothScrollDy;

        if (Math.abs(this.smoothScrollDy) > 0.005) {
          const scrollDelta = Math.round(this.smoothScrollDy * 1100 * this.sensitivity);
          if (scrollDelta !== 0) {
            this._emit("Right", "scroll", scrollDelta > 0 ? "Scroll Down" : "Scroll Up", {
              deltaY: scrollDelta
            });
          }
        }
      } else {
        this.smoothScrollDy = 0;
      }
      this.lastScrollY = ptY;
    } else {
      if (this.mousePressed) {
        this.mousePressed = false;
        this._emit("Right", "drag_end", "Mouse Drag Release");
      }
      this.lastCursorPos = null;
      this.pinchStartTime = 0;
      this.lastScrollY = null;
      this.smoothScrollDy = 0;
    }
  }
}
