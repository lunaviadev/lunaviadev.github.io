@echo off
rem Opens the site in your browser through a local server, so the console, stills and trailers all work.
cd /d "%~dp0"
start "" http://localhost:5173
node tools\serve.js 5173
