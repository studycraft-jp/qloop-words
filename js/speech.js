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

export const canSpeak = () => !!synth;
export function stop() { try { synth?.cancel(); } catch {} }

// 読み上げ。終わったら resolve（聞き流し用）
export function speak(text, lang = 'en-US', opts = {}) {
  return new Promise(resolve => {
    if (!synth || !text) return resolve();
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      const v = pick(lang);
      if (v) u.voice = v;
      u.rate = opts.rate ?? (lang.startsWith('en') ? getSettings().rate : 1);
      u.onend = u.onerror = () => resolve();
      synth.speak(u);
    } catch { resolve(); }
  });
}
export const speakWord = w => speak(w, 'en-US');
export const speakAuto = w => { if (getSettings().autoPlay) speakWord(w); };
