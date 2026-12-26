import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const GEMINI_TTS_MODELS = [
  'gemini-3.8-flash-tts',
  'gemini-3.1-flash-tts',
  'gemini-2.5-flash-preview-tts',
];

export const VALID_VOICE_PROFILES = ['jarvis', 'robot', 'clean'];
export const VALID_TTS_ENGINES = ['auto', 'windows', 'browser'];
export const VALID_GEMINI_VOICES = ['Charon', 'Fenrir', 'Orus', 'Puck', 'Kore', 'Aoede'];

/**
 * Wraps raw 16-bit little-endian mono PCM audio in a standard 44-byte RIFF/WAVE header.
 */
export function pcmToWav(pcmBuffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20);  // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function parseSampleRate(mimeType) {
  const match = String(mimeType || '').match(/rate=(\d{4,6})/i);
  return match ? Number(match[1]) : 24000;
}

let cachedGeminiTtsModel = null;
let geminiTtsCooldownUntil = 0;

export async function synthesizeWithGemini(text, apiKey, voiceName = 'Charon') {
  if (!apiKey) throw new Error('No Gemini API key');
  if (Date.now() < geminiTtsCooldownUntil) {
    throw new Error('Gemini TTS temporarily skipped (cooldown)');
  }
  const safeVoice = VALID_GEMINI_VOICES.includes(voiceName) ? voiceName : 'Charon';
  const orderedModels = cachedGeminiTtsModel
    ? [cachedGeminiTtsModel, ...GEMINI_TTS_MODELS.filter((m) => m !== cachedGeminiTtsModel)]
    : GEMINI_TTS_MODELS;
  let lastErr;

  for (const model of orderedModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [{ text: String(text || '').trim() }],
            },
          ],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: safeVoice,
                },
              },
            },
          },
        }),
        signal: AbortSignal.timeout(9000),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error?.message || `Gemini TTS HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        // Stop early on invalid key
        if (res.status === 401 || res.status === 403) throw err;
        lastErr = err;
        continue;
      }

      const part = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!part) {
        lastErr = new Error(`No audio returned from ${model}`);
        continue;
      }

      const raw = Buffer.from(part.inlineData.data, 'base64');
      const mime = part.inlineData.mimeType || '';
      const isWav = raw.length > 12 && raw.subarray(0, 4).toString('ascii') === 'RIFF';
      const wav = isWav ? raw : pcmToWav(raw, parseSampleRate(mime));
      cachedGeminiTtsModel = model;
      return { wav, engine: 'gemini', model, voice: safeVoice };
    } catch (err) {
      if (err.status === 401 || err.status === 403) throw err;
      lastErr = err;
    }
  }

  // Avoid stalling every reply for several seconds when Gemini TTS is unavailable
  geminiTtsCooldownUntil = Date.now() + 5 * 60 * 1000;
  throw lastErr || new Error('Gemini TTS unavailable');
}

export async function synthesizeWithWindows(text) {
  if (process.platform !== 'win32') {
    throw new Error('Windows SAPI TTS is only available on Windows');
  }
  const stamp = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const txtFile = path.join(os.tmpdir(), `jarvis-tts-${stamp}.txt`);
  const wavFile = path.join(os.tmpdir(), `jarvis-tts-${stamp}.wav`);

  try {
    fs.writeFileSync(txtFile, text, 'utf8');
    const psScript = [
      'Add-Type -AssemblyName System.Speech',
      '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      'try {',
      '  $voices = $synth.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo }',
      '  $pick = $voices | Where-Object { $_.Name -match "George|Daniel|Ryan|Oliver|Arthur" } | Select-Object -First 1',
      '  if (-not $pick) { $pick = $voices | Where-Object { $_.Culture.Name -like "en-GB*" -and $_.Gender -eq "Male" } | Select-Object -First 1 }',
      '  if (-not $pick) { $pick = $voices | Where-Object { $_.Name -match "David|Mark|James" } | Select-Object -First 1 }',
      '  if (-not $pick) { $pick = $voices | Where-Object { $_.Culture.Name -like "en-*" -and $_.Gender -eq "Male" } | Select-Object -First 1 }',
      '  if ($pick) { $synth.SelectVoice($pick.Name) }',
      '} catch {}',
      '$synth.Rate = 0',
      '$synth.Volume = 100',
      `$text = [System.IO.File]::ReadAllText('${txtFile.replace(/'/g, "''")}', [System.Text.Encoding]::UTF8)`,
      `$synth.SetOutputToWaveFile('${wavFile.replace(/'/g, "''")}')`,
      '$synth.Speak($text)',
      '$synth.Dispose()',
    ].join('; ');

    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 15000, windowsHide: true }
    );

    if (!fs.existsSync(wavFile)) throw new Error('WAV output not created');
    const wav = fs.readFileSync(wavFile);
    if (wav.length < 44) throw new Error('Generated WAV was empty');
    return { wav, engine: 'windows' };
  } finally {
    try { if (fs.existsSync(txtFile)) fs.unlinkSync(txtFile); } catch {}
    try { if (fs.existsSync(wavFile)) fs.unlinkSync(wavFile); } catch {}
  }
}
