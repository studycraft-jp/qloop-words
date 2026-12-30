// 学習記録の保存。キーはすべて "qlw." で始める（Q Loop English の "toeic." とは別領域）。
const PREFIX = 'qlw.';
const isRec = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// 細工や破損のあるバックアップから読み込んだ値で画面がくずれないように、形の合わない項目だけを捨てる。
const pick = (o, ok) => Object.fromEntries(Object.entries(o).filter(([k, v]) => ok(v, k)));
const optNum = v => v === undefined || v === null || Number.isFinite(v);
const recs = v => Array.isArray(v) && v.every(x => isRec(x) && typeof x.id === 'string');
const isSession = s => isRec(s) && isRec(s.scope) && typeof s.scope.type === 'string' && optNum(s.scope.n) && optNum(s.scope.lv) &&
  typeof s.mode === 'string' && recs(s.queue) && Number.isInteger(s.idx) && s.idx >= 0 && optNum(s.ms) && optNum(s.at) &&
  (s.ids === undefined || Array.isArray(s.ids)) && (s.ans === undefined || recs(s.ans)) && (s.label === undefined || typeof s.label === 'string');
const LIST_CHECK = {
  q: v => typeof v === 'string', f: v => ['n', 'c', 'k', 'all', 'custom'].includes(v),
  blk: v => v === 'all' || /^\d+$/.test(String(v)), limit: v => Number.isFinite(v),
};
const CLEAN = {
  settings: v => isRec(v) ? pick(v, (x, k) => !['rate', 'chunk', 'timerSec'].includes(k) || Number.isFinite(x)) : null,
  log: v => isRec(v) ? Object.fromEntries(Object.entries(v).filter(([, d]) => isRec(d))
    .map(([k, d]) => [k, pick(d, Number.isFinite)])) : null,
  session: v => isSession(v) ? v : null,
  sessions: v => isRec(v) ? pick(v, isSession) : null,
  liststate: v => isRec(v) ? pick(v, (x, k) => !LIST_CHECK[k] || LIST_CHECK[k](x)) : null,
  custom: v => Array.isArray(v) ? v.filter(w => isRec(w) && ['id', 'word', 'meaning'].every(k => typeof w[k] === 'string')) : null,
};

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    let v = JSON.parse(raw);
    if (Object.hasOwn(CLEAN, key)) v = CLEAN[key](v) ?? fallback;
    if (Array.isArray(fallback)) return Array.isArray(v) ? v : fallback;
    if (isRec(fallback)) return isRec(v) ? v : fallback;
    return v === null ? fallback : v;
  } catch { return fallback; }
}
// 保存できなかったときに知らせる先（容量がいっぱいのときなど）。呼んだ側で知らせるものは quiet にする
let saveFail = null;
export const onSaveFail = fn => { saveFail = fn; };
export function save(key, value, quiet = false) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; } catch { if (!quiet) saveFail?.(); return false; }
}

// 単語の状態: 未学習(キーなし) / 学習中 'l' / チェック 'c' / 覚えた 'k'
export const STATE = { none: '', learning: 'l', check: 'c', known: 'k' };
export const STATE_LABEL = { '': '未学習', l: '未学習', c: 'チェック', k: '覚えた' };

let stateCache = null;
export const states = () => (stateCache ??= load('state', {}));
export const stateOf = id => states()[id] || '';
export function setState(id, s) {
  const st = states();
  if (s) st[id] = s; else delete st[id];
  save('state', st);
}
// 学習中は「上書きしない」セット（覚えた/チェックを降格させない）
export function touchLearning(id) { if (!stateOf(id)) setState(id, 'l'); }

let seenCache = null;
export const seenMap = () => (seenCache ??= load('seen', {}));
export function bumpSeen(ids) {
  const m = seenMap();
  ids.forEach(id => { m[id] = (m[id] || 0) + 1; });
  save('seen', m);
}

const DEFAULTS = { flick: true, autoPlay: true, rate: 0.9, shuffle: true, chunk: 10, timer: false, theme: 'auto' };
export const getSettings = () => ({ ...DEFAULTS, ...load('settings', {}) });
export function setSettings(patch) { save('settings', { ...getSettings(), ...patch }, true); }

// 日別ログ { 'YYYY-MM-DD': { q: 出題数, ok: 正解数, w: 学習した語数 } }
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const getLog = () => load('log', {});
export function addLog(q, ok, words) {
  const log = getLog();
  const t = log[today()] || { q: 0, ok: 0, w: 0 };
  t.q += q; t.ok += ok; t.w += words;
  log[today()] = t;
  save('log', log);
}
export function streak() {
  const log = getLog();
  let n = 0;
  const d = new Date();
  if (!log[today()]) d.setDate(d.getDate() - 1);
  for (;;) {
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (!log[k]) break;
    n++; d.setDate(d.getDate() - 1);
  }
  return n;
}

// 途中再開用セッション
export const getSession = () => load('session', null);
export const saveSession = s => save('session', s);
export const clearSession = () => { try { localStorage.removeItem(PREFIX + 'session'); } catch {} };

// バックアップ
export function exportAll() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    // 壊れた値が1つあっても、ほかの記録は書き出せるようにする
    if (k.startsWith(PREFIX)) try { data[k.slice(PREFIX.length)] = JSON.parse(localStorage.getItem(k)); } catch {}
  }
  return JSON.stringify({ app: 'qloop-words', version: 1, exportedAt: new Date().toISOString(), data }, null, 1);
}
export function importAll(text) {
  const o = JSON.parse(text);
  if (!o || o.app !== 'qloop-words' || !isRec(o.data)) throw new Error('Q Loop Words のバックアップではありません');
  // 先に検証してから書き込む
  for (const [k, v] of Object.entries(o.data)) if (!/^[\w.:]+$/.test(k) || v === undefined) throw new Error('形式が正しくありません');
  const before = Object.keys(o.data).map(k => [PREFIX + k, localStorage.getItem(PREFIX + k)]);
  const ok = Object.entries(o.data).every(([k, v]) => save(k, v, true));
  if (!ok) { // 途中で保存できなくなったら、読み込む前に戻す
    before.forEach(([k, raw]) => { try { if (raw === null) localStorage.removeItem(k); else localStorage.setItem(k, raw); } catch {} });
  }
  dropCache();
  if (!ok) throw new Error('保存できませんでした。端末の空き容量を確認してください');
}
export function dropCache() { stateCache = seenCache = null; }
export function resetAll() {
  Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).forEach(k => localStorage.removeItem(k));
  stateCache = seenCache = null;
}

// 自分で追加した単語
export const getCustom = () => load('custom', []);
export function addCustom(w) { const a = getCustom(); a.push(w); return save('custom', a, true); }
