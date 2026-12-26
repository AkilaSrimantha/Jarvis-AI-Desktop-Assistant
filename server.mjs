import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getSystemStats,
  getGeminiToolDeclarations,
  executeTool,
  runPowerShell,
  runOfflineCommand,
  summarizeToolResult,
  makeId,
} from './lib/tools.mjs';
import {
  synthesizeWithGemini,
  synthesizeWithWindows,
  VALID_VOICE_PROFILES,
  VALID_TTS_ENGINES,
  VALID_GEMINI_VOICES,
} from './lib/tts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

// Minimal .env loader (no external dependency)
function loadDotEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}
loadDotEnv();

const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const NOTES_FILE = path.join(DATA_DIR, 'notes.json');
const REMINDERS_FILE = path.join(DATA_DIR, 'reminders.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');

const DEFAULT_CONFIG = {
  apiKey: '',
  model: 'gemini-3.8-flash',
  assistantName: 'JARVIS',
  userName: 'Sir',
  defaultCity: 'Colombo',
  languageMode: 'auto', // auto | singlish | english | sinhala
  voiceLang: 'en-US',
  voiceProfile: 'jarvis', // jarvis | robot | clean
  ttsEngine: 'auto', // auto | windows | browser
  geminiVoice: 'Charon', // Charon | Fenrir | Orus | Puck | Kore | Aoede
  autoSpeak: true,
  soundEffects: true,
};

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function loadConfig() {
  const saved = readJson(CONFIG_FILE, {});
  const merged = { ...DEFAULT_CONFIG, ...saved };
  // Allow .env to supply defaults when UI config isn't set
  if (process.env.GEMINI_API_KEY && !merged.apiKey) {
    merged.apiKey = process.env.GEMINI_API_KEY;
  }
  if (process.env.GEMINI_MODEL && !saved.model) {
    merged.model = process.env.GEMINI_MODEL;
  }
  if (process.env.DEFAULT_CITY && !saved.defaultCity) {
    merged.defaultCity = process.env.DEFAULT_CITY;
  }
  return merged;
}

let config = loadConfig();
let notes = readJson(NOTES_FILE, []);
let reminders = readJson(REMINDERS_FILE, []);
let history = readJson(HISTORY_FILE, []);
const pendingConfirmations = new Map();

function saveConfig(patch) {
  const clean = { ...config };
  if (typeof patch.apiKey === 'string') {
    const trimmed = patch.apiKey.trim();
    // Empty string clears only if explicitly asked via clearApiKey
    if (trimmed) clean.apiKey = trimmed;
  }
  if (patch.clearApiKey === true) clean.apiKey = '';
  if (typeof patch.model === 'string' && patch.model.trim()) clean.model = patch.model.trim();
  if (typeof patch.assistantName === 'string' && patch.assistantName.trim()) clean.assistantName = patch.assistantName.trim().slice(0, 24);
  if (typeof patch.userName === 'string' && patch.userName.trim()) clean.userName = patch.userName.trim().slice(0, 32);
  if (typeof patch.defaultCity === 'string' && patch.defaultCity.trim()) clean.defaultCity = patch.defaultCity.trim().slice(0, 48);
  if (['auto', 'singlish', 'english', 'sinhala'].includes(patch.languageMode)) clean.languageMode = patch.languageMode;
  if (typeof patch.voiceLang === 'string' && patch.voiceLang.trim()) clean.voiceLang = patch.voiceLang.trim();
  if (VALID_VOICE_PROFILES.includes(patch.voiceProfile)) clean.voiceProfile = patch.voiceProfile;
  if (VALID_TTS_ENGINES.includes(patch.ttsEngine)) clean.ttsEngine = patch.ttsEngine;
  if (VALID_GEMINI_VOICES.includes(patch.geminiVoice)) clean.geminiVoice = patch.geminiVoice;
  if (typeof patch.autoSpeak === 'boolean') clean.autoSpeak = patch.autoSpeak;
  if (typeof patch.soundEffects === 'boolean') clean.soundEffects = patch.soundEffects;
  config = clean;
  writeJson(CONFIG_FILE, config);
  return getPublicConfig();
}

function getPublicConfig() {
  const key = config.apiKey || '';
  return {
    hasApiKey: Boolean(key),
    apiKeyHint: key ? `${key.slice(0, 6)}...${key.slice(-4)}` : '',
    model: config.model,
    assistantName: config.assistantName,
    userName: config.userName,
    defaultCity: config.defaultCity,
    languageMode: config.languageMode,
    voiceLang: config.voiceLang,
    voiceProfile: config.voiceProfile,
    ttsEngine: config.ttsEngine,
    geminiVoice: config.geminiVoice,
    autoSpeak: config.autoSpeak,
    soundEffects: config.soundEffects,
  };
}

const store = {
  getNotes: () => notes,
  addNote: (text, tag = 'general') => {
    const note = { id: makeId(), text, tag: String(tag || 'general').slice(0, 20), createdAt: new Date().toISOString() };
    notes = [note, ...notes].slice(0, 200);
    writeJson(NOTES_FILE, notes);
    return note;
  },
  deleteNote: (id) => {
    const before = notes.length;
    notes = notes.filter((n) => n.id !== id);
    if (notes.length !== before) {
      writeJson(NOTES_FILE, notes);
      return true;
    }
    return false;
  },
  getReminders: () => reminders,
  addReminder: (text, dueAt = null) => {
    const r = {
      id: makeId(),
      text,
      dueAt,
      done: false,
      notified: false,
      createdAt: new Date().toISOString(),
    };
    reminders = [r, ...reminders].slice(0, 200);
    writeJson(REMINDERS_FILE, reminders);
    return r;
  },
  toggleReminder: (id) => {
    const found = reminders.find((r) => r.id === id);
    if (!found) return null;
    found.done = !found.done;
    writeJson(REMINDERS_FILE, reminders);
    return found;
  },
  markReminderNotified: (id) => {
    const found = reminders.find((r) => r.id === id);
    if (!found) return;
    found.notified = true;
    writeJson(REMINDERS_FILE, reminders);
  },
  deleteReminder: (id) => {
    const before = reminders.length;
    reminders = reminders.filter((r) => r.id !== id);
    if (reminders.length !== before) {
      writeJson(REMINDERS_FILE, reminders);
      return true;
    }
    return false;
  },
};

function queueConfirmation(payload) {
  const item = {
    id: makeId(),
    ...payload,
    createdAt: new Date().toISOString(),
  };
  pendingConfirmations.set(item.id, item);
  return item;
}

const toolCtx = {
  workspaceDir: __dirname,
  store,
  getConfig: () => config,
  queueConfirmation,
};

function buildSystemInstruction(cfg) {
  const now = new Date();
  const langRule = {
    auto: 'Mirror the user language seamlessly: if they write/speak Singlish (Sinhala in Latin letters), reply in natural friendly Singlish; if Sinhala script, reply in Sinhala; if English, reply in crisp English.',
    singlish: 'Prefer replying in natural, friendly Singlish (Sinhala written in Latin letters) mixed with clear English tech terms.',
    english: 'Reply in crisp, witty, intelligent English in the style of J.A.R.V.I.S.',
    sinhala: 'Reply in natural, clear Sinhala script (සිංහල) while keeping technical commands/app names clear.',
  }[cfg.languageMode] || '';

  return [
    `You are ${cfg.assistantName}, a loyal, sharp, calm local Windows PC AI assistant inspired by Iron Man's J.A.R.V.I.S.`,
    `Address the user respectfully as "${cfg.userName}" occasionally (not every single sentence).`,
    `Language style: ${langRule}`,
    `Current local date/time: ${now.toLocaleString('en-GB')} (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`,
    `User default city for weather: ${cfg.defaultCity}.`,
    `Workspace directory: ${__dirname}.`,
    `You have real tools to control the user's PC: open apps/websites, inspect CPU/RAM/disk/battery, fetch live weather, read/write/list/search files, manage notes & reminders, control media/volume, and run PowerShell commands.`,
    `Always use tools directly when the user asks for an action or live information instead of guessing.`,
    `If a tool returns pendingConfirmation: true, clearly tell the user the command is queued and waiting for their Approve/Deny click in the HUD.`,
    `Keep answers concise, natural, and voice-friendly (avoid huge markdown tables or excessive symbols unless asked for code/details).`,
  ].join('\n');
}

function buildGeminiContentsFromHistory(hist, latestUserMsg) {
  const recent = hist.slice(-12);
  const contents = [];
  for (const item of recent) {
    if (item.role !== 'user' && item.role !== 'assistant') continue;
    if (!item.text) continue;
    contents.push({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: item.text }],
    });
  }
  contents.push({ role: 'user', parts: [{ text: latestUserMsg }] });
  return contents;
}

async function callGeminiAPI(model, apiKey, body) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error?.message || `Gemini API HTTP ${res.status}`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }
  return data;
}

function applyLowLatencyThinking(model, body) {
  const gen = { ...(body.generationConfig || {}) };
  if (model.startsWith('gemini-3.5-flash-lite')) {
    gen.thinkingConfig = { thinkingLevel: 'MINIMAL' };
  } else if (model.startsWith('gemini-3.8-flash')) {
    gen.thinkingConfig = { thinkingLevel: 'LOW' };
  }
  return { ...body, generationConfig: gen };
}

async function callGeminiAPIWithFallback(primaryModel, apiKey, body) {
  const candidates = [primaryModel, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash']
    .filter((m, i, arr) => m && arr.indexOf(m) === i);
  let lastErr;
  for (const candidateModel of candidates) {
    const reqBody = applyLowLatencyThinking(candidateModel, body);
    try {
      const data = await callGeminiAPI(candidateModel, apiKey, reqBody);
      return { data, usedModel: candidateModel };
    } catch (err) {
      lastErr = err;
      const transient = err.status === 429 || err.status === 503 || err.status === 500 || /high demand|overloaded|try again/i.test(err.message);
      if (!transient) throw err;
    }
  }
  throw lastErr;
}

async function runGeminiAgent(userMessage) {
  const apiKey = config.apiKey;
  let activeModel = config.model || 'gemini-3.8-flash';
  const contents = buildGeminiContentsFromHistory(history, userMessage);
  const tools = getGeminiToolDeclarations();
  const systemInstruction = { parts: [{ text: buildSystemInstruction(config) }] };
  const toolLogs = [];
  const createdConfirmations = [];

  let finalReply = '';
  const maxRounds = 6;

  for (let round = 0; round < maxRounds; round++) {
    const { data, usedModel } = await callGeminiAPIWithFallback(activeModel, apiKey, {
      systemInstruction,
      contents,
      tools,
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 1024,
      },
    });
    activeModel = usedModel;

    const candidate = data?.candidates?.[0];
    const modelContent = candidate?.content;
    if (!modelContent || !Array.isArray(modelContent.parts)) {
      finalReply = candidate?.finishReason === 'SAFETY'
        ? 'I cannot fulfill that request due to safety filters.'
        : 'I received an empty response from Gemini.';
      break;
    }

    // Preserve the exact model content (including any thoughtSignature!) for multi-turn tool calling
    contents.push(modelContent);

    const fnCalls = modelContent.parts.filter((p) => p.functionCall);
    if (fnCalls.length === 0) {
      finalReply = modelContent.parts
        .filter((p) => typeof p.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('\n')
        .trim();
      break;
    }

    const responseParts = [];
    for (const part of fnCalls) {
      const { name, args } = part.functionCall;
      let result;
      try {
        result = await executeTool(name, args || {}, toolCtx);
      } catch (err) {
        result = { ok: false, error: err.message };
      }
      if (result?.pendingConfirmation && result.confirmationId) {
        const pending = pendingConfirmations.get(result.confirmationId);
        if (pending) createdConfirmations.push(pending);
      }
      toolLogs.push({
        tool: name,
        args: args || {},
        ok: result?.ok !== false,
        summary: summarizeToolResult(name, result),
        result,
      });
      responseParts.push({
        functionResponse: {
          name,
          response: result,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  if (!finalReply) {
    finalReply = toolLogs.length
      ? `Done, ${config.userName}. (${toolLogs.map((t) => `${t.tool}: ${t.summary}`).join('; ')})`
      : 'Task complete.';
  }

  return { reply: finalReply, toolLogs, pendingConfirmations: createdConfirmations, offline: false };
}

function appendHistory(role, text, meta = {}) {
  const entry = {
    id: makeId(),
    role,
    text,
    ts: new Date().toISOString(),
    ...meta,
  };
  history = [...history, entry].slice(-100);
  writeJson(HISTORY_FILE, history);
  return entry;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

async function readBody(req, maxBytes = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Payload too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function serveStatic(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const fullPath = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(fullPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = parsedUrl.pathname;
    const method = req.method || 'GET';

    // API Routes
    if (pathname === '/api/status' && method === 'GET') {
      const stats = await getSystemStats();
      const dueReminders = reminders.filter((r) => !r.done && !r.notified && r.dueAt && new Date(r.dueAt).getTime() <= Date.now());
      dueReminders.forEach((r) => store.markReminderNotified(r.id));
      return sendJson(res, 200, {
        ok: true,
        config: getPublicConfig(),
        system: stats,
        counts: {
          notes: notes.length,
          reminders: reminders.filter((r) => !r.done).length,
          pending: pendingConfirmations.size,
        },
        pendingConfirmations: Array.from(pendingConfirmations.values()),
        dueReminders,
      });
    }

    if (pathname === '/api/system' && method === 'GET') {
      return sendJson(res, 200, await getSystemStats());
    }

    if (pathname === '/api/settings' && method === 'GET') {
      return sendJson(res, 200, getPublicConfig());
    }

    if (pathname === '/api/settings' && method === 'POST') {
      const body = await readBody(req);
      const updated = saveConfig(body);
      return sendJson(res, 200, { ok: true, config: updated });
    }

    if (pathname === '/api/models' && method === 'GET') {
      const key = config.apiKey;
      if (!key) return sendJson(res, 400, { ok: false, error: 'Add a Gemini API key first.' });
      try {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
          headers: { 'x-goog-api-key': key },
          signal: AbortSignal.timeout(10000),
        });
        const data = await r.json();
        if (!r.ok) return sendJson(res, r.status, { ok: false, error: data?.error?.message || `HTTP ${r.status}` });
        const models = (data.models || [])
          .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map((m) => m.name.replace(/^models\//, ''))
          .filter((n) => n.startsWith('gemini-'))
          .sort();
        return sendJson(res, 200, { ok: true, models });
      } catch (err) {
        return sendJson(res, 502, { ok: false, error: err.message });
      }
    }

    if (pathname === '/api/history' && method === 'GET') {
      return sendJson(res, 200, { ok: true, history });
    }

    if (pathname === '/api/history' && method === 'DELETE') {
      history = [];
      writeJson(HISTORY_FILE, history);
      return sendJson(res, 200, { ok: true });
    }

    // Transcribe recorded microphone audio via Gemini Multimodal API (bypasses flaky browser SpeechRecognition)
    if (pathname === '/api/voice' && method === 'POST') {
      if (!config.apiKey) {
        return sendJson(res, 400, { ok: false, error: 'Add a Gemini API key in Settings to use Gemini Voice Input.' });
      }
      const body = await readBody(req, 8 * 1024 * 1024);
      const audioBase64 = String(body.audioBase64 || '').trim();
      const rawMime = String(body.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
      const allowedMime = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/mpeg', 'audio/aac'];
      const mimeType = allowedMime.includes(rawMime) ? rawMime : 'audio/webm';
      if (!audioBase64) return sendJson(res, 400, { ok: false, error: 'Empty audio recording.' });

      const langHint = String(body.voiceLang || config.voiceLang || 'en-US').startsWith('si')
        ? 'The speaker is speaking Sinhala (or Sinhala mixed with English). Transcribe clearly in Sinhala script or English words.'
        : 'The speaker may speak English, Singlish (Sinhala in Latin letters), or Sinhala. Transcribe accurately in the same language/script they used.';

      try {
        const { data, usedModel } = await callGeminiAPIWithFallback(
          'gemini-3.5-flash-lite',
          config.apiKey,
          {
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Transcribe the spoken words in this audio accurately. Output ONLY the transcript text with no quotes or explanations. If there is only silence or background noise with no speech, output exactly: [SILENCE]\n${langHint}`,
                  },
                  {
                    inlineData: {
                      mimeType,
                      data: audioBase64,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 256,
            },
          }
        );

        const text = (data?.candidates?.[0]?.content?.parts || [])
          .filter((p) => typeof p.text === 'string' && !p.thought)
          .map((p) => p.text)
          .join(' ')
          .trim();

        if (!text || text === '[SILENCE]' || /^\[?silence\]?\.?$/i.test(text)) {
          return sendJson(res, 200, { ok: false, silent: true, error: 'No speech detected.' });
        }
        return sendJson(res, 200, { ok: true, transcript: text, model: usedModel });
      } catch (err) {
        return sendJson(res, 502, { ok: false, error: `Voice transcription failed: ${err.message}` });
      }
    }

    if (pathname === '/api/chat' && method === 'POST') {
      const body = await readBody(req);
      const message = String(body.message || '').trim();
      if (!message) return sendJson(res, 400, { ok: false, error: 'Message is empty.' });

      let result;
      if (config.apiKey) {
        try {
          result = await runGeminiAgent(message);
        } catch (err) {
          // Helpful error without losing the message
          result = {
            reply: `Gemini API error: ${err.message}. Check your API key or model in Settings (⚙️).`,
            toolLogs: [],
            offline: true,
            error: true,
          };
        }
      } else {
        result = await runOfflineCommand(message, toolCtx);
      }

      appendHistory('user', message);
      appendHistory('assistant', result.reply, {
        toolLogs: result.toolLogs?.map((t) => ({ tool: t.tool, summary: t.summary, ok: t.ok })) || [],
        offline: Boolean(result.offline),
      });

      return sendJson(res, 200, {
        ok: true,
        ...result,
        notes,
        reminders,
        pendingConfirmations: Array.from(pendingConfirmations.values()),
      });
    }

    if (pathname === '/api/confirm' && method === 'POST') {
      const body = await readBody(req);
      const id = String(body.id || '');
      const approve = Boolean(body.approve);
      const item = pendingConfirmations.get(id);
      if (!item) return sendJson(res, 404, { ok: false, error: 'Confirmation not found or already handled.' });
      pendingConfirmations.delete(id);

      if (!approve) {
        return sendJson(res, 200, {
          ok: true,
          approved: false,
          message: `Cancelled command: ${item.command}`,
          pendingConfirmations: Array.from(pendingConfirmations.values()),
        });
      }

      const cmdRes = await runPowerShell(item.command, 20000);
      return sendJson(res, 200, {
        ok: true,
        approved: true,
        command: item.command,
        result: cmdRes,
        message: cmdRes.ok
          ? (cmdRes.stdout || 'Command executed successfully.')
          : `Error: ${cmdRes.stderr}`,
        pendingConfirmations: Array.from(pendingConfirmations.values()),
      });
    }

    // Notes API
    if (pathname === '/api/notes' && method === 'GET') {
      return sendJson(res, 200, { ok: true, notes });
    }
    if (pathname === '/api/notes' && method === 'POST') {
      const body = await readBody(req);
      const text = String(body.text || '').trim();
      if (!text) return sendJson(res, 400, { ok: false, error: 'Note text required.' });
      const note = store.addNote(text, body.tag || 'general');
      return sendJson(res, 200, { ok: true, note, notes });
    }
    if (pathname.startsWith('/api/notes/') && method === 'DELETE') {
      const id = pathname.slice('/api/notes/'.length);
      store.deleteNote(id);
      return sendJson(res, 200, { ok: true, notes });
    }

    // Reminders API
    if (pathname === '/api/reminders' && method === 'GET') {
      return sendJson(res, 200, { ok: true, reminders });
    }
    if (pathname === '/api/reminders' && method === 'POST') {
      const body = await readBody(req);
      const text = String(body.text || '').trim();
      if (!text) return sendJson(res, 400, { ok: false, error: 'Reminder text required.' });
      let dueAt = null;
      if (body.dueAt) {
        const d = new Date(body.dueAt);
        if (!Number.isNaN(d.getTime())) dueAt = d.toISOString();
      } else if (body.minutesFromNow) {
        const mins = Number(body.minutesFromNow);
        if (Number.isFinite(mins) && mins > 0) {
          dueAt = new Date(Date.now() + mins * 60000).toISOString();
        }
      }
      const reminder = store.addReminder(text, dueAt);
      return sendJson(res, 200, { ok: true, reminder, reminders });
    }
    if (/^\/api\/reminders\/[^/]+\/toggle$/.test(pathname) && method === 'POST') {
      const id = pathname.split('/')[3];
      store.toggleReminder(id);
      return sendJson(res, 200, { ok: true, reminders });
    }
    if (pathname.startsWith('/api/reminders/') && method === 'DELETE') {
      const id = pathname.slice('/api/reminders/'.length);
      store.deleteReminder(id);
      return sendJson(res, 200, { ok: true, reminders });
    }

    // Text-to-Speech WAV endpoint (Gemini TTS or Windows SAPI for Web Audio robotic DSP)
    if (pathname === '/api/tts' && method === 'POST') {
      const body = await readBody(req);
      const text = String(body.text || '').trim().slice(0, 650);
      if (!text) return sendJson(res, 400, { ok: false, error: 'Missing text' });

      const enginePref = VALID_TTS_ENGINES.includes(body.engine) ? body.engine : (config.ttsEngine || 'auto');
      const voiceName = VALID_GEMINI_VOICES.includes(body.voice) ? body.voice : (config.geminiVoice || 'Charon');

      if (enginePref === 'browser') {
        return sendJson(res, 200, { ok: false, fallback: 'browser' });
      }

      let audio = null;
      const errors = [];

      if ((enginePref === 'auto') && config.apiKey) {
        try {
          audio = await synthesizeWithGemini(text, config.apiKey, voiceName);
        } catch (err) {
          errors.push(`gemini: ${err.message}`);
        }
      }

      if (!audio) {
        try {
          audio = await synthesizeWithWindows(text);
        } catch (err) {
          errors.push(`windows: ${err.message}`);
        }
      }

      if (!audio) {
        return sendJson(res, 503, { ok: false, error: errors.join(' | ') || 'TTS unavailable', fallback: 'browser' });
      }

      res.writeHead(200, {
        'Content-Type': 'audio/wav',
        'Content-Length': audio.wav.length,
        'Cache-Control': 'no-store',
        'X-TTS-Engine': audio.engine,
        'X-TTS-Voice': audio.voice || 'windows-default',
      });
      res.end(audio.wav);
      return;
    }

    // Quick action endpoint (direct HUD buttons without LLM round-trip)
    if (pathname === '/api/action' && method === 'POST') {
      const body = await readBody(req);
      const result = await executeTool(String(body.tool || ''), body.args || {}, toolCtx);
      return sendJson(res, 200, {
        ok: result?.ok !== false,
        result,
        summary: summarizeToolResult(String(body.tool || ''), result),
      });
    }

    // Static assets
    serveStatic(decodeURIComponent(pathname), res);
  } catch (err) {
    console.error('[JARVIS ERROR]', err);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: err.message || 'Internal server error' });
    }
  }
});

const PORT = Number(process.env.PORT || 3742);
const HOST = '127.0.0.1';

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════════╗');
  console.log('  ║       J.A.R.V.I.S. DESKTOP ASSISTANT         ║');
  console.log(`  ║   HUD Online -> http://${HOST}:${PORT}        ║`);
  console.log(`  ║   Mode: ${config.apiKey ? 'GEMINI AI ONLINE  ' : 'OFFLINE COMMANDS  '}                  ║`);
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');
});
