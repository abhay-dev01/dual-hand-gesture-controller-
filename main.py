import cv2
import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
import time
import os
import urllib.request
from collections import deque
from gesture_controller import GestureController

# Model details
MODEL_PATH = "hand_landmarker.task"
MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"

# MediaPipe Hand Landmark Connections
HAND_CONNECTIONS = [
    (0, 1), (1, 2), (2, 3), (3, 4),
    (0, 5), (5, 6), (6, 7), (7, 8),
    (9, 10), (10, 11), (11, 12),
    (13, 14), (14, 15), (15, 16),
    (0, 17), (17, 18), (18, 19), (19, 20),
    (5, 9), (9, 13), (13, 17)
]

class AppSharedState:
    """Thread-safe state manager for communication between GUI and Camera threads."""
    def __init__(self):
        self.running = False
        self.sensitivity = 1.0

def ensure_model_exists():
    """Download the MediaPipe tasks model file if not already present."""
    if not os.path.exists(MODEL_PATH):
        print(f"[Setup] Downloading {MODEL_PATH} (approx. 5.6 MB)...")
        try:
            urllib.request.urlretrieve(MODEL_URL, MODEL_PATH)
            print("[Setup] Model downloaded successfully.")
        except Exception as e:
            print(f"[Error] Failed to download model: {e}")
            raise e

def draw_hand_landmarks(frame, hand_landmarks, hand_type):
    """Draw skeletal connections and joint circles. Color coded based on handedness."""
    h, w, _ = frame.shape
    
    # Left hand connection color: Cyan. Right hand: Yellow.
    conn_color = (255, 255, 0) if hand_type == "Left" else (0, 255, 255)
    joint_color = (255, 255, 255)
    
    # 1. Draw connections
    for start_idx, end_idx in HAND_CONNECTIONS:
        if start_idx < len(hand_landmarks) and end_idx < len(hand_landmarks):
            start_pt = hand_landmarks[start_idx]
            end_pt = hand_landmarks[end_idx]
            start_x, start_y = int(start_pt.x * w), int(start_pt.y * h)
            end_x, end_y = int(end_pt.x * w), int(end_pt.y * h)
            cv2.line(frame, (start_x, start_y), (end_x, end_y), conn_color, 2)
            
    # 2. Draw joints
    for idx, pt in enumerate(hand_landmarks):
        x, y = int(pt.x * w), int(pt.y * h)
        if idx in [4, 8, 12, 16, 20]:
            # Fingertips colored same as connections
            cv2.circle(frame, (x, y), 6, conn_color, -1)
            cv2.circle(frame, (x, y), 8, (255, 255, 255), 1)
        else:
            # Joints in white
            cv2.circle(frame, (x, y), 4, joint_color, -1)

def main(shared_state=None):
    ensure_model_exists()

    # Use DirectShow (cv2.CAP_DSHOW) on Windows to prevent webcam capture initialization hanging
    cap = cv2.VideoCapture(0, cv2.CAP_DSHOW)
    if not cap.isOpened():
        # Fallback to default backend if DirectShow is not supported or fails
        cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            print("[Error] Could not open webcam. Make sure it's not being used by another program.")
            if shared_state:
                shared_state.running = False
            return

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)

    # Configure Hand Landmarker to scan up to 2 hands in video mode
    base_options = python.BaseOptions(model_asset_path=MODEL_PATH)
    options = vision.HandLandmarkerOptions(
        base_options=base_options,
        running_mode=vision.RunningMode.VIDEO,
        num_hands=2
    )

    controller = GestureController()

    # Track particle trails for pointing fingertips
    pointing_trails = {
        "Left": deque(maxlen=15),
        "Right": deque(maxlen=15)
    }

    prev_time = 0
    fps = 0

    print("\n" + "="*50)
    print("  ADVANCED DUAL-HAND GESTURE CONTROLLER STARTED")
    print("="*50)
    print("  Left Hand  -> Media Control (Vol, Mute, Track, Play/Pause)")
    print("  Right Hand -> Air Mouse (Point, Pinch to Click) & Scroll")
    print("\nPress 'q' in the camera window or close the GUI to quit.")
    print("="*50 + "\n")

    # Set external running state to True if managed by GUI
    if shared_state:
        shared_state.running = True

    with vision.HandLandmarker.create_from_options(options) as landmarker:
        while cap.isOpened():
            # Check GUI shared control flag to shutdown thread cleanly
            if shared_state and not shared_state.running:
                break

            # Sync GUI sensitivity configurations
            if shared_state:
                controller.sensitivity = shared_state.sensitivity

            success, frame = cap.read()
            if not success:
                print("[Warning] Ignoring empty camera frame.")
                continue

            frame = cv2.flip(frame, 1)
            h, w, c = frame.shape

            # Process with MediaPipe
            rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
            timestamp_ms = int(time.time() * 1000)

            result = landmarker.detect_for_video(mp_image, timestamp_ms)

            # Prep hand data list for the controller
            hands_data = []
            hands_in_frame = set()

            if result.hand_landmarks and result.handedness:
                for hand_idx, hand_landmarks in enumerate(result.hand_landmarks):
                    # Get predicted handedness ("Left" or "Right")
                    raw_handedness = result.handedness[hand_idx][0].category_name
                    # Swap handedness because the camera feed is mirrored horizontally!
                    handedness = "Right" if raw_handedness == "Left" else "Left"
                    
                    hands_data.append((hand_landmarks, handedness))
                    hands_in_frame.add(handedness)

                    # Draw landmarks on the screen (Cyan=Left, Yellow=Right)
                    draw_hand_landmarks(frame, hand_landmarks, handedness)

                    # --- PARTICLE TRAILS FOR POINTING ---
                    # Check if finger index is pointing (Pointing Up / Victory)
                    index_tip = hand_landmarks[8]
                    px_x, px_y = int(index_tip.x * w), int(index_tip.y * h)
                    pointing_trails[handedness].append((px_x, px_y))

            # Clear trails for hands not present
            for h_type in ["Left", "Right"]:
                if h_type not in hands_in_frame:
                    pointing_trails[h_type].clear()

            # Process all hand movements in controller
            confirmed_gestures = controller.process_hands(hands_data)

            # --- RENDER SENSORY DUST/TRAILS (Glow Effect) ---
            for hand_type, trail in pointing_trails.items():
                if len(trail) > 1:
                    trail_color = (255, 255, 0) if hand_type == "Left" else (0, 255, 255) # Cyan vs Yellow
                    trail_list = list(trail)
                    for i in range(1, len(trail_list)):
                        # Interpolate thickness to fade out towards the tail
                        thickness = int(1.5 + 5.5 * (i / len(trail_list)))
                        cv2.line(frame, trail_list[i-1], trail_list[i], trail_color, thickness)

            # Calculate FPS
            curr_time = time.time()
            fps = int(1 / (curr_time - prev_time)) if prev_time != 0 else 0
            prev_time = curr_time

            # --- DRAW DUAL HAND SCI-FI HUD PANEL ---
            
            # Left panel background cards
            overlay = frame.copy()
            # Extended height to 380 to fit all text comfortably
            cv2.rectangle(overlay, (10, 10), (410, 380), (15, 15, 15), -1)
            cv2.addWeighted(overlay, 0.70, frame, 0.30, 0, frame)
            
            # Glowing border for normal mode (Cyan)
            cv2.rectangle(frame, (10, 10), (410, 380), (0, 255, 255), 1)

            # HUD Title
            cv2.putText(frame, "DUAL HAND CONTROLLER HUD", (20, 35), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 255), 2)
            cv2.line(frame, (20, 45), (390, 45), (255, 0, 255), 1)

            # Left Hand Legend (Media Mode)
            cv2.putText(frame, "LEFT HAND: SYSTEM MEDIA (CYAN)", (20, 70), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 0), 2)
            left_legend = [
                ("Open Palm", "Play/Pause"),
                ("Fist", "Mute/Unmute"),
                ("Thumbs Up/Down", "Vol Up/Down"),
                ("Victory (2 Fingers)", "Next Track"),
                ("Pointing Up", "Previous Track"),
                ("Rock Sign", "Stop Media")
            ]
            y_offset = 95
            left_active_g = confirmed_gestures.get("Left", "None")
            for gesture_name, action_name in left_legend:
                # Highlight active LEFT gesture
                is_active = (left_active_g == gesture_name) or \
                            (gesture_name == "Thumbs Up/Down" and left_active_g in ["Thumbs Up", "Thumbs Down"])
                
                color = (0, 255, 0) if is_active else (180, 180, 180)
                thickness = 2 if is_active else 1
                text = f"  - {gesture_name}: {action_name}"
                cv2.putText(frame, text, (20, y_offset), cv2.FONT_HERSHEY_SIMPLEX, 0.4, color, thickness)
                y_offset += 20

            # Horizontal separation line in HUD
            cv2.line(frame, (20, y_offset), (390, y_offset), (255, 0, 255), 1)
            y_offset += 20

            # Right Hand Legend (Mouse Mode)
            right_active_g = confirmed_gestures.get("Right", "None")
            cv2.putText(frame, "RIGHT HAND: MOUSE & SCROLL (YELLOW)", (20, y_offset), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 255), 2)
            y_offset += 25
            right_legend = [
                ("Pointing Up", "Air Mouse Movement"),
                ("  - Pinch middle/thumb", "Left Click & Drag"),
                ("Victory", "Continuous Smooth Scroll"),
            ]
            for gesture_name, action_name in right_legend:
                is_active = (right_active_g in ["Pointing Up"] and "Pointing" in gesture_name) or \
                            (right_active_g in ["Pointing Up"] and controller.pinch_start_time > 0.0 and "Pinch" in gesture_name) or \
                            (right_active_g in ["Victory"] and "Victory" in gesture_name)
                
                color = (0, 255, 0) if is_active else (180, 180, 180)
                thickness = 2 if is_active else 1
                text = f"  {gesture_name}: {action_name}"
                cv2.putText(frame, text, (20, y_offset), cv2.FONT_HERSHEY_SIMPLEX, 0.4, color, thickness)
                y_offset += 20

            # Draw Air Mouse Interactive Box area
            min_x, max_x = int(0.30 * w), int(0.70 * w)
            min_y, max_y = int(0.30 * h), int(0.70 * h)
            cv2.rectangle(frame, (min_x, min_y), (max_x, max_y), (255, 0, 255), 1)
            cv2.putText(frame, "MOUSE TRACKING ZONE", (min_x + 10, min_y + 20), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 0, 255), 1)

            # FPS Display
            cv2.putText(frame, f"FPS: {fps}", (w - 120, 35), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)

            # --- BOTTOM STATUS BAR ---
            bottom_overlay = frame.copy()
            cv2.rectangle(bottom_overlay, (10, h - 85), (w - 10, h - 10), (15, 15, 15), -1)
            cv2.addWeighted(bottom_overlay, 0.70, frame, 0.30, 0, frame)
            
            cv2.rectangle(frame, (10, h - 85), (w - 10, h - 10), (0, 255, 255), 1)

            # Show active hand gestures and modes
            cv2.putText(frame, f"LEFT: {left_active_g.upper()}", (30, h - 50), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 0), 2)
            
            mode_text = f"RIGHT (MOUSE): {right_active_g.upper()}"
            cv2.putText(frame, mode_text, (230, h - 50), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 255), 2)

            # Show latest action triggered
            if curr_time - controller.last_trigger_time < 1.8:
                action_text = f"ACTION: {controller.last_triggered_action.upper()}"
                cv2.putText(frame, action_text, (520, h - 50), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 0), 2)

            # Exit instruction
            cv2.putText(frame, "Press 'Q' to Exit", (w - 180, h - 50), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 2)

            cv2.imshow("Hand Gesture Media Controller", frame)

            key = cv2.waitKey(1) & 0xFF
            if key == ord('q') or key == ord('Q'):
                break

    cap.release()
    cv2.destroyAllWindows()
    if shared_state:
        shared_state.running = False
    print("Application closed successfully.")

if __name__ == "__main__":
    main()
