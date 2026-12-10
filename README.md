# Dual-Hand Gesture Controller Hub

An advanced real-time hand gesture recognition system, Air Mouse, and system media controller built with **Python, OpenCV, MediaPipe Tasks, PyAutoGUI, and Tkinter**, paired with an interactive **Live Browser Demo** for GitHub Pages.

> **Live Web Demo (GitHub Pages):** **[Try it Live here](https://abhay-dev01.github.io/dual-hand-gesture-controller-/)** — visitors can test both hands live via webcam or click **Run Simulator** directly in the browser (driving an in-page Virtual Media Deck and Air Mouse Playground).  
> **Desktop Application:** Run locally via Python (`gui.py` / `run.bat`) for full OS-wide mouse cursor control, clicking/dragging, scrolling, and system media hotkeys.

---

## 🎨 Dual-Hand Control Scheme

The controller assigns independent roles to each hand for clean separation of concerns:

### 1. Left Hand: System Media Control (Cyan Overlay)
Controls your audio/video system playback and volume:
- **✋ Open Palm**: Play / Pause (Edge-triggered toggle)
- **✊ Fist**: Mute / Unmute (Edge-triggered toggle)
- **👍 Thumbs Up**: Volume Up (Continuous increase while held)
- **👎 Thumbs Down**: Volume Down (Continuous decrease while held)
- **✌️ Victory Sign**: Next Track (YouTube Shift+N + Media Next Key)
- **👆 Pointing Up**: Previous Track (YouTube Shift+P + Media Prev Key)
- **🤘 Rock Sign**: Stop Media (Stops playback)

### 2. Right Hand: Precise Mouse & Smooth Scroll (Yellow Overlay)
Controls cursor movement, mouse clicking/dragging, and vertical page scrolling:
- **👆 Pointing Up (Index extended)**: **Air Mouse Mode**
  - **Smooth Tracking**: Uses adaptive smoothing (ultra-stable for small movements, low latency for fast movements).
  - **Noise Gate**: A 2-pixel dead zone filters out micro-tremor hand shaking.
  - **Pinch (Thumb to Middle finger tip)**:
    - **Quick Tap (<0.35s)**: Triggers a clean Left Click. The cursor is temporarily frozen during clicking to prevent drifting.
    - **Click & Drag (>0.35s)**: Holds down the left mouse button to drag windows or select text. Releases on opening the pinch.
- **✌️ Victory Sign (Index & Middle extended)**: **Continuous Scrolling Mode**
  - Moving your fingers **Up** scrolls pages up, and moving them **Down** scrolls pages down.
  - The scroll speed is proportional to your movement velocity and smoothed using an Exponential Moving Average (EMA) filter.

---

## 🖥️ Desktop GUI Control Dashboard

The application features a modern, dark-themed control dashboard built with Python's native Tkinter.

### Dashboard Controls:
1. **Start / Stop Toggle**: Spawns and stops the webcam tracker loop in a separate background thread without locking or crashing the UI.
2. **Online/Offline LED Status**: Visually indicates if the camera controller is active (Green LED) or offline (Red LED).
3. **Sensitivity Slider**: Allows dynamic adjustment of mouse cursor scaling from **0.5x to 2.5x** in real time.
4. **Interactive Reference Chart**: Includes a clear side-by-side listing of gestures and actions for quick learning.

---

## 🚀 Setup & Execution

### 1. Install Dependencies
Ensure you have Python 3.10+ installed, then create a virtual environment and install all required packages:
```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```
*(Note: On first launch, `main.py` automatically downloads `hand_landmarker.task` from MediaPipe's official model bucket if it is not already present.)*

### 2. Run the Application
Double-click the **`run.bat`** file in the project folder to launch the GUI dashboard instantly!
Alternatively, from your command terminal, run:
```bash
python gui.py
```
From the GUI window, click **"Start Controller"** to open your webcam and begin controlling your PC!

---

## 🌐 Hosting the Live Browser Demo on GitHub Pages

The `docs/` directory contains a zero-build, client-side web demo powered by `@mediapipe/tasks-vision` (WebAssembly) that mirrors the Python gesture engine:

1. Push this repository to GitHub.
2. Open **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select **`main`**, and choose the **`/docs`** folder.
4. Save and share your live URL (`https://abhay-dev01.github.io/dual-hand-gesture-controller-/`) on your resume and portfolio!

---

## 📁 Project Structure

```text
├── gui.py                  # Tkinter desktop dashboard (Start/Stop, sensitivity slider, guide)
├── main.py                 # Webcam loop, MediaPipe HandLandmarker, OpenCV sci-fi HUD
├── gesture_controller.py   # Dual-hand gesture classifier, consensus smoothing & PyAutoGUI actions
├── requirements.txt        # Python dependencies (opencv-python, mediapipe, pyautogui, numpy)
├── run.bat                 # Windows one-click launcher using .venv
└── docs/                   # Client-side Live Web Demo for GitHub Pages (HTML/CSS/JS + Simulator)
```
