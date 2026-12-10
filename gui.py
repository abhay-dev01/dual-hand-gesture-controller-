import tkinter as tk
from tkinter import ttk
import threading
import time
import os
import sys
from main import main as run_camera, AppSharedState

# Shared states
shared_state = AppSharedState()
camera_thread = None

def start_controller():
    global camera_thread
    if shared_state.running:
        return
        
    # Set state to running
    shared_state.running = True
    
    # Update button and indicator to active states
    status_label.config(text="ACTIVE", fg="#00ff66")
    status_indicator.config(bg="#00ff66")
    action_btn.config(text="STOP CONTROLLER", bg="#ff3366", activebackground="#ff5588")
    
    # Sync sensitivity slider value before starting
    shared_state.sensitivity = float(sensitivity_var.get())
    
    # Start camera loop in a background daemon thread
    camera_thread = threading.Thread(target=run_camera, args=(shared_state,), daemon=True)
    camera_thread.start()
    
    # Start UI state sync checker
    root.after(500, check_camera_status)

def stop_controller():
    if not shared_state.running:
        return
        
    # Signal camera loop to shut down cleanly
    shared_state.running = False
    
    # Update UI to stopping status
    status_label.config(text="STOPPING...", fg="#ffcc00")
    status_indicator.config(bg="#ffcc00")
    action_btn.config(state="disabled")

def toggle_controller():
    if shared_state.running:
        stop_controller()
    else:
        start_controller()

def update_sensitivity(val):
    # Dynamically update shared sensitivity
    shared_state.sensitivity = float(val)
    sensitivity_val_lbl.config(text=f"{float(val):.1f}x")

def check_camera_status():
    """Checks if the camera thread stopped externally (e.g. pressing 'Q' in webcam)."""
    if not shared_state.running:
        # Controller stopped successfully
        status_label.config(text="OFFLINE", fg="#ff3366")
        status_indicator.config(bg="#ff3366")
        action_btn.config(text="START CONTROLLER", bg="#00e5ff", activebackground="#33f0ff", state="normal")
    else:
        # Check again in 500ms
        root.after(500, check_camera_status)

def on_close():
    # Signal shutdown and exit
    shared_state.running = False
    root.destroy()
    sys.exit(0)

# --- GUI THEMING AND INITIALIZATION ---
root = tk.Tk()
root.title("Hand Gesture Controller Dashboard")
root.geometry("800x480")
root.configure(bg="#121212")
root.resizable(False, False)

# Set icon if exists, or use default
try:
    if os.path.exists("app_icon.jpg"):
        # Just use default Tkinter configurations for window close
        pass
except:
    pass

root.protocol("WM_DELETE_WINDOW", on_close)

# Title Panel
title_frame = tk.Frame(root, bg="#121212", pady=15)
title_frame.pack(fill="x")

title_lbl = tk.Label(
    title_frame, 
    text="GESTURE CONTROLLER HUB", 
    fg="#00e5ff", 
    bg="#121212", 
    font=("Segoe UI", 18, "bold")
)
title_lbl.pack()

subtitle_lbl = tk.Label(
    title_frame, 
    text="Advanced Dual-Hand Cursor & Playback System", 
    fg="#888888", 
    bg="#121212", 
    font=("Segoe UI", 10, "italic")
)
subtitle_lbl.pack()

# Separator
separator = tk.Frame(root, height=2, bg="#2d2d2d")
separator.pack(fill="x", padx=30, pady=5)

# Main container (Two Columns)
container = tk.Frame(root, bg="#121212", padx=20, pady=10)
container.pack(fill="both", expand=True)

# Left Column (Controls & Settings)
left_col = tk.Frame(container, bg="#121212", width=360)
left_col.pack(side="left", fill="both", expand=True, padx=(10, 20))

# Status card
status_card = tk.LabelFrame(
    left_col, 
    text=" System Status ", 
    fg="#ffffff", 
    bg="#1e1e1e", 
    font=("Segoe UI", 10, "bold"),
    padx=15, 
    pady=15,
    bd=1,
    relief="solid"
)
status_card.pack(fill="x", pady=(0, 15))

status_container = tk.Frame(status_card, bg="#1e1e1e")
status_container.pack(anchor="w")

status_indicator = tk.Frame(status_container, width=12, height=12, bg="#ff3366")
status_indicator.pack(side="left", padx=(0, 10))

status_lbl_desc = tk.Label(status_container, text="Controller State: ", fg="#aaaaaa", bg="#1e1e1e", font=("Segoe UI", 10))
status_lbl_desc.pack(side="left")

status_label = tk.Label(status_container, text="OFFLINE", fg="#ff3366", bg="#1e1e1e", font=("Segoe UI", 10, "bold"))
status_label.pack(side="left")

# Settings Card
settings_card = tk.LabelFrame(
    left_col, 
    text=" Performance Adjustments ", 
    fg="#ffffff", 
    bg="#1e1e1e", 
    font=("Segoe UI", 10, "bold"),
    padx=15, 
    pady=15,
    bd=1,
    relief="solid"
)
settings_card.pack(fill="x", pady=(0, 15))

slider_lbl = tk.Label(settings_card, text="Mouse Cursor Sensitivity: ", fg="#aaaaaa", bg="#1e1e1e", font=("Segoe UI", 10))
slider_lbl.pack(anchor="w", pady=(0, 5))

slider_frame = tk.Frame(settings_card, bg="#1e1e1e")
slider_frame.pack(fill="x")

sensitivity_var = tk.StringVar(value="1.0")

# Customize the slider appearance using default tk widgets but dark themes
slider = tk.Scale(
    slider_frame,
    from_=0.5,
    to=2.5,
    resolution=0.1,
    orient="horizontal",
    variable=sensitivity_var,
    command=update_sensitivity,
    bg="#1e1e1e",
    fg="#ffffff",
    troughcolor="#2d2d2d",
    activebackground="#00e5ff",
    highlightthickness=0,
    bd=0,
    showvalue=False
)
slider.pack(side="left", fill="x", expand=True, padx=(0, 10))

sensitivity_val_lbl = tk.Label(slider_frame, text="1.0x", fg="#00e5ff", bg="#1e1e1e", font=("Segoe UI", 11, "bold"), width=5)
sensitivity_val_lbl.pack(side="right")

# Bottom Toggle Action Button
action_btn = tk.Button(
    left_col,
    text="START CONTROLLER",
    font=("Segoe UI", 12, "bold"),
    bg="#00e5ff",
    fg="#000000",
    activebackground="#33f0ff",
    activeforeground="#000000",
    bd=0,
    height=2,
    relief="flat",
    cursor="hand2",
    command=toggle_controller
)
action_btn.pack(fill="x", pady=5)


# Right Column (Gestures Guide)
right_col = tk.Frame(container, bg="#121212", width=360)
right_col.pack(side="right", fill="both", expand=True, padx=(20, 10))

guide_card = tk.LabelFrame(
    right_col, 
    text=" Gestures Quick Reference ", 
    fg="#ffffff", 
    bg="#1e1e1e", 
    font=("Segoe UI", 10, "bold"),
    padx=15, 
    pady=10,
    bd=1,
    relief="solid"
)
guide_card.pack(fill="both", expand=True)

# Left hand guide
left_guide_lbl = tk.Label(guide_card, text="Left Hand: Media Playback Control", fg="#25ffc5", bg="#1e1e1e", font=("Segoe UI", 10, "bold"))
left_guide_lbl.pack(anchor="w", pady=(5, 5))

left_items = [
    ("✋ Open Palm", "Play / Pause playback"),
    ("✊ Fist", "Toggle System Mute"),
    ("👍 / 👎 Thumbs", "Continuous Volume Up / Down"),
    ("✌️ Victory", "Skip to Next Track"),
    ("👆 Pointing Up", "Skip to Previous Track"),
]

for gesture, action in left_items:
    item_lbl = tk.Label(guide_card, text=f" {gesture:<17} ➔  {action}", fg="#cccccc", bg="#1e1e1e", font=("Segoe UI", 9))
    item_lbl.pack(anchor="w", padx=10, pady=1)

# Horizontal separator in guide
tk.Frame(guide_card, height=1, bg="#2d2d2d").pack(fill="x", pady=10)

# Right hand guide
right_guide_lbl = tk.Label(guide_card, text="Right Hand: Navigation & Mouse", fg="#ffd200", bg="#1e1e1e", font=("Segoe UI", 10, "bold"))
right_guide_lbl.pack(anchor="w", pady=(0, 5))

right_items = [
    ("👆 Pointing Up", "Control Mouse Cursor Position"),
    ("🤌 Pinch (Thumb+Mid)", "Snappy Click (Tap) / Hold to Drag"),
    ("✌️ Victory (2 Fingers)", "Butttery Smooth Scrolling (Up/Down)"),
]

for gesture, action in right_items:
    item_lbl = tk.Label(guide_card, text=f" {gesture:<17} ➔  {action}", fg="#cccccc", bg="#1e1e1e", font=("Segoe UI", 9))
    item_lbl.pack(anchor="w", padx=10, pady=1)

# Start Tkinter loop
if __name__ == "__main__":
    root.mainloop()
