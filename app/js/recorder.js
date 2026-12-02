// Microphone recording (MediaRecorder) with a live level meter and offline acoustic analysis.
// Everything here runs locally in the browser. The optional speech-to-text uses the browser's
// own Web Speech API, which in Edge/Chrome sends audio to an online service - so it is OFF by
// default, clearly labelled in Settings, and never required.

let stream = null;
let ctx = null;

export function micSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}
export function speechRecognitionAvailable() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }

export async function openMic(deviceId) {
  if (stream && stream.active) return stream;
  if (!micSupported()) throw new Error('This browser cannot record audio. Use Microsoft Edge or Google Chrome.');
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  if (deviceId) audio.deviceId = { exact: deviceId };
  try { stream = await navigator.mediaDevices.getUserMedia({ audio }); }
  catch (e) {
    if (deviceId) return openMic('');
    const why = e.name === 'NotAllowedError' ? 'Microphone permission was refused. Click the padlock/microphone icon in the address bar and allow the microphone for localhost.'
      : e.name === 'NotFoundError' ? 'No microphone was found. Connect one and try again.' : 'The microphone could not be opened: ' + e.message;
    throw new Error(why);
  }
  return stream;
}
export function closeMic() { if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } }
export async function listMics() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch { return []; }
}
function audioCtx() { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; }

/** Short beep used as the "start speaking" signal. */
export function beep(freq = 880, ms = 220) {
  return new Promise((resolve) => {
    try {
      const c = audioCtx(), o = c.createOscillator(), g = c.createGain();
      o.frequency.value = freq; g.gain.setValueAtTime(0.0001, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.2, c.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + ms / 1000);
      o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + ms / 1000 + 0.02);
      o.onended = () => resolve();
    } catch { resolve(); }
  });
}

export class Recorder {
  /** opts: { deviceId, onLevel(0..1), recognize: boolean } */
  constructor(opts = {}) { this.opts = opts; this.chunks = []; this.transcript = ''; this.recErr = null; }

  async start() {
    const s = await openMic(this.opts.deviceId);
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
    this.mime = mime;
    this.mr = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
    this.chunks = [];
    this.mr.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    const c = audioCtx();
    this.src = c.createMediaStreamSource(s);
    this.an = c.createAnalyser(); this.an.fftSize = 1024;
    this.src.connect(this.an);
    const buf = new Float32Array(this.an.fftSize);
    this.peak = 0;
    const tick = () => {
      if (!this.an) return;
      this.an.getFloatTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      this.peak = Math.max(this.peak, rms);
      if (this.opts.onLevel) this.opts.onLevel(Math.min(1, rms * 6));
      this.raf = requestAnimationFrame(tick);
    };
    tick();
    this.t0 = performance.now();
    this.mr.start(250);
    if (this.opts.recognize && speechRecognitionAvailable()) this._startRecognition();
  }

  _startRecognition() {
    try {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      const r = new SR();
      r.lang = 'en-US'; r.continuous = true; r.interimResults = false;
      const finals = [];
      r.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) finals.push(e.results[i][0].transcript.trim()); this.transcript = finals.join(' '); };
      r.onerror = (e) => { this.recErr = e.error; };
      r.start();
      this.sr = r;
    } catch (e) { this.recErr = String(e); }
  }

  async stop() {
    if (!this.mr) return null;
    const duration = (performance.now() - this.t0) / 1000;
    cancelAnimationFrame(this.raf);
    const done = new Promise((res) => { this.mr.onstop = () => res(); });
    if (this.mr.state !== 'inactive') this.mr.stop(); else setTimeout(() => this.mr.onstop && this.mr.onstop(), 0);
    await done;
    try { this.src.disconnect(); } catch { /* ignore */ }
    this.an = null;
    if (this.sr) { await new Promise((res) => { this.sr.onend = () => res(); try { this.sr.stop(); } catch { res(); } setTimeout(res, 1500); }); }
    const blob = new Blob(this.chunks, { type: this.mime || 'audio/webm' });
    let metrics = null;
    try { metrics = await analyzeBlob(blob); } catch (e) { console.warn('audio analysis failed', e); }
    const ext = (this.mime || '').includes('ogg') ? 'ogg' : (this.mime || '').includes('mp4') ? 'm4a' : 'webm';
    return { blob, ext, duration, metrics, transcript: this.transcript || '', recognitionError: this.recErr };
  }
}

/** Decode a recording and measure speech timing. Returns null if nothing usable was recorded. */
export async function analyzeBlob(blob) {
  if (!blob || blob.size < 600) return null;
  const c = audioCtx();
  const audio = await c.decodeAudioData(await blob.arrayBuffer());
  return analyzeSamples(audio.getChannelData(0), audio.sampleRate);
}

export function analyzeSamples(x, sr) {
  const frame = Math.round(sr * 0.02);
  const n = Math.floor(x.length / frame);
  if (n < 10) return null;
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * frame, e = j + frame; j < e; j++) s += x[j] * x[j]; rms[i] = Math.sqrt(s / frame); }
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const floor = sorted[Math.floor(n * 0.1)], top = sorted[Math.floor(n * 0.95)];
  const thr = Math.max(floor * 3.2, top * 0.12, 0.006);
  // Voice activity with 100 ms hangover so short consonant gaps do not count as pauses.
  const act = new Uint8Array(n);
  let hang = 0;
  for (let i = 0; i < n; i++) { if (rms[i] > thr) { act[i] = 1; hang = 5; } else if (hang > 0) { act[i] = 1; hang--; } }
  let first = -1, last = -1;
  for (let i = 0; i < n; i++) if (rms[i] > thr) { if (first < 0) first = i; last = i; }
  const total = (n * frame) / sr;
  if (first < 0 || top < 0.008) return { total, speech: 0, phonation: 0, pauses: 0, longPauses: 0, longestPause: 0, start: total, syllables: 0, rate: 0, silent: true, peak: top };
  let speechFrames = 0, pauses = 0, longPauses = 0, longest = 0, run = 0;
  for (let i = first; i <= last; i++) {
    if (act[i]) { if (run >= 20) { pauses++; if (run >= 50) longPauses++; longest = Math.max(longest, run); } run = 0; speechFrames++; } else run++;
  }
  // Syllable nuclei: peaks of the smoothed energy envelope at least 140 ms apart.
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0, k = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { s += rms[j]; k++; } sm[i] = s / k; }
  let syll = 0, lastPeak = -99;
  for (let i = first + 1; i < last; i++) {
    if (sm[i] > thr * 1.6 && sm[i] >= sm[i - 1] && sm[i] > sm[i + 1] && i - lastPeak >= 7) {
      let valley = sm[i];
      for (let j = Math.max(first, lastPeak < 0 ? first : lastPeak); j < i; j++) valley = Math.min(valley, sm[j]);
      if (lastPeak < 0 || sm[i] - valley > sm[i] * 0.22) { syll++; lastPeak = i; }
    }
  }
  const speech = (speechFrames * frame) / sr;
  const span = ((last - first + 1) * frame) / sr;
  return {
    total, speech, span, phonation: span ? speech / span : 0, pauses, longPauses, longestPause: (longest * frame) / sr,
    start: (first * frame) / sr, syllables: syll, rate: speech ? syll / speech : 0, silent: false, peak: top,
  };
}
