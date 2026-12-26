// J.A.R.V.I.S. Static Cloud Adapter (GitHub Pages / browser-only mode)
// When running locally via start-jarvis.bat, the Node.js server handles all /api/* routes with full PC control.
// When hosted statically (e.g. GitHub Pages), this adapter handles Gemini AI, Voice Input/Output,
// Weather, Notes, Reminders, and Website shortcuts directly in the browser using localStorage.
(() => {
  const isLocalHost =
    location.hostname === '127.0.0.1' ||
    location.hostname === 'localhost' ||
    location.hostname === '';
  const shouldForceCloud = !isLocalHost || location.search.includes('cloud=1');

  const KEYS = {
    config: 'jarvis_cloud_config',
    notes: 'jarvis_cloud_notes',
    reminders: 'jarvis_cloud_reminders',
    history: 'jarvis_cloud_history',
  };

  const DEFAULT_CONFIG = {
    apiKey: '',
    model: 'gemini-3.8-flash',
    assistantName: 'JARVIS',
    userName: 'Sir',
    defaultCity: 'Colombo',
    languageMode: 'auto',
    voiceLang: 'en-US',
    voiceProfile: 'jarvis',
    ttsEngine: 'auto',
    geminiVoice: 'Charon',
    autoSpeak: true,
    soundEffects: true,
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
    x: 'https://x.com',
    twitter: 'https://x.com',
    translate: 'https://translate.google.com',
    news: 'https://news.google.com',
  };

  const WEATHER_CODES = {
    0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
    45: 'Foggy', 48: 'Rime fog', 51: 'Light drizzle', 53: 'Moderate drizzle',
    55: 'Dense drizzle', 61: 'Slight rain', 63: 'Moderate rain', 65: 'Heavy rain',
    71: 'Slight snow', 73: 'Moderate snow', 75: 'Heavy snow',
    80: 'Light rain showers', 81: 'Moderate rain showers', 82: 'Heavy rain showers',
    95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Heavy thunderstorm',
  };

  const GEMINI_TTS_MODELS = [
    'gemini-3.8-flash-tts',
    'gemini-3.1-flash-tts',
    'gemini-2.5-flash-preview-tts',
  ];
  let cachedTtsModel = null;
  let ttsCooldownUntil = 0;

  const makeId = () => Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4);
  const readLS = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } };
  const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  const loadConfig = () => ({ ...DEFAULT_CONFIG, ...readLS(KEYS.config, {}) });
  const saveConfig = (patch) => {
    const cfg = loadConfig();
    if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) cfg.apiKey = patch.apiKey.trim();
    if (patch.clearApiKey === true) cfg.apiKey = '';
    if (typeof patch.model === 'string' && patch.model.trim()) cfg.model = patch.model.trim();
    if (typeof patch.assistantName === 'string' && patch.assistantName.trim()) cfg.assistantName = patch.assistantName.trim().slice(0, 24);
    if (typeof patch.userName === 'string' && patch.userName.trim()) cfg.userName = patch.userName.trim().slice(0, 32);
    if (typeof patch.defaultCity === 'string' && patch.defaultCity.trim()) cfg.defaultCity = patch.defaultCity.trim().slice(0, 48);
    if (['auto', 'singlish', 'english', 'sinhala'].includes(patch.languageMode)) cfg.languageMode = patch.languageMode;
    if (typeof patch.voiceLang === 'string' && patch.voiceLang.trim()) cfg.voiceLang = patch.voiceLang.trim();
    if (['jarvis', 'robot', 'clean'].includes(patch.voiceProfile)) cfg.voiceProfile = patch.voiceProfile;
    if (['auto', 'windows', 'browser'].includes(patch.ttsEngine)) cfg.ttsEngine = patch.ttsEngine;
    if (['Charon', 'Fenrir', 'Orus', 'Puck', 'Kore', 'Aoede'].includes(patch.geminiVoice)) cfg.geminiVoice = patch.geminiVoice;
    if (typeof patch.autoSpeak === 'boolean') cfg.autoSpeak = patch.autoSpeak;
    if (typeof patch.soundEffects === 'boolean') cfg.soundEffects = patch.soundEffects;
    writeLS(KEYS.config, cfg);
    return getPublicConfig(cfg);
  };

  const getPublicConfig = (cfg = loadConfig()) => {
    const key = cfg.apiKey || '';
    return {
      hasApiKey: Boolean(key),
      apiKeyHint: key ? `${key.slice(0, 6)}...${key.slice(-4)}` : '',
      model: cfg.model,
      assistantName: cfg.assistantName,
      userName: cfg.userName,
      defaultCity: cfg.defaultCity,
      languageMode: cfg.languageMode,
      voiceLang: cfg.voiceLang,
      voiceProfile: cfg.voiceProfile,
      ttsEngine: cfg.ttsEngine,
      geminiVoice: cfg.geminiVoice,
      autoSpeak: cfg.autoSpeak,
      soundEffects: cfg.soundEffects,
      cloudMode: true,
    };
  };

  function pcmBase64ToWavBuffer(b64, sampleRate = 24000) {
    const bin = atob(b64);
    const pcm = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) pcm[i] = bin.charCodeAt(i);
    // Already a WAV file?
    if (pcm.length > 12 && pcm[0] === 0x52 && pcm[1] === 0x49 && pcm[2] === 0x46 && pcm[3] === 0x46) {
      return pcm.buffer;
    }
    const header = new ArrayBuffer(44);
    const view = new DataView(header);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + pcm.length, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, pcm.length, true);
    const out = new Uint8Array(44 + pcm.length);
    out.set(new Uint8Array(header), 0);
    out.set(pcm, 44);
    return out.buffer;
  }

  async function getBrowserSystemStats() {
    let battery = null;
    try {
      if (navigator.getBattery) {
        const b = await navigator.getBattery();
        battery = { percent: Math.round(b.level * 100), charging: Boolean(b.charging) };
      }
    } catch {}
    const cores = navigator.hardwareConcurrency || 4;
    const memGB = navigator.deviceMemory || 8;
    const estMemUsed = +(memGB * 0.48).toFixed(1);
    return {
      hostname: 'WEB CLOUD HUD',
      platform: 'browser',
      cpuModel: 'Browser Sandbox (PC stats local only)',
      cpuCores: cores,
      cpuPercent: Math.round(12 + Math.random() * 14),
      memory: { totalGB: memGB, usedGB: estMemUsed, freeGB: +(memGB - estMemUsed).toFixed(1), percent: 48 },
      disk: null,
      battery,
      uptimeSeconds: Math.floor(performance.now() / 1000),
    };
  }

  const realFetch = window.fetch.bind(window);

  async function callGemini(model, apiKey, body) {
    const gen = { ...(body.generationConfig || {}) };
    if (model.startsWith('gemini-3.5-flash-lite')) gen.thinkingConfig = { thinkingLevel: 'MINIMAL' };
    else if (model.startsWith('gemini-3.8-flash')) gen.thinkingConfig = { thinkingLevel: 'LOW' };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await realFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, generationConfig: gen }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function callGeminiWithFallback(primary, apiKey, body) {
    const list = [primary, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash']
      .filter((m, i, a) => m && a.indexOf(m) === i);
    let lastErr;
    for (const m of list) {
      try {
        return { data: await callGemini(m, apiKey, body), usedModel: m };
      } catch (err) {
        lastErr = err;
        if (!(err.status === 429 || err.status === 503 || err.status === 500 || /high demand|overloaded/i.test(err.message))) throw err;
      }
    }
    throw lastErr;
  }

  const CLOUD_TOOLS = [
    {
      functionDeclarations: [
        {
          name: 'open_website',
          description: 'Open a website URL or shortcut (youtube, google, gmail, github, whatsapp, maps, translate, etc.) in a new browser tab.',
          parameters: { type: 'OBJECT', properties: { target: { type: 'STRING' } }, required: ['target'] },
        },
        { name: 'get_datetime', description: 'Get current local date and time.', parameters: { type: 'OBJECT', properties: {} } },
        {
          name: 'get_weather',
          description: 'Get live weather for a city via Open-Meteo.',
          parameters: { type: 'OBJECT', properties: { city: { type: 'STRING' } } },
        },
        {
          name: 'add_note',
          description: 'Save a note in browser storage.',
          parameters: { type: 'OBJECT', properties: { text: { type: 'STRING' } }, required: ['text'] },
        },
        { name: 'list_notes', description: 'List saved notes.', parameters: { type: 'OBJECT', properties: {} } },
        {
          name: 'add_reminder',
          description: 'Add a reminder alert.',
          parameters: {
            type: 'OBJECT',
            properties: {
              text: { type: 'STRING' },
              minutes_from_now: { type: 'NUMBER' },
            },
            required: ['text'],
          },
        },
        { name: 'list_reminders', description: 'List reminders.', parameters: { type: 'OBJECT', properties: {} } },
      ],
    },
  ];

  async function runCloudTool(name, args = {}) {
    const cfg = loadConfig();
    if (name === 'open_website') {
      const raw = String(args.target || '').trim();
      let url = SITE_SHORTCUTS[raw.toLowerCase()] || raw;
      if (!/^https?:\/\//i.test(url)) {
        url = /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(url) ? `https://${url}` : `https://www.google.com/search?q=${encodeURIComponent(raw)}`;
      }
      window.open(url, '_blank', 'noopener,noreferrer');
      return { ok: true, url, message: `Opened ${url}` };
    }
    if (name === 'get_datetime') {
      const now = new Date();
      return {
        ok: true,
        localDate: now.toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
        localTime: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
    }
    if (name === 'get_weather') {
      const city = String(args.city || cfg.defaultCity || 'Colombo').trim();
      try {
        const geo = await (await realFetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&format=json`)).json();
        const place = geo.results?.[0];
        if (!place) return { ok: false, error: `City not found: ${city}` };
        const wx = await (await realFetch(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&timezone=auto`)).json();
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
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }
    if (name === 'add_note') {
      const notes = [{ id: makeId(), text: String(args.text || '').trim(), createdAt: new Date().toISOString() }, ...readLS(KEYS.notes, [])];
      writeLS(KEYS.notes, notes.slice(0, 200));
      return { ok: true, note: notes[0] };
    }
    if (name === 'list_notes') return { ok: true, notes: readLS(KEYS.notes, []) };
    if (name === 'add_reminder') {
      const dueAt = args.minutes_from_now ? new Date(Date.now() + Number(args.minutes_from_now) * 60000).toISOString() : null;
      const rems = [{ id: makeId(), text: String(args.text || '').trim(), dueAt, done: false, notified: false, createdAt: new Date().toISOString() }, ...readLS(KEYS.reminders, [])];
      writeLS(KEYS.reminders, rems.slice(0, 200));
      return { ok: true, reminder: rems[0] };
    }
    if (name === 'list_reminders') return { ok: true, reminders: readLS(KEYS.reminders, []) };
    return { ok: false, error: 'PC-only action! Download & run start-jarvis.bat locally for full Windows PC control.' };
  }

  function jsonResp(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  async function handleCloudApi(pathname, method, body) {
    const cfg = loadConfig();

    if (pathname === '/api/status' && method === 'GET') {
      const reminders = readLS(KEYS.reminders, []);
      const due = reminders.filter((r) => !r.done && !r.notified && r.dueAt && new Date(r.dueAt).getTime() <= Date.now());
      if (due.length) {
        due.forEach((d) => { d.notified = true; });
        writeLS(KEYS.reminders, reminders);
      }
      return jsonResp({
        ok: true,
        config: getPublicConfig(cfg),
        system: await getBrowserSystemStats(),
        counts: { notes: readLS(KEYS.notes, []).length, reminders: reminders.filter((r) => !r.done).length, pending: 0 },
        pendingConfirmations: [],
        dueReminders: due,
      });
    }

    if (pathname === '/api/system' && method === 'GET') return jsonResp(await getBrowserSystemStats());
    if (pathname === '/api/settings' && method === 'GET') return jsonResp(getPublicConfig(cfg));
    if (pathname === '/api/settings' && method === 'POST') return jsonResp({ ok: true, config: saveConfig(body) });

    if (pathname === '/api/models' && method === 'GET') {
      if (!cfg.apiKey) return jsonResp({ ok: false, error: 'Add a Gemini API key first.' }, 400);
      const r = await realFetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(cfg.apiKey)}`);
      const d = await r.json();
      if (!r.ok) return jsonResp({ ok: false, error: d?.error?.message || `HTTP ${r.status}` }, r.status);
      const models = (d.models || [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => m.name.replace(/^models\//, ''))
        .filter((n) => n.startsWith('gemini-'))
        .sort();
      return jsonResp({ ok: true, models });
    }

    if (pathname === '/api/history' && method === 'GET') return jsonResp({ ok: true, history: readLS(KEYS.history, []) });
    if (pathname === '/api/history' && method === 'DELETE') { writeLS(KEYS.history, []); return jsonResp({ ok: true }); }

    if (pathname === '/api/notes' && method === 'GET') return jsonResp({ ok: true, notes: readLS(KEYS.notes, []) });
    if (pathname === '/api/notes' && method === 'POST') {
      const notes = [{ id: makeId(), text: String(body.text || '').trim(), createdAt: new Date().toISOString() }, ...readLS(KEYS.notes, [])];
      writeLS(KEYS.notes, notes.slice(0, 200));
      return jsonResp({ ok: true, note: notes[0], notes });
    }
    if (pathname.startsWith('/api/notes/') && method === 'DELETE') {
      const id = pathname.slice('/api/notes/'.length);
      const notes = readLS(KEYS.notes, []).filter((n) => n.id !== id);
      writeLS(KEYS.notes, notes);
      return jsonResp({ ok: true, notes });
    }

    if (pathname === '/api/reminders' && method === 'GET') return jsonResp({ ok: true, reminders: readLS(KEYS.reminders, []) });
    if (pathname === '/api/reminders' && method === 'POST') {
      const dueAt = body.minutesFromNow ? new Date(Date.now() + Number(body.minutesFromNow) * 60000).toISOString() : null;
      const reminders = [{ id: makeId(), text: String(body.text || '').trim(), dueAt, done: false, notified: false, createdAt: new Date().toISOString() }, ...readLS(KEYS.reminders, [])];
      writeLS(KEYS.reminders, reminders.slice(0, 200));
      return jsonResp({ ok: true, reminder: reminders[0], reminders });
    }
    if (/^\/api\/reminders\/[^/]+\/toggle$/.test(pathname) && method === 'POST') {
      const id = pathname.split('/')[3];
      const reminders = readLS(KEYS.reminders, []).map((r) => (r.id === id ? { ...r, done: !r.done } : r));
      writeLS(KEYS.reminders, reminders);
      return jsonResp({ ok: true, reminders });
    }
    if (pathname.startsWith('/api/reminders/') && method === 'DELETE') {
      const id = pathname.slice('/api/reminders/'.length);
      const reminders = readLS(KEYS.reminders, []).filter((r) => r.id !== id);
      writeLS(KEYS.reminders, reminders);
      return jsonResp({ ok: true, reminders });
    }

    if (pathname === '/api/action' && method === 'POST') {
      const res = await runCloudTool(String(body.tool || ''), body.args || {});
      return jsonResp({ ok: res.ok !== false, result: res, summary: res.message || res.error || (res.location ? `${res.location}: ${res.temperatureC}°C` : 'Done') });
    }

    if (pathname === '/api/voice' && method === 'POST') {
      if (!cfg.apiKey) return jsonResp({ ok: false, error: 'Add your Gemini API key in Settings to use Gemini Voice Input.' }, 400);
      try {
        const { data } = await callGeminiWithFallback('gemini-3.5-flash-lite', cfg.apiKey, {
          contents: [{
            role: 'user',
            parts: [
              { text: 'Transcribe the spoken words accurately (English, Singlish, or Sinhala). Output ONLY the transcript, or [SILENCE] if no speech.' },
              { inlineData: { mimeType: String(body.mimeType || 'audio/webm').split(';')[0], data: body.audioBase64 } },
            ],
          }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 256 },
        });
        const text = (data?.candidates?.[0]?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join(' ').trim();
        if (!text || /^\[?silence\]?\.?$/i.test(text)) return jsonResp({ ok: false, silent: true });
        return jsonResp({ ok: true, transcript: text });
      } catch (err) {
        return jsonResp({ ok: false, error: err.message }, 502);
      }
    }

    if (pathname === '/api/tts' && method === 'POST') {
      const engine = body.engine || cfg.ttsEngine || 'auto';
      if (engine !== 'auto' || !cfg.apiKey || Date.now() < ttsCooldownUntil) {
        return jsonResp({ ok: false, fallback: 'browser' });
      }
      const models = cachedTtsModel ? [cachedTtsModel, ...GEMINI_TTS_MODELS.filter((m) => m !== cachedTtsModel)] : GEMINI_TTS_MODELS;
      for (const m of models) {
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
          const r = await realFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: String(body.text || '').trim() }] }],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: body.voice || cfg.geminiVoice || 'Charon' } } },
              },
            }),
          });
          if (!r.ok) continue;
          const d = await r.json();
          const part = d?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
          if (!part) continue;
          const rateMatch = String(part.inlineData.mimeType || '').match(/rate=(\d{4,6})/i);
          const wav = pcmBase64ToWavBuffer(part.inlineData.data, rateMatch ? Number(rateMatch[1]) : 24000);
          cachedTtsModel = m;
          return new Response(wav, { status: 200, headers: { 'Content-Type': 'audio/wav', 'X-TTS-Engine': 'gemini' } });
        } catch {}
      }
      ttsCooldownUntil = Date.now() + 5 * 60 * 1000;
      return jsonResp({ ok: false, fallback: 'browser' });
    }

    if (pathname === '/api/chat' && method === 'POST') {
      const msg = String(body.message || '').trim();
      const hist = readLS(KEYS.history, []);
      const toolLogs = [];
      let reply = '';
      let offline = false;

      if (!cfg.apiKey) {
        offline = true;
        const lower = msg.toLowerCase();
        if (/\b(time|date|welawa|dinaya)\b/i.test(lower)) {
          const dt = await runCloudTool('get_datetime', {});
          reply = `Dan welawa ${dt.localTime}, ${dt.localDate}, ${cfg.userName}.`;
        } else if (/\b(weather|kalaguna|colombo|kandy|galle)\b/i.test(lower)) {
          const city = ['colombo', 'kandy', 'galle', 'jaffna', 'negombo', 'matara'].find((c) => lower.includes(c)) || cfg.defaultCity || 'Colombo';
          const wx = await runCloudTool('get_weather', { city });
          reply = wx.ok ? `${wx.location}: ${wx.condition}, ${wx.temperatureC}°C.` : wx.error;
        } else {
          reply = `I am currently running in Web Cloud Demo mode. To enable full Gemini AI chat and voice features, open Settings (⚙) and enter your free Gemini API key (it is stored locally in your browser's localStorage only). For full Windows PC app and file control, download the repository and run start-jarvis.bat locally.`;
        }
      } else {
        try {
          const langRule = {
            auto: 'Mirror the user language seamlessly (Singlish, Sinhala, or English).',
            singlish: 'Reply in friendly Singlish.',
            english: 'Reply in crisp J.A.R.V.I.S.-style English.',
            sinhala: 'Reply in natural Sinhala script.',
          }[cfg.languageMode] || '';
          const systemInstruction = {
            parts: [{
              text: `You are ${cfg.assistantName}, a sharp, calm AI assistant inspired by Iron Man's J.A.R.V.I.S., running in Web Cloud mode on GitHub Pages. Address the user as "${cfg.userName}" occasionally. ${langRule} Current time: ${new Date().toLocaleString('en-GB')}. Default weather city: ${cfg.defaultCity}. You can check weather, time, open websites, and manage notes/reminders. For Windows desktop app/file/PowerShell commands, politely mention that PC control works when running start-jarvis.bat locally. Keep answers concise and voice-friendly.`,
            }],
          };
          const contents = hist.slice(-12)
            .filter((m) => m.text && (m.role === 'user' || m.role === 'assistant'))
            .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] }));
          contents.push({ role: 'user', parts: [{ text: msg }] });

          let model = cfg.model || 'gemini-3.8-flash';
          for (let round = 0; round < 4; round++) {
            const { data, usedModel } = await callGeminiWithFallback(model, cfg.apiKey, {
              systemInstruction, contents, tools: CLOUD_TOOLS, generationConfig: { temperature: 0.7, maxOutputTokens: 768 },
            });
            model = usedModel;
            const mc = data?.candidates?.[0]?.content;
            if (!mc?.parts) { reply = 'No response from Gemini.'; break; }
            contents.push(mc);
            const calls = mc.parts.filter((p) => p.functionCall);
            if (!calls.length) {
              reply = mc.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('\n').trim();
              break;
            }
            const respParts = [];
            for (const p of calls) {
              const res = await runCloudTool(p.functionCall.name, p.functionCall.args || {});
              toolLogs.push({ tool: p.functionCall.name, ok: res.ok !== false, summary: res.message || (res.location ? `${res.location}: ${res.temperatureC}°C` : 'Done') });
              respParts.push({ functionResponse: { name: p.functionCall.name, response: res } });
            }
            contents.push({ role: 'user', parts: respParts });
          }
        } catch (err) {
          offline = true;
          reply = `Gemini API error: ${err.message}. Settings (⚙) eke key eka check karanna.`;
        }
      }

      const nextHist = [
        ...hist,
        { id: makeId(), role: 'user', text: msg, ts: new Date().toISOString() },
        { id: makeId(), role: 'assistant', text: reply, toolLogs, offline, ts: new Date().toISOString() },
      ].slice(-100);
      writeLS(KEYS.history, nextHist);

      return jsonResp({
        ok: true,
        reply,
        toolLogs,
        offline,
        notes: readLS(KEYS.notes, []),
        reminders: readLS(KEYS.reminders, []),
        pendingConfirmations: [],
      });
    }

    return jsonResp({ ok: false, error: 'Unsupported in Web Cloud mode.' }, 404);
  }

  if (shouldForceCloud) {
    window.__JARVIS_CLOUD_MODE__ = true;
    window.fetch = async (input, init = {}) => {
      const urlStr = typeof input === 'string' ? input : input?.url || '';
      if (urlStr.startsWith('/api/')) {
        const u = new URL(urlStr, location.origin);
        const method = (init.method || 'GET').toUpperCase();
        let body = {};
        if (typeof init.body === 'string' && init.body) {
          try { body = JSON.parse(init.body); } catch {}
        }
        return handleCloudApi(u.pathname, method, body);
      }
      return realFetch(input, init);
    };
  }
})();
