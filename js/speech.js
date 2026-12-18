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
export function stop() { stopClip(); try { synth?.cancel(); } catch {} }

// 読み上げ。終わったら resolve（聞き流し用）
export function speak(text, lang = 'en-US', opts = {}) {
  return new Promise(resolve => {
    if (!synth || !text) return resolve();
    try {
      stopClip();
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
// ---- 固定MP3（audio/words/<小文字>.mp3）を優先。無い単語は音声合成へフォールバック ----
let clip = null;
let clipDone = null;
function stopClip() {
  if (clip) { clip.onended = clip.onerror = null; try { clip.pause(); } catch {} clip = null; }
  if (clipDone) { const d = clipDone; clipDone = null; d(); }
}
function playMp3(word) {
  return new Promise(resolve => {
    const a = new Audio(`audio/words/${encodeURIComponent(word.trim().toLowerCase())}.mp3`);
    a.playbackRate = getSettings().rate || 1;
    let settled = false;
    const done = ok => { if (settled) return; settled = true; if (clip === a) { clip = null; clipDone = null; } resolve(ok); };
    a.onended = () => done(true);
    a.onerror = () => done(false);
    clip = a; clipDone = () => done(true);
    a.play().catch(() => done(false));
  });
}
export async function speakWord(w) {
  stopClip();
  try { synth?.cancel(); } catch {}
  if (await playMp3(w)) return;
  return speak(w, 'en-US');
}
export const speakAuto = w => { if (getSettings().autoPlay) speakWord(w); };
