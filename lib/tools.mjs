import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const APP_MAP = {
  chrome: { cmd: 'cmd', args: ['/c', 'start', '', 'chrome'] },
  'google chrome': { cmd: 'cmd', args: ['/c', 'start', '', 'chrome'] },
  edge: { cmd: 'cmd', args: ['/c', 'start', '', 'msedge'] },
  'microsoft edge': { cmd: 'cmd', args: ['/c', 'start', '', 'msedge'] },
  notepad: { cmd: 'notepad.exe', args: [] },
  calculator: { cmd: 'calc.exe', args: [] },
  calc: { cmd: 'calc.exe', args: [] },
  explorer: { cmd: 'explorer.exe', args: [] },
  'file explorer': { cmd: 'explorer.exe', args: [] },
  files: { cmd: 'explorer.exe', args: [] },
  paint: { cmd: 'mspaint.exe', args: [] },
  cmd: { cmd: 'cmd.exe', args: ['/c', 'start', 'cmd.exe'] },
  'command prompt': { cmd: 'cmd.exe', args: ['/c', 'start', 'cmd.exe'] },
  powershell: { cmd: 'cmd.exe', args: ['/c', 'start', 'powershell.exe'] },
  terminal: { cmd: 'cmd.exe', args: ['/c', 'start', 'wt.exe'] },
  'windows terminal': { cmd: 'cmd.exe', args: ['/c', 'start', 'wt.exe'] },
  vscode: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'code'] },
  'vs code': { cmd: 'cmd.exe', args: ['/c', 'start', '', 'code'] },
  code: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'code'] },
  settings: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'ms-settings:'] },
  'task manager': { cmd: 'taskmgr.exe', args: [] },
  taskmgr: { cmd: 'taskmgr.exe', args: [] },
  spotify: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'spotify:'] },
  discord: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'discord:'] },
  whatsapp: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'whatsapp:'] },
  word: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'winword'] },
  excel: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'excel'] },
  powerpoint: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'powerpnt'] },
  snipping: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'ms-screenclip:'] },
  screenshot: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'ms-screenclip:'] },
  camera: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'microsoft.windows.camera:'] },
  clock: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'ms-clock:'] },
  store: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'ms-windows-store:'] },
  control: { cmd: 'control.exe', args: [] },
  'control panel': { cmd: 'control.exe', args: [] },
};

const SITE_SHORTCUTS = {
  youtube: 'https://www.youtube.com',
  google: 'https://www.google.com',
  gmail: 'https://mail.google.com',
  github: 'https://github.com',
  whatsapp: 'https://web.whatsapp.com',
  facebook: 'https://www.facebook.com',
  instagram: 'https://www.instagram.com',
  chatgpt: 'https://chatgpt.com',
  gemini: 'https://gemini.google.com',
  ai: 'https://aistudio.google.com',
  maps: 'https://maps.google.com',
  netflix: 'https://www.netflix.com',
  twitter: 'https://x.com',
  x: 'https://x.com',
  linkedin: 'https://www.linkedin.com',
  reddit: 'https://www.reddit.com',
  translate: 'https://translate.google.com',
  news: 'https://news.google.com',
};

const DANGEROUS_PATTERNS = [
  /\b(remove-item|del|erase|rmdir|rd|rm)\b/i,
  /\b(format|diskpart|bcdedit|cipher|vssadmin)\b/i,
  /\b(stop-computer|restart-computer|shutdown|logoff)\b/i,
  /\b(stop-process|taskkill|kill)\b/i,
  /\b(set-executionpolicy|reg\s+(add|delete)|new-service|remove-service|sc\s+delete)\b/i,
  /\b(clear-content|out-file|set-content|move-item|rename-item)\b/i,
  /\b(winget|choco|npm\s+install\s+-g|pip\s+install)\b/i,
];

const WEATHER_CODES = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  80: 'Light rain showers',
  81: 'Moderate rain showers',
  82: 'Heavy rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

export function isCommandDangerous(command) {
  const trimmed = String(command || '').trim();
  if (!trimmed) return false;
  return DANGEROUS_PATTERNS.some((re) => re.test(trimmed));
}

export function resolveShortcutPath(inputPath, workspaceDir) {
  const home = os.homedir();
  const raw = String(inputPath || '').trim();
  if (!raw || raw.toLowerCase() === 'workspace') return workspaceDir;
  const lower = raw.toLowerCase();
  if (lower === 'home' || lower === '~') return home;
  if (lower === 'desktop') return path.join(home, 'Desktop');
  if (lower === 'downloads') return path.join(home, 'Downloads');
  if (lower === 'documents' || lower === 'docs') return path.join(home, 'Documents');
  if (lower === 'pictures' || lower === 'images') return path.join(home, 'Pictures');
  if (lower === 'music') return path.join(home, 'Music');
  if (lower === 'videos') return path.join(home, 'Videos');
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    return path.join(home, raw.slice(2));
  }
  return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(workspaceDir, raw);
}

let prevCpuTimes = null;
function sampleCpuUsage() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const key of Object.keys(cpu.times)) {
      total += cpu.times[key];
    }
    idle += cpu.times.idle;
  }
  if (!prevCpuTimes) {
    prevCpuTimes = { idle, total };
    return 0;
  }
  const idleDiff = idle - prevCpuTimes.idle;
  const totalDiff = total - prevCpuTimes.total;
  prevCpuTimes = { idle, total };
  if (totalDiff <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((totalDiff - idleDiff) / totalDiff) * 100)));
}

// Seed initial CPU sample
sampleCpuUsage();

export async function getSystemStats() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const cpus = os.cpus();
  const cpuPercent = sampleCpuUsage();

  let disk = null;
  try {
    const driveRoot = path.parse(process.cwd()).root || 'C:\\';
    if (typeof fs.statfsSync === 'function') {
      const s = fs.statfsSync(driveRoot);
      const total = s.blocks * s.bsize;
      const free = s.bfree * s.bsize;
      disk = {
        drive: driveRoot,
        totalGB: +(total / 1e9).toFixed(1),
        usedGB: +((total - free) / 1e9).toFixed(1),
        freeGB: +(free / 1e9).toFixed(1),
        percent: total > 0 ? Math.round(((total - free) / total) * 100) : 0,
      };
    }
  } catch {
    disk = null;
  }

  let battery = null;
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command',
          '$b = Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1 EstimatedChargeRemaining, BatteryStatus; if ($b) { $b | ConvertTo-Json -Compress }'],
        { timeout: 3500, windowsHide: true }
      );
      if (stdout.trim()) {
        const parsed = JSON.parse(stdout.trim());
        battery = {
          percent: parsed.EstimatedChargeRemaining ?? null,
          charging: parsed.BatteryStatus === 2,
        };
      }
    } catch {
      battery = null;
    }
  }

  return {
    hostname: os.hostname(),
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    cpuCores: cpus.length,
    cpuPercent,
    memory: {
      totalGB: +(totalMem / 1e9).toFixed(1),
      usedGB: +(usedMem / 1e9).toFixed(1),
      freeGB: +(freeMem / 1e9).toFixed(1),
      percent: Math.round((usedMem / totalMem) * 100),
    },
    disk,
    battery,
    uptimeSeconds: Math.floor(os.uptime()),
  };
}

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  parts.push(`${m}m`);
  return parts.join(' ');
}

function launchDetached(cmd, args = []) {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(cmd, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: cmd.toLowerCase() === 'cmd' || cmd.toLowerCase() === 'cmd.exe',
      });
      child.once('error', reject);
      child.unref();
      setTimeout(() => resolve({ launched: true }), 120);
    } catch (err) {
      reject(err);
    }
  });
}

export async function runPowerShell(command, timeoutMs = 15000) {
  try {
    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
      { timeout: timeoutMs, maxBuffer: 1024 * 1024, windowsHide: true }
    );
    return {
      ok: true,
      stdout: (stdout || '').trim().slice(0, 8000),
      stderr: (stderr || '').trim().slice(0, 2000),
    };
  } catch (err) {
    return {
      ok: false,
      stdout: (err.stdout || '').trim().slice(0, 4000),
      stderr: (err.stderr || err.message || 'Command failed').trim().slice(0, 2000),
      code: err.code ?? 1,
    };
  }
}

export function getGeminiToolDeclarations() {
  return [
    {
      functionDeclarations: [
        {
          name: 'open_app',
          description: 'Open a desktop application on Windows (e.g. chrome, edge, notepad, calculator, explorer, vscode, terminal, cmd, powershell, paint, settings, task manager, spotify, discord, whatsapp, word, excel, screenshot).',
          parameters: {
            type: 'OBJECT',
            properties: {
              app_name: { type: 'STRING', description: 'Name of the application to open.' },
            },
            required: ['app_name'],
          },
        },
        {
          name: 'open_website',
          description: 'Open a website URL or shortcut (youtube, google, gmail, github, whatsapp, maps, translate, etc.) in the default browser.',
          parameters: {
            type: 'OBJECT',
            properties: {
              target: { type: 'STRING', description: 'Full URL (https://...) or shortcut name like youtube, google, github.' },
            },
            required: ['target'],
          },
        },
        {
          name: 'get_system_info',
          description: 'Get live PC system information including CPU usage, RAM usage, disk space, battery level, OS version, hostname, and uptime.',
          parameters: { type: 'OBJECT', properties: {} },
        },
        {
          name: 'get_datetime',
          description: 'Get the current local date, time, day of week, and timezone on the PC.',
          parameters: { type: 'OBJECT', properties: {} },
        },
        {
          name: 'get_weather',
          description: 'Get current live weather for a city (uses Open-Meteo, no key required). Defaults to the user configured city (Colombo).',
          parameters: {
            type: 'OBJECT',
            properties: {
              city: { type: 'STRING', description: 'City name, e.g. Colombo, Kandy, Galle, London.' },
            },
          },
        },
        {
          name: 'list_files',
          description: 'List files and folders inside a directory. Supports shortcuts: workspace, desktop, downloads, documents, pictures, music, videos, home, or a full path.',
          parameters: {
            type: 'OBJECT',
            properties: {
              directory: { type: 'STRING', description: 'Directory shortcut or absolute path.' },
            },
            required: ['directory'],
          },
        },
        {
          name: 'read_file',
          description: 'Read the text content of a file (up to 16KB). Supports directory shortcuts in relative paths or full paths.',
          parameters: {
            type: 'OBJECT',
            properties: {
              file_path: { type: 'STRING', description: 'Absolute or workspace-relative path to the text file.' },
            },
            required: ['file_path'],
          },
        },
        {
          name: 'write_file',
          description: 'Create or overwrite a text file on the local PC.',
          parameters: {
            type: 'OBJECT',
            properties: {
              file_path: { type: 'STRING', description: 'Absolute or workspace-relative path.' },
              content: { type: 'STRING', description: 'Text content to write.' },
            },
            required: ['file_path', 'content'],
          },
        },
        {
          name: 'create_folder',
          description: 'Create a new folder on the PC.',
          parameters: {
            type: 'OBJECT',
            properties: {
              folder_path: { type: 'STRING', description: 'Absolute or workspace-relative folder path.' },
            },
            required: ['folder_path'],
          },
        },
        {
          name: 'search_files',
          description: 'Search for files by partial name inside a directory (shortcuts allowed: desktop, downloads, documents, workspace, home).',
          parameters: {
            type: 'OBJECT',
            properties: {
              directory: { type: 'STRING', description: 'Directory shortcut or path to search.' },
              query: { type: 'STRING', description: 'Substring to match in file or folder names.' },
            },
            required: ['directory', 'query'],
          },
        },
        {
          name: 'run_command',
          description: 'Run a PowerShell command on the user Windows PC. Safe read-only commands execute immediately. Destructive or system-modifying commands are queued for explicit user approval in the HUD.',
          parameters: {
            type: 'OBJECT',
            properties: {
              command: { type: 'STRING', description: 'The PowerShell command line to run.' },
              reason: { type: 'STRING', description: 'Short explanation of what the command does.' },
            },
            required: ['command'],
          },
        },
        {
          name: 'control_media',
          description: 'Control Windows system audio volume or media playback.',
          parameters: {
            type: 'OBJECT',
            properties: {
              action: {
                type: 'STRING',
                enum: ['volume_up', 'volume_down', 'mute', 'play_pause', 'next_track', 'prev_track'],
                description: 'Media or volume control action.',
              },
            },
            required: ['action'],
          },
        },
        {
          name: 'add_note',
          description: 'Save a quick note in the persistent Jarvis Notes panel.',
          parameters: {
            type: 'OBJECT',
            properties: {
              text: { type: 'STRING', description: 'Note content.' },
              tag: { type: 'STRING', description: 'Optional short tag/category.' },
            },
            required: ['text'],
          },
        },
        {
          name: 'list_notes',
          description: 'List all saved notes.',
          parameters: { type: 'OBJECT', properties: {} },
        },
        {
          name: 'delete_note',
          description: 'Delete a saved note by its id or matching text.',
          parameters: {
            type: 'OBJECT',
            properties: {
              id: { type: 'STRING', description: 'Note ID to remove.' },
            },
            required: ['id'],
          },
        },
        {
          name: 'add_reminder',
          description: 'Create a reminder that will notify the user with a HUD alert and voice chime when due.',
          parameters: {
            type: 'OBJECT',
            properties: {
              text: { type: 'STRING', description: 'Reminder message.' },
              minutes_from_now: { type: 'NUMBER', description: 'Optional number of minutes from now until due (e.g. 5, 30, 60).' },
              due_iso: { type: 'STRING', description: 'Optional ISO 8601 date-time string for when the reminder is due.' },
            },
            required: ['text'],
          },
        },
        {
          name: 'list_reminders',
          description: 'List all active and completed reminders.',
          parameters: { type: 'OBJECT', properties: {} },
        },
      ],
    },
  ];
}

export async function executeTool(name, args, ctx) {
  const { workspaceDir, store, getConfig, queueConfirmation } = ctx;
  const a = args || {};

  switch (name) {
    case 'open_app': {
      const raw = String(a.app_name || '').trim();
      const key = raw.toLowerCase();
      if (!raw) return { ok: false, error: 'Missing app_name' };
      const mapped = APP_MAP[key];
      if (mapped) {
        await launchDetached(mapped.cmd, mapped.args);
        return { ok: true, message: `Opened ${raw}.` };
      }
      // Safe fallback only for simple app names (no shell metacharacters)
      if (!/^[a-zA-Z0-9._ -]+$/.test(raw)) {
        return { ok: false, error: `Refused unsafe app name: ${raw}` };
      }
      await launchDetached('cmd.exe', ['/c', 'start', '', raw]);
      return { ok: true, message: `Attempted to open ${raw}.` };
    }

    case 'open_website': {
      const raw = String(a.target || '').trim();
      if (!raw) return { ok: false, error: 'Missing target' };
      const shortcut = SITE_SHORTCUTS[raw.toLowerCase()];
      let url = shortcut || raw;
      if (!/^https?:\/\//i.test(url)) {
        if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(url)) {
          url = `https://${url}`;
        } else {
          url = `https://www.google.com/search?q=${encodeURIComponent(raw)}`;
        }
      }
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, error: 'Only http and https URLs are allowed.' };
      }
      await launchDetached('cmd.exe', ['/c', 'start', '', parsed.toString()]);
      return { ok: true, url: parsed.toString(), message: `Opened ${parsed.toString()}` };
    }

    case 'get_system_info': {
      const stats = await getSystemStats();
      return {
        ok: true,
        ...stats,
        uptimeFormatted: formatUptime(stats.uptimeSeconds),
      };
    }

    case 'get_datetime': {
      const now = new Date();
      return {
        ok: true,
        iso: now.toISOString(),
        localDate: now.toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
        localTime: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
    }

    case 'get_weather': {
      const city = String(a.city || getConfig().defaultCity || 'Colombo').trim();
      try {
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
          { signal: AbortSignal.timeout(7000) }
        );
        if (!geoRes.ok) throw new Error(`Geocoding error ${geoRes.status}`);
        const geoData = await geoRes.json();
        const place = geoData.results?.[0];
        if (!place) return { ok: false, error: `Could not find city "${city}".` };
        const wxRes = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&timezone=auto`,
          { signal: AbortSignal.timeout(7000) }
        );
        if (!wxRes.ok) throw new Error(`Weather API error ${wxRes.status}`);
        const wx = await wxRes.json();
        const c = wx.current || {};
        return {
          ok: true,
          location: `${place.name}${place.country ? ', ' + place.country : ''}`,
          temperatureC: c.temperature_2m,
          feelsLikeC: c.apparent_temperature,
          humidityPercent: c.relative_humidity_2m,
          windKmh: c.wind_speed_10m,
          condition: WEATHER_CODES[c.weather_code] || 'Unknown',
        };
      } catch (err) {
        return { ok: false, error: `Weather fetch failed: ${err.message}` };
      }
    }

    case 'list_files': {
      const target = resolveShortcutPath(a.directory, workspaceDir);
      if (!fs.existsSync(target)) return { ok: false, error: `Path does not exist: ${target}` };
      const stat = fs.statSync(target);
      if (!stat.isDirectory()) return { ok: false, error: `Not a directory: ${target}` };
      const entries = fs.readdirSync(target, { withFileTypes: true })
        .slice(0, 60)
        .map((e) => {
          let size = null;
          if (!e.isDirectory()) {
            try { size = fs.statSync(path.join(target, e.name)).size; } catch { size = null; }
          }
          return {
            name: e.name,
            type: e.isDirectory() ? 'folder' : 'file',
            sizeBytes: size,
          };
        });
      return { ok: true, directory: target, count: entries.length, entries };
    }

    case 'read_file': {
      const target = resolveShortcutPath(a.file_path, workspaceDir);
      if (!fs.existsSync(target)) return { ok: false, error: `File not found: ${target}` };
      const stat = fs.statSync(target);
      if (stat.isDirectory()) return { ok: false, error: `Path is a directory, not a file: ${target}` };
      const maxBytes = 16384;
      const fd = fs.openSync(target, 'r');
      const buf = Buffer.alloc(Math.min(stat.size, maxBytes));
      fs.readSync(fd, buf, 0, buf.length, 0);
      fs.closeSync(fd);
      return {
        ok: true,
        path: target,
        truncated: stat.size > maxBytes,
        sizeBytes: stat.size,
        content: buf.toString('utf8'),
      };
    }

    case 'write_file': {
      const target = resolveShortcutPath(a.file_path, workspaceDir);
      if (!target) return { ok: false, error: 'Invalid file_path' };
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, String(a.content ?? ''), 'utf8');
      return { ok: true, path: target, message: `Saved file ${target}` };
    }

    case 'create_folder': {
      const target = resolveShortcutPath(a.folder_path, workspaceDir);
      fs.mkdirSync(target, { recursive: true });
      return { ok: true, path: target, message: `Created folder ${target}` };
    }

    case 'search_files': {
      const root = resolveShortcutPath(a.directory, workspaceDir);
      const q = String(a.query || '').trim().toLowerCase();
      if (!q) return { ok: false, error: 'Missing query' };
      if (!fs.existsSync(root)) return { ok: false, error: `Path not found: ${root}` };
      const results = [];
      const skip = new Set(['node_modules', '.git', 'AppData', '$Recycle.Bin']);
      function walk(dir, depth) {
        if (depth > 4 || results.length >= 40) return;
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
          if (results.length >= 40) break;
          if (skip.has(e.name)) continue;
          const full = path.join(dir, e.name);
          if (e.name.toLowerCase().includes(q)) {
            results.push({ name: e.name, path: full, type: e.isDirectory() ? 'folder' : 'file' });
          }
          if (e.isDirectory()) walk(full, depth + 1);
        }
      }
      walk(root, 0);
      return { ok: true, directory: root, query: q, count: results.length, results };
    }

    case 'run_command': {
      const command = String(a.command || '').trim();
      const reason = String(a.reason || 'Requested by assistant').trim();
      if (!command) return { ok: false, error: 'Empty command' };
      if (isCommandDangerous(command)) {
        const pending = queueConfirmation({
          type: 'command',
          command,
          reason,
        });
        return {
          ok: true,
          pendingConfirmation: true,
          confirmationId: pending.id,
          message: `This command requires your approval before running: ${command}`,
        };
      }
      const res = await runPowerShell(command);
      return { ...res, command };
    }

    case 'control_media': {
      const vkMap = {
        volume_up: 175,
        volume_down: 174,
        mute: 173,
        next_track: 176,
        prev_track: 177,
        play_pause: 179,
      };
      const vk = vkMap[a.action];
      if (!vk) return { ok: false, error: `Unknown media action: ${a.action}` };
      const repeat = (a.action === 'volume_up' || a.action === 'volume_down') ? 5 : 1;
      const ps = `$w = New-Object -ComObject WScript.Shell; 1..${repeat} | ForEach-Object { $w.SendKeys([char]${vk}) }`;
      const res = await runPowerShell(ps, 6000);
      return res.ok ? { ok: true, message: `Executed ${a.action}.` } : res;
    }

    case 'add_note': {
      const text = String(a.text || '').trim();
      if (!text) return { ok: false, error: 'Empty note text' };
      const note = store.addNote(text, a.tag || 'general');
      return { ok: true, note };
    }

    case 'list_notes': {
      return { ok: true, notes: store.getNotes() };
    }

    case 'delete_note': {
      const removed = store.deleteNote(String(a.id || ''));
      return removed ? { ok: true, message: 'Note deleted.' } : { ok: false, error: 'Note not found.' };
    }

    case 'add_reminder': {
      const text = String(a.text || '').trim();
      if (!text) return { ok: false, error: 'Empty reminder text' };
      let dueAt = null;
      if (a.due_iso) {
        const parsed = new Date(a.due_iso);
        if (!Number.isNaN(parsed.getTime())) dueAt = parsed.toISOString();
      } else if (typeof a.minutes_from_now === 'number' && Number.isFinite(a.minutes_from_now) && a.minutes_from_now > 0) {
        dueAt = new Date(Date.now() + a.minutes_from_now * 60000).toISOString();
      }
      const reminder = store.addReminder(text, dueAt);
      return { ok: true, reminder };
    }

    case 'list_reminders': {
      return { ok: true, reminders: store.getReminders() };
    }

    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}

export async function runOfflineCommand(message, ctx) {
  const raw = String(message || '').trim();
  const lower = raw.toLowerCase();
  const toolLogs = [];

  async function call(name, args) {
    const result = await executeTool(name, args, ctx);
    toolLogs.push({ tool: name, args, ok: result.ok !== false, summary: summarizeToolResult(name, result), result });
    return result;
  }

  // Time / date
  if (/\b(time|date|clock|welawa|welaawa|dinaya)\b/i.test(lower)) {
    const dt = await call('get_datetime', {});
    return {
      reply: `Dan welawa ${dt.localTime}, ${dt.localDate} (${dt.timezone}), Sir.`,
      toolLogs,
      offline: true,
    };
  }

  // System stats
  if (/\b(system|status|cpu|ram|memory|battery|disk|pc info|computer info)\b/i.test(lower)) {
    const s = await call('get_system_info', {});
    const bat = s.battery ? `, Battery ${s.battery.percent}%${s.battery.charging ? ' (charging)' : ''}` : '';
    const disk = s.disk ? `, Disk ${s.disk.percent}% used (${s.disk.freeGB} GB free)` : '';
    return {
      reply: `Systems nominal, Sir. CPU ${s.cpuPercent}% (${s.cpuCores} cores), RAM ${s.memory.usedGB}/${s.memory.totalGB} GB (${s.memory.percent}%)${disk}${bat}. Uptime: ${s.uptimeFormatted}.`,
      toolLogs,
      offline: true,
    };
  }

  // Weather
  if (/\b(weather|kalaguna|kalagunaya|temperature|rain|colombo|kandy|galle)\b/i.test(lower)) {
    const cityMatch = raw.match(/(?:weather(?:\s+in|\s+at)?|in)\s+([a-zA-Z ]{2,24})/i);
    const knownCities = ['colombo', 'kandy', 'galle', 'jaffna', 'negombo', 'matara', 'kurunegala', 'anuradhapura', 'london', 'tokyo', 'dubai'];
    const foundKnown = knownCities.find((c) => lower.includes(c));
    const city = foundKnown || (cityMatch ? cityMatch[1].trim() : ctx.getConfig().defaultCity || 'Colombo');
    const wx = await call('get_weather', { city });
    if (wx.ok) {
      return {
        reply: `${wx.location}: ${wx.condition}, ${wx.temperatureC}°C (feels like ${wx.feelsLikeC}°C), humidity ${wx.humidityPercent}%, wind ${wx.windKmh} km/h.`,
        toolLogs,
        offline: true,
      };
    }
    return { reply: `Weather ganna bari una: ${wx.error}`, toolLogs, offline: true };
  }

  // Add note
  const noteMatch = raw.match(/^(?:note(?:\s+ekak)?(?:\s+danna|\s+save|\s+add)?|add note|save note|remember)[:\s-]+(.+)$/i);
  if (noteMatch) {
    const text = noteMatch[1].trim();
    const res = await call('add_note', { text });
    if (res.ok) return { reply: `Hari Sir, note eka save kala: "${text}"`, toolLogs, offline: true };
  }

  // Add reminder
  const remMatch = raw.match(/(?:remind(?:er)?(?:\s+ekak)?(?:\s+danna|\s+set|\s+me)?)\s+(.+?)(?:\s+in\s+(\d+)\s*(?:min|mins|minute|minutes))?$/i);
  if (remMatch && /remind/i.test(lower)) {
    const text = remMatch[1].replace(/\b(to|ekak|danna|set|karanna)\b/gi, '').trim() || remMatch[1].trim();
    const mins = remMatch[2] ? Number(remMatch[2]) : null;
    const res = await call('add_reminder', { text, minutes_from_now: mins || undefined });
    if (res.ok) {
      return {
        reply: mins
          ? `Hari Sir, winadi ${mins} kin reminder ekak set kala: "${text}"`
          : `Hari Sir, reminder ekak add kala: "${text}"`,
        toolLogs,
        offline: true,
      };
    }
  }

  // Open website shortcuts
  for (const [site, url] of Object.entries(SITE_SHORTCUTS)) {
    if (lower.includes(site) && /\b(open|launch|go to|karanna|aranna|balanna|start)\b/i.test(lower)) {
      const res = await call('open_website', { target: site });
      return { reply: res.ok ? `Hari Sir, ${site} open kala (${url}).` : `Failed: ${res.error}`, toolLogs, offline: true };
    }
  }

  // Open app shortcuts
  const appKeys = Object.keys(APP_MAP).sort((a, b) => b.length - a.length);
  for (const app of appKeys) {
    if (lower.includes(app) && /\b(open|launch|start|run|karanna|aranna)\b/i.test(lower)) {
      const res = await call('open_app', { app_name: app });
      return { reply: res.ok ? `Hari Sir, ${app} open kala.` : `Failed: ${res.error}`, toolLogs, offline: true };
    }
  }

  // Media controls
  if (/\b(mute|unmute|silent)\b/i.test(lower)) {
    await call('control_media', { action: 'mute' });
    return { reply: 'Audio mute/unmute toggle kala, Sir.', toolLogs, offline: true };
  }
  if (/\b(volume up|louder|sound wadi|wadi karanna)\b/i.test(lower)) {
    await call('control_media', { action: 'volume_up' });
    return { reply: 'Volume wadi kala, Sir.', toolLogs, offline: true };
  }
  if (/\b(volume down|quieter|sound adu|adu karanna)\b/i.test(lower)) {
    await call('control_media', { action: 'volume_down' });
    return { reply: 'Volume adu kala, Sir.', toolLogs, offline: true };
  }
  if (/\b(pause|play|resume)\b/i.test(lower)) {
    await call('control_media', { action: 'play_pause' });
    return { reply: 'Media play/pause toggle kala, Sir.', toolLogs, offline: true };
  }

  // List files
  if (/\b(list|show|files)\b/i.test(lower)) {
    const dir = ['desktop', 'downloads', 'documents', 'pictures', 'music', 'videos', 'workspace'].find((d) => lower.includes(d));
    if (dir) {
      const res = await call('list_files', { directory: dir });
      if (res.ok) {
        const names = res.entries.slice(0, 12).map((e) => (e.type === 'folder' ? `[${e.name}]` : e.name)).join(', ');
        return { reply: `${dir} eke items ${res.count} k thiyenawa: ${names}${res.count > 12 ? '...' : ''}`, toolLogs, offline: true };
      }
    }
  }

  // Greeting
  if (/^(hi|hello|hey|jarvis|ayubowan|kohomada|good morning|good afternoon|good evening)\b/i.test(lower)) {
    const name = ctx.getConfig().userName || 'Sir';
    return {
      reply: `Hello ${name}! Offline command mode eke mama dan ready. "open chrome", "system status", "colombo weather", "time eka", "note ekak danna ..." wage commands try karanna. Full AI chat saha smart control walata Settings (⚙️) eken free Gemini API key ekak add karanna!`,
      toolLogs,
      offline: true,
    };
  }

  return {
    reply: `Mama dan offline mode eke inne (Gemini API key ekak thama add karala na). Oyata Settings (⚙️) eken free Gemini API key ekak dammoth mama ona prashnayakata uththara denna, Sinhala/Singlish walin katha karanna, saha PC eke onama task ekak karanna puluwan! Eka wenakal "open chrome", "open calculator", "system status", "weather", "time" wage quick commands wada karanawa.`,
    toolLogs,
    offline: true,
    needsApiKey: true,
  };
}

export function summarizeToolResult(name, result) {
  if (result?.pendingConfirmation) return 'Awaiting user approval';
  if (result?.ok === false) return result.error || result.stderr || 'Failed';
  switch (name) {
    case 'open_app': return result.message || 'Launched app';
    case 'open_website': return result.url || 'Opened URL';
    case 'get_system_info': return `CPU ${result.cpuPercent}% · RAM ${result.memory?.percent}%`;
    case 'get_datetime': return `${result.localTime} · ${result.localDate}`;
    case 'get_weather': return `${result.location}: ${result.temperatureC}°C, ${result.condition}`;
    case 'list_files': return `${result.count} items in ${path.basename(result.directory || '')}`;
    case 'read_file': return `Read ${result.sizeBytes} bytes`;
    case 'write_file': return `Saved ${path.basename(result.path || '')}`;
    case 'create_folder': return `Created ${path.basename(result.path || '')}`;
    case 'search_files': return `${result.count} matches for "${result.query}"`;
    case 'run_command': return result.stdout ? result.stdout.slice(0, 80).replace(/\s+/g, ' ') : 'Done';
    case 'control_media': return result.message || 'Updated audio';
    case 'add_note': return `Saved note`;
    case 'list_notes': return `${result.notes?.length || 0} notes`;
    case 'delete_note': return 'Deleted note';
    case 'add_reminder': return 'Reminder created';
    case 'list_reminders': return `${result.reminders?.length || 0} reminders`;
    default: return 'Completed';
  }
}

export function makeId() {
  return crypto.randomBytes(6).toString('hex');
}
