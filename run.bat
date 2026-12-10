@echo off
cd /d "%~dp0"
echo Starting Hand Gesture Controller Dashboard...
.venv\Scripts\python gui.py
pause
