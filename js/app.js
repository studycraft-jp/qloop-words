import * as S from './store.js';
import { initInAppNotice } from './inapp.js';
import { installGuide, canInstall } from './install.js';
import { speakWord, speakMeaning, speakAuto, preloadNext, clipSeconds, enRate, stop, canSpeak } from './speech.js';
import { ms, put, move, bump, swipe } from './motion.js';
import { demo, demoWords } from './demo.js';

const main = document.getElementById('main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// iPhoneで打つ ’ や、～・全角英字などの表記ゆれをそろえる
const tidy = s => String(s).replace(/[‘’ʼ´`]/g, "'").normalize('NFKC').replace(/[~∼]/g, '〜').replace(/[‐‑–−]/g, '-');
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmtTime = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}分${String(s % 60).padStart(2, '0')}秒`; };
const POS = { 熟: '熟語', 動: '動詞', 名: '名詞', 形: '形容詞', 副: '副詞', 前: '前置詞', 接: '接続詞', 代: '代名詞' };
const LV = ['', '基礎', '標準', '発展'];
const BLOCK_SIZE = 100;
// 画面や窓が出た直後・消えた直後は、続けて押した2回目が新しい画面のボタンに当たらないように、少しのあいだ押しても効かなくする
const TAP_WAIT = 350;
let shownAt = -TAP_WAIT;
const shown = () => { shownAt = performance.now(); };
const tapFree = () => { shownAt = -TAP_WAIT; }; // 続けて押してよい操作（下のメニュー・前後の単語）のあと
document.addEventListener('click', e => { if (e.isTrusted && e.timeStamp - shownAt < TAP_WAIT) { e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener('pointerdown', e => { if (e.isTrusted && e.timeStamp - shownAt < TAP_WAIT && e.target.closest?.('#main')) e.stopPropagation(); }, true);

let WORDS = [], BY = {}, BLOCKS = [], BYPOS = {};
// 単語(w)と熟語(i)は別データ。WORDS/BLOCKS/BYPOS は「いま表示中の種類」を指す（setKind で切り替え）。BY は両方のIDを引ける。
const DS = { w: { items: [], blocks: [], bypos: {} }, i: { items: [], blocks: [], bypos: {} } };
let K = 'w';
const KN = { w: '単語', i: '熟語' };
function buildDS(k) {
  const d = DS[k]; d.blocks = []; d.bypos = {};
  d.items.forEach(w => { BY[w.id] = w; (d.bypos[w.pos] ||= []).push(w); });
  for (let i = 0; i < d.items.length; i += BLOCK_SIZE) d.blocks.push(d.items.slice(i, i + BLOCK_SIZE));
}
function setKind(k) { K = k === 'i' ? 'i' : 'w'; WORDS = DS[K].items; BLOCKS = DS[K].blocks; BYPOS = DS[K].bypos; }
function both(fn) { const cur = K; const r = {}; for (const k of ['w', 'i']) { setKind(k); r[k] = fn(); } setKind(cur); return r; }
function kindFor(v, p) {
  if (v === 'drill') return (p.listen ? p.listen.sc.k : SESS?.scope.k) || 'w';
  if (v === 'result') return RESULT?.scope.k || 'w';
  if (v === 'list') return listState.k || 'w';
  if (v === 'home' || v === 'settings') return K;
  return p.k || 'w';
}
let view = { v: 'home' };
// 旧URL（GitHub Pages）で開いたときだけ、移転先を案内する。学習記録はURLごとに別なので手動で移してもらう。
const OLD_SITE = location.hostname === 'studycraft-jp.github.io';
const NEW_URL = 'https://words.studycraftjp.com/';
const moveCard = closable => `<div class="card movecard"><b>新しいURLへ移転しました</b>
  <p>新しいURLは ${NEW_URL} です。学習記録は自動では引き継がれません。</p>
  <ol><li>この旧URLの「設定」でバックアップを書き出す</li><li>新しいURLの「設定」で、そのファイルを読み込む</li></ol>
  <div class="btnrow"><a class="btn main" href="${NEW_URL}">新しいURLを開く</a>${closable ? '<button class="btn" data-act="moveclose">閉じる</button>' : ''}</div></div>`;
let pendingUpdate = null;
function syncUpdateNotice() { const n = document.getElementById('updateNotice'); if (n) n.hidden = !(pendingUpdate && view.v === 'home'); }
let HIST = [];
let SCROLL = {};
// 戻るときの位置は go() が決める（ブラウザに前の位置を戻させない）
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
let SESS = null;
let SESSIONS = {};
const sessKey = (sc, mode) => (sc.k === 'i' ? 'i:' : '') + mode + ':' + sc.type + ':' + (sc.n ?? '');
const listenKey = sc => 'listenpos:' + (sc.k === 'i' ? 'i:' : '') + sc.type + ':' + (sc.n ?? '');
// 聞き流しの続き。番号に加えて単語も覚えておき、一覧が短くなっても同じ語から始める
// その単語が「覚えた」などで一覧から消えたときは、次に流すはずだった語のうち残っている最初の語から始める
const listenPos = (sc, ids) => { const next = S.load(listenKey(sc) + ':next', []); const id = [S.load(listenKey(sc) + ':id', ''), ...(Array.isArray(next) ? next : [])].find(x => ids.includes(x)); return id !== undefined ? ids.indexOf(id) : Math.max(0, Math.min(S.load(listenKey(sc), 0), ids.length - 1)); };
const saveSessions = () => { if (SESS) SESS.at = Date.now(); return S.save('sessions', SESSIONS); };
let RESULT = null;         // 直前の結果
let cleanup = null;        // 画面を離れるときの後始末
let blockLv = 0;
let listState = { k: 'w', q: '', f: 'n', blk: 'all', hideKnown: false, limit: 50 }; // f：n まだ／c チェック／k 覚えた／all すべて／custom 自分で追加


function showDialog(msg, buttons, warn) {
  const bg = document.createElement('div'); bg.className = 'sheetbg';
  const btns = buttons.map((b,i) => `<button class="btn ${b.cls||''}" data-i="${i}">${esc(b.label)}</button>`).join('');
  const cut = msg.indexOf('。');
  const title = cut > 0 && cut < msg.length - 1 ? msg.slice(0, cut) : msg, note = title === msg ? '' : msg.slice(cut + 1);
  bg.innerHTML = warn
    ? `<div class="sheet warn" role="alertdialog" aria-modal="true" aria-label="${esc(title)}"><i class="grab" aria-hidden="true"></i><div class="warnic" aria-hidden="true">!</div><p class="ask-t">${esc(title)}</p>${note ? `<p class="ask-x">${esc(note)}</p>` : ''}${btns}</div>`
    : `<div class="sheet" role="dialog" aria-modal="true"><p style="font-size:17px;line-height:1.7">${esc(msg)}</p><div class="btnrow" style="margin-top:14px">${btns}</div></div>`;
  document.body.appendChild(bg); shown();
  bg.querySelector(warn ? '[data-i="1"]' : '[data-i]')?.focus();
  bg.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (e.target === bg && buttons.length === 1) { bg.remove(); shown(); buttons[0].fn?.(); } if (!b) return; bg.remove(); shown(); buttons[+b.dataset.i].fn?.(); });
}
function toast(msg, undo) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  if (undo) { const b = document.createElement('button'); b.textContent = '元に戻す'; b.onclick = () => { t.remove(); undo(); }; t.classList.add('withbtn'); t.appendChild(b); }
  document.body.appendChild(t); setTimeout(() => t.remove(), undo ? 5000 : 1800);
}
const showAlert = msg => showDialog(msg, [{ label: 'OK', cls: 'main' }]);
const showConfirm = (msg, okLabel, fn) => showDialog(msg, [{ label: okLabel, cls: 'btnd', fn }, { label: 'やめる' }], true); // 使うのは削除の確認だけ

/* ---------- 起動 ---------- */
let saveWarned = false;
S.onSaveFail(() => { if (saveWarned) return; saveWarned = true; showAlert('記録を保存できませんでした。端末の空き容量を確認してください。このまま閉じると、今日の記録が残らないことがあります。'); });
async function boot() {
  applyTheme();
  try {
    const r = await fetch('data/vocab.json');
    if (!r.ok) throw new Error(r.status);
    WORDS = await r.json();
  } catch {
    main.innerHTML = `<div class="empty"><p>単語データを読み込めませんでした。</p><p class="hint">通信を確認して、もう一度開いてください。</p><button class="btn" id="reload">再読み込み</button></div>`;
    document.getElementById('reload').onclick = () => location.reload();
    return;
  }
  DS.w.items = WORDS.concat(S.getCustom());
  try { const r2 = await fetch('data/idioms.json'); if (r2.ok) DS.i.items = await r2.json(); } catch {}
  buildDS('w'); buildDS('i'); setKind('w');
  { const sv = S.load('liststate', null); if (sv) listState = { ...listState, ...sv }; if (listState.k !== 'i') listState.k = 'w'; renderList._loaded = true; }
  SESSIONS = S.load('sessions', {});
  const old = S.getSession();
  if (old?.queue?.length && S.load('sessions', null) === null) SESSIONS[sessKey(old.scope, old.mode)] = old; // 途中の回を1つだけ残していた前の版から、1度だけ移す
  settleSessions();
  for (const k of Object.keys(SESSIONS)) {
    const s = SESSIONS[k];
    if (!DS.i.items.length && s.scope?.k === 'i') continue; // 熟語を読めなかった起動では、熟語の途中の回を残す
    if (!(s.queue?.length && s.idx < s.queue.length && s.queue.every(q => BY[q.id]))) delete SESSIONS[k];
  }
  if (saveSessions()) S.clearSession();
  let restored=false;
  try{const sv=JSON.parse(sessionStorage.getItem('qlw.view')||'null'); const sk=sv?.k==='i'?'i':'w'; if(sv&&['blocks','list','settings','listenhome'].includes(sv.v)){go(sv.v,{k:sk});restored=true;} else if(sv&&sv.v==='block'&&DS[sk].blocks[sv.n]){go('block',{n:sv.n,k:sk});restored=true;}}catch{}
  if(!restored) go('home');
  registerSW();
}

/* ---------- ルーティング ---------- */
function go(v, p = {}) {
  if (v === 'block' && !DS[kindFor(v, p)].blocks[p.n]) v = 'blocks'; // 追加した単語を消して、なくなった§
  stop();
  if (cleanup) { cleanup(); cleanup = null; }
  if (v !== 'drill') settleSessions();
  if (p.fromPop) document.querySelectorAll('.sheetbg').forEach(e => e.remove()); // 戻る操作では、開いているシートも閉じる
  document.querySelector('.toast.withbtn')?.remove();
  SCROLL[view.v + ':' + (view.n ?? '')] = window.scrollY;
  document.querySelectorAll('.shade.old').forEach(e => e.remove());
  // 学習・結果からホームへ戻るとき。スワイプの「戻る」はiPhone側の動きがあるので重ねない
  const back = v === 'home' && ['drill', 'result'].includes(view.v) && !p.fromPop && ms(1) ? shade() : null, backTo = K;
  if (back) { back.classList.add('old'); homeWait = 440; }
  const sec = (v === 'blocks' && ['block', 'drill'].includes(view.v) || v === 'listenhome' && view.listen) && !p.fromPop && ms(1) ? shade() : null, secN = view.listen ? view.listen.sc.n : view.n ?? SECAT[K];
  sec?.classList.add('old');
  if (v !== 'home') document.getElementById('streak').innerHTML = '';
  if (v === 'home' && view.v !== 'home') homeEnter = true; // ほかの画面から戻るたび、登場の動きを出す
  if (!p.noHist && view.v !== v) HIST.push(view);
  setKind(kindFor(v, p));
  view = { v, ...p, k: K };
  try{sessionStorage.setItem('qlw.view',JSON.stringify({v,n:p.n,k:K}));}catch{}
  if(!p.fromPop && !p.noHist) history.pushState({v,n:p.n,k:K},'',location.pathname+location.search);
  document.body.classList.toggle('drilling', v === 'drill'); document.body.classList.toggle('onset', v === 'settings'); document.body.classList.toggle('onlist', v === 'list'); document.body.classList.toggle('onblk', v === 'blocks' || v === 'listenhome');
  document.querySelectorAll('.lfly,.lsheet').forEach(e => e.remove());
  syncUpdateNotice();
  const tab = { home: 'home', result: 'home', blocks: K === 'i' ? 'idioms' : 'blocks', block: K === 'i' ? 'idioms' : 'blocks', check: 'home', list: 'list', settings: 'settings', listenhome: 'home' }[v];
  document.querySelectorAll('.tab').forEach(b => { if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  ({ home: renderHome, blocks: renderBlocks, block: renderModes, check: renderModes, list: renderList, settings: renderSettings, drill: renderDrill, result: renderResult, listenhome: renderListenHome }[v])();
  window.scrollTo(0, p.noHist && v !== 'home' ? (SCROLL[v + ':' + (p.n ?? '')] || 0) : 0); // ホームはいつも一番上から
  if (v === 'blocks' && !p.noHist) secNear();
  if (back) homeShrink(back, backTo);
  if (sec) secShrink(sec, secN);
  shown();
}
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { HIST = []; SECAT.w = SECAT.i = LSAT.w = LSAT.i = null; const t = b.dataset.tab; if (t === 'idioms') go('blocks', { k: 'i' }); else if (t === 'blocks') go('blocks', { k: 'w' }); else go(t); tapFree(); }));
function goBack() { const prev = HIST.pop(); if (prev) go(prev.v, { ...prev, noHist: true }); else go('home'); }
// 手前の窓を1つ閉じる。閉じたら true
function closeTop() {
  const pick = [...document.querySelectorAll('dialog.pk-sheet[open]')].at(-1);
  if (pick) { pick.close(); return true; }
  const bg = [...document.querySelectorAll('.sheetbg')].at(-1); if (!bg) return false;
  // 確認の窓（.warn）は 0 番が「削除する」なので、1 番の「やめる」を押す
  (bg.querySelector('.sheet.warn') ? bg.querySelector('[data-i="1"]') : bg.querySelector('[data-i="0"]') || bg).click();
  return true;
}
window.addEventListener('popstate',()=>{
  // 窓が開いているときの「戻る」は、窓を閉じるだけにして今の画面に残る
  if (closeTop()) { history.pushState({v:view.v,n:view.n,k:K},'',location.pathname+location.search); return; }
  const prev=HIST.pop(); if(prev) go(prev.v,{...prev,noHist:true,fromPop:true}); else go('home',{noHist:true,fromPop:true});});

/* ---------- 集計 ---------- */
const counts = ids => { const c = { k: 0, c: 0, l: 0, n: 0 }; ids.forEach(id => { c[S.stateOf(id) || 'n']++; }); return c; };
const allIds = () => WORDS.map(w => w.id);
const checkIds = () => allIds().filter(id => S.stateOf(id) === 'c');
const blockIds = n => BLOCKS[n].map(w => w.id);
const blockLevel = n => { const t = [0, 0, 0, 0]; BLOCKS[n].forEach(w => t[w.level]++); return t.indexOf(Math.max(...t)); };
const blockTitle = n => `§${n + 1}`;
const blockRange = n => `${n * BLOCK_SIZE + 1}〜${n * BLOCK_SIZE + BLOCKS[n].length}`;
const scopeLabel = sc => (sc.k === 'i' ? '熟語 ' : '') + (sc.type === 'check' ? 'チェックだけ復習' : sc.type === 'unlearned' ? '未学習だけ' : sc.type === 'level' ? '難易度：' + LV[sc.lv] : sc.type === 'all' ? '全' + KN[sc.k || 'w'] : blockTitle(sc.n));
const scopeIds = sc => sc.type === 'check' ? checkIds() : sc.type === 'unlearned' ? allIds().filter(id => !['k', 'c'].includes(S.stateOf(id))) : sc.type === 'level' ? WORDS.filter(w => w.level === sc.lv).map(w => w.id) : sc.type === 'all' ? allIds() : blockIds(sc.n);
const bar = (pct, cls = '') => `<div class="bar ${cls}" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>`;

function pickChunk(sc, mode) {
  const set = S.getSettings();
  let ids = scopeIds(sc);
  if (sc.type === 'block' && mode !== 'listen') { const rest = ids.filter(id => S.stateOf(id) !== 'k'); ids = rest.length ? rest : []; }
  const seen = S.seenMap();
  ids = ids.map((id, i) => [id, i]).sort((a, b) => (seen[a[0]] || 0) - (seen[b[0]] || 0) || a[1] - b[1]).map(x => x[0]);
  const n = mode === 'listen' ? ids.length : set.chunk;
  ids = ids.slice(0, n);
  return set.shuffle && mode !== 'listen' ? shuffle(ids) : ids;
}

/* ---------- ホーム ---------- */
// 大きな2つのボタン（単語・熟語）。下から次の1枚がのぞき、押すとそのカードが1枚目になる。
// HOME＝いま出している回、PLAN＝まだ始めていない次の回（のぞいた語と1枚目を同じにするため取っておく）、HOMEWAS＝前に見せた進み
let HOME = {}, PLAN = {}, HOMEWAS = null, homeWait = 0, homeEnter = false;
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13L18.5 12z"/></svg>';
const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4h11l-2.5 4L17 12H6"/></svg>';
const EAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/></svg>';
// 表示中の種類（K）で、次に解く回。途中があればいちばん新しいもの、なければ続きの§を前に選んだやり方で
function homeNext() {
  const mine = Object.values(SESSIONS).filter(s => (s.scope.k || 'w') === K).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  if (mine) return mine;
  const next = BLOCKS.findIndex((_, i) => { const c = counts(blockIds(i)); return c.n + c.l > 0; });
  const sc = next >= 0 ? { type: 'block', n: next, k: K } : checkIds().length ? { type: 'check', k: K } : null;
  if (!sc) return null;
  const last = S.load('lastMode', ''), mode = ['flash', 'flashJE', 'quiz', 'cloze'].includes(last) ? last : 'flash', set = S.getSettings();
  const sig = [sc.type, sc.n, mode, set.chunk, set.shuffle].join(), old = PLAN[K];
  if (old?.sig === sig && old.ss.ids.every(id => (sc.type === 'check' ? S.stateOf(id) === 'c' : S.stateOf(id) !== 'k'))) return old.ss;
  const ss = makeSession(sc, mode, pickChunk(sc, mode));
  PLAN[K] = { sig, ss };
  return ss;
}
// のぞくカードに出すもの。1枚目の問題と同じ面だけを見せる（日→英や例文で答えが見えないように）
function peek(ss) {
  const q = ss.queue[ss.idx], w = BY[q.id], d = ss.mode === 'quiz' ? q.d : ss.mode, i = d === 'cloze' ? w.example.indexOf(w.form) : -1;
  if (d === 'je' || d === 'flashJE') return [w.meaning, 'ja'];
  if (d === 'cloze') return i < 0 ? [w.meaning, 'ja'] : [`${w.example.slice(0, i)}____${w.example.slice(i + w.form.length)}`, 'sent'];
  return [w.word, w.word.length > 22 ? 'xlong' : w.word.length > 13 ? 'long' : ''];
}
function homeInfo() {
  const ss = HOME[K] = WORDS.length ? homeNext() : null;
  if (!ss) return { all: true, pct: 100, n: 0, key: 'all', q: '' };
  const sc = ss.scope, sec = sc.type === 'block', ids = sec ? blockIds(sc.n) : ss.queue, n = sec ? counts(ids).k : ss.idx, q = peek(ss);
  return { key: sc.type + (sc.n ?? ''), n, len: ids.length, pct: n / ids.length * 100, sec, q, on: ss.idx > 0, mode: MODES.find(m => m.k === ss.mode)?.tab, name: sec ? blockTitle(sc.n) : sc.type === 'check' ? 'チェック' : scopeLabel(sc).replace(/^熟語 /, '') };
}
function renderHome() {
  const guide = OLD_SITE || S.load('installGuideClosed', false) ? '' : installGuide();
  const log = S.getLog()[S.today()] || { q: 0, w: 0 }, done = log.q + (log.w || 0), days = S.streak();
  const I = both(() => ({ ...homeInfo(), c: checkIds().length })), used = Object.keys(S.states()).length > 0;
  const face = k => { const x = I[k];
    const word = x.all ? '全部覚えました' : `${x.name} ${x.on ? '続きから' : '始める'}`;
    return `<button class="fa ${k}" data-act="homego" data-k="${k}" aria-label="${KN[k]} ${esc(word)}${x.all ? '' : `（${x.mode}）${x.sec ? `覚えた ${x.n}／${x.len}語` : ''}`}"><i class="fl${x.pct ? '' : ' z'}" style="height:${x.pct}%"></i><i class="nw"></i>
    <span class="tx"><span class="t">${KN[k]}${PLAY}</span><span class="s"><span>${esc(word)}${used && !x.all ? `<small>${x.mode}</small>` : ''}</span>${x.n ? `<small><span data-n>${x.n}</span> / ${x.len}${x.sec ? '語' : ''}</small>` : ''}</span></span>
    <em class="pp"></em>${x.all ? '' : `<i class="cd ${x.q[1]}"><b>${esc(x.q[0])}</b></i>`}</button>`; };
  const small = (act, k, svg, t) => `<button class="mb" data-act="${act}" data-k="${k}">${svg}<span>${t}</span></button>`;
  const kinds = ['w', 'i'].filter(k => DS[k].items.length), chk = kinds.filter(k => I[k].c);
  main.innerHTML = (OLD_SITE && !S.load('moveNoticeClosed', false) ? moveCard(true) : '') + guide +
    `<div class="nx">${kinds.map(face).join('')}</div>
    <div class="minis">${chk.map(k => small('check', k, FLAG, `${chk.length > 1 ? KN[k] : ''}チェック ${I[k].c}`)).join('')}${small('listenhome', 'w', EAR, '聞き流し')}</div>`;
  document.getElementById('streak').innerHTML = (days ? `<b>${days}日つづき</b>` : '') + (done ? `<span>今日 ${done}問</span>` : '');
  homeMotion(kinds, I);
}
// ホームに来るたび：面が出て色が上がり、次のカードがのぞく。学習で増えた面だけは、増えた分が濃い色で積もる
function homeMotion(kinds, I) {
  const was = HOMEWAS, wait = homeWait, enter = !was || homeEnter; homeWait = 0; homeEnter = false;
  HOMEWAS = Object.fromEntries(kinds.map(k => [k, { key: I[k].key, n: I[k].n, pct: I[k].pct, q: I[k].q[0] }]));
  if (!ms(1)) return;
  kinds.forEach((k, i) => {
    const f = main.querySelector(`.fa.${k}`), x = I[k], o = was?.[k], same = o?.key === x.key, pile = same && x.pct > o.pct, anew = !same || (enter && !pile);
    const from = anew ? 0 : o.pct, d = wait || (enter ? 90 + i * 70 : 0);
    const $ = s => f.querySelector(s), ani = (el, k, t, delay = 0) => el?.animate?.(k, { duration: t, delay, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    if (enter && !wait) ani(f, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], 320, i * 70);
    if (from !== x.pct) {
      ani($('.fl'), [{ height: `${from}%` }, { height: `${x.pct}%` }], 600, d);
      const num = $('[data-n]'), a = anew ? 0 : o.n;
      if (num) { num.textContent = a; for (let j = 1; j <= 12; j++) setTimeout(() => { num.textContent = Math.round(a + (x.n - a) * j / 12); }, d + j * 40); }
      if (pile) {
        Object.assign($('.nw').style, { bottom: `${from}%`, height: `${x.pct - from}%` });
        ani($('.nw'), [{ opacity: 1, transform: 'scaleY(0)' }, { opacity: 1, transform: 'none', offset: .4 }, { opacity: 1, transform: 'none', offset: .7 }, { opacity: 0, transform: 'none' }], 1400, d);
        $('.pp').textContent = `＋${x.n - a}`;
        ani($('.pp'), [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none', offset: .2 }, { opacity: 1, transform: 'none', offset: .75 }, { opacity: 0, transform: 'translateY(-14px)' }], 1500, d);
      }
    }
    if (enter || o?.q !== x.q[0]) ani($('.cd'), [{ transform: 'translateY(90px)' }, { transform: 'translateY(-12px)', offset: .7 }, { transform: 'none' }], 420, enter && !wait ? 200 + i * 110 : d + 300);
  });
}
// 今の画面の写し。新しい画面の上に重ねて、消すか縮める
function shade() {
  const s = document.createElement('div'), app = document.querySelector('.app'), r = app.getBoundingClientRect(), a = app.cloneNode(true), bar = document.getElementById('tabbar');
  s.className = 'shade'; s.setAttribute('aria-hidden', 'true'); s.inert = true;
  Object.assign(a.style, { position: 'absolute', margin: 0, left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, paddingTop: getComputedStyle(app).paddingTop });
  a.querySelector('.app-brand').style.display = getComputedStyle(app.querySelector('.app-brand')).display;
  s.append(a);
  if (!document.body.classList.contains('drilling')) { const b = bar.cloneNode(true); b.style.setProperty('display', 'block', 'important'); s.append(b); }
  s.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  document.body.append(s);
  return s;
}
const gone = (s, t) => setTimeout(() => s.remove(), t);
// 押したとき：のぞいていたカードが持ち上がり、1枚目の場所まで動く。先に測り、画面を替えたあとで返した関数を呼ぶ
function homeLift(face) {
  const card = face.querySelector('.cd'), word = card?.firstElementChild;
  if (!ms(1) || !card?.animate) return null;
  const c = card.getBoundingClientRect(), f = face.getBoundingClientRect(), w = word.getBoundingClientRect(), size = parseFloat(getComputedStyle(word).fontSize), s = shade();
  s.querySelector(`.fa.${face.dataset.k} .cd`).style.visibility = 'hidden';
  return () => {
    const box = main.querySelector('.fc,.q'), t = box?.querySelector('.big,.sent');
    s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, delay: 80, fill: 'both' }); gone(s, 330);
    if (!t) return;
    const B = box.getBoundingClientRect(), T = t.getBoundingClientRect(), z = size / parseFloat(getComputedStyle(t).fontSize) || 1;
    const wx = w.left + w.width / 2, wy = w.top + w.height / 2, tx = T.left + T.width / 2, ty = T.top + T.height / 2, pos = v => `${Math.max(0, v)}px`;
    const clip = `inset(${pos((c.top - wy) / z + ty - B.top)} ${pos(B.right - (c.right - wx) / z - tx)} ${pos(B.bottom - (Math.min(c.bottom, f.bottom) - wy) / z - ty)} ${pos((c.left - wx) / z + tx - B.left)} round 22px)`;
    const at = y => `translate(${wx - tx}px,${wy - ty - y}px) scale(${z})`, top = box.closest('.deck') || box;
    box.classList.remove('qin'); box.style.transformOrigin = `${tx - B.left}px ${ty - B.top}px`; top.style.zIndex = 16; if (top === box) box.style.position = 'relative';
    box.animate([{ transform: at(0), clipPath: clip }, { transform: at(34), clipPath: clip, offset: .32 }, { transform: 'none', clipPath: 'inset(0px 0px 0px 0px round 22px)' }], { duration: 440, easing: 'cubic-bezier(.2,.8,.2,1)' });
    setTimeout(() => { top.style.zIndex = ''; box.style.transformOrigin = ''; if (top === box) box.style.position = ''; }, 460);
  };
}
// 学習から戻ったとき：見ていた画面が、押した面まで縮む
function homeShrink(s, k) {
  const f = main.querySelector(`.fa.${k}`), r = f?.getBoundingClientRect();
  if (!r || !s.animate) return s.remove();
  const to = `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 26px)`;
  s.animate([{ clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 }, { clipPath: to, opacity: 1, offset: .75 }, { clipPath: to, opacity: 0 }], { duration: 400, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
  gone(s, 400);
}
const modeName = m => MODES.find(x => x.k === m)?.name || m;


const segBar = (c,total) => `<span class="segbar"><i class="k" style="width:${total?c.k/total*100:0}%"></i><i class="c" style="width:${total?c.c/total*100:0}%"></i></span>`;
const LSAT = {}; // 聞き流しで開いている§
function renderListenHome() {
  if (cleanup) { cleanup(); cleanup = null; }
  const cs = BLOCKS.map((_, i) => counts(blockIds(i))), next = cs.findIndex(c => c.n + c.l > 0), c = counts(allIds());
  // 途中まで聞いた§があればそこ、なければ続きの§を開いておく
  const half = BLOCKS.findIndex((_, i) => S.load(listenKey({ type: 'block', n: i, k: K }), 0) > 0 && cs[i].k < BLOCKS[i].length);
  const at = LSAT[K] ?? half, open = cs[at] && cs[at].k < BLOCKS[at].length ? at : next;
  const tile = (act, label, n) => `<button data-act="${act}" ${n ? '' : 'disabled'}><b>${n}</b><span>${label}</span></button>`;
  main.innerHTML = `<div class="sechead lhead"><button class="back" data-act="back" aria-label="戻る">←</button><h1>聞き流し</h1></div>
    ${DS.i.items.length ? `<div class="lseg" role="group" aria-label="種類" style="--n:2;--i:${K === 'i' ? 1 : 0}"><i></i>${['w', 'i'].map(k => `<button data-act="listenkind" data-k="${k}" aria-pressed="${K === k}">${KN[k]}</button>`).join('')}</div>` : ''}
    <div class="ltiles">${tile('listencheck', 'チェック', c.c)}${tile('listenunlearned', '未学習', c.n + c.l)}${tile('listenall', '全部', WORDS.length)}</div>
    <div class="blkgrid railed">${secRows(cs, next)}</div>`;
  LSAT[K] = null;
  if (open >= 0) secOpen(open);
  cleanup = sectionRail(BLOCKS.length, Math.max(0, open), n => { if (LSAT[K] !== n) secToggle(n); });
}

/* ---------- セクション一覧・モード選択 ---------- */
const EASE = 'cubic-bezier(.2,.8,.2,1)', OKMARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const SECAT = {}; // 一覧で開いている§
const SECWAS = {}; // 前に見たときの覚えた語数。学習から戻ったとき、増えた分だけバーを伸ばす
const secRows = (cs, next) => BLOCKS.map((b, i) => { const { k, c } = cs[i], len = b.length;
      return `<div class="secrow${i === next ? ' next' : ''}"><button class="sech" data-act="sec" data-n="${i}" aria-expanded="false" aria-label="§${i + 1} ${k === len ? '全部覚えた' : `覚えた${k}語 チェック${c}語`}${i === next ? '（続き）' : ''}"><b>§${i + 1}</b><span class="ex">${esc(b.slice(0, 4).map(w => w.word).join('、'))}</span><small>${k === len ? OKMARK : k || c ? `${k}語` : ''}</small><span class="secbar"><i class="k" style="width:${k / len * 100}%"></i><i class="c" style="width:${c / len * 100}%"></i></span></button></div>`; }).join('');
function renderBlocks() {
  const cs = BLOCKS.map((_, i) => counts(blockIds(i))), next = cs.findIndex(c => c.n + c.l > 0), was = SECWAS[K] && cs.map((_, i) => SECWAS[K][i] ?? 0);
  SECWAS[K] = cs.map(c => c.k);
  const at = SECAT[K] ?? homeNext()?.scope.n, open = cs[at] && cs[at].n + cs[at].l > 0 ? at : next;
  main.innerHTML = `<div class="sechead"><h1>${KN[K]}</h1><span><b>${cs.reduce((a, c) => a + c.k, 0)}</b> / ${WORDS.length}語</span></div><div class="blkgrid railed">` + secRows(cs, next) + `</div>`;
  SECAT[K] = null;
  if (open >= 0) secOpen(open);
  cleanup = sectionRail(BLOCKS.length, Math.max(0, open), n => { if (SECAT[K] !== n) secToggle(n); });
  if (!ms(1)) return;
  main.querySelectorAll('.secrow').forEach((r, i) => {
    const { k, c } = cs[i], len = BLOCKS[i].length, wait = was ? 380 : 60 + i * 40, o = { duration: was ? 700 : 420, delay: wait, easing: EASE, fill: 'backwards' };
    if (was ? k <= was[i] : !(k || c) || i > 14) return;
    r.querySelector('.k').animate?.([{ width: `${was ? was[i] / len * 100 : 0}%` }, { width: `${k / len * 100}%` }], o);
    if (was) secPlus(r, k - was[i], wait);
  });
}
// 行の下に、やり方と「始める」を出す。同じ§をもう一度押すと閉じる
function secOpen(n) {
  const ear = view.v === 'listenhome', AT = ear ? LSAT : SECAT, old = main.querySelector('.secrow.open'), was = AT[K];
  if (old) { old.classList.remove('open'); old.querySelector('.secpan').remove(); old.querySelector('.sech').setAttribute('aria-expanded', false); }
  AT[K] = was === n ? null : n;
  if (was === n) return null;
  const row = main.querySelectorAll('.secrow')[n], sc = { type: 'block', n, k: K }, c = counts(blockIds(n)), pan = document.createElement('div');
  row.classList.add('open'); row.querySelector('.sech').setAttribute('aria-expanded', true); pan.className = 'secpan';
  if (ear) { // 聞き流しは、押すとすぐ流せるボタン1つ
    pan.innerHTML = `<button class="secgo" data-act="listenblock" data-n="${n}"><b>${S.load(listenKey(sc), 0) && !S.load('listenpref', {}).random ? '続きから聞く' : `${BLOCKS[n].length}語を聞く`}</b>${PLAY}</button>`;
    row.append(pan);
    return row;
  }
  pan.innerHTML = c.n + c.l + c.c ? `<div class="secms" role="group" aria-label="やり方">${MODES.map(m => `<button data-act="secmode" data-n="${n}" data-m="${m.k}" aria-label="${m.name}">${m.icon}<span>${m.tab}</span></button>`).join('')}</div>
    <button class="secgo" data-act="secgo" data-n="${n}"><b></b>${PLAY}</button><button class="secmore" data-act="block" data-n="${n}">お手本と説明を見る</button>`
    : `<p>全部覚えました</p><button class="secmore" data-act="listblock" data-n="${n}">一覧で見直す</button>`;
  row.append(pan);
  if (c.n + c.l + c.c) secMode(n, openMode(sc));
  return row;
}
function secMode(n, m) {
  const pan = main.querySelector('.secpan'), sc = { type: 'block', n, k: K }, left = BLOCKS[n].length - counts(blockIds(n)).k, go = pan.querySelector('.secgo');
  pan.querySelectorAll('.secms button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m));
  go.dataset.m = m;
  go.querySelector('b').textContent = SESSIONS[sessKey(sc, m)] || m === 'listen' && S.load(listenKey(sc), 0) && !S.load('listenpref', {}).random ? '続きから始める' : m === 'listen' ? `${BLOCKS[n].length}語を聞く` : `${Math.min(S.getSettings().chunk, left)}語を始める`;
}
// 押した行は動かさず、まわりの行がよける。高さではなく位置だけを動かす
function secToggle(n) {
  const rows = [...main.querySelectorAll('.secrow')], top = r => r.getBoundingClientRect().top, was = rows.map(top), row = secOpen(n), at = row || rows[n];
  window.scrollBy(0, top(at) - was[n]);
  const over = at.getBoundingClientRect().bottom + 12 - document.getElementById('tabbar').getBoundingClientRect().top;
  if (row && over > 0) window.scrollBy(0, over);
  if (!ms(1)) return;
  rows.forEach((r, i) => { const y = top(r), d = was[i] - y; if (Math.abs(d) > 1 && Math.min(y, was[i]) < innerHeight && Math.max(y, was[i]) > -260) r.animate?.([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 300, easing: EASE }); });
  row?.querySelectorAll('.secms button,.secgo,.secmore,.secpan p').forEach((b, j) => b.animate?.([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 240, delay: 40 + j * 24, easing: EASE, fill: 'backwards' }));
}
// 開いている§が下のほうにあるときは、そこまで送っておく
function secNear() {
  const r = main.querySelector('.secrow.open')?.getBoundingClientRect();
  if (r && r.bottom > window.innerHeight * .7) window.scrollTo(0, r.top + window.scrollY - window.innerHeight * .3);
}
function secPlus(row, n, delay) {
  const p = document.createElement('em'); if (!p.animate) return;
  p.className = 'secplus'; p.setAttribute('aria-hidden', 'true'); p.textContent = `＋${n}`; row.append(p);
  p.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none', offset: .2 }, { opacity: 1, transform: 'none', offset: .75 }, { opacity: 0, transform: 'translateY(-10px)' }], { duration: 1500, delay, fill: 'both', easing: EASE });
  setTimeout(() => p.remove(), delay + 1550);
}
const clipTo = r => `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 18px)`, FULL = 'inset(0px 0px 0px 0px round 0px)';
// 押した行が、そのまま次の画面（問題か§の画面）に広がる。§の画面では、番号が見出しの場所まで動く
function secLift(row, run) {
  if (!ms(1) || !row.animate) return run();
  const num = row.querySelector('b'), r = row.getBoundingClientRect(), n = num.getBoundingClientRect(), size = parseFloat(getComputedStyle(num).fontSize), old = shade();
  run();
  const neu = shade(), app = neu.firstElementChild, h = main.querySelector('.pagehead h1'), o = { duration: 360, easing: EASE, fill: 'both' };
  neu.animate([{ clipPath: clipTo(r) }, { clipPath: FULL }], o);
  app.animate([{ opacity: 0 }, { opacity: 0, offset: .25 }, { opacity: 1, offset: .8 }, { opacity: 1 }], { duration: 360, fill: 'both' });
  gone(old, 370); gone(neu, 370);
  if (!h || view.listen) return;
  const t = h.getBoundingClientRect(), z = parseFloat(getComputedStyle(h).fontSize), f = document.createElement('b');
  f.className = 'secfly'; f.textContent = num.textContent; Object.assign(f.style, { left: `${t.left}px`, top: `${t.top}px`, fontSize: `${z}px`, lineHeight: `${t.height}px` });
  neu.append(f); app.querySelector('.pagehead h1').style.visibility = 'hidden';
  f.animate([{ transform: `translate(${n.left - t.left}px,${n.top + n.height / 2 - t.top - t.height / 2}px) scale(${size / z})` }, { transform: 'none' }], o);
}
// 戻ったとき：見ていた画面が、押した行まで縮む
function secShrink(s, n) {
  const r = main.querySelectorAll('.secrow')[n]?.getBoundingClientRect();
  if (!r || !s.animate || r.bottom < 0 || r.top > innerHeight) return s.remove();
  s.animate([{ clipPath: FULL, opacity: 1 }, { clipPath: clipTo(r), opacity: 1, offset: .8 }, { clipPath: clipTo(r), opacity: 0 }], { duration: 360, easing: EASE, fill: 'both' });
  gone(s, 360);
}
// 画面の右に固定した番号バー。同じ高さの段に 1・10・20… と並べ、なぞると、その§が画面の中ほどに来る。
function sectionRail(total, first, done) {
  const grid = main.querySelector('.blkgrid'), cells = [...grid.children];
  const rail = document.createElement('div'), bub = document.createElement('div');
  rail.className = 'rail'; rail.tabIndex = 0; rail.setAttribute('role', 'slider'); rail.setAttribute('aria-label', 'セクション番号'); rail.setAttribute('aria-orientation', 'vertical');
  rail.setAttribute('aria-valuemin', 1); rail.setAttribute('aria-valuemax', total);
  bub.className = 'railbub'; bub.setAttribute('aria-hidden', 'true');
  main.append(rail, bub); document.body.classList.add('railon');
  let n = first, on = false, labels = [], marks = [1, total];
  const aria = () => { rail.setAttribute('aria-valuenow', n + 1); rail.setAttribute('aria-valuetext', `§${n + 1}`); };
  const layout = () => {
    rail.style.top = `${grid.getBoundingClientRect().top + window.scrollY}px`;
    const h = rail.clientHeight, base = total > 40 ? 10 : 5, step = [base, base * 2, base * 4].find(k => h / (total / k + 1) >= 24) || total;
    marks = [1]; for (let k = step; k < total; k += step) marks.push(k);
    if (total > 1) marks.push(total);
    rail.replaceChildren(); labels = marks.map((k, i) => {
      const row = document.createElement('span'), el = document.createElement('i'); el.textContent = k; row.append(el); rail.append(row);
      return { el, y: (i + .5) / marks.length * h };
    });
  };
  // 段の真ん中がその数字ちょうど。段と段の間は、あいだの§を等分する。
  const pick = f => { const p = Math.max(0, Math.min(marks.length - 1, f * marks.length - .5)), i = Math.floor(p), a = marks[i], b = marks[i + 1] ?? a; return Math.round(a + (b - a) * (p - i)) - 1; };
  const swell = y => labels.forEach(l => { const f = y === null ? 0 : Math.max(0, 1 - Math.abs(l.y - y) / 80); move(l.el, { transform: `translateX(${-f * 26}px) scale(${1 + f * .5})`, color: f > .5 ? 'var(--navy)' : '' }, y === null ? 220 : 60); });
  const show = m => {
    cells[n].classList.remove('hit'); n = Math.max(0, Math.min(total - 1, m)); cells[n].classList.add('hit'); aria();
    bub.textContent = `§${n + 1}`;
    const r = cells[n].getBoundingClientRect(); window.scrollTo(0, Math.max(0, r.top + window.scrollY - window.innerHeight * .42));
  };
  const at = e => {
    const r = rail.getBoundingClientRect(), y = Math.max(0, Math.min(r.height - 1, e.clientY - r.top));
    show(pick(y / r.height)); swell(y); bub.style.top = `${r.top + y}px`;
  };
  rail.addEventListener('pointerdown', e => { if (e.isPrimary === false || e.button > 0) return; on = true; try { rail.setPointerCapture(e.pointerId); } catch {} at(e); bub.classList.add('on'); });
  rail.addEventListener('pointermove', e => { if (on) at(e); });
  const up = () => { if (!on) return; on = false; swell(null); bub.classList.remove('on'); bump(cells[n]); done(n); };
  rail.addEventListener('pointerup', up); rail.addEventListener('pointercancel', up);
  rail.addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 10, PageUp: -10 }[e.key]; if (d) { e.preventDefault(); show(n + d); } });
  aria(); layout();
  window.addEventListener('resize', layout);
  document.fonts?.ready.then(() => { if (rail.isConnected) layout(); });
  return () => { window.removeEventListener('resize', layout); document.body.classList.remove('railon'); };
}
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const fi = d => `<svg class="fi" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const FI = { play: fi('<path d="M7 4.5v15L19.5 12z"/>'), spk: fi('<path d="M3 9v6h4l6 5.5v-17L7 9z"/><path class="w" d="M16 9a4 4 0 0 1 0 6M18.5 6a8 8 0 0 1 0 12"/>') };
const MODES = [
  { k: 'flash', name: 'フラッシュカード（英→日）', tab: '英→日', desc: '英語を見て、意味を思い出します。分かったら右、まだなら左へ払います。', descTap: '英語を見て、意味を思い出します。分かったら「覚えた」、まだなら「チェック」を押します。', icon: icon('<rect x="3" y="5" width="18" height="14" rx="3"/><text x="12" y="16">A</text>') },
  { k: 'flashJE', name: 'フラッシュカード（日→英）', tab: '日→英', desc: '意味を見て、英語を思い出します。少し難しめです。', icon: icon('<rect x="3" y="5" width="18" height="14" rx="3"/><text x="12" y="16">あ</text>') },
  { k: 'quiz', name: '4択クイズ', tab: '4択', desc: '正しいものを4つから選びます。英→日も日→英もできたら「覚えた」になります。', icon: icon('<path d="M10 5h10M10 10h10M10 15h10M10 20h10M5 5h.01M5 15h.01M5 20h.01"/><circle cx="5" cy="10" r="1.6"/>') },
  { k: 'cloze', name: '例文穴埋め4択', tab: '例文', desc: '例文の空所に入る語を選びます。使い方も身につきます。', icon: icon('<path d="M3 7h18M3 17h3M18 17h3"/><rect x="8" y="13" width="8" height="7" rx="1.5"/>') },
  { k: 'listen', name: '聞き流し', tab: '聞く', desc: '英語と日本語が順に流れます。画面を見なくても進みます。', icon: icon('<path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/>') },
];
function renderModes() {
  const sc = view.v === 'check' ? { type: 'check', k: K } : { type: 'block', n: view.n, k: K };
  const ids = scopeIds(sc); const c = counts(ids);
  const n = Math.min(S.getSettings().chunk, sc.type === 'check' ? c.c : ids.length - c.k);
  let h = `<div class="pagehead"><button class="back" data-act="back" aria-label="戻る">←</button><h1>${scopeLabel(sc)}</h1></div>`;
  if (sc.type === 'block') h += `${bar(c.k / ids.length * 100, 'k')}<p class="hint" style="margin:6px 0">覚えた率 ${Math.round(c.k/ids.length*100)}%（覚えた ${c.k}・チェック ${c.c}・未学習 ${c.n+c.l}）</p>`;
  if (!n) h += `<div class="card empty">${sc.type === 'check' ? nil(`チェックした${KN[K]}はゼロ`, `分からない${KN[K]}はここに集まるよ`, `<button class="btn" data-act="home">${KN[K]}を学習する</button>`) : nil('全部「覚えた」です', 'このセクションは一覧で見直せます')}</div>`;
  else {
    h += `<div class="dm" data-act="demo" aria-hidden="true"><div class="dm-in"></div></div>
      <div class="st-pick pics dm-pick" role="group" aria-label="やり方" style="--n:${MODES.length}"><i aria-hidden="true"></i>${MODES.map(m => { const on = SESSIONS[sessKey(sc, m.k)]; return `<button data-act="mode" data-m="${m.k}" aria-label="${m.name}${on ? '（途中）' : ''}">${m.icon}<span>${m.tab}</span></button>`; }).join('')}</div>
      <div class="dm-tx"><div><b></b><button class="dm-cap" data-act="demo"></button></div><p class="hint" aria-live="polite"></p></div><button class="cta primary" data-act="start"><b></b><span></span><i aria-hidden="true">${FI.play}</i></button>`;
  }
  if (sc.type === 'block') h += `<div class="btnrow" style="margin-top:10px"><button class="btn" data-act="listblock" data-n="${sc.n}">このセクションだけ一覧で見る</button></div>`;
  if (n) h += `<p class="hint" style="margin-top:8px">途中で閉じても続きから再開できます。1回の語数は設定で変更できます。</p>`;
  main.innerHTML = h;
  if (n) bindModes(sc, n);
}
// はじめに選んでおくやり方。途中のものがあればそれを、なければ前に選んだものを（聞き流しは途中を残さないので、前に選んだままにする）
function openMode(sc) {
  const open = MODES.map(m => m.k).filter(k => SESSIONS[sessKey(sc, k)]).sort((a, b) => (SESSIONS[sessKey(sc, b)].at || 0) - (SESSIONS[sessKey(sc, a)].at || 0))[0];
  const last = S.load('lastMode', ''), k = last === 'listen' ? last : open || last;
  return MODES.some(m => m.k === k) ? k : MODES[0].k;
}
// やり方の選択とお手本。お手本が自動で動くのは、そのやり方を最後まで見るか始めるまで。あとは押したときだけ。
function bindModes(sc, n) {
  const $ = s => main.querySelector(s), cap = $('.dm-cap'), tabs = $('.dm-pick'), go = $('[data-act=start]');
  const rest = pickChunk(sc, 'listen'), ws = demoWords(rest.map(id => BY[id]), sc.type === 'block' ? BLOCKS[sc.n] : [], WORDS);
  const seen = S.load('demoSeen', []), see = k => { if (!seen.includes(k)) { seen.push(k); S.save('demoSeen', seen); } };
  let k = openMode(sc), playing = false, stopDemo = null;
  const show = play => {
    stopDemo?.(); playing = play && !!ms(1);
    stopDemo = demo($('.dm-in'), k, ws, playing, () => { see(k); show(false); });
    cap.hidden = !ms(1); cap.innerHTML = playing ? '止める' : `${FI.play}お手本`;
    cap.setAttribute('aria-label', `${modeName(k)}のお手本${playing ? 'を止める' : 'を見る'}`);
  };
  const choose = () => {
    const at = MODES.findIndex(m => m.k === k), m = MODES[at], ss = SESSIONS[sessKey(sc, k)];
    const pos = k === 'listen' && !S.load('listenpref', {}).random ? listenPos(sc, rest) : 0;
    tabs.classList.toggle('left', at < +tabs.style.getPropertyValue('--i')); tabs.style.setProperty('--i', at);
    tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === k));
    $('.dm-tx b').textContent = m.name; $('.dm-tx p').textContent = (!S.getSettings().flick && m.descTap) || m.desc;
    go.dataset.mode = k; go.querySelector('b').textContent = ss || pos ? '続きから始める' : k === 'listen' ? `${rest.length}語を聞き始める` : `${n}語を始める`;
    const sub = ss ? `${ss.queue.length}${k === 'quiz' ? '問' : '語'}のうち${ss.idx}${k === 'quiz' ? '問' : '語'}まで終わりました` : pos ? `${rest.length}語のうち${pos + 1}語目から` : k === 'quiz' ? `英→日と日→英で${n * 2}問` : '';
    go.querySelector('span').textContent = sub; go.querySelector('span').hidden = !sub;
    show(!seen.includes(k));
  };
  view.pickMode = x => { if (x === k) return; k = x; S.save('lastMode', k); choose(); };
  view.toggleDemo = () => { if (playing) see(k); show(!playing); };
  view.startMode = () => { see(k); S.save('lastMode', k); };
  cleanup = () => { stopDemo?.(); view.pickMode = view.toggleDemo = view.startMode = null; };
  choose();
}

/* ---------- 単語一覧 ---------- */
function filtered() {
  const norm = s => tidy(s).toLowerCase(), q = norm(listState.q.trim());
  const f = q ? 'all' : listState.f; // 検索は、どの箱の単語も探す
  let ws = listState.blk === 'all' ? WORDS : BLOCKS[+listState.blk];
  return ws.filter(w => {
    const s = S.stateOf(w.id);
    if (f === 'n' && s && s !== 'l') return false;
    if (['c', 'k'].includes(f) && s !== f) return false;
    if (f === 'custom' && !w.custom) return false;
    if (!q && listState.hideKnown && ['all', 'custom'].includes(f) && s === 'k') return false;
    return !q || norm(w.word).includes(q) || norm(w.meaning).includes(q);
  });
}
// 行は払って仕分ける（右＝覚えた／左＝チェック）。押すと同じ操作のボタンが開く。
function swRow(w, act, mark = '', sub = '') {
  const s = S.stateOf(w.id), id = w.id;
  return `<li class="row sw" data-id="${id}"><div class="under" aria-hidden="true"><span>覚えた</span><span>チェック</span></div>
  <div class="over"><button class="main" data-act="rowopen" aria-expanded="false"><span class="w">${mark}${esc(w.word)} <span class="st">${stTag(s)}</span></span><span class="m">${esc(w.meaning)}</span>${sub}</button>
  <button class="spk" data-act="speak" data-id="${id}" aria-label="${esc(w.word)}を聞く">${FI.spk}</button><button class="more" data-act="detail" data-id="${id}" aria-label="${esc(w.word)}の詳細">›</button></div>
  <div class="fold"><div><div class="two"><button class="btn ng" data-act="${act}" data-s="c" data-id="${id}" aria-pressed="${s === 'c'}">チェック</button><button class="btn ok" data-act="${act}" data-s="k" data-id="${id}" aria-pressed="${s === 'k'}">覚えた</button></div></div></div></li>`;
}
const stTag = s => s === 'c' ? '<span class="tag c">チェック</span>' : s === 'k' ? '<span class="tag k">覚えた</span>' : '';
const LI = {
  search: icon('<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>'), tune: icon('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  spk: icon('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>'), down: icon('<path d="m7 10 5 5 5-5"/>'), x: icon('<path d="M7 7l10 10M17 7 7 17"/>'),
  grip: icon('<path d="M6 9h12M6 13h12"/>'), n: icon('<circle cx="12" cy="12" r="7"/>'), c: icon('<path d="M7 4.5h10v15l-5-4-5 4z"/>'), k: icon('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
};
const BOX = { n: 'まだ', c: 'チェック', k: '覚えた' };
const mTag = s => (s === 'c' || s === 'k' ? `<span class="mtag ${s}">${LI[s]}${BOX[s]}</span>` : '');
// 一覧の行。色は、覚えた＝緑、チェック＝赤だけ。形でも見分ける
const rowHtml = w => {
  const s = S.stateOf(w.id), id = w.id, b = (v, t, label) => `<button class="tog ${v}" data-act="mark" data-s="${v}" data-id="${id}" aria-pressed="${s === v}" aria-label="${esc(w.word)}を${label}">${t}</button>`;
  return `<li class="row sw lr" data-id="${id}"><div class="under" aria-hidden="true"><span>${LI.k}覚えた</span><span>チェック${LI.c}</span></div>
  <div class="over"><button class="main" data-act="rowopen"><span class="w">${esc(w.word)}<span class="st">${mTag(s)}</span></span><span class="m">${esc(w.meaning)}</span></button>
  <button class="spk" data-act="speak" data-id="${id}" aria-label="${esc(w.word)}を聞く">${LI.spk}</button>${b('k', '✓', '覚えた')}${b('c', '⚑', 'チェック')}</div></li>`;
};
function foldRow(li, open) {
  const f = li.querySelector('.fold'); if (!f || f.classList.contains('open') === open) return;
  f.classList.toggle('open', open); li.querySelector('.main').setAttribute('aria-expanded', open);
  put(f, { gridTemplateRows: open ? '0fr' : '1fr' }); move(f, { gridTemplateRows: open ? '1fr' : '0fr' }, 200);
}
// 行の表示だけを今の状態に合わせる（一覧は作り直さない）
function syncRow(li) {
  const s = S.stateOf(li.dataset.id);
  li.querySelector('.st').innerHTML = (li.classList.contains('lr') ? mTag : stTag)(s);
  li.querySelectorAll('[data-s]').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === s));
}
function bindRows(root, onMark) {
  swipe(root, {
    off: () => !S.getSettings().flick,
    pick: e => { const o = e.target.closest('.over'); return o && !o.closest('.row').dataset.out ? o : null; },
    drag: (o, dx) => { o.closest('.row').classList.add('lift'); put(o, { transform: `translateX(${dx}px)` }); o.previousElementSibling.className = `under ${dx > 0 ? 'k' : 'c'}${Math.abs(dx) > 80 ? ' go' : ''}`; },
    end: (o, dir) => {
      const li = o.closest('.row');
      if (dir) { o.previousElementSibling.className = `under go ${dir > 0 ? 'k' : 'c'}`; onMark(li, dir > 0 ? 'k' : 'c', dir); }
      else { move(o, { transform: 'none' }, 240); setTimeout(() => li.classList.remove('lift'), ms(240)); }
    },
  });
}
// 一覧の1語を s にする。dir は払った向き（ボタンなら 0）
function markRow(li, s, dir = 0) {
  const id = li.dataset.id, prev = S.stateOf(id), over = li.querySelector('.over');
  if (li.dataset.out) return;
  S.setState(id, s); syncCounts(); if (s !== prev) flyWord(li, s);
  if (filtered().some(w => w.id === id)) { // 今の絞り込みに残る行は、元の位置に戻して札だけ変える
    syncRow(li); move(over, { transform: 'none' }, 240); setTimeout(() => li.classList.remove('lift'), ms(240)); foldRow(li, false); if (s) bump(li.querySelector('.st'));
  } else {
    li.dataset.out = '1';
    move(over, { transform: `translateX(${(dir || (s === 'c' ? -1 : 1)) * 104}%)` }, dir || s ? 200 : 0);
    if (!dir && s) li.querySelector('.under').className = `under go ${s}`;
    setTimeout(() => { put(li, { height: `${li.offsetHeight}px` }); move(li, { height: '0px', borderBottomWidth: '0px' }, 200); setTimeout(() => { li.remove(); fillRows(); }, ms(200)); }, ms(180));
  }
  if (s !== prev) toast(`${BY[id].word}：${S.STATE_LABEL[s]}`, () => {
    S.setState(id, prev); if (view.v !== 'list') return;
    renderRows(); syncCounts();
    const back = document.querySelector(`#rows .row[data-id="${CSS.escape(id)}"]`);
    if (back) { const h = back.offsetHeight; put(back, { height: '0px' }); move(back, { height: `${h}px` }, 220); setTimeout(() => { back.style.height = back.style.transition = ''; }, ms(230)); }
  });
}
function syncCounts() {
  const c = boxCounts();
  main.querySelectorAll('[data-box]').forEach(b => {
    const e = b.querySelector('b'), v = String(c[b.dataset.box]); if (e.textContent === v) return;
    e.textContent = v; setTimeout(() => bump(b), ms(320));
  });
}
// 行が減ったぶんを下に足す
function fillRows() {
  const box = document.getElementById('rows'), ul = box?.querySelector('ul.rows'); if (!ul) return;
  const ws = filtered(); if (!ws.length && !ul.querySelector('.row')) return renderRows();
  const want = Math.min(listState.limit, ws.length);
  let have = ul.querySelectorAll('.row:not([data-out])').length;
  while (have < want) ul.insertAdjacentHTML('beforeend', rowHtml(ws[have++]));
  const m = box.querySelector('[data-act=more]');
  if (m) { if (ws.length > listState.limit) m.textContent = `もっと見る（残り${ws.length - listState.limit}語）`; else m.parentElement.remove(); }
}
function renderRows() {
  const ws = filtered();
  const box = document.getElementById('rows');
  box.innerHTML = ws.length ? `<ul class="rows">${ws.slice(0, listState.limit).map(rowHtml).join('')}</ul>` + (ws.length > listState.limit ? `<div class="btnrow" style="margin-top:10px"><button class="btn" data-act="more">もっと見る（残り${ws.length - listState.limit}語）</button></div>` : '') : `<div class="empty">${listState.q ? nil('見つかりません', '原形で検索してみてください', '<button class="btn" data-act="clearsearch">検索をクリア</button>') : listState.f === 'c' ? nil(`チェックした${KN[K]}はゼロ`, '左へ払うと、ここに入るよ', study()) : listState.f === 'k' ? nil(`覚えた${KN[K]}はまだゼロ`, '右へ払うと、ここに入るよ', study()) : listState.f === 'n' ? nil('この箱は空です', 'ここの分は全部分け終わったよ') : nil(`該当する${KN[K]}がありません`, '絞り込みを変えてみてね')}</div>`;
}
// 何もない時の画面
const nil = (title, text, button = '') => `<div class="nil"><svg class="nil-art" viewBox="0 0 160 120" width="170" height="128" aria-hidden="true" fill="none" stroke="var(--navy)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><circle cx="80" cy="60" r="52" fill="var(--navy-soft)" stroke="none"/><circle cx="72" cy="52" r="28" fill="var(--surface)"/><path d="M92 74l24 24" stroke-width="9"/><path d="M60 50h24M60 62h14" stroke-width="3"/></svg><b>${title}</b><p>${text}</p>${button}</div>`;
const study = () => `<button class="btn" data-act="home">${KN[K]}を学習する</button>`;
const BOXES = ['c', 'n', 'k'];
const EASE_OUT = 'cubic-bezier(.2,.8,.2,1)';
const play = (el, k, t, delay = 0) => { if (ms(1)) el?.animate?.(k, { duration: t, delay, easing: EASE_OUT, fill: 'backwards' }); };
const saveList = () => S.save('liststate', { ...listState, q: '', box: 1 });
const boxCounts = () => { const c = counts(listState.blk === 'all' ? allIds() : blockIds(+listState.blk)); return { n: c.n + c.l, c: c.c, k: c.k }; };
let sheetY = null; // シートの上の端。null は下にしまってある

function renderList() {
  if (!renderList._loaded) {
    const { hideMeaning, ...saved } = S.load('liststate', null) || {};
    if (!saved.box && saved.f === 'all') saved.f = 'n'; // 前の版の「すべて」は、箱に分けた表示から始める
    listState = { ...listState, ...saved }; renderList._loaded = true;
  }
  if (cleanup) { cleanup(); cleanup = null; }
  setKind(listState.k);
  if (listState.blk !== 'all' && !BLOCKS[+listState.blk]) listState.blk = 'all'; // 追加した単語を消すなどして、なくなった§
  const c = boxCounts(), at = BOXES.indexOf(listState.f), only = (k, t) => `<button data-act="listclear" data-k="${k}" aria-label="${t}をやめる">${t}${LI.x}</button>`;
  const conds = (listState.blk === 'all' ? '' : only('blk', `§${+listState.blk + 1}`)) + (at < 0 ? only('f', listState.f === 'custom' ? '自分で追加' : 'すべて') : '');
  main.innerHTML = `<h1 class="lname">英語一覧</h1><div class="lband"><div class="lq"><label>${LI.search}<input id="q" type="search" placeholder="英語・日本語で検索" aria-label="英語・日本語で検索" value="${esc(listState.q)}" autocomplete="off" autocapitalize="none" enterkeyhint="search"></label>
  <button class="lico" data-act="listsheet" aria-label="表示する単語を選ぶ">${LI.tune}</button></div>
  <div class="lbox${listState.q ? ' off' : ''}" role="group" aria-label="箱" style="--i:${at < 0 ? 1 : at}"><i${at < 0 ? ' hidden' : ''}></i>${BOXES.map(f => `<button data-act="listbox" data-box="${f}" aria-pressed="${listState.f === f}"><b>${c[f]}</b><span>${LI[f]}${BOX[f]}</span></button>`).join('')}</div>${conds ? `<div class="lcond">${conds}</div>` : ''}</div>
  <div id="rows"></div><div class="lcover" aria-hidden="true"></div><button class="lgrip" aria-label="意味を隠すシート">${LI.grip}<span></span></button>`;
  const q = document.getElementById('q');
  q.addEventListener('input', () => { listState.q = q.value; listState.limit = 50; main.querySelector('.lbox').classList.toggle('off', !!q.value.trim()); renderRows(); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') q.blur(); });
  bindRows(document.getElementById('rows'), markRow);
  renderRows(); bindCover();
  if (S.getSettings().flick && !S.load('swipeHint', false)) { S.save('swipeHint', true); setTimeout(swipeHint, 500); }
}
// はじめて開いたとき1回だけ、1行目が左右に少し動いて、払えることを見せる
function swipeHint() {
  const o = main.querySelector('.lr .over'); if (!o || view.v !== 'list' || !ms(1)) return;
  const u = o.previousElementSibling; let off = false;
  const go = (c, x) => { u.className = `under go ${c}`; play(o, [{ transform: 'none' }, { transform: `translateX(${x}px)` }, { transform: 'none' }], 620); };
  o.addEventListener('pointerdown', () => { off = true; o.getAnimations?.().forEach(a => a.cancel()); }, { once: true });
  go('k', 96); setTimeout(() => { if (!off) go('c', -96); }, 640); setTimeout(() => { if (!off) u.className = 'under'; }, 1280);
}
// 箱を切りかえる。一覧は選んだ箱の側から入る
function pickBox(f) {
  const a = BOXES.indexOf(listState.f), b = BOXES.indexOf(f), redraw = a < 0, dir = Math.sign(b - (a < 0 ? 1 : a));
  Object.assign(listState, { f, q: '', limit: 50 }); saveList();
  if (redraw) renderList();
  else {
    const t = main.querySelector('.lbox'); document.getElementById('q').value = ''; t.classList.remove('off'); t.style.setProperty('--i', b);
    t.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.box === f)); renderRows();
  }
  window.scrollTo(0, 0);
  // シートが出ているあいだは英語だけを動かす（行ごと動かすとシートの下にもぐる）
  if (dir) [...main.querySelectorAll(sheetY == null ? '.lr' : '.lr .w')].slice(0, 12).forEach((r, i) => play(r, [{ opacity: 0, transform: `translateX(${dir * 60}px)` }, { opacity: 1, transform: 'none' }], 240, i * 18));
}
// 払った単語が、その箱まで飛ぶ
function flyWord(li, s) {
  const to = main.querySelector(`[data-box="${s || 'n'}"]`), w = li.querySelector('.w'); if (!to || !ms(1) || !w.animate) return;
  const a = w.getBoundingClientRect(), b = to.getBoundingClientRect(), f = document.createElement('div');
  f.className = `lfly ${s || ''}`; f.setAttribute('aria-hidden', 'true'); f.textContent = BY[li.dataset.id].word; Object.assign(f.style, { left: `${a.left}px`, top: `${a.top}px` }); document.body.append(f);
  const r = f.getBoundingClientRect(), x = b.left + b.width / 2 - r.left - r.width / 2, y = b.top + b.height / 2 - r.top - r.height / 2, side = s === 'c' ? -60 : s === 'k' ? 60 : 0;
  f.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${x * .5 + side}px,${y * .35}px) scale(1.06)`, opacity: 1, offset: .45 }, { transform: `translate(${x}px,${y}px) scale(.35)`, opacity: .2 }], { duration: 420, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' });
  setTimeout(() => f.remove(), 420);
}
/* 意味を隠すシート。つまみを押すと上がりきり、もう一度で戻る。引けば指の位置で止まる。
   不透明な1枚で、英語（.w）だけがシートより上に重なる。払っている行（.lift）と、押して見た行（.peek）は行ごと上に出る */
function bindCover() {
  const cover = main.querySelector('.lcover'), grip = main.querySelector('.lgrip'), label = grip.querySelector('span');
  const park = () => document.getElementById('tabbar').getBoundingClientRect().top || window.innerHeight - 60;
  const top = () => main.querySelector('.lband').getBoundingClientRect().bottom + 46;
  let d = null, draggedAt = 0, timer = 0;
  const set = (y, t = 0) => {
    const was = sheetY; sheetY = y >= park() - 4 ? null : y; clearTimeout(timer);
    cover.style.visibility = 'visible';
    for (const e of [cover, grip]) (t ? move : put)(e, { translate: `0 ${y}px` }, t); // transform だと、押している間は button:active の !important に負けて飛ぶ
    if (sheetY == null) { timer = setTimeout(() => { cover.style.visibility = 'hidden'; }, ms(t)); main.querySelectorAll('.lr.peek').forEach(r => r.classList.remove('peek')); }
    if (was == null && sheetY != null) main.querySelectorAll('.lr .fold.open').forEach(f => foldRow(f.closest('.row'), false)); // シートの下に隠れて押せてしまわないように
    label.textContent = sheetY == null ? '意味を隠す' : '意味を出す'; grip.setAttribute('aria-pressed', sheetY != null);
  };
  grip.addEventListener('pointerdown', e => { d = { y: e.clientY, at: sheetY ?? park(), on: false }; try { grip.setPointerCapture(e.pointerId); } catch {} });
  grip.addEventListener('pointermove', e => { if (!d) return; const v = e.clientY - d.y; if (Math.abs(v) > 6) d.on = true; if (d.on) set(Math.max(top(), Math.min(park(), d.at + v))); });
  const up = () => { const k = d; d = null; if (!k?.on) return; draggedAt = Date.now(); if ((sheetY ?? park()) > park() - 60) set(park(), 220); };
  grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  grip.addEventListener('click', () => { if (Date.now() - draggedAt > 350) set(sheetY == null ? top() : park(), 420); });
  view.covered = li => sheetY != null && li.classList.contains('lr') && li.querySelector('.m').getBoundingClientRect().top > sheetY - 8;
  const fit = () => set(sheetY == null ? park() : Math.max(top(), Math.min(sheetY, park()))); fit(); window.addEventListener('resize', fit);
  cleanup = () => { window.removeEventListener('resize', fit); clearTimeout(timer); };
}
// 表示する単語を選ぶシート。押すとすぐ後ろの一覧に効く
function openListSheet() {
  const bg = document.createElement('div'); bg.className = 'sheetbg lsheet';
  const inBox = () => BOXES.includes(listState.f), num = f => (f === 'custom' ? WORDS.filter(w => w.custom).length : listState.blk === 'all' ? WORDS.length : BLOCKS[+listState.blk].length);
  const draw = () => {
    const how = [['n', '箱に分ける', inBox()], ['all', `すべて ${num('all')}`, listState.f === 'all'], ...(K === 'w' ? [['custom', `自分で追加 ${num('custom')}`, listState.f === 'custom']] : [])];
    bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="表示する単語を選ぶ" tabindex="-1"><i class="lbar" aria-hidden="true"></i>
    <div class="lseg" role="group" aria-label="種類" style="--n:2;--i:${K === 'i' ? 1 : 0}"><i></i>${['w', 'i'].map(k => `<button data-k="${k}" aria-pressed="${K === k}">${KN[k]}</button>`).join('')}</div>
    <div class="lhow" role="group" aria-label="見せ方">${how.map(([f, t, on]) => `<button data-f="${f}" aria-pressed="${on}">${t}</button>`).join('')}</div>
    <label class="lsec"><span>セクション</span><select id="blk"><option value="all">全部</option>${BLOCKS.map((_, i) => `<option value="${i}"${String(listState.blk) === String(i) ? ' selected' : ''}>${blockTitle(i)}</option>`).join('')}</select></label>
    ${inBox() ? '' : `<button class="st-sw" role="switch" aria-checked="${!!listState.hideKnown}" data-x="known"><span class="st-t">覚えた${KN[K]}を隠す</span><i aria-hidden="true"></i></button>`}
    ${K === 'w' ? `<details class="ladd"><summary>単語を追加${LI.down}</summary><div><input class="search" id="cw" placeholder="英単語" aria-label="英単語" autocapitalize="none"><input class="search" id="cm" placeholder="意味" aria-label="意味"><p class="hint" id="adderr" role="alert"></p><button class="btn" data-x="add">追加する</button></div></details>` : ''}
    ${K === 'w' && num('custom') ? '<button class="ldel" data-x="del">追加した単語を削除</button>' : ''}
    <button class="btn main" data-x="close">${filtered().length}語を見る</button></div>`;
    bg.querySelector('#blk').onchange = e => change({ blk: e.target.value });
  };
  const change = o => { Object.assign(listState, { limit: 50 }, o); saveList(); renderList(); draw(); };
  let closing = false;
  const close = () => {
    if (closing) return; closing = true; shown();
    const s = bg.querySelector('.sheet'); if (!ms(1) || !s.animate) return bg.remove();
    s.animate([{ transform: 'none' }, { transform: 'translateY(100%)' }], { duration: 200, easing: 'ease-in', fill: 'both' }); bg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'both' });
    setTimeout(() => bg.remove(), 220);
  };
  bg.addEventListener('click', e => {
    if (closing) return; // 閉じる動きのあいだに、もう一度「追加する」が押されないように
    if (e.target === bg) return close();
    const b = e.target.closest('button'); if (!b) return; const { k, f, x } = b.dataset;
    if (x === 'close') close();
    else if (x === 'add') { const err = bg.querySelector('#adderr'); err.textContent = ''; ACT.addcustom(); if (!err.textContent) close(); }
    else if (x === 'known') change({ hideKnown: !listState.hideKnown });
    else if (x === 'del') { bg.remove(); openDeleteSheet(); }
    else if (f) change({ f });
    else if (k && k !== K) { setKind(k); view.k = K; change({ k: K, f: 'n', blk: 'all', q: '' }); }
  });
  draw(); document.body.append(bg); shown();
  play(bg, [{ opacity: 0 }, { opacity: 1 }], 160); play(bg.querySelector('.sheet'), [{ transform: 'translateY(100%)' }, { transform: 'none' }], 320);
  bg.querySelector('.sheet').focus({ preventScroll: true });
}

// 自分で追加した単語をまとめて消す。学習記録は残すので、「元に戻す」で状態もそのまま戻る。
// 消した単語を含む途中の回は、その単語だけを抜く。戻り値は元に戻す関数。
function removeWords(ids) {
  const gone = new Set(ids), before = S.getCustom(), changed = [];
  if (!S.save('custom', before.filter(w => !gone.has(w.id)), true)) return null;
  for (const [key, ss] of Object.entries(SESSIONS)) {
    if (!ss.queue.some(q => gone.has(q.id))) continue;
    const queue = ss.queue.filter(q => !gone.has(q.id)), idx = ss.queue.slice(0, ss.idx).filter(q => !gone.has(q.id)).length;
    const next = idx < queue.length ? { ...ss, queue, idx, ids: ss.ids?.filter(x => !gone.has(x)), ans: ss.ans?.filter(a => !gone.has(a.id)) } : null;
    if (next) SESSIONS[key] = next; else delete SESSIONS[key];
    changed.push([key, ss, next]);
  }
  const result = RESULT?.ids.some(x => gone.has(x)) ? RESULT : null;
  if (result) RESULT = null;
  PLAN = {};
  const apply = items => { ids.forEach(id => delete BY[id]); DS.w.items = items; buildDS('w'); setKind(K); };
  apply(DS.w.items.filter(w => !gone.has(w.id)));
  saveSessions();
  return () => {
    const now = S.getCustom(), had = new Set(before.map(w => w.id));
    const list = before.filter(w => gone.has(w.id) || now.some(x => x.id === w.id)).concat(now.filter(w => !had.has(w.id)));
    if (!S.save('custom', list, true)) return false;
    for (const [key, old, next] of changed) if (SESSIONS[key] === (next ?? undefined)) SESSIONS[key] = old;
    if (result && !RESULT) RESULT = result;
    apply(DS.w.items.filter(w => !w.custom).concat(list));
    saveSessions();
    return true;
  };
}
// 消したあと、空になった絞り込みを外して一覧を作り直す
function redrawAfterRemove() {
  if (listState.f === 'custom' && !DS.w.items.some(w => w.custom)) listState.f = 'n';
  if (listState.blk !== 'all' && +listState.blk >= DS.w.blocks.length) listState.blk = 'all';
  saveList();
  if (view.v === 'list') { const y = window.scrollY; renderList(); window.scrollTo(0, y); }
}
function openDeleteSheet() {
  const words = DS.w.items.filter(w => w.custom).reverse(), picked = new Set();
  const bg = document.createElement('div'); bg.className = 'sheetbg lsheet';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="追加した単語を削除" tabindex="-1"><i class="lbar" aria-hidden="true"></i>
  <div class="ldhead"><b>追加した単語を削除</b><button data-x="all"></button></div>
  <ul class="ldlist">${words.map(w => `<li><label><input type="checkbox" value="${esc(w.id)}"><span><b>${esc(w.word)}</b><small>${esc(w.meaning)}</small></span></label></li>`).join('')}</ul>
  <div class="btnrow"><button class="btn" data-x="close">キャンセル</button><button class="btn main" data-x="del"></button></div></div>`;
  const sync = () => {
    bg.querySelector('[data-x=all]').textContent = picked.size === words.length ? '選択をやめる' : 'すべて選ぶ';
    const b = bg.querySelector('[data-x=del]'); b.disabled = !picked.size; b.textContent = picked.size ? `${picked.size}語を削除` : '削除';
  };
  bg.addEventListener('change', e => { picked[e.target.checked ? 'add' : 'delete'](e.target.value); sync(); });
  bg.addEventListener('click', e => {
    if (e.target === bg) return bg.remove();
    const x = e.target.closest('button')?.dataset.x;
    if (x === 'close') bg.remove();
    else if (x === 'all') {
      const on = picked.size !== words.length;
      bg.querySelectorAll('input').forEach(i => { i.checked = on; picked[on ? 'add' : 'delete'](i.value); }); sync();
    } else if (x === 'del' && picked.size) showConfirm(`${picked.size}語を削除しますか？`, '削除する', () => {
      const n = picked.size, undo = removeWords([...picked]);
      bg.remove();
      if (!undo) return showAlert('削除できませんでした。');
      redrawAfterRemove();
      toast(`${n}語を削除しました`, () => { if (undo()) redrawAfterRemove(); else showAlert('元に戻せませんでした。'); });
    });
  });
  sync(); document.body.append(bg); shown();
  play(bg, [{ opacity: 0 }, { opacity: 1 }], 160); play(bg.querySelector('.sheet'), [{ transform: 'translateY(100%)' }, { transform: 'none' }], 320);
  bg.querySelector('.sheet').focus({ preventScroll: true });
}

function openDetail(id, list = view.v === 'list' ? filtered() : WORDS) {
  const w = BY[id]; const s = S.stateOf(id);
  const bg = document.createElement('div'); bg.className = 'sheetbg';
  const at = w.form ? w.example.indexOf(w.form) : -1; // 例文での形（hung など）に印を付ける
  const ex = at < 0 ? esc(w.example) : `${esc(w.example.slice(0, at))}<mark>${esc(w.form)}</mark>${esc(w.example.slice(at + w.form.length))}`;
  const seg = (v, t) => `<button data-s="${v}" aria-pressed="${v ? s === v : !s || s === 'l'}">${t}</button>`;
  bg.innerHTML = `<div class="sheet detail wd" role="dialog" aria-modal="true" aria-label="${esc(w.word)}の詳細">
    <i class="grab" aria-hidden="true"></i>
    <h2 class="wd-word">${esc(w.word)}</h2>
    <p class="hint">${w.custom ? '<span class="tag">自分で追加</span>' : `${esc(w.ipa)}　${POS[w.pos]}　<span class="tag">${LV[w.level]}</span> §${Math.floor((w.id[0] === 'i' ? DS.i : DS.w).items.indexOf(w) / BLOCK_SIZE) + 1}`}</p>
    <button class="btn wd-say" data-s="speak">♪ 聞く</button>
    <div class="wd-box"><div class="lab">意味</div><div class="wd-mean">${esc(w.meaning)}</div></div>
    ${w.example ? `<div class="wd-box"><div class="lab">例文</div><div>${ex}</div><div class="hint">${esc(w.example_ja)}</div></div>` : ''}
    ${w.derived?.length ? `<div class="wd-box"><div class="lab">派生語・関連語</div>${w.derived.map(d => `<div>${esc(d)}</div>`).join('')}</div>` : ''}
    <div class="seg wd-seg" role="group" aria-label="状態">${seg('', '未学習')}${seg('k', '覚えた')}${seg('c', 'チェック')}</div>
    <div class="btnrow"><button class="btn" data-s="prev">← 前の単語</button><button class="btn" data-s="next">次の単語 →</button></div>
    ${w.custom ? '<button class="btn danger" data-s="delcustom">この単語を削除</button>' : ''}
    <button class="btn main" data-s="close">閉じる</button></div>`;
  document.body.appendChild(bg); shown();
  { const idx = list.findIndex(x => x.id === id);
    const pv=bg.querySelector('[data-s=prev]'), nx=bg.querySelector('[data-s=next]');
    if(pv) pv.disabled = idx<=0; if(nx) nx.disabled = idx<0||idx>=list.length-1;
  }
  const close = () => { bg.remove(); shown(); if (view.v === 'list') { syncCounts(); renderRows(); } else if (view.v === 'result') renderResult(); };
  const nav = dir => { const idx = list.findIndex(x => x.id === id); const nx = list[idx + dir]; if (nx) { bg.remove(); openDetail(nx.id, list); tapFree(); return true; } return false; };
  { // 左スワイプ=次の単語、右スワイプ=前の単語、下スワイプ=閉じる（ボタンも残す）
    const sheet = bg.querySelector('.sheet');
    const hint = document.createElement('p'); hint.className = 'hint'; hint.style.textAlign = 'center'; hint.style.marginTop = '8px';
    hint.textContent = '左右スワイプ：前後の単語　下スワイプ：閉じる';
    sheet.appendChild(hint);
    // 縦のスクロールはブラウザに任せる（指を離したあとも滑る）。ここで止めるのは、横の払いと、いちばん上からの下への引きだけ。
    let sx = 0, sy = 0, dx = 0, dy = 0, mode = '', swiped = false;
    sheet.addEventListener('touchstart', e => { const t = e.changedTouches[0]; sx = t.clientX; sy = t.clientY; dx = dy = 0; mode = e.target.closest('.seg') ? 'seg' : ''; swiped = false; sheet.style.transition = 'none'; }, { passive: true });
    sheet.addEventListener('touchmove', e => {
      if (mode === 'seg') return; // 状態の切り替えはなぞって選ぶので、前後の単語には移らない
      const t = e.changedTouches[0]; dx = t.clientX - sx; dy = t.clientY - sy;
      const atTop = sheet.scrollTop <= 0, fits = sheet.scrollHeight <= sheet.clientHeight + 1;
      if (!mode) {
        if (!e.cancelable) mode = 'scroll';
        else if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) mode = 'h';
        else if (dy > 12 && dy > Math.abs(dx) * 1.2 && atTop) mode = 'v';
        else if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx) && !(atTop && dy > 0)) mode = 'scroll';
        else { if (fits || (atTop && dy > 0 && dy >= Math.abs(dx))) e.preventDefault(); return; }
      }
      // 中身が画面に収まるときは、後ろの一覧が動かないように止める
      if (mode === 'scroll') { if (fits && e.cancelable) e.preventDefault(); return; }
      e.preventDefault(); swiped = true;
      sheet.style.transform = mode === 'h' ? `translateX(${dx}px)` : `translateY(${Math.max(0, dy)}px)`;
      sheet.style.opacity = String(Math.max(.55, 1 - Math.max(Math.abs(dx), dy) / 500));
    }, { passive: false });
    const end = () => {
      sheet.style.transition = 'transform .18s ease, opacity .18s ease';
      if (mode === 'h' && dx < -40 && nav(1)) return;
      if (mode === 'h' && dx > 40 && nav(-1)) return;
      if (mode === 'v' && dy > 90) { sheet.style.transform = 'translateY(100%)'; sheet.style.opacity = '0'; setTimeout(close, 160); return; }
      sheet.style.transform = ''; sheet.style.opacity = '';
    };
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', end);
    bg.addEventListener('click', e => { if (swiped) { e.stopPropagation(); e.preventDefault(); swiped = false; } }, true);
  }
  bg.addEventListener('click', e => {
    if (e.target === bg) return close();
    const b = e.target.closest('[data-s]'); if (!b) return;
    const v = b.dataset.s;
    if (v === 'close') close();
    else if (v === 'prev' || v === 'next') nav(v === 'next' ? 1 : -1);
    else if (v === 'delcustom') showConfirm('この単語を削除しますか？', '削除する', () => {
      if (!removeWords([id])) return showAlert('削除できませんでした。');
      bg.remove(); redrawAfterRemove(); if (view.v === 'result') renderResult();
    });
    else if (v === 'speak') speakWord(w);
    else { S.setState(id, v); bg.querySelectorAll('.wd-seg button').forEach(x => x.setAttribute('aria-pressed', x.dataset.s === v)); toast(v==='k'?'覚えたにしました':v==='c'?'チェックにしました':'未学習に戻しました'); }
  });
  speakAuto(w);
}

/* ---------- セッション ---------- */
function startSession(sc, mode, ids) {
  ids = ids || pickChunk(sc, mode);
  if (!ids.length) return;
  if (mode === 'listen') { go('drill', { listen: { sc, ids } }); return; }
  openSession(makeSession(sc, mode, ids));
}
function openSession(ss) { SESS = ss; SESSIONS[sessKey(ss.scope, ss.mode)] = ss; saveSessions(); go('drill'); }
function makeSession(sc, mode, ids) {
  let queue;
  if (mode === 'quiz') {
    const sh = shuffle(ids), half = Math.ceil(sh.length / 2), A = sh.slice(0, half), B = sh.slice(half);
    queue = [...shuffle([...A.map(id => ({ id, d: 'ej' })), ...B.map(id => ({ id, d: 'je' }))]), ...shuffle([...A.map(id => ({ id, d: 'je' })), ...B.map(id => ({ id, d: 'ej' }))])];
  } else queue = ids.map(id => ({ id, d: mode }));
  return { v: 1, mode, scope: sc, label: scopeLabel(sc), ids, queue, idx: 0, ans: [], ms: 0, at: Date.now() };
}

// 最後まで答えた回の結果を記録して、途中の回から外す
function commitSession(ss) {
  const by = {};
  ss.ans.forEach(a => { (by[a.id] ||= []).push(a); });
  ss.ids.forEach(id => {
    const a = by[id] || [];
    if (!a.length) return;
    const allOk = a.every(x => x.ok);
    if (ss.mode === 'quiz' || ss.mode === 'flash' || ss.mode === 'flashJE') S.setState(id, allOk ? 'k' : 'c');
    else if (!allOk) S.setState(id, 'c'); else S.touchLearning(id);
  });
  S.bumpSeen(ss.ids);
  delete SESSIONS[sessKey(ss.scope, ss.mode)];
  if (SESS === ss) SESS = null;
  saveSessions();
}
// 「結果を見る」を押さずに抜けた回・閉じた回
function settleSessions() {
  Object.values(SESSIONS).filter(s => s.queue?.length && s.idx >= s.queue.length && s.ids && s.ans && s.queue.every(q => BY[q.id])).forEach(commitSession);
}

function finishSession() {
  const ss = SESS;
  commitSession(ss);
  RESULT = { mode: ss.mode, scope: ss.scope, label: ss.label, ids: ss.ids, ans: ss.ans, ms: ss.ms, before: beforeCounts(ss) };
  go('result');
}

// この回を始める前の、セクションの覚えた数・チェック数（結果画面で「どれだけ進んだか」を見せるため）
function beforeCounts(ss) {
  if (ss.scope.type !== 'block' || !ss.mode.startsWith('flash')) return null;
  const was = {}; ss.ans.forEach(a => { if (a.prev !== undefined && !(a.id in was)) was[a.id] = a.prev; });
  const c = { k: 0, c: 0 }; scopeIds(ss.scope).forEach(id => { const s = was[id] ?? S.stateOf(id); if (s in c) c[s]++; });
  return c;
}

/* ---------- 演習 ---------- */
function renderDrill() {
  if (view.listen) return renderListen();
  const ss = SESS;
  if (!ss) return go('home', { noHist: true, fromPop: true });
  if (ss.idx >= ss.queue.length) return finishSession();
  if (ss.mode.startsWith('flash')) renderFlash(); else renderQuiz();
}
const drillTop = () => `<div class="drill-top"><button class="back" data-act="quit" style="min-height:36px" aria-label="中断">×</button>${bar(SESS.idx / SESS.queue.length * 100)}<span class="cnt">${SESS.idx + 1} / ${SESS.queue.length}</span></div>`;

// 穴埋めは専用の dc（意味は近いがその例文には入らない語・docs/CLOZE.md）。なければ日→英と同じ選び方
const clozeDistractors = w => (w.dc?.length === 3 ? w.dc : distractors(w, 'en'));
function distractors(w, kind) {
  const key = kind === 'ja' ? 'dj' : 'de', val = x => (kind === 'ja' ? x.meaning : x.word);
  const correct = val(w);
  let d = [...new Set((w[key] || []).filter(x => x && x !== correct && x.toLowerCase() !== w.word))];
  d = shuffle(d).slice(0, 3);
  const parts = s => String(s).split(/[、・]/).map(x => x.replace(/[〜～をにがはへとで（）()]/g, '').trim()).filter(Boolean);
  const mine = parts(w.meaning);
  const overlaps = r => parts(r.meaning).some(a => mine.some(b => a.includes(b) || b.includes(a)));
  d = d.filter(x => { const r = WORDS.find(y => val(y) === x); return !r || !overlaps(r); });
  const pool = shuffle(BYPOS[w.pos] || WORDS);
  for (const r of pool) { if (d.length >= 3) break; if (r.id !== w.id && val(r) !== correct && !d.includes(val(r)) && !overlaps(r)) d.push(val(r)); }
  return d;
}

// 4択の列。左から、できた問題・残りの問題。まちがえた問題は残りの最後に並び直す（斜線）。
const BEADS_MAX = 100;
function beadList(ss) {
  const done = ss.ans.filter(a => a.ok).map(() => 'ok');
  const lost = ss.ans.filter(a => !a.ok && !a.req).map(() => 'ng'); // この仕組みが入る前に始めた回の、出し直しのない誤答
  return [...lost, ...done, ...ss.queue.slice(ss.idx).map((q, i) => (q.again ? 'again' : '') + (i ? '' : ' cur'))];
}
const beadTop = () => {
  const l = beadList(SESS), left = SESS.queue.length - SESS.idx, done = l.length - left;
  return `<div class="drill-top"><button class="back" data-act="quit" style="min-height:36px" aria-label="中断">×</button><span class="hint" style="flex:1">全部できたら終わり</span><span class="cnt" id="left">のこり ${left}問</span></div>` +
    (l.length <= BEADS_MAX ? `<div class="beads${l.length > 40 ? ' many' : ''}" id="beads" role="progressbar" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${l.length}" aria-label="できた問題">${l.map(c => `<i class="${c}"></i>`).join('')}</div>` : `<div id="beads" class="beadbar">${bar(done / l.length * 100, 'k')}</div>`);
};
// 答えたあとの列の動き。ok なら緑に、まちがいなら列の最後へ跳ぶ
function moveBeads(ss, ok) {
  const row = document.getElementById('beads'), l = beadList(ss), left = ss.queue.length - ss.idx;
  document.getElementById('left').textContent = left ? `のこり ${left}問` : 'のこり 0問';
  if (l.length > BEADS_MAX) { const i = row.querySelector('i'); move(i, { width: `${(l.length - left) / l.length * 100}%` }, 260); return; }
  row.setAttribute('aria-valuenow', l.length - left);
  const all = [...row.children], x = row.querySelector('.cur'), was = all.map(b => b.getBoundingClientRect().left);
  if (!ok) row.append(x);
  [...row.children].forEach((b, i) => { b.className = l[i]; });
  if (ok) return bump(x);
  if (!ms(1)) return;
  all.forEach((b, i) => {
    const dx = was[i] - b.getBoundingClientRect().left;
    if (b === x) b.animate?.([{ transform: `translate(${dx}px,0)` }, { transform: `translate(${dx / 2}px,-14px) scale(1.25)`, offset: .5 }, { transform: 'none' }], { duration: 460, easing: 'ease-in-out' });
    else if (dx) b.animate?.([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 300, delay: 120, easing: 'ease-out', fill: 'backwards' });
  });
}

// 答えたあと、正解と解説が下の「次へ」の帯に隠れるときは、見えるところまで送る
function showFeedback() {
  const f = document.querySelector('#fb .fb').getBoundingClientRect(), over = f.bottom + 10 - document.getElementById('ab').getBoundingClientRect().top;
  if (over > 0) window.scrollBy({ top: Math.min(over, Math.max(0, f.top - 10)), behavior: ms(1) ? 'smooth' : 'auto' });
}

function renderQuiz() {
  view.quizSwipeCleanup?.(); view.quizSwipeCleanup = null;
  const ss = SESS, it = ss.queue[ss.idx], w = BY[it.id];
  let mode = ss.mode === 'quiz' ? it.d : ss.mode; // ej / je / cloze / audio
  if (mode === 'cloze' && !(w.form && w.example.includes(w.form))) mode = 'je'; // 例文がない語（自分で追加した語）は、意味から選ぶ
  const meaningChoices = mode === 'ej' || mode === 'audio';
  const correct = meaningChoices ? w.meaning : w.word;
  const choices = shuffle([correct, ...(mode === 'cloze' ? clozeDistractors(w) : distractors(w, meaningChoices ? 'ja' : 'en'))]);
  let q = '';
  if (mode === 'ej') q = `<div class="dirlbl">英語 → 日本語</div><div class="big${w.word.length > 16 ? ' long' : ''}">${esc(w.word)}</div><div class="sayrow"><div class="ipa">${esc(w.ipa)}</div><button class="spk" data-act="speak" data-id="${w.id}" aria-label="もう一度聞く">${FI.spk}</button></div>`;
  else if (mode === 'je') q = `<div class="dirlbl">日本語 → 英語${w.custom ? '' : `（${POS[w.pos]}）`}</div><div class="big ja">${esc(w.meaning)}</div>`;
  else if (mode === 'cloze') {
    const i = w.example.indexOf(w.form);
    q = `<div class="dirlbl">空所に入る語を選ぶ（原形で表示）</div><p class="sent">${esc(w.example.slice(0, i))}<u>&nbsp;</u>${esc(w.example.slice(i + w.form.length))}</p><p class="sub">${esc(w.example_ja)}</p>`;
  } else q = `<div class="dirlbl">音を聞いて、意味を選ぶ</div><button class="btn main" data-act="speak" data-id="${w.id}" style="margin:12px auto;font-size:22px;padding:14px 28px">${FI.spk}もう一度聞く</button>`;
  const timer = S.getSettings().timer ? '<div class="timer"><i id="tbar" style="width:100%"></i></div>' : '';
  main.innerHTML = `${beadTop()}${timer}<div class="q qin${mode === 'ej' || mode === 'je' ? ' pair' : ''}">${q}</div><div class="choices qin">${choices.map((c, i) => `<button class="choice" data-act="pick" data-i="${i}"><span class="n">${i + 1}</span><span>${esc(c)}</span></button>`).join('')}</div><button class="btn" id="unknownBtn" data-act="unknown" style="width:100%;margin-top:10px;color:var(--ink-soft)">わからない</button><div id="fb"></div>
  <div class="actionbar" id="ab" hidden><div class="in"><p class="hint" style="text-align:center;margin:0 0 6px">左スワイプ：次へ　右スワイプ：1つ前に戻って選び直し</p><button class="btn main" data-act="next" id="nextBtn">次へ</button></div></div>`;
  window.scrollTo(0, 0); shown(); // 前の問題で下へ送っていても、次の問題は上から見せる
  const t0 = Date.now(); let done = false, tm = null;
  const answer = (i, unknown = false) => {
    if (done) return; done = true; clearInterval(tm);
    const ok = i >= 0 && choices[i] === correct;
    const ms = Math.min(Date.now() - t0, 60000);
    // again＝出し直しへの答え。問題数・正答率は最初の答えだけで数える。req＝この答えで列の最後に出し直しを足した
    ss.ans.push({ id: w.id, d: mode, ok, ms, prev: S.stateOf(w.id), day: S.today(), ...(unknown ? { unknown: true } : {}), ...(it.again ? { again: true } : {}), ...(ok ? {} : { req: true }) }); ss.ms += ms;
    if (!ok) { S.setState(w.id, 'c'); ss.queue.push({ id: it.id, d: it.d, again: true }); }
    if (!it.again) S.addLog(1, ok ? 1 : 0, 0);
    main.querySelectorAll('.choice').forEach((b, j) => { b.disabled = true; if (choices[j] === correct) b.classList.add('right'); else if (j === i) b.classList.add('wrong'); });
    const ub = document.getElementById('unknownBtn'); if (ub) ub.hidden = true;
    document.getElementById('fb').innerHTML = `<div class="fb"><div class="v ${ok ? 'ok' : 'ng'}">${ok ? '正解' : unknown ? 'わからない' : i < 0 ? '時間切れ' : '不正解'}${ok ? '' : `<span class="hint">　${ss.queue.length - ss.idx === 2 ? 'このあと、もう一度出ます' : '最後にもう一度出ます'}</span>`}</div><div><b>${esc(w.word)}</b> <span class="hint">${esc(w.ipa)}</span>　${esc(w.meaning)}</div><div class="ex">${esc(w.example)}</div><div class="exj">${esc(w.example_ja)}</div></div>`;
    ss.idx++; saveSessions(); moveBeads(ss, ok);
    const ab = document.getElementById('ab'); ab.hidden = false;
    document.getElementById('nextBtn').textContent = ss.idx >= ss.queue.length ? '結果を見る' : '次へ';
    document.getElementById('nextBtn').focus({ preventScroll: true });
    showFeedback(); shown();
    if (mode === 'je' || mode === 'cloze') speakAuto(w);
  };
  main.onkeydown = null;
  view.answer = answer;
  { // 解答後: 左スワイプ=次へ / 右スワイプ=1つ前の問題に戻って選び直し（記録は巻き戻して二重加算を防ぐ）
    let sx = 0, sy = 0, tracking = false, swiped = false;
    const rewind = () => {
      const q = ss.idx - 1; // いま解説中の問題
      const target = Math.max(0, q - 1); // 1問目ならその問題自体を選び直し
      while (ss.ans.length > target) {
        const a = ss.ans.pop();
        if (a.req) ss.queue.pop(); // この誤答で足した出し直しも取り消す
        ss.ms = Math.max(0, ss.ms - (a.ms || 0));
        if (!a.again && (!a.day || a.day === S.today()) && (S.getLog()[S.today()]?.q || 0) > 0) S.addLog(-1, a.ok ? -1 : 0, 0);
        if (a.prev !== undefined) S.setState(a.id, a.prev);
      }
      ss.idx = target; saveSessions(); renderDrill();
    };
    const onStart = e => { if (!done) return; const t = e.changedTouches[0]; sx = t.clientX; sy = t.clientY; tracking = true; swiped = false; };
    const onMove = e => {
      if (!tracking || !done) return;
      const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { e.preventDefault(); swiped = true; }
    };
    const onEnd = e => {
      if (!tracking) return; tracking = false;
      if (!done) return;
      const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
      swiped = true; view.suppressClickUntil = Date.now() + 600;
      if (dx < 0) renderDrill(); else rewind();
    };
    const onClick = e => { if (swiped) { e.stopPropagation(); e.preventDefault(); swiped = false; } };
    main.addEventListener('touchstart', onStart, { passive: true });
    main.addEventListener('touchmove', onMove, { passive: false });
    main.addEventListener('touchend', onEnd);
    main.addEventListener('touchcancel', onEnd);
    main.addEventListener('click', onClick, true);
    view.quizSwipeCleanup = () => {
      main.removeEventListener('touchstart', onStart);
      main.removeEventListener('touchmove', onMove);
      main.removeEventListener('touchend', onEnd);
      main.removeEventListener('touchcancel', onEnd);
      main.removeEventListener('click', onClick, true);
    };
  }
  if (S.getSettings().timer) {
    const total=S.getSettings().timerSec||10; let left = total; tm = setInterval(() => { left -= .1; const b = document.getElementById('tbar'); if (b) b.style.width = `${Math.max(left, 0) / total * 100}%`; if (left <= 0) answer(-1); }, 100);
  }
  cleanup = () => { clearInterval(tm); view.answer = null; view.quizSwipeCleanup?.(); view.quizSwipeCleanup = null; };
  if (mode === 'ej' || mode === 'audio') setTimeout(() => speakAuto(w), 150);
}

// フラッシュカード。払ったカードは下の山へ飛び、「1つ戻す」で手元に返る。
const UNDO_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6"/></svg>';
function renderFlash() {
  const ss = SESS, je = ss.mode === 'flashJE';
  main.innerHTML = `${drillTop()}<div class="swipehint" aria-hidden="true"${S.getSettings().flick ? '' : ' style="visibility:hidden"'}><span>← チェック</span><span>覚えた →</span></div><div class="deckwrap"><div class="deck" id="deck"></div><button class="ear" id="again" data-act="speak" aria-label="もう一度聞く"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4zM17 8a6 6 0 0 1 0 8"/></svg></button></div>
  <div class="trays"><button class="tray ng" data-act="rate" data-ok="0"><b>0</b><i class="edges"></i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4h12l-3 4 3 4H6"/></svg><span>チェック</span></button><button class="undo" data-act="unrate">${UNDO_SVG}1つ戻す</button><button class="tray ok" data-act="rate" data-ok="1"><b>0</b><i class="edges"></i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6"/></svg><span>覚えた</span></button></div>`;
  const deck = document.getElementById('deck'), undo = main.querySelector('.undo');
  let cur = null, w = null, t0 = 0, flipped = false, finished = false, say = 0, alive = true;
  const later = (t, f) => setTimeout(() => { if (alive) f(); }, ms(t));
  const tray = ok => main.querySelector('.tray.' + (ok ? 'ok' : 'ng'));
  const sync = (hit = null) => {
    for (const ok of [true, false]) { const n = ss.ans.filter(a => a.ok === ok).length, t = tray(ok); t.querySelector('b').textContent = n; t.querySelector('.edges').innerHTML = '<i></i>'.repeat(Math.min(n, 8)); if (hit === ok) bump(t.querySelector('b')); }
    undo.disabled = finished || ss.ans.at(-1)?.prev === undefined; // 前の版で答えた分は元の状態がわからないので戻さない
  };
  const top = () => { const n = ss.queue.length; move(main.querySelector('.drill-top .bar>i'), { width: `${ss.idx / n * 100}%` }, 260); main.querySelector('.drill-top .cnt').textContent = `${Math.min(ss.idx + 1, n)} / ${n}`; };
  const deal = () => {
    w = BY[ss.queue[ss.idx].id]; flipped = false; t0 = Date.now();
    cur = document.createElement('div'); cur.className = 'fc'; cur.tabIndex = 0;
    // 答えも最初から場所を取って隠しておく。タップしても問題の語が動かないようにするため。
    const en = `<div class="big">${esc(w.word)}</div><div class="ipa hint">${esc(w.ipa)}</div>`;
    const ex = `<div class="more"><div>${esc(w.example)}</div><div class="hint">${esc(w.example_ja)}</div></div>`;
    cur.innerHTML = `<div class="fcbody closed">${je ? `<div class="dirlbl hint">${w.custom ? '' : POS[w.pos]}</div><div class="big ja">${esc(w.meaning)}</div>` : en}
      <div class="fcans">${je ? en : `<div class="big ja" style="margin-top:6px">${esc(w.meaning)}</div>`}${ex}<div class="tap">タップで${je ? '英語' : '意味'}を見る</div></div></div>`;
    document.getElementById('again').dataset.id = w.id;
    clearTimeout(say); if (!je) { const x = w; say = setTimeout(() => speakAuto(x), 150); }
  };
  const flip = () => {
    if (flipped || finished) return; flipped = true;
    cur.firstElementChild.classList.remove('closed');
    cur.querySelector('.tap').remove();
    if (je) speakAuto(w);
  };
  // カードから見た山の位置
  const toTray = (card, ok) => { const a = deck.getBoundingClientRect(), b = tray(ok).getBoundingClientRect(); return `translate(${b.left + b.width / 2 - a.left - a.width / 2}px,${b.top + b.height / 2 - a.top - card.offsetHeight / 2}px) scale(.2)`; };
  const lift = card => { card.classList.add('fly'); card.style.height = `${card.offsetHeight}px`; };
  const rate = ok => {
    if (finished) return;
    const spent = Math.min(Date.now() - t0, 60000), out = cur;
    ss.ans.push({ id: w.id, d: ss.mode, ok, ms: spent, prev: S.stateOf(w.id), day: S.today() }); ss.ms += spent; S.addLog(0, 0, 1);
    S.setState(w.id, ok ? 'k' : 'c');
    ss.idx++; saveSessions();
    finished = ss.idx >= ss.queue.length;
    out.classList.add(ok ? 'tok' : 'tng'); lift(out);
    if (!finished) { deal(); deck.prepend(cur); put(cur, { opacity: 0, transform: 'scale(.94)' }); move(cur, { opacity: 1, transform: 'none' }, 200); }
    else { clearTimeout(say); put(deck, { minHeight: `${out.offsetHeight}px` }); }
    top(); undo.disabled = true;
    move(out, { transform: toTray(out, ok) }, 300);
    later(220, () => { move(out, { opacity: 0 }, 80); sync(ok); });
    later(310, () => { out.remove(); if (finished) renderDrill(); });
  };
  const unrate = () => {
    const a = ss.ans.at(-1); if (finished || a?.prev === undefined) return;
    ss.ans.pop(); ss.idx--; ss.ms = Math.max(0, ss.ms - (a.ms || 0)); S.setState(a.id, a.prev);
    if (a.day === S.today()) S.addLog(0, 0, -1);
    saveSessions();
    deck.querySelectorAll('.fly').forEach(x => x.remove());
    const old = cur; deal(); deck.append(cur); lift(old);
    put(cur, { transform: toTray(cur, a.ok) }); cur.classList.add('back'); move(cur, { transform: 'none' }, 300);
    const back = cur; later(300, () => { old.remove(); back.classList.remove('back'); });
    top(); sync();
  };
  view.rate = rate; view.unrate = unrate;
  deck.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
  swipe(deck, {
    pick: () => (finished ? null : cur),
    off: () => !S.getSettings().flick,
    drag: (c, dx) => { if (c !== cur) return; put(c, { transform: `translate(${dx}px,${Math.abs(dx) * .15}px) rotate(${dx / 30}deg)`, opacity: 1 }); c.classList.toggle('tok', dx > 60); c.classList.toggle('tng', dx < -60); },
    end: (c, dir) => { if (c !== cur) return; if (dir) rate(dir > 0); else { move(c, { transform: 'none' }, 240); c.classList.remove('tok', 'tng'); } },
    tap: flip,
  });
  cleanup = () => { alive = false; clearTimeout(say); view.rate = view.unrate = null; };
  deal(); deck.append(cur); sync();
}

/* ---------- 聞き流し ---------- */
// 今の単語がまん中、前後の単語が上下に見える。単語が進んでも画面は作り直さず、行だけを送る。
const LY_GAP = 96, LY_STEP = 38; // まん中から隣の行まで・隣どうしの間隔
// 頼んでいる途中で画面を離れても、最後に望んだ状態に合わせる
let wakeLock = null, wakeWant = false, wakeBusy = false;
async function keepAwake(on) {
  wakeWant = on;
  if (wakeBusy || !navigator.wakeLock) return;
  wakeBusy = true;
  try {
    while (wakeWant !== !!wakeLock) {
      if (wakeWant) {
        const lock = await navigator.wakeLock.request('screen');
        wakeLock = lock; lock.addEventListener?.('release', () => { if (wakeLock === lock) wakeLock = null; });
      } else { const lock = wakeLock; wakeLock = null; await lock.release(); }
    }
  } catch { wakeLock = null; } finally { wakeBusy = false; }
}
function renderListen() {
  const { sc, ids } = view.listen;
  let order = [], base = [], playing = false, token = 0, hideM = false, status = ''; const posKey = listenKey(sc); const pref = S.load('listenpref', { gap: 0.5, speed: 1.25, random: false }); let gap = pref.gap, speed = pref.speed;
  // 単語の絞り込み。「チェックだけ」「未学習だけ」はもともと絞った範囲なので出さない
  const canPick = !['check', 'unlearned'].includes(sc.type), TG = [['all', '全部'], ['c', 'チェック'], ['k', '覚えた']];
  let target = canPick && TG.some(t => t[0] === pref.target) ? pref.target : 'all', i = 0;
  const pickIds = () => target === 'all' ? [...ids] : ids.filter(id => S.stateOf(id) === target);
  // 覚えた・チェックを押しても、流している一覧は変えない（選び直したときと、開き直したときに反映する）
  const fill = random => { base = pickIds(); order = random ? shuffle(base) : [...base]; };
  fill(pref.random);
  // 開いたときに選んでいた種類が1語もなければ、全部を流す
  if (!base.length) { status = `${TG.find(t => t[0] === target)[1]}の単語がないので、全部を流します。`; target = 'all'; fill(pref.random); }
  i = pref.random ? 0 : listenPos(sc, base); // 混ぜた順では、順番どおりの位置は使わない
  const isRandom = () => order.join() !== base.join();
  const savePref = (random = isRandom()) => S.save('listenpref', { gap, speed, random, target: canPick ? target : pref.target });
  let lines = new Map(), told = true; // told＝今の単語の意味を見せてよい（再生中は日本語の読み上げから）
  const $ = q => main.querySelector(q);
  const draw = () => {
    main.innerHTML = `<div class="pagehead"><button class="back" data-act="stoplisten" aria-label="戻る">←</button><h1>聞き流し</h1><span class="hint" id="lcount"></span></div><p class="hint">${esc(scopeLabel(sc))}・${order.length}語。英語→日本語を順に流します。</p>
    <div class="ly" id="ly"><div class="lytime"><i id="ltime"></i></div></div><p class="hint" id="lstatus" role="status" style="text-align:center"></p>
    <div class="lbtns"><button class="btn" data-act="lprev">⏮ 前へ</button><button class="btn main" data-act="lplay"></button><button class="btn" data-act="lnext">次へ ⏭</button></div>
    <div class="btnrow lmarks"><button class="btn" data-act="lhide"></button><button class="btn ng" data-act="lmark" data-s="c">チェック</button><button class="btn ok" data-act="lmark" data-s="k">覚えた</button></div>
    <details style="margin-top:10px" ${view.listenOpen ? 'open' : ''}><summary class="btn" style="cursor:pointer;text-align:center">聞き流し設定</summary>${canPick ? `<div class="set"><span>単語</span><div class="seg">${TG.map(([v, t]) => `<button data-act="ltarget" data-v="${v}" aria-pressed="${target === v}">${t}</button>`).join('')}</div></div>` : ''}<div class="set"><span>間隔</span><div class="seg">${[0, 0.5, 1, 2].map(g => `<button data-act="lgap" data-g="${g}" aria-pressed="${gap === g}">${g}秒</button>`).join('')}</div></div>
    <div class="set"><span>読み上げ速度</span><div class="seg">${[0.8, 1, 1.25, 1.5, 2].map(g => `<button data-act="lspeed" data-g="${g}" aria-pressed="${speed === g}">${g}倍</button>`).join('')}</div></div>
    <div class="set"><span>順番</span><div class="seg"><button data-act="lord" data-r="0" aria-pressed="${!isRandom()}">順番</button><button data-act="lord" data-r="1" aria-pressed="${isRandom()}">ランダム</button></div></div></details>
    <h2 class="sec">この範囲の単語（${order.length}語）</h2><ul class="rows" id="lrows">${order.map((id, idx) => { const w = BY[id]; return `<li class="row"><button class="main" data-act="ljump" data-i="${idx}"><span class="w">${esc(w.word)}</span><span class="m">${esc(w.meaning)}</span></button></li>`; }).join('')}</ul>`;
    lines = new Map(); sync(0);
    window.glListen?.(); // 画面の切り替えの写しを作る前に、聞き流しの見た目にしておく
  };
  const spot = d => d ? { transform: `translateY(${Math.sign(d) * (LY_GAP + (Math.abs(d) - 1) * LY_STEP)}px) scale(.6)`, opacity: Math.abs(d) > 2 ? 0 : .8 - Math.abs(d) * .2 } : { transform: 'none', opacity: 1 };
  const makeLine = j => {
    const w = BY[order[j]], el = document.createElement('button');
    el.className = 'ln' + (w.word.length > 30 ? ' xlong' : w.word.length > 14 ? ' long' : ''); el.dataset.act = 'ljump'; el.dataset.i = j;
    el.innerHTML = `<b>${esc(w.word)}</b><span class="st"></span><span class="ja">${esc(w.meaning)}</span>`;
    return el;
  };
  // 今の i に画面を合わせる。t＝行を送る時間
  const sync = (t = 360) => {
    const box = $('#ly'); if (!box) return;
    for (let j = i - 3; j <= i + 3; j++) if (j >= 0 && j < order.length && !lines.has(j)) { const el = makeLine(j); box.append(el); lines.set(j, el); put(el, { ...spot(j - i), opacity: 0 }); }
    for (const [j, el] of lines) {
      const d = j - i;
      if (Math.abs(d) > 3) { lines.delete(j); el.remove(); continue; }
      el.classList.toggle('now', !d); el.tabIndex = Math.abs(d) > 2 ? -1 : 0; el.disabled = Math.abs(d) > 2;
      el.querySelector('.st').innerHTML = d ? '' : stTag(S.stateOf(order[j]));
      move(el, spot(d), t);
    }
    $('#lcount').textContent = order.length ? `${i + 1} / ${order.length}` : '0 / 0'; $('#lstatus').textContent = status;
    $('[data-act=lplay]').textContent = playing ? '⏸ 一時停止' : '▶ 再生'; keepAwake(playing);
    $('[data-act=lprev]').disabled = i === 0; $('[data-act=lnext]').disabled = i >= order.length - 1;
    main.querySelectorAll('[data-act=lplay],[data-act=lhide],[data-act=lmark]').forEach(b => { b.disabled = !order.length; });
    const h = $('[data-act=lhide]'); h.textContent = `意味を${hideM ? '表示' : '隠す'}`; h.setAttribute('aria-pressed', hideM);
    const rows = $('#lrows'); rows.querySelector('.playing')?.classList.remove('playing'); rows.children[i]?.classList.add('playing');
    tell();
  };
  const tell = () => { const el = lines.get(i); if (!el) return; const ja = el.querySelector('.ja'); ja.textContent = hideM ? '（意味を隠しています）' : BY[order[i]].meaning; move(ja, { opacity: hideM || told ? 1 : 0 }, 160); };
  // 赤い線を from% から to% まで sec 秒で伸ばす
  const line = (from, to, sec) => { const el = $('#ltime'); if (!el) return; put(el, { width: `${from}%` }); if (sec) { el.style.transition = `width ${sec}s linear`; } el.style.width = `${to}%`; };
  // 線がいま何％まで伸びているか（途中からそのまま伸ばすため）
  const lineAt = () => { const el = $('#ltime'); return el?.parentElement.clientWidth ? el.offsetWidth / el.parentElement.clientWidth * 100 : 0; };
  // ランダム順の番号は次に意味がないので、順番どおりのときだけ覚える
  const savePos = () => { if (isRandom()) return; S.save(posKey, i); S.save(posKey + ':id', order[i]); S.save(posKey + ':next', order.slice(i + 1, i + 101)); };
  const forgetPos = () => { S.save(posKey, 0); S.save(posKey + ':id', ''); S.save(posKey + ':next', []); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // 読み上げが終わりの知らせを返さないまま途切れることがあるので、15秒で打ち切る
  const spoken = p => Promise.race([p, sleep(15000).then(() => { throw new Error('timeout'); })]);
  const stalled = () => { token++; stop(); status = '音声を再生できませんでした。再生ボタンを押し直してください。'; playing = false; told = true; line(0, 0, 0); sync(); };
  const loop = async () => {
    const my = ++token;
    while (playing && my === token) {
      const w = BY[order[i]]; S.touchLearning(w.id); S.addLog(0, 0, 0); told = false; status = ''; sync(); line(0, 0, 0);
      preloadNext(order, i);
      const [en, ja] = await Promise.all([clipSeconds(w, 'en'), clipSeconds(w, 'ja')]); if (my !== token) return;
      // 1語ぶん（英語→日本語→間）を止めずに1本で伸ばす。長さがわからないときは文字数から見積もる
      const enSec = (en ?? Math.max(.8, w.word.length * .09)) / enRate(speed) + .15, jaSec = (ja ?? Math.max(1.5, w.meaning.length * .16)) / speed + gap;
      line(0, 100, enSec + jaSec);
      try{ await spoken(speakWord(w, speed)); }catch{ if (my === token) stalled(); return; }
      if (my !== token) return; await sleep(150); if (my !== token) return;
      told = true; tell(); line(lineAt(), 100, jaSec); // 残りの時間に合わせ直す
      try{ await spoken(speakMeaning(w, speed)); }catch{ if (my === token) stalled(); return; }
      if (my !== token) return;
      await sleep(gap * 1000); if (my !== token) return;
      if (i >= order.length-1) { playing=false; status='最後まで再生しました。'; forgetPos(); line(0,0,0); sync(); return; }
      i++; savePos();
    }
  };
  // 止める・飛ぶ操作のあと、再生中なら続け、停止中なら意味まで見せる
  const resume = () => { if (playing) loop(); else { told = true; line(0, 0, 0); sync(); } };
  const L = {
    lplay: () => { if (!playing && status === '最後まで再生しました。' && i >= order.length - 1) i = 0; playing = !playing; token++; if (!playing) stop(); resume(); },
    lnext: () => { if(i>=order.length-1) return; token++; stop(); i++; savePos(); resume(); },
    lprev: () => { if(i<=0) return; token++; stop(); i--; savePos(); resume(); },
    lgap: el => { view.listenOpen = true; gap = +el.dataset.g; savePref(); press(el); },
    lspeed: el => { view.listenOpen = true; speed = +el.dataset.g; savePref(); press(el); },
    lord: el => { view.listenOpen = true; const r = el.dataset.r === '1'; order = r ? shuffle(base) : [...base]; savePref(r); i = 0; token++; stop(); draw(); resume(); },
    ltarget: el => {
      view.listenOpen = true; const r = isRandom(); target = el.dataset.v; fill(r); savePref(r); token++; stop();
      i = r ? 0 : listenPos(sc, base); told = true;
      status = order.length ? '' : `${el.textContent}の単語はまだありません。`;
      if (!order.length) playing = false;
      draw(); if (playing) loop();
    },
    ljump: el => { token++; stop(); i = +el.dataset.i; savePos(); playing=true; loop(); if (el.closest('#lrows')) window.scrollTo(0, 0); },
    lhide: () => { hideM=!hideM; sync(0); },
    lmark: el => { S.setState(order[i], el.dataset.s); sync(0); bump(lines.get(i)?.querySelector('.st')); },
    stoplisten: () => goBack(),
  };
  const press = el => el.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el));
  view.L = L;
  cleanup = () => { token++; playing = false; view.L = null; keepAwake(false); };
  draw();
  if (!canSpeak()) main.insertAdjacentHTML('beforeend', '<p class="hint" style="margin-top:12px">この端末では音声合成が使えません。</p>');
}

/* ---------- 結果 ---------- */
function renderResult() {
  const R = RESULT; if (!R) return go('home', { noHist: true, fromPop: true });
  const flash = R.mode.startsWith('flash');
  const firsts = R.ans.filter(a => !a.again), ok = firsts.filter(a => a.ok).length, total = firsts.length;
  const wrongIds = [...new Set(R.ans.filter(a => !a.ok).map(a => a.id))];
  const chk = R.ids.filter(id => S.stateOf(id) === 'c');
  const known = R.ids.filter(id => S.stateOf(id) === 'k').length;
  const sc = R.scope;
  const nextCount = sc.type === 'block' ? pickChunk(sc, R.mode).length : 0;
  const got = flash ? known : ok, all = flash ? R.ids.length : total, pct = all ? Math.round(got / all * 100) : 0;
  const perWord = {}; R.ans.forEach(a => { (perWord[a.id] ||= []).push(a); });
  main.innerHTML = `<div class="pagehead"><h1>結果</h1></div><p class="hint">${esc(R.label)}・${modeName(R.mode)}</p>
  <div class="score" id="rscore"><div class="gauge"><svg viewBox="0 0 200 110" aria-hidden="true" fill="none" stroke-width="18" stroke-linecap="round"><path class="g-back" d="M20 100a80 80 0 0 1 160 0"/>${pct ? `<path class="g-fill" d="M20 100a80 80 0 0 1 160 0" pathLength="100" stroke-dasharray="${pct} 100"/>` : ''}</svg><div class="big">${got}<small> / ${all}</small></div></div>
  <div class="g-chips"><span class="ok">${flash ? '✓ 覚えた' : '○ 正解'} ${got}</span><span class="ng">${flash ? `⚑ チェック ${chk.length}` : `× 不正解 ${total - ok}`}</span></div>
  <p class="hint">${flash ? '覚えた割合' : '正答率'} ${pct}%・所要時間 ${fmtTime(R.ms)}</p></div>
  <div id="secprog"></div>
  <div class="stack">
  ${wrongIds.length && !flash ? `<button class="cta primary" data-act="retry" data-w="1"><b>間違えた単語だけもう一度</b><span>${wrongIds.length}語</span><i>↻</i></button>` : ''}
  <button class="cta${wrongIds.length && !flash ? '' : ' primary'}" id="rchk" data-act="retry" data-w="0" ${chk.length ? '' : 'style="display:none"'}><b>チェックだけもう一度</b><span>この回のチェック ${chk.length}語</span><i>⚑</i></button>
  ${nextCount ? `<button class="cta" data-act="again"><b>次の${nextCount}語へ</b><span>同じモードで続ける</span><i>›</i></button>` : ''}
  <button class="cta" data-act="home"><b>ホームへ</b><span></span><i>⌂</i></button></div>
  <h2 class="sec">解いた単語（${R.ids.length}語）</h2><p class="hint">ここで「覚えた」「チェック」を付け替えられます。</p>
  <ul class="rows" id="resrows">${R.ids.map(id => { const a = perWord[id] || [], good = a.length && a.every(x => x.ok);
    return swRow(BY[id], 'rmark', good ? '<span style="color:var(--ok)">○</span> ' : '<span style="color:var(--ng)">✗</span> '); }).join('')}</ul>`;
  bindRows(document.getElementById('resrows'), (li, s) => { S.setState(li.dataset.id, s); syncRow(li); move(li.querySelector('.over'), { transform: 'none' }, 240); bump(li.querySelector('.st')); syncResult(); });
  syncResult();
}
// セクションの覚えた率。最初の1回だけ、始める前の値から今の値まで伸びる
function syncScore() {
  const R = RESULT, btn = document.getElementById('rchk'); if (!R || !btn) return;
  const chk = R.ids.filter(id => S.stateOf(id) === 'c').length;
  btn.style.display = chk ? '' : 'none'; btn.querySelector('span').textContent = `この回のチェック ${chk}語`;
  if (!R.mode.startsWith('flash')) return; // 問題の点数は、印を変えても変わらない
  const got = R.ids.filter(id => S.stateOf(id) === 'k').length, all = R.ids.length, pct = all ? Math.round(got / all * 100) : 0;
  const box = document.getElementById('rscore'), svg = box.querySelector('svg');
  let fill = svg.querySelector('.g-fill');
  if (!fill) { fill = svg.querySelector('.g-back').cloneNode(); fill.setAttribute('class', 'g-fill'); fill.setAttribute('pathLength', '100'); svg.append(fill); }
  fill.setAttribute('stroke-dasharray', `${pct} 100`); fill.style.display = pct ? '' : 'none';
  box.querySelector('.big').innerHTML = `${got}<small> / ${all}</small>`;
  box.querySelector('.g-chips .ok').textContent = `✓ 覚えた ${got}`;
  box.querySelector('.g-chips .ng').textContent = `⚑ チェック ${chk}`;
  box.querySelector('p.hint').textContent = `覚えた割合 ${pct}%・所要時間 ${fmtTime(R.ms)}`;
}
function syncResult() {
  syncScore();
  const R = RESULT, box = document.getElementById('secprog'); if (!R?.before || !box) return;
  const ids = scopeIds(R.scope), n = ids.length, c = counts(ids), pc = x => `${Math.round(x / n * 100)}%`;
  if (!box.firstChild) {
    const b = R.grown ? c : R.before;
    box.className = 'card'; box.style.marginBottom = '10px';
    box.innerHTML = `<div class="secprog"><span>${esc(scopeLabel(R.scope))} の覚えた率</span><b>${pc(b.k)}</b></div>${segBar(b, n)}`;
  }
  const grow = R.grown ? 200 : 520; R.grown = true;
  const go = () => { box.querySelector('b').textContent = pc(c.k); move(box.querySelector('i.k'), { width: `${c.k / n * 100}%` }, grow); move(box.querySelector('i.c'), { width: `${c.c / n * 100}%` }, grow); };
  if (ms(1) && grow === 520) setTimeout(() => { if (box.isConnected) go(); }, 250); else go();
}

/* ---------- 設定 ---------- */
const CHUNKS = [5, 10, 20, 30];
const ico = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
// 外観の見本（画面の縮図）。[背景, 面, 文字, 選択色]
const LOOK = { light: ['#FAF7F0', '#fff', '#16283A', '#1D4E89'], dark: ['#0E1622', '#26374D', '#EEF3F9', '#9CC8FF'] };
const mini = ([bg, face, ink, navy], clip = '') => `<g ${clip}><path fill="${bg}" d="M0 0h72v46H0z"/><rect fill="${ink}" x="9" y="8" width="24" height="4" rx="2"/><rect fill="${face}" x="9" y="17" width="54" height="12" rx="3.5"/><rect fill="${navy}" x="9" y="33" width="54" height="7" rx="3.5"/></g>`;
const lookPic = t => `<svg class="st-pic" viewBox="0 0 72 46" aria-hidden="true">${t === 'auto' ? mini(LOOK.light) + '<clipPath id="stHalf"><path d="M42 0h30v46H30z"/></clipPath>' + mini(LOOK.dark, 'clip-path="url(#stHalf)"') : mini(LOOK[t])}</svg>`;
// 制限時間の秒数は、選んだことがなければ 4択と同じ 10秒 を見せる
const optOf = k => { const s = S.getSettings(); return k === 'timerSec' ? s.timerSec || 10 : s[k]; };
function renderSettings() {
  const pick = (key, name, opts, cls = '') => `<div class="st-pick ${cls}" data-key="${key}" role="group" aria-label="${name}" style="--n:${opts.length}"><i aria-hidden="true"></i>${opts.map(([v, t]) => `<button data-act="set" data-k="${key}" data-v="${v}">${t}</button>`).join('')}</div>`;
  const onoff = (key, name, note) => `<button class="st-sw" role="switch" data-act="flip" data-key="${key}"><span class="st-t">${name}<small>${note}</small></span><i aria-hidden="true"></i></button>`;
  main.innerHTML = `<div class="pagehead"><h1>設定</h1></div>${OLD_SITE ? moveCard(false) : ''}
  <h2 class="st-h">出題</h2><div class="st-card">
    <div class="st-row"><div class="st-line"><span class="st-t">1回の語数<small id="chunkhint"></small></span>
      <div class="st-step"><button data-act="step" data-d="-1" aria-label="1語減らす">${ico('M6 12h12')}</button><label><span class="st-n"><input id="chunkin" inputmode="numeric" autocomplete="off" maxlength="3" aria-label="1回の語数（1〜100語）"></span><span>語</span></label><button data-act="step" data-d="1" aria-label="1語増やす">${ico('M6 12h12M12 6v12')}</button></div></div>
      ${pick('chunk', '1回の語数', CHUNKS.map(n => [n, n + '語']))}</div>
    <div class="st-row"><span class="st-t">出題順<small>1回の中の並び</small></span>${pick('shuffle', '出題順', [[true, 'シャッフル'], [false, '順番']])}</div>
    <div class="st-row">${onoff('timer', '制限時間', '4択の1問あたり')}
      <div class="st-fold" id="secfold"><div>${pick('timerSec', '制限時間の秒数', [[5, '5秒'], [10, '10秒'], [15, '15秒'], [20, '20秒']])}</div></div></div>
    <div class="st-row">${onoff('flick', 'フリックで仕分ける', 'フラッシュカードと英語一覧。オフはボタンで仕分け')}</div></div>
  <h2 class="st-h">音声</h2><div class="st-card">
    <div class="st-row">${onoff('autoPlay', '音声の自動再生', '4択・フラッシュ・詳細で単語が出たとき')}</div>
    <div class="st-row"><div class="st-line"><span class="st-t">再生速度<small>英語の読み上げ</small></span><button class="st-try" data-act="ratetest"><span class="st-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>試聴</button></div>
      ${pick('rate', '再生速度', [[0.7, '0.7倍'], [0.9, '0.9倍'], [1.1, '1.1倍']])}</div></div>
  <h2 class="st-h">外観</h2>${pick('theme', '外観', [['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']].map(([v, t]) => [v, lookPic(v) + `<span>${t}</span>`]), 'pics')}
  <h2 class="st-h">バックアップ</h2><div class="st-card">
    <button class="st-do" data-act="export"><span class="st-t">書き出す<small>JSONファイルになります。<br>他人に渡さないでください。</small></span>${ico('M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14')}</button>
    <label class="st-do"><span class="st-t">読み込む<small>今の記録は上書きされます。</small></span>${ico('M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14')}<input type="file" id="imp" accept="application/json"></label></div>
  <p class="hint st-note">記録はこの端末だけに保存されます。</p>
  ${!OLD_SITE && canInstall() ? '<h2 class="st-h">ホーム画面</h2><div class="st-card"><button class="st-do" data-act="addhomeshow"><span class="st-t">追加方法を表示</span></button></div>' : ''}
  <h2 class="st-h">削除</h2><div class="st-card"><button class="st-do del" data-act="reset"><span class="st-t">学習記録をすべて削除<small>追加した単語と設定も消えます。</small></span>${ico('M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7M10.5 11v5M13.5 11v5')}</button></div>
  <p class="hint st-note">共用の端末では、使い終わったら削除してください。</p>`;
  syncSettings();
  document.getElementById('imp').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      S.importAll(await f.text()); SESS = null; SESSIONS = S.load('sessions', {});
      // 追加した単語と外観も反映するため、開き直す
      showDialog('読み込みました。', [{ label: 'OK', cls: 'main', fn: () => location.reload() }]);
    } catch (err) { showAlert('読み込めませんでした：' + err.message); }
  });
  // 語数の直接入力。1〜100の整数になった時点で保存し、入力を終えたときに範囲外を直す
  const num = document.getElementById('chunkin'), typed = () => num.value.normalize('NFKC').trim();
  num.addEventListener('focus', () => num.select());
  num.addEventListener('input', () => { fitNum(num); const t = typed(); if (/^\d+$/.test(t) && +t >= 1 && +t <= 100) saveOpt('chunk', +t, true); });
  num.addEventListener('change', () => {
    const t = typed();
    if (/^\d+$/.test(t)) { const v = Math.max(1, Math.min(100, +t)); saveOpt('chunk', v); if (v !== +t) toast(`1〜100語のため ${v}語にしました`); } else syncSettings();
  });
  num.addEventListener('keydown', e => { if (e.key === 'Enter') num.blur(); });
}
// 保存されている値に画面を合わせる。作り直さないので、選択の印がそのまま滑る。typing＝語数を入力中（欄は書き換えない）
function syncSettings(typing = false) {
  main.querySelectorAll('.st-pick').forEach(g => {
    const v = String(optOf(g.dataset.key)), bs = [...g.querySelectorAll('button')], at = bs.findIndex(b => b.dataset.v === v);
    bs.forEach((b, j) => b.setAttribute('aria-pressed', j === at));
    g.classList.toggle('none', at < 0);
    if (at < 0) return;
    const was = +g.style.getPropertyValue('--i') || 0;
    g.classList.toggle('left', at < was); g.style.setProperty('--i', at);
  });
  main.querySelectorAll('.st-sw').forEach(b => b.setAttribute('aria-checked', !!optOf(b.dataset.key)));
  document.getElementById('secfold').classList.toggle('open', !!optOf('timer'));
  const n = optOf('chunk'), num = document.getElementById('chunkin'), was = +num.dataset.n || n;
  if (!typing) num.value = n;
  fitNum(num);
  num.dataset.n = n;
  if (was !== n && !typing && ms(1)) num.animate?.([{ transform: `translateY(${n > was ? 12 : -12}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
  document.getElementById('chunkhint').textContent = `4択だと${n * 2}問`;
  main.querySelector('[data-act=step][data-d="-1"]').disabled = n <= 1;
  main.querySelector('[data-act=step][data-d="1"]').disabled = n >= 100;
}
// 数字の欄の幅を、今の数字にぴったり合わせる
function fitNum(num) { num.parentNode.dataset.v = num.value || '0'; }
function saveOpt(k, v, typing) {
  S.setSettings({ [k]: v });
  if (S.getSettings()[k] !== v) toast('この端末では設定を保存できませんでした');
  if (k === 'theme') fadeTheme(() => { applyTheme(); syncSettings(); }); else syncSettings(typing);
}
// 外観の切り替えは画面全体をふわっと替える。使えない端末や動きを減らす設定では、すぐ替える
function fadeTheme(fn) { if (ms(1) && document.startViewTransition) document.startViewTransition(fn); else fn(); }

/* ---------- イベント ---------- */
const sc0 = () => (view.v === 'check' ? { type: 'check', k: K } : { type: 'block', n: view.n, k: K });
const ACT = {
  clearsearch: () => { listState.q = ''; renderList(); },
  listbox: el => pickBox(el.dataset.box), listsheet: () => openListSheet(),
  listclear: el => { if (el.dataset.k === 'f') listState.f = 'n'; else listState.blk = 'all'; listState.limit = 50; saveList(); renderList(); },
  ratetest: async el => {
    const n = el.dataset.n = +(el.dataset.n || 0) + 1; el.classList.add('on');
    await speakWord(DS.w.items.find(w => w.word === 'example') || DS.w.items[0]);
    if (+el.dataset.n === n) el.classList.remove('on');
  },
  moveclose: () => { S.save('moveNoticeClosed', true); renderHome(); },
  addhomeclose: () => { S.save('installGuideClosed', true); renderHome(); },
  addhomeshow: () => { S.save('installGuideClosed', false); go('home'); },
  home: () => go('home'), blocks: () => go('blocks'), back: () => goBack(),
  block: el => { const run = () => go('block', { n: +el.dataset.n, k: el.dataset.k || K }); const row = el.closest('.secrow'); if (row) secLift(row, run); else run(); },
  sec: el => secToggle(+el.dataset.n),
  secmode: el => { S.save('lastMode', el.dataset.m); secMode(+el.dataset.n, el.dataset.m); bump(el.querySelector('svg')); },
  secgo: el => {
    const m = el.dataset.m, sc = { type: 'block', n: +el.dataset.n, k: K }, ss = SESSIONS[sessKey(sc, m)];
    S.save('lastMode', m); secLift(el.closest('.secrow'), () => { if (ss) { SESS = ss; go('drill'); } else startSession(sc, m); });
  },
  check: el => go('check', { k: el.dataset.k || K }),
  listenhome: el => go('listenhome', { k: el.dataset.k || K }),
  listenall: () => startSession({ type: 'all', k: K }, 'listen'),
  listencheck: () => startSession({ type: 'check', k: K }, 'listen'),
  listenunlearned: () => startSession({ type: 'unlearned', k: K }, 'listen'),
  listenlevel: el => startSession({ type: 'level', lv: +el.dataset.lv, k: K }, 'listen'),
  listenblock: el => secLift(el.closest('.secrow'), () => startSession({ type: 'block', n: +el.dataset.n, k: K }, 'listen')),
  listblock: el => { listState = { ...listState, k: K, blk: String(el.dataset.n), f: 'all', hideKnown: false, q: '', limit: 50 }; saveList(); renderList._loaded = true; go('list', { keepList: true }); },
  homego: el => {
    const ss = HOME[el.dataset.k]; if (!ss) return go('blocks', { k: el.dataset.k });
    const land = homeLift(el);
    PLAN[el.dataset.k] = null; openSession(ss); land?.();
  },
  listenkind: el => { setKind(el.dataset.k); view.k = K; renderListenHome(); },
  mode: el => view.pickMode?.(el.dataset.m), demo: () => view.toggleDemo?.(),
  start: el => { view.startMode?.(); const k = sessKey(sc0(), el.dataset.mode); if (SESSIONS[k]) { SESS = SESSIONS[k]; go('drill'); } else startSession(sc0(), el.dataset.mode); },
  quit: () => goBack(),
  pick: el => view.answer?.(+el.dataset.i),
  unknown: () => view.answer?.(-1, true),
  next: () => renderDrill(),
  rate: el => view.rate?.(el.dataset.ok === '1'),
  speak: el => speakWord(BY[el.dataset.id]),
  detail: el => openDetail(el.dataset.id),
  rowopen: el => { const li = el.closest('.row'); if (view.covered?.(li)) return void li.classList.toggle('peek'); if (li.classList.contains('lr')) return openDetail(li.dataset.id); foldRow(li, !li.querySelector('.fold').classList.contains('open')); },
  unrate: () => view.unrate?.(),
  more: () => { listState.limit += 200; renderRows(); },
  addcustom: () => {
    const word = tidy(document.getElementById('cw').value).replace(/\s+/g, ' ').trim(), meaning = document.getElementById('cm').value.trim();
    const err=m=>{const e=document.getElementById('adderr'); if(e)e.textContent=m;}; if (!word || !meaning) { err('英単語と意味を入れてください。'); return; }
    if (!/^[A-Za-z][A-Za-z' -]*$/.test(word)) { err('英単語の欄には英語を入れてください。'); return; }
    if (!/[ぁ-んァ-ヶ一-龠]/.test(meaning)) { err('意味の欄には日本語を入れてください。'); return; }
    const w = { id: 'custom-' + Date.now(), word, meaning, pos: '名', ipa: '', example: '', example_ja: '', level: 1, derived: [], custom: true };
    if (!S.addCustom(w)) { err('保存できませんでした。端末の空き容量を確認してください。'); return; }
    DS.w.items.push(w); buildDS('w'); setKind(K); // §と聞き流しにもすぐ出す
    listState.q = ''; listState.f = 'custom'; listState.blk = 'all'; saveList(); renderList();
  },
  mark: el => {
    const s = el.dataset.s; markRow(el.closest('.row'), S.stateOf(el.dataset.id) === s ? '' : s);
  },
  rmark: el => {
    const id = el.dataset.id, s = el.dataset.s;
    S.setState(id, S.stateOf(id) === s ? '' : s);
    syncRow(el.closest('.row')); syncResult();
  },
  retry: el => {
    const wrong = el.dataset.w === '1';
    const ids = wrong ? [...new Set(RESULT.ans.filter(a => !a.ok).map(a => a.id))] : RESULT.ids.filter(id => S.stateOf(id) === 'c');
    startSession(RESULT.scope, RESULT.mode, ids);
  },
  again: () => startSession(RESULT.scope, RESULT.mode),
  set: el => { const v = el.dataset.v; saveOpt(el.dataset.k, v === 'true' ? true : v === 'false' ? false : isNaN(v) ? v : +v); },
  flip: el => saveOpt(el.dataset.key, !optOf(el.dataset.key)),
  step: el => saveOpt('chunk', Math.max(1, Math.min(100, Math.round(optOf('chunk')) + +el.dataset.d))),
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([S.exportAll()], { type: 'application/json' }));
    a.download = `qloop-words-backup-${S.today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  reset: () => showConfirm('学習記録・自分で追加した単語・設定をすべて削除します。元に戻せません。よろしいですか？', '削除する', () => { S.resetAll(); SESS = null; SESSIONS = {}; location.reload(); }),
};
main.addEventListener('click', e => {
  if (view.suppressClickUntil && Date.now() < view.suppressClickUntil) return;
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const f = ACT[el.dataset.act] || view.L?.[el.dataset.act];
  f?.(el);
});

// 開いたまま日付が変わったら、ホームの「今日」を書き直す
let shownDay = S.today();
document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible' || shownDay === S.today()) return; shownDay = S.today(); if (view.v === 'home') renderHome(); });
// 別のタブで記録が変わったら、古い内容を上書きしないように読み直す
window.addEventListener('storage', () => S.dropCache());
// Esc で、いちばん手前の窓・シートを閉じる（確認の窓はキャンセル）
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (document.querySelector('dialog.pk-sheet[open]')) return; // 選ぶ一覧はブラウザが閉じる
  closeTop();
});

/* ---------- 外観・SW ---------- */
function applyTheme() {
  const t = S.getSettings().theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
  document.getElementById('themeLabel').innerHTML = '<span>外観：</span>' + { auto: '自動', light: '明', dark: '暗' }[t]; document.querySelectorAll('#themeBtn [data-theme-icon]').forEach(i => { i.style.display = i.dataset.themeIcon === t ? '' : 'none'; }); document.getElementById('themeBtn').setAttribute('aria-label','外観：'+{auto:'自動',light:'ライト',dark:'ダーク'}[t]+'（押すと切り替え）'); document.getElementById('themeBtn').title='外観：'+{auto:'自動',light:'ライト',dark:'ダーク'}[t];
}
document.getElementById('themeBtn').addEventListener('click', () => {
  const order = ['auto', 'light', 'dark'], t = S.getSettings().theme;
  const next = order[(order.indexOf(t) + 1) % 3];
  if (view.v === 'settings') saveOpt('theme', next); else { S.setSettings({ theme: next }); applyTheme(); }
});
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(reg => {
    const notify = sw => { pendingUpdate = sw; document.getElementById('applyUpdate').onclick = () => sw.postMessage('SKIP_WAITING'); syncUpdateNotice(); };
    if (reg.waiting && navigator.serviceWorker.controller) notify(reg.waiting);
    reg.addEventListener('updatefound', () => { const sw = reg.installing; sw?.addEventListener('statechange', () => { if (sw.state === 'installed' && navigator.serviceWorker.controller) notify(sw); }); });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
}
boot();

initInAppNotice();
