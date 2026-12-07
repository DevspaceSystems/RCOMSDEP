@echo off
rem Starts the legacy Express/MySQL API from legacy\backend (reference only).
cd /d "%~dp0legacy\backend"
node server.mjs
