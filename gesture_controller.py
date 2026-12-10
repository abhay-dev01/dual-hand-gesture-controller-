import time
import math
from collections import deque, Counter
import pyautogui

# Set PyAutoGUI fail-safe to False to prevent issues when cursor hits a corner
pyautogui.FAILSAFE = False

class GestureController:
    """
    Advanced Hand Gesture Recognition, Air Mouse, and Media Controller.
    Supports dual-hand separation:
    - Left Hand: Media playback control (Fist, Open Palm, Victory, etc.)
    - Right Hand: Air Mouse & Continuous Smooth Scrolling.
    """
    def __init__(self, history_len=5, rate_limit_sec=0.25):
        # Independent history smoothing queues for Left and Right hands
        self.gesture_history = {
            "Left": deque(maxlen=history_len),
            "Right": deque(maxlen=history_len)
        }
        
        # Cursor tracking, sensitivity, and smoothing settings
        self.last_cursor_pos = None
        self.mouse_pressed = False
        self.pinch_start_time = 0.0  # Tracks pinch start time for separating click vs drag
        self.screen_w, self.screen_h = pyautogui.size()
        
        # Smooth scrolling settings
        self.last_scroll_y = None
        self.smooth_scroll_dy = 0.0
        
        # Configurable settings (can be changed dynamically by GUI)
        self.sensitivity = 1.0
        
        # Cooldowns and rate-limiting
        self.rate_limit_sec = rate_limit_sec
        self.last_action_times = {
            "volume_up": 0,
            "volume_down": 0
        }
        
        # Confirmed gestures
        self.current_confirmed_gestures = {
            "Left": "None",
            "Right": "None"
        }
        
        # HUD display details
        self.last_triggered_action = "None"
        self.last_trigger_time = 0

    def classify_gesture(self, landmarks):
        """
        Classifies individual hand gestures based on 21 landmarks.
        Returns gesture string.
        """
        if not landmarks or len(landmarks) < 21:
            return "None"

        # Check if four main fingers are extended (open)
        index_open = landmarks[8].y < landmarks[6].y
        middle_open = landmarks[12].y < landmarks[10].y
        ring_open = landmarks[16].y < landmarks[14].y
        pinky_open = landmarks[20].y < landmarks[18].y

        # Thumbs Up/Down vertical orientation checks
        thumb_up = landmarks[4].y < landmarks[3].y < landmarks[2].y
        thumb_down = landmarks[4].y > landmarks[3].y > landmarks[2].y

        # 1. Thumbs Up: Thumb pointing up + other fingers folded
        if thumb_up and not index_open and not middle_open and not ring_open and not pinky_open:
            return "Thumbs Up"

        # 2. Thumbs Down: Thumb pointing down + other fingers folded
        if thumb_down and not index_open and not middle_open and not ring_open and not pinky_open:
            return "Thumbs Down"

        # 3. Open Palm: All 4 main fingers open
        if index_open and middle_open and ring_open and pinky_open:
            return "Open Palm"

        # 4. Fist: All 4 main fingers folded
        if not index_open and not middle_open and not ring_open and not pinky_open:
            return "Fist"

        # 5. Victory (Two-Finger pointer): Index & Middle open, Ring & Pinky folded
        if index_open and middle_open and not ring_open and not pinky_open:
            return "Victory"

        # 6. Pointing Up: Index open, others folded
        if index_open and not middle_open and not ring_open and not pinky_open:
            return "Pointing Up"

        # 7. Rock/Horns Sign: Index & Pinky open, Middle & Ring folded
        if index_open and pinky_open and not middle_open and not ring_open:
            return "Rock Sign"

        return "Unknown"

    def process_hands(self, hands_data):
        """
        Process multiple hands in the frame.
        hands_data: list of tuples (hand_landmarks, handedness)
        Returns a dict of confirmed gestures: {"Left": gesture, "Right": gesture}
        """
        active_gestures = {"Left": "None", "Right": "None"}
        current_time = time.time()
        
        # Track which handedness was updated this frame
        updated_hands = set()

        for landmarks, handedness in hands_data:
            if handedness not in ["Left", "Right"]:
                continue
                
            updated_hands.add(handedness)
            raw_gesture = self.classify_gesture(landmarks)
            self.gesture_history[handedness].append(raw_gesture)

            # Smooth gesture using consensus
            counter = Counter(self.gesture_history[handedness])
            smoothed_gesture, count = counter.most_common(1)[0]
            
            # State-dependent hysteresis:
            # If the current active state is pointing or victory, raise the bar to 4/5 frames to switch
            current_active = self.current_confirmed_gestures[handedness]
            required_consensus = 3
            if current_active in ["Pointing Up", "Victory"]:
                required_consensus = 4
                
            if count >= required_consensus:
                new_confirmed = smoothed_gesture
            else:
                new_confirmed = current_active

            transitioned = (new_confirmed != self.current_confirmed_gestures[handedness])
            self.current_confirmed_gestures[handedness] = new_confirmed
            active_gestures[handedness] = new_confirmed

            # --- PROCESS ROLE-BASED ACTIONS ---
            
            # LEFT HAND ROLE: Media System Controls
            if handedness == "Left":
                self._execute_media_action(new_confirmed, transitioned, current_time)
            
            # RIGHT HAND ROLE: Air Mouse & Continuous Scrolling
            elif handedness == "Right":
                self._execute_mouse_navigation_action(new_confirmed, landmarks, current_time)

        # Clear histories for hands that are no longer in the frame
        for h_side in ["Left", "Right"]:
            if h_side not in updated_hands:
                self.gesture_history[h_side].clear()
                self.current_confirmed_gestures[h_side] = "None"
                if h_side == "Right":
                    # Release mouse click/drag if Right Hand leaves screen
                    if self.mouse_pressed:
                        pyautogui.mouseUp()
                        self.mouse_pressed = False
                    self.pinch_start_time = 0.0
                    self.last_cursor_pos = None
                    self.last_scroll_y = None
                    self.smooth_scroll_dy = 0.0

        return self.current_confirmed_gestures

    def _execute_media_action(self, gesture, transitioned, current_time):
        """Executes system media actions mapping to Left Hand gestures."""
        if gesture == "Open Palm":
            if transitioned:
                pyautogui.press('playpause')
                self.last_triggered_action = "Play/Pause Media"
                self.last_trigger_time = current_time
                print("[Left Hand Action] Triggered Play/Pause")
                
        elif gesture == "Fist":
            if transitioned:
                pyautogui.press('volumemute')
                self.last_triggered_action = "Toggle Mute"
                self.last_trigger_time = current_time
                print("[Left Hand Action] Triggered Mute/Unmute")
                
        elif gesture == "Victory":
            if transitioned:
                pyautogui.press('nexttrack')
                pyautogui.hotkey('shift', 'n')  # YouTube Next
                self.last_triggered_action = "Next Track"
                self.last_trigger_time = current_time
                print("[Left Hand Action] Next Track")
                
        elif gesture == "Pointing Up":
            if transitioned:
                pyautogui.press('prevtrack')
                pyautogui.hotkey('shift', 'p')  # YouTube Previous
                self.last_triggered_action = "Previous Track"
                self.last_trigger_time = current_time
                print("[Left Hand Action] Previous Track")
                
        elif gesture == "Rock Sign":
            if transitioned:
                pyautogui.press('stop')
                self.last_triggered_action = "Stop Media"
                self.last_trigger_time = current_time
                print("[Left Hand Action] Stopped Media")
                
        elif gesture == "Thumbs Up":
            # Volume continuous rate-limiting
            if current_time - self.last_action_times["volume_up"] >= self.rate_limit_sec:
                pyautogui.press('volumeup')
                self.last_action_times["volume_up"] = current_time
                self.last_triggered_action = "Volume Up"
                self.last_trigger_time = current_time
                print("[Left Hand Action] Volume Increased")
                
        elif gesture == "Thumbs Down":
            if current_time - self.last_action_times["volume_down"] >= self.rate_limit_sec:
                pyautogui.press('volumedown')
                self.last_action_times["volume_down"] = current_time
                self.last_triggered_action = "Volume Down"
                self.last_trigger_time = current_time
                print("[Left Hand Action] Volume Decreased")

    def _execute_mouse_navigation_action(self, gesture, landmarks, current_time):
        """Mouse Navigation Controls mapping to Right Hand gestures."""
        
        # Mode 1: Air Mouse (Pointing Up gesture)
        if gesture == "Pointing Up":
            self.last_scroll_y = None
            self.smooth_scroll_dy = 0.0
            index_tip = landmarks[8]
            
            # Coordinate bounding projection:
            # Map camera space center (X: 30% to 70%, Y: 30% to 70%) to full screen coordinates
            min_x, max_x = 0.30, 0.70
            min_y, max_y = 0.30, 0.70
            
            target_x = max(min_x, min(index_tip.x, max_x))
            target_y = max(min_y, min(index_tip.y, max_y))
            
            # Convert to screen coordinates with Sensitivity adjustment
            scaled_target_x = (target_x - min_x) / (max_x - min_x)
            scaled_target_y = (target_y - min_y) / (max_y - min_y)
            
            # Center-based scaling with sensitivity
            screen_x = int(self.screen_w / 2 + (scaled_target_x - 0.5) * self.screen_w * self.sensitivity)
            screen_y = int(self.screen_h / 2 + (scaled_target_y - 0.5) * self.screen_h * self.sensitivity)
            
            # Bounding box clamp to keep cursor on screen edges
            screen_x = max(0, min(screen_x, self.screen_w - 1))
            screen_y = max(0, min(screen_y, self.screen_h - 1))
            
            # Velocity-based Adaptive EMA Smoothing and Tremor Noise Gate
            if self.last_cursor_pos is None:
                self.last_cursor_pos = (screen_x, screen_y)
                smooth_x, smooth_y = screen_x, screen_y
            else:
                dist = math.sqrt((screen_x - self.last_cursor_pos[0])**2 + (screen_y - self.last_cursor_pos[1])**2)
                
                # Jitter dead zone threshold
                if dist < 2.0:
                    smooth_x, smooth_y = self.last_cursor_pos
                else:
                    # Adaptive alpha scaling based on speed
                    if dist < 10.0:
                        alpha = 0.08  # Micro-precision targeting mode
                    elif dist < 35.0:
                        alpha = 0.20  # Standard tracking speed
                    else:
                        alpha = 0.45  # Quick sweep mode (low lag)
                        
                    smooth_x = int(alpha * screen_x + (1 - alpha) * self.last_cursor_pos[0])
                    smooth_y = int(alpha * screen_y + (1 - alpha) * self.last_cursor_pos[1])
                
                self.last_cursor_pos = (smooth_x, smooth_y)
                
            # Click Jitter Stabilization Lock:
            # Freeze coordinates slightly if user is beginning a click pinch to prevent cursor slip
            is_stabilized_frame = False
            if self.pinch_start_time > 0.0 and not self.mouse_pressed:
                if current_time - self.pinch_start_time < 0.12:
                    is_stabilized_frame = True
            
            # Move cursor on screen
            if not is_stabilized_frame:
                pyautogui.moveTo(self.last_cursor_pos[0], self.last_cursor_pos[1])
            
            # Pinch Click & Drag Detection (Thumb Tip 4 to Middle Tip 12):
            thumb_tip = landmarks[4]
            middle_tip = landmarks[12]
            dist_pinch = math.sqrt(
                (thumb_tip.x - middle_tip.x)**2 +
                (thumb_tip.y - middle_tip.y)**2 +
                (thumb_tip.z - middle_tip.z)**2
            )
            
            # Click Threshold: if thumb and middle tip pinch together
            if dist_pinch < 0.045:
                # Start timer when pinch begins
                if self.pinch_start_time == 0.0:
                    self.pinch_start_time = current_time
                # If held for longer than 0.35s, trigger Drag (mouseDown)
                elif (current_time - self.pinch_start_time > 0.35) and not self.mouse_pressed:
                    pyautogui.mouseDown()
                    self.mouse_pressed = True
                    self.last_triggered_action = "Mouse Drag Start"
                    self.last_trigger_time = current_time
                    print("[Right Hand Action] Mouse Drag Started (mouseDown)")
            else:
                # When pinch is released
                if self.pinch_start_time > 0.0:
                    if self.mouse_pressed:
                        # Release drag
                        pyautogui.mouseUp()
                        self.mouse_pressed = False
                        self.last_triggered_action = "Mouse Drag Release"
                        self.last_trigger_time = current_time
                        print("[Right Hand Action] Mouse Drag Released (mouseUp)")
                    else:
                        # Quick tap: trigger single instant left click
                        pyautogui.click()
                        self.last_triggered_action = "Mouse Click"
                        self.last_trigger_time = current_time
                        print("[Right Hand Action] Mouse Clicked (Quick Tap)")
                    # Reset timer
                    self.pinch_start_time = 0.0
                    
        # Mode 2: Two-Finger Scrolling Mode (Victory gesture)
        elif gesture == "Victory":
            if self.mouse_pressed:
                pyautogui.mouseUp()
                self.mouse_pressed = False
            self.last_cursor_pos = None
            self.pinch_start_time = 0.0

            # Get the midpoint Y of Index Tip (8) and Middle Tip (12)
            pt_y = (landmarks[8].y + landmarks[12].y) / 2.0
            
            if self.last_scroll_y is not None:
                dy = pt_y - self.last_scroll_y
                # Apply EMA smoothing to the scrolling delta
                scroll_filter_alpha = 0.35
                self.smooth_scroll_dy = scroll_filter_alpha * dy + (1 - scroll_filter_alpha) * self.smooth_scroll_dy
                
                # Threshold to filter out tiny hand tremors (tremor filter)
                if abs(self.smooth_scroll_dy) > 0.005:
                    # Scale scroll ticks proportionally to smoothed displacement
                    # Multiply by sensitivity factor
                    scroll_ticks = int(-self.smooth_scroll_dy * 2000 * self.sensitivity)
                    if scroll_ticks != 0:
                        pyautogui.scroll(scroll_ticks)
                        self.last_triggered_action = f"Scroll {'Down' if scroll_ticks < 0 else 'Up'}"
                        self.last_trigger_time = current_time
            else:
                self.smooth_scroll_dy = 0.0
            
            self.last_scroll_y = pt_y
        else:
            if self.mouse_pressed:
                pyautogui.mouseUp()
                self.mouse_pressed = False
            self.last_cursor_pos = None
            self.pinch_start_time = 0.0
            self.last_scroll_y = None
            self.smooth_scroll_dy = 0.0
