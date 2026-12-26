// J.A.R.V.I.S. Desktop Assistant — Client HUD & Voice Engine
(() => {
  const $ = (id) => document.getElementById(id);

  // State
  let config = {
    hasApiKey: false,
    apiKeyHint: '',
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
  let reactorMode = 'idle'; // idle | listening | thinking | speaking | alert
  let actionLogs = [];
  let audioCtx = null;
  let micStream = null;
  let analyser = null;
  let micFreqData = null;
  let outputAnalyser = null;
  let outputFreqData = null;
  let activeAudioSource = null;
  let activeAudioOscs = [];
  let ttsAbortCtrl = null;
  let impulseCache = null;
  let recognition = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let recordStream = null;
  let vadTimer = null;
  let vadHadSpeech = false;
  let vadLastSpeechAt = 0;
  let micMode = localStorage.getItem('jarvis_mic_mode') || 'gemini'; // gemini | browser
  let selectedMicId = localStorage.getItem('jarvis_mic_device') || '';
  let isListening = false;
  let liveMode = false;
  let liveRestartTimer = null;
  let liveErrorCount = 0;
  let wakeMode = false;
  let wakeRecognition = null;
  let selectedVoiceURI = localStorage.getItem('jarvis_voice_uri') || '';
  let voices = [];
  let isBusy = false;

  // ========== Sci-Fi UI Sound Effects (Web Audio API) ==========
  function ensureAudioCtx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playBeep(freq = 660, duration = 0.08, type = 'sine', gainVal = 0.06, slideTo = null) {
    if (!config.soundEffects) return;
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + duration);
      }
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(gainVal, ctx.currentTime + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration + 0.02);
    } catch { /* ignore audio policy errors */ }
  }

  const sfx = {
    boot: () => {
      playBeep(260, 0.25, 'sine', 0.05, 520);
      setTimeout(() => playBeep(520, 0.18, 'triangle', 0.04, 780), 140);
    },
    listen: () => playBeep(540, 0.09, 'sine', 0.05, 880),
    stop: () => playBeep(680, 0.09, 'sine', 0.04, 380),
    ack: () => playBeep(820, 0.07, 'triangle', 0.04, 1080),
    alert: () => {
      playBeep(880, 0.12, 'sawtooth', 0.04, 660);
      setTimeout(() => playBeep(980, 0.16, 'triangle', 0.05, 1180), 150);
    },
  };

  // ========== Arc Reactor & Live Audio Visualizer ==========
  const canvas = $('reactorCanvas');
  const ctx2d = canvas.getContext('2d');
  let phase = 0;

  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const size = Math.max(160, Math.round(rect.width || 224));
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  function setReactorMode(mode, customHint = null) {
    reactorMode = mode;
    const labels = {
      idle: ['STANDBY', 'CLICK TO SPEAK'],
      listening: ['LISTENING', 'SPEAK NOW...'],
      thinking: ['PROCESSING', 'ANALYZING'],
      speaking: ['SPEAKING', 'TRANSMITTING'],
      alert: ['ALERT', 'CHECK HUD'],
    };
    const [st, hint] = labels[mode] || labels.idle;
    $('reactorState').textContent = st;
    $('reactorHint').textContent = customHint || hint;
  }

  function getAudioEnergy(t) {
    if (reactorMode === 'listening') {
      if (analyser && micFreqData) {
        analyser.getByteFrequencyData(micFreqData);
        let sum = 0;
        for (let i = 0; i < micFreqData.length; i++) sum += micFreqData[i];
        return Math.min(1, sum / (micFreqData.length * 140));
      }
      return 0.34 + 0.24 * Math.abs(Math.sin(t * 7.2) * Math.cos(t * 3.1));
    }
    if (reactorMode === 'speaking') {
      if (outputAnalyser && outputFreqData) {
        outputAnalyser.getByteFrequencyData(outputFreqData);
        let sum = 0;
        for (let i = 0; i < outputFreqData.length; i++) sum += outputFreqData[i];
        return Math.min(1, 0.14 + sum / (outputFreqData.length * 105));
      }
      return 0.35 + 0.35 * Math.abs(Math.sin(t * 9.5) * Math.cos(t * 4.2));
    }
    if (reactorMode === 'thinking') {
      return 0.28 + 0.16 * Math.sin(t * 7);
    }
    if (reactorMode === 'alert') {
      return 0.4 + 0.35 * Math.abs(Math.sin(t * 6));
    }
    return 0.08 + 0.05 * Math.sin(t * 2.2);
  }

  function drawReactor(now) {
    const t = now * 0.001;
    const rect = canvas.getBoundingClientRect();
    const size = rect.width || 224;
    const cx = size / 2;
    const cy = size / 2;
    const scale = size / 224;
    const energy = getAudioEnergy(t);

    const speed = reactorMode === 'thinking' ? 2.6 : reactorMode === 'listening' ? 1.7 : reactorMode === 'speaking' ? 1.4 : 0.45;
    phase += 0.014 * speed;

    const palette = reactorMode === 'alert'
      ? { r: 255, g: 174, b: 0 }
      : reactorMode === 'listening'
        ? { r: 60, g: 245, b: 255 }
        : { r: 0, g: 229, b: 255 };
    const rgba = (a) => `rgba(${palette.r},${palette.g},${palette.b},${a})`;

    ctx2d.clearRect(0, 0, size, size);

    // Outer soft glow
    const grad = ctx2d.createRadialGradient(cx, cy, 18 * scale, cx, cy, 108 * scale);
    grad.addColorStop(0, rgba(0.28 + energy * 0.25));
    grad.addColorStop(0.55, rgba(0.08 + energy * 0.08));
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx2d.fillStyle = grad;
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, 108 * scale, 0, Math.PI * 2);
    ctx2d.fill();

    // Outer calibration ring
    ctx2d.save();
    ctx2d.translate(cx, cy);
    ctx2d.rotate(phase * 0.4);
    ctx2d.strokeStyle = rgba(0.32);
    ctx2d.lineWidth = 1.5 * scale;
    ctx2d.setLineDash([6 * scale, 6 * scale]);
    ctx2d.beginPath();
    ctx2d.arc(0, 0, 96 * scale, 0, Math.PI * 2);
    ctx2d.stroke();
    ctx2d.restore();

    // Live audio visualizer radial bars
    const bars = 48;
    ctx2d.save();
    ctx2d.translate(cx, cy);
    for (let i = 0; i < bars; i++) {
      const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
      let mag = energy * 0.45;
      if (reactorMode === 'listening') {
        if (micFreqData) {
          const idx = Math.floor((i / bars) * (micFreqData.length * 0.7));
          mag = (micFreqData[idx] / 255) * 0.95;
        } else {
          mag = 0.2 + 0.52 * Math.abs(Math.sin(t * 8.5 + i * 0.36) * Math.cos(t * 4.1 - i * 0.18));
        }
      } else if (reactorMode === 'speaking') {
        if (outputFreqData && outputAnalyser) {
          const idx = Math.floor((i / bars) * (outputFreqData.length * 0.72));
          mag = Math.max(0.08, (outputFreqData[idx] / 255) * 1.0);
        } else {
          mag = 0.22 + 0.65 * Math.abs(Math.sin(t * 11 + i * 0.48) * Math.cos(t * 5.2 - i * 0.2));
        }
      } else if (reactorMode === 'thinking') {
        mag = 0.14 + 0.35 * Math.abs(Math.sin(t * 6 + i * 0.32));
      } else {
        mag = 0.08 + 0.08 * Math.sin(t * 2.5 + i * 0.5);
      }
      const r0 = 78 * scale;
      const r1 = r0 + (4 + mag * 20) * scale;
      ctx2d.strokeStyle = rgba(0.3 + mag * 0.65);
      ctx2d.lineWidth = 2.2 * scale;
      ctx2d.beginPath();
      ctx2d.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0);
      ctx2d.lineTo(Math.cos(angle) * r1, Math.sin(angle) * r1);
      ctx2d.stroke();
    }
    ctx2d.restore();

    // Segmented counter-rotating arcs
    ctx2d.save();
    ctx2d.translate(cx, cy);
    ctx2d.rotate(-phase * 1.15);
    ctx2d.strokeStyle = rgba(0.85);
    ctx2d.lineWidth = 3.5 * scale;
    for (let i = 0; i < 3; i++) {
      const start = i * ((Math.PI * 2) / 3) + 0.22;
      ctx2d.beginPath();
      ctx2d.arc(0, 0, 68 * scale, start, start + 1.35);
      ctx2d.stroke();
    }
    ctx2d.restore();

    // Inner turbine ticks
    ctx2d.save();
    ctx2d.translate(cx, cy);
    ctx2d.rotate(phase * 1.5);
    ctx2d.strokeStyle = rgba(0.65);
    ctx2d.lineWidth = 2 * scale;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx2d.beginPath();
      ctx2d.moveTo(Math.cos(a) * 51 * scale, Math.sin(a) * 51 * scale);
      ctx2d.lineTo(Math.cos(a) * 59 * scale, Math.sin(a) * 59 * scale);
      ctx2d.stroke();
    }
    ctx2d.restore();

    // Core glowing ring
    const coreR = (42 + energy * 5) * scale;
    ctx2d.save();
    ctx2d.shadowColor = rgba(0.9);
    ctx2d.shadowBlur = 16 * scale;
    ctx2d.strokeStyle = rgba(0.95);
    ctx2d.lineWidth = 2.6 * scale;
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx2d.stroke();
    ctx2d.restore();

    // Core fill
    const coreFill = ctx2d.createRadialGradient(cx, cy, 2, cx, cy, coreR);
    coreFill.addColorStop(0, rgba(0.32 + energy * 0.25));
    coreFill.addColorStop(1, rgba(0.06));
    ctx2d.fillStyle = coreFill;
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, coreR - 2 * scale, 0, Math.PI * 2);
    ctx2d.fill();

    requestAnimationFrame(drawReactor);
  }
  requestAnimationFrame(drawReactor);

  // ========== Utilities ==========
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatInlineMarkdown(text) {
    let html = escapeHtml(text);
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    return html;
  }

  function stripForSpeech(text) {
    return String(text || '')
      .replace(/```[\s\S]*?```/g, ' code block omitted ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/https?:\/\/\S+/g, 'link')
      .replace(/[*_#~>|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600);
  }

  function showToast(msg, isAlert = false, durationMs = 4500) {
    const el = document.createElement('div');
    el.className = `toast${isAlert ? ' alert' : ''}`;
    el.textContent = msg;
    $('toastStack').appendChild(el);
    setTimeout(() => el.remove(), durationMs);
  }

  function formatUptime(sec) {
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return d ? `${d}d ${h}h` : `${h}h ${m}m`;
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && !data.error) throw new Error(`HTTP ${res.status}`);
    return data;
  }

  // ========== Clock ==========
  function updateClock() {
    const now = new Date();
    $('hudClock').textContent = now.toLocaleTimeString('en-GB', { hour12: false });
    $('hudDate').textContent = now.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
  }
  updateClock();
  setInterval(updateClock, 1000);

  // ========== Text-to-Speech ==========
  function loadVoices() {
    if (!('speechSynthesis' in window)) return;
    voices = window.speechSynthesis.getVoices() || [];
    const sel = $('cfgVoiceSelect');
    const current = selectedVoiceURI;
    sel.innerHTML = '<option value="">Default System Voice</option>';
    voices.forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.voiceURI;
      opt.textContent = `${v.name} (${v.lang})`;
      if (v.voiceURI === current) opt.selected = true;
      sel.appendChild(opt);
    });
  }
  if ('speechSynthesis' in window) {
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }

  function stopSpeaking() {
    if (ttsAbortCtrl) {
      try { ttsAbortCtrl.abort(); } catch {}
      ttsAbortCtrl = null;
    }
    if (activeAudioSource) {
      try { activeAudioSource.stop(); } catch {}
      activeAudioSource = null;
    }
    if (activeAudioOscs.length) {
      activeAudioOscs.forEach((o) => { try { o.stop(); } catch {} });
      activeAudioOscs = [];
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    $('stopSpeakBtn').classList.add('hidden');
    if (reactorMode === 'speaking') setReactorMode('idle');
  }

  function getHudImpulse(ctx) {
    if (impulseCache && impulseCache.sampleRate === ctx.sampleRate) return impulseCache;
    const length = Math.floor(ctx.sampleRate * 0.22);
    const buf = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.8);
        data[i] = (Math.random() * 2 - 1) * decay * 0.45;
      }
    }
    impulseCache = buf;
    return buf;
  }

  function makeCyberCurve(drive = 18) {
    const samples = 256;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((Math.PI + drive) * x) / (Math.PI + drive * Math.abs(x));
    }
    return curve;
  }

  async function playRoboticWav(arrayBuffer, profile = 'jarvis') {
    const ctx = ensureAudioCtx();
    if (!ctx) throw new Error('Web Audio unavailable');

    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = profile === 'robot' ? 0.96 : 1.0;

    // Master output bus with compressor + live analyser for Arc Reactor
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 4.5;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.16;

    const masterGain = ctx.createGain();
    masterGain.gain.value = profile === 'robot' ? 1.1 : 1.05;

    if (!outputAnalyser) {
      outputAnalyser = ctx.createAnalyser();
      outputAnalyser.fftSize = 128;
      outputFreqData = new Uint8Array(outputAnalyser.frequencyBinCount);
    }

    compressor.connect(masterGain);
    masterGain.connect(outputAnalyser);
    outputAnalyser.connect(ctx.destination);

    const oscs = [];

    if (profile === 'clean') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;
      source.connect(hp);
      hp.connect(compressor);
    } else if (profile === 'robot') {
      // Heavy cybernetic robot voice: helmet bandpass + strong ring mod + tight metallic comb + grit
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1350;
      bp.Q.value = 0.72;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 210;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeCyberCurve(22);

      // Ring modulator
      const ringGain = ctx.createGain();
      ringGain.gain.value = 0.0;
      const modOsc = ctx.createOscillator();
      modOsc.type = 'sine';
      modOsc.frequency.value = 54;
      const modDepth = ctx.createGain();
      modDepth.gain.value = 0.85;
      modOsc.connect(modDepth);
      modDepth.connect(ringGain.gain);
      oscs.push(modOsc);

      // Metallic comb delay
      const delay = ctx.createDelay(0.1);
      delay.delayTime.value = 0.009;
      const fb = ctx.createGain();
      fb.gain.value = 0.42;
      const delayWet = ctx.createGain();
      delayWet.gain.value = 0.36;

      // Short HUD reverb
      const conv = ctx.createConvolver();
      conv.buffer = getHudImpulse(ctx);
      const revWet = ctx.createGain();
      revWet.gain.value = 0.18;

      const dryMix = ctx.createGain();
      dryMix.gain.value = 0.56;
      const ringMix = ctx.createGain();
      ringMix.gain.value = 0.52;

      source.connect(hp);
      hp.connect(bp);
      bp.connect(shaper);

      shaper.connect(dryMix);
      dryMix.connect(compressor);

      shaper.connect(ringGain);
      ringGain.connect(ringMix);
      ringMix.connect(compressor);

      shaper.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(delayWet);
      delayWet.connect(compressor);

      shaper.connect(conv);
      conv.connect(revWet);
      revWet.connect(compressor);
    } else {
      // JARVIS Cinematic AI: crisp British comms EQ + subtle metallic ring shimmer + dual micro-delay + HUD reverb
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 115;

      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2350;
      presence.Q.value = 1.1;
      presence.gain.value = 4.2;

      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 5200;
      air.gain.value = 2.5;

      // Subtle robotic ring modulation shimmer
      const ringGain = ctx.createGain();
      ringGain.gain.value = 0.0;
      const modOsc = ctx.createOscillator();
      modOsc.type = 'sine';
      modOsc.frequency.value = 66;
      const modDepth = ctx.createGain();
      modDepth.gain.value = 0.7;
      modOsc.connect(modDepth);
      modDepth.connect(ringGain.gain);
      oscs.push(modOsc);

      // Dual micro-delay for subtle holographic doubling
      const d1 = ctx.createDelay(0.1);
      d1.delayTime.value = 0.013;
      const d2 = ctx.createDelay(0.1);
      d2.delayTime.value = 0.027;
      const combWet = ctx.createGain();
      combWet.gain.value = 0.16;

      // Tight studio/HUD reverb
      const conv = ctx.createConvolver();
      conv.buffer = getHudImpulse(ctx);
      const revWet = ctx.createGain();
      revWet.gain.value = 0.17;

      const dryMix = ctx.createGain();
      dryMix.gain.value = 0.9;
      const ringMix = ctx.createGain();
      ringMix.gain.value = 0.17;

      source.connect(hp);
      hp.connect(presence);
      presence.connect(air);

      air.connect(dryMix);
      dryMix.connect(compressor);

      air.connect(ringGain);
      ringGain.connect(ringMix);
      ringMix.connect(compressor);

      air.connect(d1);
      air.connect(d2);
      d1.connect(combWet);
      d2.connect(combWet);
      combWet.connect(compressor);

      air.connect(conv);
      conv.connect(revWet);
      revWet.connect(compressor);
    }

    activeAudioSource = source;
    activeAudioOscs = oscs;

    $('stopSpeakBtn').classList.remove('hidden');
    if (!isListening) setReactorMode('speaking');

    await new Promise((resolve) => {
      source.onended = resolve;
      oscs.forEach((o) => o.start());
      source.start(0);
    });

    oscs.forEach((o) => { try { o.stop(); } catch {} });
    if (activeAudioSource === source) activeAudioSource = null;
    if (activeAudioOscs === oscs) activeAudioOscs = [];
    $('stopSpeakBtn').classList.add('hidden');
    if (!isListening && !isBusy) setReactorMode('idle');
  }

  function speakBrowserFallback(clean) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) {
        resolve();
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      const hasSinhalaScript = /[\u0D80-\u0DFF]/.test(clean);

      let chosen = null;
      if (hasSinhalaScript) {
        chosen = voices.find((v) => v.lang.toLowerCase().startsWith('si'));
      }
      if (!chosen && selectedVoiceURI) {
        chosen = voices.find((v) => v.voiceURI === selectedVoiceURI);
      }
      if (!chosen) {
        chosen =
          voices.find((v) => /en-gb/i.test(v.lang) && /george|daniel|ryan|libby|natural|google/i.test(v.name)) ||
          voices.find((v) => /en-gb/i.test(v.lang)) ||
          voices.find((v) => /en-us/i.test(v.lang));
      }
      if (chosen) utter.voice = chosen;
      utter.rate = config.voiceProfile === 'robot' ? 0.94 : 1.02;
      utter.pitch = config.voiceProfile === 'robot' ? 0.72 : 0.9;

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        $('stopSpeakBtn').classList.add('hidden');
        if (!isListening && !isBusy) setReactorMode('idle');
        resolve();
      };

      utter.onstart = () => {
        $('stopSpeakBtn').classList.remove('hidden');
        if (!isListening) setReactorMode('speaking');
      };
      utter.onend = done;
      utter.onerror = done;

      try {
        window.speechSynthesis.speak(utter);
      } catch {
        done();
      }
    });
  }

  async function speakText(text, forceSpeak = false, overrideProfile = null) {
    if (!forceSpeak && !config.autoSpeak) return;
    const clean = stripForSpeech(text);
    if (!clean) return;

    stopSpeaking();

    const enginePref = config.ttsEngine || 'auto';
    const profile = overrideProfile || config.voiceProfile || 'jarvis';
    const hasSinhalaScript = /[\u0D80-\u0DFF]/.test(clean);

    // For browser-only mode or Sinhala when Windows engine is forced, use browser TTS directly
    if (enginePref === 'browser' || (hasSinhalaScript && enginePref === 'windows')) {
      await speakBrowserFallback(clean);
      return;
    }

    const ctrl = new AbortController();
    ttsAbortCtrl = ctrl;

    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean,
          engine: enginePref,
          voice: config.geminiVoice || 'Charon',
        }),
        signal: ctrl.signal,
      });

      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('audio/')) {
        const buf = await res.arrayBuffer();
        if (ttsAbortCtrl !== ctrl) return;
        ttsAbortCtrl = null;
        await playRoboticWav(buf, profile);
        return;
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
    }

    if (ttsAbortCtrl === ctrl) ttsAbortCtrl = null;
    await speakBrowserFallback(clean);
  }

  // ========== Speech Recognition (Mic + Wake Word) ==========
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

  async function startMicVisualizer() {
    try {
      if (!micStream && navigator.mediaDevices?.getUserMedia) {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      if (micStream) {
        const ctx = ensureAudioCtx();
        if (ctx) {
          const src = ctx.createMediaStreamSource(micStream);
          analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          src.connect(analyser);
          micFreqData = new Uint8Array(analyser.frequencyBinCount);
        }
      }
    } catch {
      // Visualizer still animates gracefully without analyser
    }
  }

  function stopMicVisualizer() {
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    analyser = null;
    micFreqData = null;
  }

  function stopWakeListener() {
    if (wakeRecognition) {
      try { wakeRecognition.onend = null; wakeRecognition.stop(); } catch {}
      wakeRecognition = null;
    }
  }

  function startWakeListener() {
    if (!wakeMode || isListening || !SpeechRec) return;
    stopWakeListener();
    try {
      const wr = new SpeechRec();
      wr.continuous = true;
      wr.interimResults = true;
      wr.lang = config.voiceLang || 'en-US';
      wr.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const transcript = e.results[i][0].transcript.trim().toLowerCase();
          const wakeName = (config.assistantName || 'jarvis').toLowerCase();
          if (transcript.includes(wakeName) || transcript.includes('hey jarvis') || transcript.includes('jarvis')) {
            stopWakeListener();
            const after = transcript.split(/jarvis/i).slice(1).join(' ').trim();
            if (after.length > 3 && e.results[i].isFinal) {
              sfx.ack();
              sendMessage(after);
              setTimeout(startWakeListener, 1200);
            } else {
              startListening();
            }
            break;
          }
        }
      };
      wr.onerror = () => {};
      wr.onend = () => {
        if (wakeMode && !isListening) setTimeout(startWakeListener, 400);
      };
      wakeRecognition = wr;
      wr.start();
    } catch { /* ignore */ }
  }

  async function hasAudioInputDevice() {
    if (!navigator.mediaDevices?.enumerateDevices) return true;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.some((d) => d.kind === 'audioinput');
    } catch {
      return true;
    }
  }

  async function listMicDevices() {
    const sel = $('cfgMicDevice');
    if (!sel || !navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((d) => d.kind === 'audioinput');
      sel.innerHTML = '<option value="">Default Microphone</option>';
      inputs.forEach((d, idx) => {
        const opt = document.createElement('option');
        opt.value = d.deviceId;
        opt.textContent = d.label || `Microphone ${idx + 1}`;
        if (d.deviceId === selectedMicId) opt.selected = true;
        sel.appendChild(opt);
      });
      return inputs;
    } catch {
      return [];
    }
  }

  function explainGetUserMediaError(err) {
    const name = err?.name || '';
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'No microphone found on this PC! Headset/mic plug karala Windows Sound → Input eke enable karanna.';
    }
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Microphone permission denied! Chrome lock icon → Microphone → Allow & Windows Privacy → Microphone ON karanna.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Mic busy / driver error (NotReadableError): Zoom/Discord/OBS close karanna hari Windows Sound → Input eke wena mic ekak select karanna.';
    }
    if (name === 'OverconstrainedError') {
      return 'Selected microphone unavailable — Settings eke Microphone Device "Default" walata maru karanna.';
    }
    return `Mic error (${name || 'unknown'}): ${err?.message || 'Could not access microphone'}`;
  }

  function explainMicError(code) {
    switch (code) {
      case 'audio-capture':
        return 'Browser SpeechRecognition error (audio-capture). Settings eke Voice Input Mode "Gemini Audio" select karala try karanna!';
      case 'not-allowed':
      case 'service-not-allowed':
        return 'Mic permission block wela! Address bar lock icon → Microphone → Allow karala page eka refresh (F5) karanna.';
      case 'network':
        return 'Mic network error: Speech recognition ekata internet connection eka awashyai.';
      default:
        return `Mic error: ${code}`;
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const comma = res.indexOf(',');
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function stopGeminiRecording(cancel = false) {
    if (vadTimer) {
      clearInterval(vadTimer);
      vadTimer = null;
    }
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      if (cancel) {
        mediaRecorder.ondataavailable = null;
        mediaRecorder.onstop = null;
      }
      try { mediaRecorder.stop(); } catch {}
    }
    if (recordStream) {
      recordStream.getTracks().forEach((t) => t.stop());
      recordStream = null;
    }
    analyser = null;
    micFreqData = null;
    if (cancel) {
      isListening = false;
      $('micBtn').classList.remove('listening');
      $('liveTranscript').textContent = '';
      if (!isBusy) setReactorMode('idle');
    }
  }

  function clearLiveTimer() {
    if (liveRestartTimer) {
      clearTimeout(liveRestartTimer);
      liveRestartTimer = null;
    }
  }

  function updateLiveUI() {
    const btn = $('liveToggleBtn');
    if (!btn) return;
    btn.classList.toggle('live-on', liveMode);
    btn.querySelector('span:last-child').textContent = liveMode ? 'LIVE: ON' : 'LIVE: OFF';
  }

  function setLiveMode(enabled, notify = true) {
    liveMode = Boolean(enabled);
    liveErrorCount = 0;
    clearLiveTimer();
    updateLiveUI();

    if (liveMode) {
      if (wakeMode) {
        wakeMode = false;
        $('wakeToggleBtn').classList.remove('active');
        $('wakeToggleBtn').querySelector('span:last-child').textContent = 'WAKE: OFF';
        stopWakeListener();
      }
      if (notify) showToast('LIVE conversation ON — katha karanna, mama auto ahagena uththara dennam!', false, 4500);
      if (!isListening && !isBusy) startListening();
    } else {
      stopGeminiRecording(true);
      stopListening();
      if (notify) showToast('LIVE conversation stopped.', false, 2500);
      if (!isBusy && reactorMode === 'listening') setReactorMode('idle');
    }
  }

  function scheduleNextLiveTurn(delayMs = 420) {
    if (!liveMode) return;
    clearLiveTimer();
    liveRestartTimer = setTimeout(() => {
      if (liveMode && !isListening && !isBusy) {
        startListening();
      }
    }, delayMs);
  }

  function isLiveExitPhrase(text) {
    const lower = String(text || '').trim().toLowerCase();
    return /^(?:stop listening|stop conversation|exit conversation|end conversation|goodbye jarvis|bye jarvis|bye|nawaththanna|kathawa nawaththanna|stop jarvis)[.!?]*$/i.test(lower);
  }

  async function startGeminiRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Audio recording not supported in this browser.', true);
      if (liveMode) setLiveMode(false, false);
      return false;
    }

    const constraints = {
      audio: selectedMicId
        ? { deviceId: { ideal: selectedMicId }, echoCancellation: true, noiseSuppression: true }
        : { echoCancellation: true, noiseSuppression: true },
    };

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      showToast(explainGetUserMediaError(err), true, 8500);
      if (liveMode) setLiveMode(false, false);
      return false;
    }

    recordStream = stream;
    recordedChunks = [];
    vadHadSpeech = false;
    vadLastSpeechAt = Date.now();

    // Live Arc Reactor waveform visualizer from real microphone stream!
    try {
      const ctx = ensureAudioCtx();
      if (ctx) {
        const src = ctx.createMediaStreamSource(stream);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        src.connect(analyser);
        micFreqData = new Uint8Array(analyser.frequencyBinCount);
      }
    } catch { /* non-fatal */ }

    const mimeOptions = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    const mimeType = mimeOptions.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    mediaRecorder = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };

    recorder.onstop = async () => {
      if (vadTimer) { clearInterval(vadTimer); vadTimer = null; }
      if (recordStream) {
        recordStream.getTracks().forEach((t) => t.stop());
        recordStream = null;
      }
      const hadSpeech = vadHadSpeech;
      analyser = null;
      micFreqData = null;
      isListening = false;
      $('micBtn').classList.remove('listening');

      const blob = new Blob(recordedChunks, { type: recorder.mimeType || 'audio/webm' });
      recordedChunks = [];

      // In LIVE mode, quietly re-arm if no speech occurred (saves API calls & stops toast spam)
      if (blob.size < 800 || (liveMode && !hadSpeech)) {
        $('liveTranscript').textContent = '';
        if (!isBusy) setReactorMode('idle');
        if (liveMode) scheduleNextLiveTurn(250);
        return;
      }

      setReactorMode('thinking', 'TRANSCRIBING...');
      $('liveTranscript').textContent = 'Transcribing voice...';
      try {
        const audioBase64 = await blobToBase64(blob);
        const res = await api('/api/voice', {
          method: 'POST',
          body: JSON.stringify({
            audioBase64,
            mimeType: blob.type || 'audio/webm',
            voiceLang: config.voiceLang || 'en-US',
          }),
        });
        $('liveTranscript').textContent = '';
        if (res.ok && res.transcript) {
          liveErrorCount = 0;
          if (liveMode && isLiveExitPhrase(res.transcript)) {
            appendMessage('user', res.transcript);
            const bye = `Standing by, ${config.userName}. LIVE conversation ended.`;
            appendMessage('assistant', bye, [], false);
            setLiveMode(false, false);
            if (config.autoSpeak) speakText(bye);
            return;
          }
          sfx.ack();
          sendMessage(res.transcript);
        } else if (res.silent) {
          if (!liveMode) {
            showToast('No speech detected — try speaking a bit closer to the mic.', false, 3500);
          }
          setReactorMode('idle');
          if (liveMode) scheduleNextLiveTurn(300);
        } else {
          liveErrorCount += 1;
          showToast(res.error || 'Could not transcribe voice.', true, 6500);
          setReactorMode('idle');
          if (liveMode && liveErrorCount >= 3) {
            setLiveMode(false, false);
            showToast('LIVE mode paused after repeated voice errors.', true, 5000);
          } else if (liveMode) {
            scheduleNextLiveTurn(900);
          }
        }
      } catch (err) {
        liveErrorCount += 1;
        $('liveTranscript').textContent = '';
        showToast(`Voice upload error: ${err.message}`, true, 6500);
        setReactorMode('idle');
        if (liveMode && liveErrorCount >= 3) {
          setLiveMode(false, false);
          showToast('LIVE mode paused after repeated connection errors.', true, 5000);
        } else if (liveMode) {
          scheduleNextLiveTurn(1000);
        }
      }
    };

    isListening = true;
    $('micBtn').classList.add('listening');
    setReactorMode('listening', liveMode ? 'LIVE · SPEAK NOW' : 'CLICK TO STOP');
    $('liveTranscript').textContent = liveMode
      ? 'LIVE conversation active — speak naturally (say "stop listening" to exit)'
      : 'Listening (Gemini Audio)... click mic when done';
    sfx.listen();
    recorder.start(250);

    // Light silence auto-stop: stops ~1.1s after speech ends, or quietly cycles in LIVE mode after 9s silence
    const startedAt = Date.now();
    vadTimer = setInterval(() => {
      if (!isListening || !mediaRecorder || mediaRecorder.state === 'inactive') return;
      const elapsed = Date.now() - startedAt;
      if (elapsed > 18000 || (liveMode && !vadHadSpeech && elapsed > 9000)) {
        stopGeminiRecording(false);
        return;
      }
      if (analyser && micFreqData) {
        analyser.getByteFrequencyData(micFreqData);
        let sum = 0;
        for (let i = 0; i < micFreqData.length; i++) sum += micFreqData[i];
        const avg = sum / micFreqData.length;
        if (avg > 16) {
          vadHadSpeech = true;
          vadLastSpeechAt = Date.now();
        } else if (vadHadSpeech && Date.now() - vadLastSpeechAt > 1100) {
          stopGeminiRecording(false);
        }
      }
    }, 150);

    return true;
  }

  async function startListening() {
    if (isListening) {
      stopListening();
      return;
    }
    stopSpeaking();
    stopWakeListener();
    stopMicVisualizer();

    // Primary path: Gemini Multimodal Audio (bypasses Chrome SpeechRecognition audio-capture bugs!)
    if (micMode === 'gemini' && config.hasApiKey) {
      await startGeminiRecording();
      return;
    }

    if (!SpeechRec) {
      if (config.hasApiKey) {
        await startGeminiRecording();
      } else {
        showToast('Voice recognition needs Edge or Chrome (or add Gemini API key).', true);
      }
      return;
    }

    const micFound = await hasAudioInputDevice();
    if (!micFound) {
      showToast('No microphone detected! Headset/mic ekak plug karala Windows Sound → Input eke select karanna.', true, 7500);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = config.voiceLang || 'en-US';
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let finalTranscript = '';
      let triedFallback = false;
      rec.onstart = () => {
        isListening = true;
        $('micBtn').classList.add('listening');
        setReactorMode('listening');
        $('liveTranscript').textContent = 'Listening...';
        sfx.listen();
      };
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) finalTranscript += t + ' ';
          else interim += t;
        }
        const shown = (finalTranscript + interim).trim();
        $('liveTranscript').textContent = shown || 'Listening...';
        $('chatInput').value = shown;
      };
      rec.onerror = async (e) => {
        if (e.error === 'audio-capture' && config.hasApiKey && !triedFallback) {
          triedFallback = true;
          try { rec.abort(); } catch {}
          isListening = false;
          $('micBtn').classList.remove('listening');
          showToast('Switching to Gemini Audio mode...', false, 3000);
          await startGeminiRecording();
          return;
        }
        if (e.error !== 'aborted' && e.error !== 'no-speech') {
          showToast(explainMicError(e.error), true, 7500);
        }
      };
      rec.onend = () => {
        if (triedFallback) return;
        isListening = false;
        $('micBtn').classList.remove('listening');
        stopMicVisualizer();
        const text = finalTranscript.trim() || $('chatInput').value.trim();
        $('liveTranscript').textContent = '';
        if (text && !isBusy) {
          if (liveMode && isLiveExitPhrase(text)) {
            appendMessage('user', text);
            const bye = `Standing by, ${config.userName}. LIVE conversation ended.`;
            appendMessage('assistant', bye, [], false);
            setLiveMode(false, false);
            if (config.autoSpeak) speakText(bye);
            return;
          }
          sfx.stop();
          sendMessage(text);
        } else if (!isBusy) {
          setReactorMode('idle');
          if (liveMode) scheduleNextLiveTurn(350);
        }
        if (wakeMode && !liveMode) setTimeout(startWakeListener, 600);
      };

      recognition = rec;
      rec.start();
    } catch (err) {
      showToast(`Could not start mic: ${err.message}`, true);
    }
  }

  function stopListening() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      stopGeminiRecording(false);
      return;
    }
    if (recognition) {
      try { recognition.stop(); } catch {}
    }
  }

  // ========== UI Rendering ==========
  function applyConfigUI() {
    $('hudBrandTitle').textContent = config.assistantName || 'JARVIS';
    $('bootTitle').textContent = config.assistantName || 'JARVIS';
    const online = config.hasApiKey;
    $('coreStatusDot').classList.toggle('online', online);
    const modeTag = window.__JARVIS_CLOUD_MODE__ ? 'WEB CLOUD' : 'GEMINI ONLINE';
    $('hudModeLabel').textContent = online
      ? `${modeTag} · ${(config.model || '').toUpperCase()}`
      : window.__JARVIS_CLOUD_MODE__
        ? 'WEB CLOUD DEMO · ADD KEY IN ⚙'
        : 'OFFLINE COMMAND MODE · ADD KEY IN ⚙';
    $('langToggleBtn').textContent = config.voiceLang?.startsWith('si') ? 'සිං' : 'EN';
    $('ttsToggleBtn').classList.toggle('active', Boolean(config.autoSpeak));
    const prof = (config.voiceProfile || 'jarvis').toUpperCase();
    const fxBtn = $('fxCycleBtn');
    if (fxBtn) {
      fxBtn.classList.toggle('active', prof !== 'CLEAN');
      fxBtn.querySelector('span:last-child').textContent = `FX: ${prof}`;
    }
  }

  function setGauge(valId, barId, pct) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct || 0)));
    $(valId).textContent = `${clamped}%`;
    const bar = $(barId);
    bar.style.width = `${clamped}%`;
    bar.classList.toggle('warn', clamped >= 70 && clamped < 88);
    bar.classList.toggle('crit', clamped >= 88);
  }

  function renderSystem(s) {
    if (!s) return;
    $('sysHostname').textContent = (s.hostname || 'LOCALHOST').toUpperCase();
    $('sysUptime').textContent = `UP ${formatUptime(s.uptimeSeconds || 0)}`;
    setGauge('cpuVal', 'cpuBar', s.cpuPercent);
    $('cpuSub').textContent = `${s.cpuCores || '?'} cores · ${(s.cpuModel || '').slice(0, 26)}`;
    if (s.memory) {
      setGauge('ramVal', 'ramBar', s.memory.percent);
      $('ramSub').textContent = `${s.memory.usedGB} / ${s.memory.totalGB} GB used`;
    }
    if (s.disk) {
      setGauge('diskVal', 'diskBar', s.disk.percent);
      $('diskSub').textContent = `${s.disk.drive} ${s.disk.freeGB} GB free of ${s.disk.totalGB} GB`;
    }
    if (s.battery && s.battery.percent != null) {
      $('batteryGauge').style.display = 'block';
      setGauge('batVal', 'batBar', s.battery.percent);
      $('batSub').textContent = s.battery.charging ? 'Charging' : 'On battery';
    }
  }

  function appendMessage(role, text, toolLogs = [], offline = false) {
    const log = $('chatLog');
    const div = document.createElement('div');
    div.className = `msg ${role}`;
    const label = role === 'user' ? (config.userName || 'YOU').toUpperCase() : (config.assistantName || 'JARVIS').toUpperCase();
    const badge = offline && role === 'assistant' ? '<span>· LOCAL</span>' : '';
    const chipsHtml = Array.isArray(toolLogs) && toolLogs.length
      ? `<div class="tool-chips">${toolLogs.map((t) =>
          `<span class="tool-chip${t.ok === false ? ' fail' : ''}">⚙ ${escapeHtml(t.tool)}${t.summary ? `: ${escapeHtml(t.summary)}` : ''}</span>`
        ).join('')}</div>`
      : '';
    div.innerHTML = `
      <div class="msg-meta"><span>${escapeHtml(label)}</span>${badge}</div>
      <div class="msg-text">${formatInlineMarkdown(text)}</div>
      ${chipsHtml}
    `;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }

  function renderNotes(list = []) {
    $('notesCount').textContent = list.length;
    const container = $('notesList');
    if (!list.length) {
      container.innerHTML = '<div class="empty-hint">No notes yet.<br/>Say "note ekak danna ..." or add above.</div>';
      return;
    }
    container.innerHTML = list.map((n) => `
      <div class="list-card">
        <div class="card-body">
          <div class="card-text">${escapeHtml(n.text)}</div>
          <div class="card-meta">${new Date(n.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
        </div>
        <div class="card-actions">
          <button class="mini-btn del" data-del-note="${escapeHtml(n.id)}" title="Delete">✕</button>
        </div>
      </div>
    `).join('');
  }

  function renderReminders(list = []) {
    const active = list.filter((r) => !r.done).length;
    $('remindersCount').textContent = active;
    const container = $('remindersList');
    if (!list.length) {
      container.innerHTML = '<div class="empty-hint">No reminders set.<br/>Say "remind me to drink water in 30 minutes".</div>';
      return;
    }
    container.innerHTML = list.map((r) => {
      const dueStr = r.dueAt
        ? new Date(r.dueAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        : 'No timer';
      const isDue = r.dueAt && !r.done && new Date(r.dueAt).getTime() <= Date.now();
      return `
        <div class="list-card${r.done ? ' done' : ''}">
          <div class="card-body">
            <div class="card-text">${escapeHtml(r.text)}</div>
            <div class="card-meta${isDue ? ' due' : ''}">${isDue ? 'DUE NOW · ' : ''}${escapeHtml(dueStr)}</div>
          </div>
          <div class="card-actions">
            <button class="mini-btn" data-toggle-rem="${escapeHtml(r.id)}" title="Done">${r.done ? '↺' : '✓'}</button>
            <button class="mini-btn del" data-del-rem="${escapeHtml(r.id)}" title="Delete">✕</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function pushActionLogs(entries = []) {
    if (!entries.length) return;
    const ts = new Date().toLocaleTimeString('en-GB', { hour12: false });
    entries.forEach((e) => actionLogs.unshift({ ...e, ts }));
    actionLogs = actionLogs.slice(0, 60);
    renderActionLogs();
  }

  function renderActionLogs() {
    const el = $('actionLogList');
    if (!actionLogs.length) {
      el.innerHTML = '<div class="empty-hint">PC actions & tool calls will appear here.</div>';
      return;
    }
    el.innerHTML = actionLogs.map((l) => `
      <div class="log-card${l.ok === false ? ' fail' : ''}">
        <div class="log-head"><span>${escapeHtml(l.tool)}</span><span>${escapeHtml(l.ts)}</span></div>
        <div class="log-sum">${escapeHtml(l.summary || '')}</div>
      </div>
    `).join('');
  }

  function renderPendingConfirmations(list = []) {
    const banner = $('pendingBanner');
    if (!list.length) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }
    banner.classList.remove('hidden');
    setReactorMode('alert', 'APPROVAL NEEDED');
    banner.innerHTML = list.map((c) => `
      <div class="confirm-card">
        <div class="confirm-info">
          <div class="confirm-title">CONFIRM COMMAND · ${escapeHtml(c.reason || 'System action')}</div>
          <div class="confirm-cmd" title="${escapeHtml(c.command)}">${escapeHtml(c.command)}</div>
        </div>
        <div class="confirm-actions">
          <button class="btn-approve" data-confirm-id="${escapeHtml(c.id)}" data-approve="true">ALLOW</button>
          <button class="btn-deny" data-confirm-id="${escapeHtml(c.id)}" data-approve="false">DENY</button>
        </div>
      </div>
    `).join('');
  }

  // ========== Weather ==========
  async function refreshWeather() {
    try {
      const data = await api('/api/action', {
        method: 'POST',
        body: JSON.stringify({ tool: 'get_weather', args: { city: config.defaultCity || 'Colombo' } }),
      });
      const w = data.result;
      if (w?.ok) {
        $('weatherCity').textContent = (w.location || config.defaultCity).toUpperCase();
        $('weatherCond').textContent = w.condition || '';
        $('weatherTemp').textContent = `${Math.round(w.temperatureC)}°`;
        $('weatherMeta').textContent = `Feels ${Math.round(w.feelsLikeC)}° · Humidity ${w.humidityPercent}% · Wind ${w.windKmh} km/h`;
      } else {
        $('weatherCond').textContent = 'Offline / unavailable';
        $('weatherMeta').textContent = 'Click to retry';
      }
    } catch {
      $('weatherCond').textContent = 'Unavailable';
    }
  }

  // ========== Chat Sending ==========
  async function sendMessage(text) {
    const msg = String(text || '').trim();
    if (!msg || isBusy) return;
    isBusy = true;
    $('chatInput').value = '';
    appendMessage('user', msg);
    setReactorMode('thinking');

    try {
      const data = await api('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ message: msg }),
      });
      if (data.toolLogs?.length) pushActionLogs(data.toolLogs);
      if (Array.isArray(data.notes)) renderNotes(data.notes);
      if (Array.isArray(data.reminders)) renderReminders(data.reminders);
      renderPendingConfirmations(data.pendingConfirmations || []);

      appendMessage('assistant', data.reply || 'Done.', data.toolLogs || [], data.offline);
      sfx.ack();
      if (config.autoSpeak && data.reply) {
        await speakText(data.reply);
      } else if (!(data.pendingConfirmations?.length)) {
        setReactorMode('idle');
      }
      if (liveMode && !(data.pendingConfirmations?.length)) {
        scheduleNextLiveTurn(380);
      }
    } catch (err) {
      appendMessage('assistant', `Connection error: ${err.message}`, [], true);
      setReactorMode('idle');
      if (liveMode) scheduleNextLiveTurn(1200);
    } finally {
      isBusy = false;
    }
  }

  // ========== Settings Modal ==========
  function openSettings() {
    $('cfgApiKey').value = '';
    $('cfgModel').value = config.model || 'gemini-3.8-flash';
    $('cfgCity').value = config.defaultCity || 'Colombo';
    $('cfgAssistantName').value = config.assistantName || 'JARVIS';
    $('cfgUserName').value = config.userName || 'Sir';
    $('cfgLanguageMode').value = config.languageMode || 'auto';
    $('cfgVoiceProfile').value = config.voiceProfile || 'jarvis';
    $('cfgTtsEngine').value = config.ttsEngine || 'auto';
    $('cfgGeminiVoice').value = config.geminiVoice || 'Charon';
    $('cfgMicMode').value = micMode || 'gemini';
    $('cfgAutoSpeak').checked = Boolean(config.autoSpeak);
    $('cfgSoundEffects').checked = Boolean(config.soundEffects);
    $('apiKeyStatusHint').textContent = config.hasApiKey
      ? `Saved key: ${config.apiKeyHint}`
      : 'No key saved — running in offline command mode.';
    $('modelStatusHint').textContent = 'Recommended: gemini-3.8-flash (or gemini-3.5-flash-lite)';
    loadVoices();
    listMicDevices();
    $('settingsModal').classList.remove('hidden');
  }

  function closeSettings() {
    $('settingsModal').classList.add('hidden');
  }

  // ========== Polling Status ==========
  async function pollStatus() {
    try {
      const data = await api('/api/status');
      if (data.config) {
        config = { ...config, ...data.config };
        applyConfigUI();
      }
      renderSystem(data.system);
      renderPendingConfirmations(data.pendingConfirmations || []);
      if (Array.isArray(data.dueReminders) && data.dueReminders.length) {
        data.dueReminders.forEach((r) => {
          showToast(`⏰ Reminder: ${r.text}`, true, 9000);
          sfx.alert();
          speakText(`Reminder, ${config.userName}: ${r.text}`);
        });
        const rem = await api('/api/reminders');
        renderReminders(rem.reminders || []);
      }
    } catch { /* ignore transient error */ }
  }

  // ========== Event Wiring ==========
  $('bootOverlay').addEventListener('click', () => $('bootOverlay').classList.add('done'));
  $('reactorBtn').addEventListener('click', () => startListening());
  $('micBtn').addEventListener('click', () => startListening());
  $('stopSpeakBtn').addEventListener('click', stopSpeaking);
  $('weatherCard').addEventListener('click', refreshWeather);

  $('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    sendMessage($('chatInput').value);
  });

  $('langToggleBtn').addEventListener('click', async () => {
    const next = config.voiceLang?.startsWith('si') ? 'en-US' : 'si-LK';
    const data = await api('/api/settings', { method: 'POST', body: JSON.stringify({ voiceLang: next }) });
    if (data.config) config = data.config;
    applyConfigUI();
    showToast(`Voice input language: ${next === 'si-LK' ? 'Sinhala (සිංහල)' : 'English / Singlish'}`);
  });

  $('fxCycleBtn').addEventListener('click', async () => {
    const order = ['jarvis', 'robot', 'clean'];
    const cur = order.indexOf(config.voiceProfile || 'jarvis');
    const next = order[(cur + 1) % order.length];
    const data = await api('/api/settings', { method: 'POST', body: JSON.stringify({ voiceProfile: next }) });
    if (data.config) config = data.config;
    applyConfigUI();
    sfx.ack();
    const labels = {
      jarvis: 'JARVIS Cinematic AI voice active',
      robot: 'Heavy Cyber ROBOT voice active',
      clean: 'CLEAN natural voice active',
    };
    showToast(labels[next]);
  });

  $('testVoiceBtn').addEventListener('click', () => {
    const prof = $('cfgVoiceProfile').value || 'jarvis';
    const tempEngine = $('cfgTtsEngine').value || config.ttsEngine;
    const tempGeminiVoice = $('cfgGeminiVoice').value || config.geminiVoice;
    const prev = { engine: config.ttsEngine, gv: config.geminiVoice };
    config.ttsEngine = tempEngine;
    config.geminiVoice = tempGeminiVoice;
    const phrase = prof === 'robot'
      ? `All systems nominal, ${config.userName}. Cybernetic voice module engaged.`
      : `Good day, ${config.userName}. ${config.assistantName} audio matrix is online and ready.`;
    speakText(phrase, true, prof);
    setTimeout(() => {
      config.ttsEngine = prev.engine;
      config.geminiVoice = prev.gv;
    }, 300);
  });

  $('ttsToggleBtn').addEventListener('click', async () => {
    const next = !config.autoSpeak;
    const data = await api('/api/settings', { method: 'POST', body: JSON.stringify({ autoSpeak: next }) });
    if (data.config) config = data.config;
    if (!next) stopSpeaking();
    applyConfigUI();
  });

  $('liveToggleBtn').addEventListener('click', () => {
    setLiveMode(!liveMode);
  });

  $('wakeToggleBtn').addEventListener('click', () => {
    if (liveMode) setLiveMode(false, false);
    if (!SpeechRec) {
      showToast('Wake word needs Edge or Chrome.', true);
      return;
    }
    wakeMode = !wakeMode;
    $('wakeToggleBtn').classList.toggle('active', wakeMode);
    $('wakeToggleBtn').querySelector('span:last-child').textContent = wakeMode ? 'WAKE: ON' : 'WAKE: OFF';
    if (wakeMode) {
      showToast(`Say "${config.assistantName}" anytime to activate!`);
      startWakeListener();
    } else {
      stopWakeListener();
    }
  });

  $('clearChatBtn').addEventListener('click', async () => {
    await api('/api/history', { method: 'DELETE' });
    $('chatLog').innerHTML = '';
    appendMessage('assistant', `Memory cleared, ${config.userName}. Ready for your next command.`);
  });

  // Quick Launch Buttons
  document.querySelectorAll('.quick-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tool = btn.dataset.tool;
      const args = JSON.parse(btn.dataset.args || '{}');
      sfx.ack();
      const data = await api('/api/action', { method: 'POST', body: JSON.stringify({ tool, args }) });
      pushActionLogs([{ tool, ok: data.ok, summary: data.summary }]);
      showToast(data.ok ? `${btn.textContent}: ${data.summary}` : `Failed: ${data.summary}`, !data.ok);
    });
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // Notes CRUD
  $('noteForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('noteInput').value.trim();
    if (!text) return;
    $('noteInput').value = '';
    const data = await api('/api/notes', { method: 'POST', body: JSON.stringify({ text }) });
    renderNotes(data.notes || []);
    sfx.ack();
  });
  $('notesList').addEventListener('click', async (e) => {
    const id = e.target.closest('[data-del-note]')?.dataset.delNote;
    if (!id) return;
    const data = await api(`/api/notes/${id}`, { method: 'DELETE' });
    renderNotes(data.notes || []);
  });

  // Reminders CRUD
  $('reminderForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('reminderInput').value.trim();
    if (!text) return;
    const mins = $('reminderMins').value;
    $('reminderInput').value = '';
    const data = await api('/api/reminders', {
      method: 'POST',
      body: JSON.stringify({ text, minutesFromNow: mins ? Number(mins) : undefined }),
    });
    renderReminders(data.reminders || []);
    sfx.ack();
  });
  $('remindersList').addEventListener('click', async (e) => {
    const toggleId = e.target.closest('[data-toggle-rem]')?.dataset.toggleRem;
    if (toggleId) {
      const data = await api(`/api/reminders/${toggleId}/toggle`, { method: 'POST' });
      renderReminders(data.reminders || []);
      return;
    }
    const delId = e.target.closest('[data-del-rem]')?.dataset.delRem;
    if (delId) {
      const data = await api(`/api/reminders/${delId}`, { method: 'DELETE' });
      renderReminders(data.reminders || []);
    }
  });

  // Confirmations
  $('pendingBanner').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-confirm-id]');
    if (!btn) return;
    const id = btn.dataset.confirmId;
    const approve = btn.dataset.approve === 'true';
    const data = await api('/api/confirm', { method: 'POST', body: JSON.stringify({ id, approve }) });
    renderPendingConfirmations(data.pendingConfirmations || []);
    setReactorMode('idle');
    pushActionLogs([{ tool: 'run_command', ok: data.approved && data.result?.ok !== false, summary: data.approved ? 'Approved & executed' : 'Denied by user' }]);
    appendMessage('assistant', data.message || (approve ? 'Executed.' : 'Cancelled.'), [], true);
  });

  // Settings modal events
  $('settingsBtn').addEventListener('click', openSettings);
  $('closeSettingsBtn').addEventListener('click', closeSettings);
  $('cancelSettingsBtn').addEventListener('click', closeSettings);
  $('settingsModal').addEventListener('click', (e) => {
    if (e.target === $('settingsModal')) closeSettings();
  });

  $('clearKeyBtn').addEventListener('click', async () => {
    const data = await api('/api/settings', { method: 'POST', body: JSON.stringify({ clearApiKey: true }) });
    if (data.config) config = data.config;
    $('cfgApiKey').value = '';
    $('apiKeyStatusHint').textContent = 'API key cleared — running in offline mode.';
    applyConfigUI();
  });

  $('loadModelsBtn').addEventListener('click', async () => {
    const typedKey = $('cfgApiKey').value.trim();
    if (typedKey) {
      const saved = await api('/api/settings', { method: 'POST', body: JSON.stringify({ apiKey: typedKey }) });
      if (saved.config) config = saved.config;
      $('cfgApiKey').value = '';
      $('apiKeyStatusHint').textContent = `Saved key: ${config.apiKeyHint}`;
      applyConfigUI();
    }
    $('modelStatusHint').textContent = 'Checking Gemini API...';
    const res = await api('/api/models');
    if (res.ok && Array.isArray(res.models)) {
      const dl = $('modelSuggestions');
      dl.innerHTML = res.models.map((m) => `<option value="${escapeHtml(m)}"></option>`).join('');
      $('modelStatusHint').textContent = `Key valid! Loaded ${res.models.length} models.`;
      sfx.ack();
    } else {
      $('modelStatusHint').textContent = `Error: ${res.error || 'Could not load models'}`;
    }
  });

  $('checkMicBtn').addEventListener('click', async () => {
    const hint = $('micStatusHint');
    hint.textContent = 'Checking microphone...';
    const picked = $('cfgMicDevice').value;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: picked ? { deviceId: { ideal: picked } } : true,
      });
      const track = stream.getAudioTracks()[0];
      const label = track?.label || 'Working Microphone';
      stream.getTracks().forEach((t) => t.stop());
      await listMicDevices();
      hint.textContent = `OK! Active mic: ${label}`;
      sfx.ack();
    } catch (err) {
      hint.textContent = explainGetUserMediaError(err);
    }
  });

  $('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const patch = {
      model: $('cfgModel').value.trim() || 'gemini-3.8-flash',
      defaultCity: $('cfgCity').value.trim() || 'Colombo',
      assistantName: $('cfgAssistantName').value.trim() || 'JARVIS',
      userName: $('cfgUserName').value.trim() || 'Sir',
      languageMode: $('cfgLanguageMode').value,
      voiceProfile: $('cfgVoiceProfile').value,
      ttsEngine: $('cfgTtsEngine').value,
      geminiVoice: $('cfgGeminiVoice').value,
      autoSpeak: $('cfgAutoSpeak').checked,
      soundEffects: $('cfgSoundEffects').checked,
    };
    const key = $('cfgApiKey').value.trim();
    if (key) patch.apiKey = key;

    selectedVoiceURI = $('cfgVoiceSelect').value;
    localStorage.setItem('jarvis_voice_uri', selectedVoiceURI);

    micMode = $('cfgMicMode').value || 'gemini';
    localStorage.setItem('jarvis_mic_mode', micMode);
    selectedMicId = $('cfgMicDevice').value || '';
    localStorage.setItem('jarvis_mic_device', selectedMicId);

    const data = await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
    if (data.config) config = data.config;
    applyConfigUI();
    closeSettings();
    sfx.ack();
    showToast('Configuration saved.');
    refreshWeather();
  });

  // ========== Initialization ==========
  async function init() {
    renderActionLogs();
    try {
      const [status, hist, notesRes, remRes] = await Promise.all([
        api('/api/status'),
        api('/api/history'),
        api('/api/notes'),
        api('/api/reminders'),
      ]);
      if (status.config) {
        config = { ...config, ...status.config };
        applyConfigUI();
      }
      renderSystem(status.system);
      renderPendingConfirmations(status.pendingConfirmations || []);
      renderNotes(notesRes.notes || []);
      renderReminders(remRes.reminders || []);

      if (Array.isArray(hist.history) && hist.history.length) {
        hist.history.slice(-24).forEach((m) => appendMessage(m.role, m.text, m.toolLogs || [], m.offline));
      } else {
        const welcome = config.hasApiKey
          ? `Good day, ${config.userName}. All systems are online and ready. Oyata ona deyak English, Singlish, hari Sinhala walin ahanna.`
          : `Welcome, ${config.userName}! Mama dan offline command mode eke ready. "open chrome", "system status", "weather" wage commands try karanna. Full Gemini AI mode on karanna Settings (⚙) eken free Gemini API key ekak add karanna.`;
        appendMessage('assistant', welcome, [], !config.hasApiKey);
      }
    } catch (err) {
      appendMessage('assistant', `Failed to reach local Jarvis server: ${err.message}`, [], true);
    }

    refreshWeather();
    setInterval(pollStatus, 4000);

    // Dismiss boot animation quickly
    setTimeout(() => {
      $('bootOverlay').classList.add('done');
      sfx.boot();
    }, 1050);
  }

  init();
})();
