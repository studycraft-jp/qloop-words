import { getSettings } from './store.js';

const synth = window.speechSynthesis;
let voices = [];
const refresh = () => { if (synth) voices = synth.getVoices(); };
if (synth) { refresh(); synth.addEventListener?.('voiceschanged', refresh); }

function pick(lang) {
  const pool = voices.filter(v => v.lang.replace('_', '-').toLowerCase().startsWith(lang.slice(0, 2)));
  const local = pool.filter(v => v.localService);
  const p = local.length ? local : pool;
  return p.find(v => v.lang.replace('_', '-') === lang) || p[0] || null;
}

let decoder;
let manifestRequest;
let finishClip;
let finishSpeech;
let sequence = 0;
const buffers = new Map();
const player = new Audio();

// A finite WAV lets the media element preserve pitch at any listen speed and stop
// at the exact sample boundary, even when the browser throttles JavaScript timers.
function wavClip(samples, rate) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const tag = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  tag(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true);
  tag(8, 'WAVE'); tag(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(s * (s < 0 ? 32768 : 32767)), true);
  }
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

// Unlock the same media element during a gesture, before any asynchronous fetch.
let unlocked = false;
function unlock() {
  if (unlocked || finishClip || !player.paused) return;
  const url = wavClip(new Float32Array(240), 24000);
  player.src = url;
  player.play().then(() => { unlocked = true; }).catch(() => {}).finally(() => URL.revokeObjectURL(url));
}
document.addEventListener('click', unlock, { capture: true });
document.addEventListener('keydown', unlock, { capture: true });

async function readAsset(path, type) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('audio/bundles/' + path, { signal: controller.signal });
    if (!response.ok) throw new Error('Audio asset HTTP ' + response.status);
    return await response[type]();
  } finally { clearTimeout(timer); }
}

function manifest() {
  return manifestRequest ||= readAsset('manifest.json', 'json').catch(error => {
    manifestRequest = null;
    throw error;
  });
}

function bufferFor(file) {
  let pending = buffers.get(file);
  if (pending) buffers.delete(file);
  else {
    pending = readAsset(file, 'arrayBuffer')
      .then(bytes => {
        decoder ||= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 24000);
        return decoder.decodeAudioData(bytes);
      })
      .catch(error => {
        if (buffers.get(file) === pending) buffers.delete(file);
        throw error;
      });
  }
  buffers.set(file, pending);
  if (buffers.size > 6) buffers.delete(buffers.keys().next().value);
  return pending;
}

export async function preloadNext(order, index) {
  try {
    const data = await manifest();
    for (const lang of ['en', 'ja']) {
      const here = data[order[index]]?.[lang]?.file;
      for (let i = index + 1; i < order.length; i++) {
        const next = data[order[i]]?.[lang]?.file;
        if (next && next !== here) {
          bufferFor(next).catch(() => {});
          break;
        }
      }
    }
  } catch {}
}

// 収録音声の長さ（秒）。わからないときは null。聞き流しの進み具合の線に使う
export async function clipSeconds(word, lang) {
  try { return (await manifest())[word.id]?.[lang]?.duration ?? null; } catch { return null; }
}
export const enRate = speed => getSettings().rate / 0.9 * speed;

export const canSpeak = () => true;
export function stop() {
  sequence++;
  if (finishClip) player.pause();
  finishClip?.();
  try { synth?.cancel(); } catch {}
  finishSpeech?.();
}

export function speak(text, lang = 'en-US', opts = {}) {
  stop();
  return new Promise(resolve => {
    if (!synth || !text) return resolve();
    const finish = () => {
      if (finishSpeech === finish) finishSpeech = null;
      resolve();
    };
    finishSpeech = finish;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      const v = pick(lang);
      if (v) u.voice = v;
      u.rate = opts.rate ?? (lang.startsWith('en') ? getSettings().rate : 1);
      u.onend = u.onerror = finish;
      synth.speak(u);
    } catch { finish(); }
  });
}

async function playEntry(word, lang, rate, fallbackText, fallbackRate) {
  stop();
  const token = sequence;
  try {
    if (!word?.id || word.custom) throw new Error('No recorded entry');
    const entry = (await manifest())[word.id]?.[lang];
    if (!entry) throw new Error('Missing recording');
    if (token !== sequence) return;
    const buffer = await bufferFor(entry.file);
    if (token !== sequence) return;
    if (!(entry.duration > 0 && entry.start >= 0 && entry.start + entry.duration <= buffer.duration + 0.001)) {
      throw new Error('Invalid recording interval');
    }
    const start = Math.round(entry.start * buffer.sampleRate);
    const length = Math.round(entry.duration * buffer.sampleRate);
    const url = wavClip(buffer.getChannelData(0).subarray(start, start + length), buffer.sampleRate);
    try {
      await new Promise((resolve, reject) => {
        finishClip = resolve;
        player.onended = resolve;
        player.onerror = reject;
        player.src = url;
        player.playbackRate = rate;
        player.preservesPitch = true;
        player.play().then(() => { unlocked = true; }).catch(reject);
      });
    } finally {
      if (player.getAttribute('src') === url) {
        player.onended = player.onerror = finishClip = null;
        player.removeAttribute('src');
        player.load();
      }
      URL.revokeObjectURL(url);
    }
  } catch {
    if (token === sequence) await speak(fallbackText, lang === 'en' ? 'en-US' : 'ja-JP', { rate: fallbackRate });
  }
}

export function speakWord(word, speed = 1) {
  const baseRate = getSettings().rate;
  return playEntry(word, 'en', baseRate / 0.9 * speed, word?.word ?? word, baseRate * speed);
}
export const speakAuto = w => { if (getSettings().autoPlay) speakWord(w); };

// 読み上げ用テキスト（scripts/generate_meaning_mp3.py の clean() と同じ規則）
export function meaningForSpeech(t) {
  return String(t ?? '').split(/[、／/;；]/).map(p => p.trim()
    .replace(/^（〜[^）]*）/, '')
    .replace(/^〜(について|に対して|にとって|によって)(?=.)/, '')
    .replace(/^〜(を|に|が|は|へ|と|で|から|まで|より|の)/, '')
    .replace(/[〜～]/g, '')
    .replace(/[（）()]/g, '')).filter(Boolean).join('、');
}

export function speakMeaning(word, speed = 1) {
  return playEntry(word, 'ja', speed, meaningForSpeech(word.meaning), speed);
}
