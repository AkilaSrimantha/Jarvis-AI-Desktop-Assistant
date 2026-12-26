# J.A.R.V.I.S. — AI Desktop Assistant

A local Windows desktop AI assistant and live web HUD inspired by Iron Man's **J.A.R.V.I.S.** — built with zero external npm dependencies using Node.js, Gemini API, and real-time Web Audio DSP.

## Features
- **Iron Man / Sci-Fi HUD:** Animated Arc Reactor canvas with a live audio-reactive waveform visualizer, glassmorphic panels, CPU/RAM/Disk/Battery telemetry, live weather card, and subtle synthesized sci-fi sound effects.
- **Gemini AI Agent (`gemini-3.8-flash` / `gemini-3.5-flash-lite`):** Uses function calling with low-latency thinking configuration and automatic model fallback on transient high-demand errors. Basic offline commands work even without an API key.
- **Robotic AI Voice Engine (Real-Time Web Audio DSP):**
  - Dual TTS backend: **Gemini Native TTS** (default voice `Charon`) with automatic fallback to **Windows `System.Speech`** and browser `speechSynthesis`.
  - Three selectable FX presets from the top bar or Settings: **`FX: JARVIS`** (cinematic AI comms EQ, subtle ring shimmer, micro-delay, HUD reverb), **`FX: ROBOT`** (heavy cybernetic ring modulation + comb delay), and **`FX: CLEAN`**.
  - Arc Reactor bars react live to both your microphone and Jarvis's spoken output.
- **Hands-Free Voice & Continuous Conversation:**
  - **Gemini Audio Input (`MediaRecorder` → `/api/voice`):** Bypasses flaky browser `SpeechRecognition` `audio-capture` issues and transcribes English, Singlish, and Sinhala accurately.
  - **`LIVE: ON` Mode:** Continuous hands-free back-and-forth conversation with silence auto-stop, barge-in support, and voice exit commands (`"stop listening"`, `"bye jarvis"`).
  - **`WAKE: ON` Mode:** Wake-word activation by saying `"Jarvis"`, plus microphone device selection and a built-in `TEST` button in Settings.
- **Multilingual Support:** Seamless English, Singlish (Sinhala in Latin letters), and Sinhala script (`සිංහල`) support with selectable reply style and voice input language (`EN` / `සිං`).
- **Windows PC Control Tools (Local Mode):**
  - Launch apps (`Chrome`, `Edge`, `VS Code`, `Calculator`, `Notepad`, `Explorer`, `Terminal`, `Spotify`, etc.)
  - Open websites (`YouTube`, `Google`, `GitHub`, `WhatsApp Web`, etc.)
  - List, read, write, search files, and create folders (supports `desktop`, `downloads`, `documents`, `workspace` shortcuts)
  - Execute PowerShell commands with a **Safety Guard** that queues risky commands (`Remove-Item`, `taskkill`, `shutdown`, etc.) for explicit **ALLOW / DENY** approval in the HUD
  - Live system telemetry (CPU, RAM, disk, battery, uptime) & live weather via Open-Meteo (free, no API key required)
  - Media and volume controls (`mute`, `volume up/down`, `play/pause`, next/previous track)
- **Persistent Notes & Reminders:** Saved locally (`data/notes.json`, `data/reminders.json`) or in browser `localStorage` on the live web HUD, with toast and voice alerts when reminders are due.

## Live Web HUD (GitHub Pages)
- **Live URL:** https://akilasrimantha.github.io/Jarvis-AI-Desktop-Assistant/
- Runs in **Web Cloud Mode** directly in the browser: Gemini AI chat, Gemini Audio voice input, `LIVE` continuous conversation, Robotic Voice FX, live weather, notes, reminders, and website shortcuts.
- Each visitor enters their own free Gemini API key in **Settings (`⚙`)** — it is stored only in their browser's `localStorage`.
- **Full Windows PC Control** (desktop apps, local files, PowerShell, media/volume, real CPU/RAM/disk telemetry) requires running locally via `start-jarvis.bat`.

## Quick Start (Local Desktop Mode)
**Requirements:** Windows 10/11, Node.js 20+, and Microsoft Edge or Google Chrome.

1. Clone or download this repository.
2. Double-click **`start-jarvis.bat`** (automatically restarts any previous server on port `3742` and opens J.A.R.V.I.S. as a standalone desktop window via `--app` mode).
   - Or run from a terminal: `npm start` and open `http://127.0.0.1:3742`.
3. Enable full Gemini AI mode:
   - Click **Settings (`⚙`)** in the top-right corner.
   - Paste a free API key from [Google AI Studio](https://aistudio.google.com/apikey).
   - Click **Check** to verify your key and load models, then click **SAVE & APPLY**.

> Your API key is stored locally in `data/config.json` (gitignored). If you prefer environment variables, copy `.env.example` to `.env` — never commit your real key.

## Example Commands
- `"Open Chrome"` / `"Open calculator"` / `"Chrome open karanna"`
- `"Open YouTube"` / `"Open GitHub"`
- `"What's my system status?"` / `"Check CPU and RAM"`
- `"What's the weather in Colombo?"`
- `"What time is it?"`
- `"Add a note: Meeting at 5pm"`
- `"Remind me to drink water in 30 minutes"`
- `"List files in Downloads"`
- `"Mute audio"` / `"Turn volume up"`

## Project Structure
- `server.mjs` — Local HTTP server (`127.0.0.1:3742`), Gemini agentic loop, `/api/voice`, `/api/tts`, and persistence
- `lib/tools.mjs` — Windows PC control tools, command safety confirmation guard, and offline fallback engine
- `lib/tts.mjs` — Gemini native TTS (with model caching & cooldown) and Windows `System.Speech` WAV synthesis
- `public/index.html`, `public/styles.css`, `public/app.js` — Iron Man HUD, Arc Reactor visualizer, Web Audio robot FX, voice I/O, and `LIVE` mode
- `public/cloud.js` — Browser-only adapter powering the GitHub Pages live demo
- `.github/workflows/pages.yml` — GitHub Actions workflow deploying `./public` to GitHub Pages
- `start-jarvis.bat` — One-click Windows launcher
- `data/` — Local config, chat history, notes, and reminders (created automatically, gitignored)
