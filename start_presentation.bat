@echo off
chcp 65001 >nul
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel%==0 (
    python start_presentation.py
    goto end
)

where py >nul 2>nul
if %errorlevel%==0 (
    py start_presentation.py
    goto end
)

echo Python не знайдено. Встановіть його з https://www.python.org/downloads/
echo Під час встановлення обов'язково увімкніть галочку "Add python.exe to PATH".
pause

:end
pause