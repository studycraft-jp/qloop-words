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

export const canSpeak = () => true;
let curAudio = null;
let mp3WordOk = null, mp3MeaningOk = null;
export function stop() { try { synth?.cancel(); } catch {} try { curAudio?.pause(); curAudio = null; } catch {} }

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
// 単語: audio/words/<単語>.mp3 ／ 熟語（id が i で始まる）: audio/idioms/<ID>.mp3。文字列を渡すと単語として扱う
const wordUrl = x => typeof x === 'string' ? 'audio/words/' + encodeURIComponent(x.toLowerCase()) + '.mp3'
  : /^i\d/.test(x.id) ? 'audio/idioms/' + encodeURIComponent(x.id) + '.mp3'
  : 'audio/words/' + encodeURIComponent(x.word.toLowerCase()) + '.mp3';
export function speakWord(x, speed = 1) {
  // 固定MP3を優先し、無ければ音声合成
  const w = typeof x === 'string' ? x : x.word;
  return new Promise(resolve => {
    stop();
    const a = new Audio(wordUrl(x));
    curAudio = a;
    a.playbackRate = getSettings().rate / 0.9 * speed;
    a.onended = () => { mp3WordOk = true; resolve(); };
    a.onerror = () => { mp3WordOk = false; speak(w, 'en-US', { rate: getSettings().rate * speed }).then(resolve); };
    a.play().catch(() => { mp3WordOk = false; speak(w, 'en-US', { rate: getSettings().rate * speed }).then(resolve); });
  });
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

export function speakMeaning(w, speed = 1) {
  // VOICEVOX固定MP3（単語 audio/meanings/<ID>.mp3 ／ 熟語 audio/idiom-meanings/<ID>.mp3）を優先し、無ければ音声合成
  return new Promise(resolve => {
    stop();
    const a = new Audio((/^i\d/.test(w.id) ? 'audio/idiom-meanings/' : 'audio/meanings/') + encodeURIComponent(w.id) + '.mp3');
    curAudio = a;
    a.playbackRate = speed;
    a.onended = () => resolve();
    a.onerror = () => { speak(meaningForSpeech(w.meaning), 'ja-JP', { rate: speed }).then(resolve); };
    a.play().catch(() => { speak(meaningForSpeech(w.meaning), 'ja-JP', { rate: speed }).then(resolve); });
  });
}
