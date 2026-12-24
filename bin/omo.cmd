@echo off
node "%~dp0..\src\ai.mjs" %*
exit /b %errorlevel%
