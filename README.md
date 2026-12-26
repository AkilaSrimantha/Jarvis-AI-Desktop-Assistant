# J.A.R.V.I.S. — Local Windows Desktop AI Assistant

Oyata Iron Man ge **J.A.R.V.I.S.** wage Windows PC assistant kenek! Zero extra `npm install` packages needed — Node.js built-in features walin kelinma run wenawa.

## Features
- **Iron Man / Sci-Fi HUD:** Animated Arc Reactor canvas with live microphone waveform visualizer, glassmorphic panels, live CPU/RAM/Disk/Battery telemetry, Weather card, and subtle sci-fi sound effects.
- **Gemini AI Brain (`gemini-3.8-flash`):** Function calling tools ekka real PC agent kenek widihata wada karanawa (API key nathuwa basic offline commands wada karanawa).
- **Voice Input & Output:** Mic click karala (or Arc Reactor eka click karala) katha karanna puluwan. **Wake Word (`WAKE: ON`)** mode eken "Jarvis" kiyala hands-free activate karanna puluwan!
- **Sinhala / Singlish + English Support:** Reply style ekath (`Auto`, `Singlish`, `English`, `Sinhala`) voice input language (`EN` / `සිං`) ekath toggle karanna puluwan.
- **PC Control Tools:**
  - Apps open karanna (`Chrome`, `Edge`, `VS Code`, `Calculator`, `Notepad`, `Explorer`, `Terminal`, `Spotify`, etc.)
  - Websites open karanna (`YouTube`, `Google`, `GitHub`, `WhatsApp Web`, etc.)
  - Files list, read, write, search, folder create karanna (`desktop`, `downloads`, `documents`, `workspace` shortcuts)
  - PowerShell commands run karanna (**Safety Guard:** delete/kill/shutdown wage risky commands run karanna kalin HUD eke **ALLOW / DENY** approval ahanawa!)
  - Live system info (CPU, RAM, disk, battery, uptime) & live weather (Open-Meteo — free, no key needed)
  - Media/volume controls (`mute`, `volume up/down`, `play/pause`)
- **Persistent Notes & Reminders:** HUD right panel eke notes & timer reminders save wenawa (`data/notes.json`, `data/reminders.json`). Reminder welawa awama toast alert + voice notification!

## Live Web HUD (GitHub Pages)
- **Live URL:** `https://akilasrimantha.github.io/Jarvis-AI-Desktop-Assistant/` *(enable **Settings → Pages → Source: GitHub Actions** once in your repo!)*
- Works in **Web Cloud Mode** directly in the browser: Gemini AI chat, Voice Input, **LIVE** continuous conversation, Robotic Voice FX, Weather, Notes, Reminders, and opening websites (each user enters their own Gemini API key in Settings — saved only in their browser `localStorage`).
- **Full Windows PC Control** (opening desktop apps, files, PowerShell, media/volume, real CPU/RAM/disk telemetry) runs when launched locally via `start-jarvis.bat`.

## Quick Start (Local Desktop Mode)
1. **`start-jarvis.bat`** double-click karanna (standalone Desktop App window ekakin Edge/Chrome `--app` mode eke open wenawa!).
   - *Ho terminal eken run karanna:* `npm start` -> open `http://127.0.0.1:3742`
2. Full AI mode active karanna:
   - Top-right **Settings (`⚙`)** button eka click karanna
   - [Google AI Studio](https://aistudio.google.com/apikey) eken free Gemini API key ekak aran paste karanna
   - **Check** button eken verify karala **SAVE & APPLY** click karanna!

*(API key eka local `data/config.json` eke save wenawa — `.gitignore` eke thiyena nisa GitHub push karaddi leak wenne na.)*

## Try These Commands
- `"Chrome open karanna"` / `"open calculator"`
- `"YouTube open karanna"`
- `"System status eka kiyanna"` / `"CPU RAM kiyada?"`
- `"Colombo weather eka kohomada?"`
- `"Dan welawa kiyada?"`
- `"Note ekak danna: Meeting at 5pm"`
- `"Remind me to drink water in 30 minutes"`
- `"Downloads folder eke files tika pennanna"`
- `"Volume wadi karanna"` / `"mute"`

## Structure
- `server.mjs` — Local HTTP server (`127.0.0.1:3742`), Gemini API loop, persistence, API routes
- `lib/tools.mjs` — Windows PC control tools, safety confirmation guard, offline command fallback
- `public/index.html`, `public/styles.css`, `public/app.js` — Iron Man HUD, Arc Reactor visualizer, Voice I/O
- `start-jarvis.bat` — One-click Windows desktop app launcher
- `data/` — Local config, chat history, notes, and reminders (created automatically)
