@echo off
title AI Training Centre Monitor - MongoDB Server (Port 5000)
cd /d "%~dp0"
echo ==============================================================
echo   AI Training Centre Monitoring System (Problem Statement 95) 
echo   Starting MongoDB Backend Server on http://localhost:5000   
echo ==============================================================
call .\node.cmd server.js
pause
