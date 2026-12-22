import * as S from './store.js';
import { speakWord, speakMeaning, speakAuto, preloadNext, stop, canSpeak } from './speech.js';

const main = document.getElementById('main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmtTime = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}分${String(s % 60).padStart(2, '0')}秒`; };
const POS = { 熟: '熟語', 動: '動詞', 名: '名詞', 形: '形容詞', 副: '副詞', 前: '前置詞', 接: '接続詞', 代: '代名詞' };
const LV = ['', '基礎', '標準', '発展'];
const BLOCK_SIZE = 100;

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
let SESS = null;
let SESSIONS = {};
const sessKey = (sc, mode) => (sc.k === 'i' ? 'i:' : '') + mode + ':' + sc.type + ':' + (sc.n ?? '');
const saveSessions = () => { if (SESS) SESS.at = Date.now(); S.save('sessions', SESSIONS); };
let RESULT = null;         // 直前の結果
let cleanup = null;        // 画面を離れるときの後始末
let blockLv = 0;
let listState = { k: 'w', q: '', f: 'all', blk: 'all', hideMeaning: false, hideKnown: false, limit: 50 };


function showDialog(msg, buttons) {
  const bg = document.createElement('div'); bg.className = 'sheetbg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><p style="font-size:17px;line-height:1.7">${esc(msg)}</p><div class="btnrow" style="margin-top:14px">${buttons.map((b,i) => `<button class="btn ${b.cls||''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
  document.body.appendChild(bg);
  bg.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (e.target === bg && buttons.length === 1) { bg.remove(); buttons[0].fn?.(); } if (!b) return; bg.remove(); buttons[+b.dataset.i].fn?.(); });
}
function toast(msg){const t=document.createElement('div');t.className='toast';t.textContent=msg;document.body.appendChild(t);setTimeout(()=>t.remove(),1800);}
const showAlert = msg => showDialog(msg, [{ label: 'OK', cls: 'main' }]);
const showConfirm = (msg, okLabel, fn) => showDialog(msg, [{ label: 'キャンセル' }, { label: okLabel, cls: 'main', fn }]);

/* ---------- 起動 ---------- */
async function boot() {
  applyTheme();
  try {
    const r = await fetch('data/vocab.json');
    if (!r.ok) throw new Error(r.status);
    WORDS = await r.json();
  } catch {
    main.innerHTML = `<div class="empty"><p>単語データを読み込めませんでした。</p><p class="hint">通信を確認して、もう一度開いてください。</p><button class="btn" onclick="location.reload()">再読み込み</button></div>`;
    return;
  }
  DS.w.items = WORDS.concat(S.getCustom());
  try { const r2 = await fetch('data/idioms.json'); if (r2.ok) DS.i.items = await r2.json(); } catch {}
  buildDS('w'); buildDS('i'); setKind('w');
  { const sv = S.load('liststate', null); if (sv) listState = { ...listState, ...sv }; if (listState.k !== 'i') listState.k = 'w'; renderList._loaded = true; }
  SESSIONS = S.load('sessions', {});
  const old = S.getSession();
  if (old?.queue?.length) SESSIONS[sessKey(old.scope, old.mode)] = old;
  for (const k of Object.keys(SESSIONS)) { const s = SESSIONS[k]; if (!(s.queue?.length && s.idx < s.queue.length && s.queue.every(q => BY[q.id]))) delete SESSIONS[k]; }
  saveSessions();
  let restored=false;
  try{const sv=JSON.parse(sessionStorage.getItem('qlw.view')||'null'); const sk=sv?.k==='i'?'i':'w'; if(sv&&['blocks','list','settings','listenhome'].includes(sv.v)){go(sv.v,{k:sk});restored=true;} else if(sv&&sv.v==='block'&&DS[sk].blocks[sv.n]){go('block',{n:sv.n,k:sk});restored=true;}}catch{}
  if(!restored) go('home');
  registerSW();
}

/* ---------- ルーティング ---------- */
function go(v, p = {}) {
  stop();
  if (cleanup) { cleanup(); cleanup = null; }
  SCROLL[view.v + ':' + (view.n ?? '')] = window.scrollY;
  if (!p.noHist && view.v !== v) HIST.push(view);
  setKind(kindFor(v, p));
  view = { v, ...p, k: K };
  try{sessionStorage.setItem('qlw.view',JSON.stringify({v,n:p.n,k:K}));}catch{}
  if(!p.fromPop && !p.noHist) history.pushState({v,n:p.n,k:K},'',location.pathname+location.search);
  document.body.classList.toggle('drilling', v === 'drill');
  syncUpdateNotice();
  const tab = { home: 'home', result: 'home', blocks: K === 'i' ? 'idioms' : 'blocks', block: K === 'i' ? 'idioms' : 'blocks', check: 'home', list: 'list', settings: 'settings', listenhome: 'home' }[v];
  document.querySelectorAll('.tab').forEach(b => { if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  ({ home: renderHome, blocks: renderBlocks, block: renderModes, check: renderModes, list: renderList, settings: renderSettings, drill: renderDrill, result: renderResult, listenhome: renderListenHome }[v])();
  window.scrollTo(0, p.noHist ? (SCROLL[v + ':' + (p.n ?? '')] || 0) : 0);
}
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { HIST = []; const t = b.dataset.tab; if (t === 'idioms') go('blocks', { k: 'i' }); else if (t === 'blocks') go('blocks', { k: 'w' }); else go(t); }));
function goBack() { const prev = HIST.pop(); if (prev) go(prev.v, { ...prev, noHist: true }); else go('home'); }
window.addEventListener('popstate',()=>{const prev=HIST.pop(); if(prev) go(prev.v,{...prev,noHist:true,fromPop:true}); else go('home',{noHist:true,fromPop:true});});

/* ---------- 集計 ---------- */
const counts = ids => { const c = { k: 0, c: 0, l: 0, n: 0 }; ids.forEach(id => { c[S.stateOf(id) || 'n']++; }); return c; };
const allIds = () => WORDS.map(w => w.id);
const checkIds = () => allIds().filter(id => S.stateOf(id) === 'c');
const blockIds = n => BLOCKS[n].map(w => w.id);
const blockLevel = n => { const t = [0, 0, 0, 0]; BLOCKS[n].forEach(w => t[w.level]++); return t.indexOf(Math.max(...t)); };
const blockTitle = n => `§${n + 1}`;
const sectionLabel = s => String(s ?? '').replace(/セクション\s*(\d+)/g, '§$1');
const jumpNs = () => Array.from({ length: Math.ceil(BLOCKS.length / 10) }, (_, i) => i * 10 + 1);
const blockRange = n => `${n * BLOCK_SIZE + 1}〜${n * BLOCK_SIZE + BLOCKS[n].length}`;
const scopeLabel = sc => (sc.k === 'i' ? '熟語 ' : '') + (sc.type === 'check' ? 'チェックだけ復習' : sc.type === 'unlearned' ? '未学習だけ' : sc.type === 'level' ? '難易度：' + LV[sc.lv] : sc.type === 'all' ? '全' + KN[sc.k || 'w'] : blockTitle(sc.n));
const scopeIds = sc => sc.type === 'check' ? checkIds() : sc.type === 'unlearned' ? allIds().filter(id => !['k', 'c'].includes(S.stateOf(id))) : sc.type === 'level' ? WORDS.filter(w => w.level === sc.lv).map(w => w.id) : sc.type === 'all' ? allIds() : blockIds(sc.n);
const bar = (pct, cls = '') => `<div class="bar ${cls}" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>`;

function pickChunk(sc, mode) {
  const set = S.getSettings();
  let ids = scopeIds(sc);
  if (sc.type === 'block') { const rest = ids.filter(id => S.stateOf(id) !== 'k'); ids = rest.length ? rest : []; }
  const seen = S.seenMap();
  ids = ids.map((id, i) => [id, i]).sort((a, b) => (seen[a[0]] || 0) - (seen[b[0]] || 0) || a[1] - b[1]).map(x => x[0]);
  const n = mode === 'listen' ? ids.length : set.chunk;
  ids = ids.slice(0, n);
  return set.shuffle && mode !== 'listen' ? shuffle(ids) : ids;
}

/* ---------- ホーム ---------- */
function renderHome() {
  const showAdd = !OLD_SITE && !S.load('addhomeShown', false) && !window.matchMedia('(display-mode: standalone)').matches;
  const log = S.getLog()[S.today()] || { q: 0, ok: 0, w: 0 };
  const acc = log.q ? Math.round(log.ok / log.q * 100) : null;
  const I = both(() => { const c = counts(allIds()); const next = BLOCKS.findIndex((_, i) => counts(blockIds(i)).n + counts(blockIds(i)).l > 0); return { c, n: WORDS.length, next, left: next >= 0 ? counts(blockIds(next)).n + counts(blockIds(next)).l : 0 }; });
  const hasI = I.i.n > 0;
  let h = (OLD_SITE && !S.load('moveNoticeClosed', false) ? moveCard(true) : '') + (showAdd ? `<div class="card" style="margin-bottom:12px;padding:10px 14px"><b>ホーム画面に追加できます</b> <span class="hint">ブラウザの共有／メニューから</span> <button class="btn sm" data-act="addhomeclose">閉じる</button></div>` : '') + `<div class="summary">
    <button class="stat" data-act="statlist" data-f="k" data-k="w"><div class="num">${I.w.c.k}<small>/${I.w.n}</small></div><div class="lbl">単語 覚えた ›</div></button>
    <button class="stat" data-act="statlist" data-f="c" data-k="w"><div class="num">${I.w.c.c}<small>語</small></div><div class="lbl">単語 チェック ›</div></button>
    <div class="stat"><div class="num">${S.streak()}<small>日</small></div><div class="lbl">連続学習</div></div></div>` + (hasI ? `<div class="summary" style="margin-top:8px">
    <button class="stat" data-act="statlist" data-f="k" data-k="i"><div class="num">${I.i.c.k}<small>/${I.i.n}</small></div><div class="lbl">熟語 覚えた ›</div></button>
    <button class="stat" data-act="statlist" data-f="c" data-k="i"><div class="num">${I.i.c.c}<small>語</small></div><div class="lbl">熟語 チェック ›</div></button>
    <div class="stat"><div class="num">${log.q}<small>問</small></div><div class="lbl">今日の問題数</div></div></div>` : '') + `
    <p class="hint" style="margin-top:8px">今日：${log.q}問${acc === null ? '' : `・正答率 ${acc}%`}</p><div class="stack" style="margin-top:12px">`;
  { const ents = Object.entries(SESSIONS).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
    if (ents.length) { const [k, s] = ents[0];
      h += `<button class="cta primary" data-act="resume" data-k="${esc(k)}"><b>続きから再開</b><span>${esc(sectionLabel(s.label))}・${modeName(s.mode)}（${s.idx}/${s.queue.length}）${ents.length > 1 ? `／ほか${ents.length - 1}件は各セクションから再開できます` : ''}</span><i>▶</i></button>`; } }
  const hasSess = Object.keys(SESSIONS).length;
  ['w', 'i'].forEach((k, j) => { const x = I[k]; if (!x.n || x.next < 0) return;
    h += `<button class="cta${hasSess || j ? '' : ' primary'}" data-act="block" data-k="${k}" data-n="${x.next}"><b>${k === 'i' ? '熟語 ' : ''}§${x.next+1}を学習</b><span>続きの§${x.next+1}・まだ覚えていない ${x.left} ${k === 'i' ? '熟語' : '語'}</span><i>›</i></button>`; });
  ['w', 'i'].forEach(k => { const x = I[k]; if (!x.n || (k === 'i' && !x.c.c)) return;
    h += `<button class="cta" data-act="check" data-k="${k}" ${x.c.c ? '' : 'disabled'}><b>${k === 'i' ? '熟語 ' : ''}チェックだけ復習</b><span>${x.c.c ? `${x.c.c}語を集めて解く` : `チェックがまだありません。間違えた${KN[k]}がここに集まります`}</span><i>⚑</i></button>`; });
  ['w', 'i'].forEach(k => { if (!I[k].n) return;
    h += `<button class="cta" data-act="listenhome" data-k="${k}"><b>${k === 'i' ? '熟語の' : ''}聞き流し</b><span>英語のあとに日本語を自動で読み上げ。範囲を選べます</span><i>♪</i></button>`; });
  h += `</div>`;
  main.innerHTML = h;
}
const modeName = m => MODES.find(x => x.k === m)?.name || m;


const segBar = (c,total) => `<span class="segbar"><i class="k" style="width:${total?c.k/total*100:0}%"></i><i class="c" style="width:${total?c.c/total*100:0}%"></i></span>`;
function renderListenHome() {
  const c = counts(allIds());
  const lvCount = lv => WORDS.filter(w => w.level === lv).length;
  main.innerHTML = `<div class="pagehead"><button class="back" data-act="back" aria-label="戻る">←</button><h1>${K === 'i' ? '熟語の' : ''}聞き流し</h1></div>
  <p class="hint">英語→日本語の順に読み上げます。範囲を選んでください。</p>
  <div class="stack" style="margin-top:10px">
  <button class="cta" data-act="listencheck" ${c.c ? '' : 'disabled'}><b>チェックだけ</b><span>${c.c}語${c.c?'':'（チェックがまだありません）'}</span><i>⚑</i></button>
  <button class="cta" data-act="listenunlearned" ${c.n + c.l ? '' : 'disabled'}><b>未学習だけ</b><span>${c.n + c.l}語・目安 約${Math.round((c.n + c.l)*3.5/60)}分</span><i>›</i></button>
  </div><h2 class="sec">セクションごと</h2><div class="chips">${jumpNs().map(n => `<button class="chip" data-act="blockjump" data-n="${n-1}">${n}〜</button>`).join('')}</div><div class="blkgrid" style="margin-top:10px">
  ${BLOCKS.map((b,i) => { const c = counts(blockIds(i)); return `<button class="blkcell" id="blk-${i}" data-act="listenblock" data-n="${i}" aria-label="§${i+1}"><b>§${i+1}</b>${segBar(c,b.length)}</button>`; }).join('')}
  </div><div class="stack" style="margin-top:14px"><button class="cta" data-act="listenall"><b>全${KN[K]}</b><span>${WORDS.length}語・目安 約${Math.round(WORDS.length*3.5/60)}分</span><i>›</i></button></div>`;
}

/* ---------- セクション一覧・モード選択 ---------- */
function renderBlocks() {
  const jump = jumpNs().map(n => `<button class="chip" data-act="blockjump" data-n="${n - 1}">${n}〜</button>`).join('');
  const next = BLOCKS.findIndex((_, i) => counts(blockIds(i)).n + counts(blockIds(i)).l > 0);
  main.innerHTML = `<div class="pagehead"><h1>${KN[K]}</h1></div><p class="hint">100語ずつ・全${WORDS.length}語。バーは<span class="lg k">緑＝覚えた</span>・<span class="lg c">赤＝チェック</span>・薄い色＝未学習です。</p><div class="chips stickybar" style="margin-top:8px">${jump}</div><div class="blkgrid" style="margin-top:10px">` +
    BLOCKS.map((b, i) => { const c = counts(blockIds(i));
      return `<button class="blkcell${i===next?' next':''}" id="blk-${i}" data-act="block" data-n="${i}" aria-label="§${i+1}${i===next?'（続き）':''}"><b>§${i + 1}</b>${segBar(c,b.length)}</button>`; }).join('') + `</div>`;
}
const MODES = [
  { k: 'quiz', name: '4択クイズ', desc: '日→英・英→日の両方。両方できたら「覚えた」' },
  { k: 'flash', name: 'フラッシュカード（英→日）', desc: 'タップで意味。右スワイプ＝覚えた／左＝チェック' },
  { k: 'flashJE', name: 'フラッシュカード（日→英）', desc: '意味から英語を思い出す。少し難しい' },
  { k: 'cloze', name: '例文穴埋め4択', desc: '例文の空所に入る語を選ぶ（使い方も身につく）' },
  { k: 'listen', name: '聞き流し', desc: '英語→日本語を自動で流し続ける' },
];
function renderModes() {
  const sc = view.v === 'check' ? { type: 'check', k: K } : { type: 'block', n: view.n, k: K };
  const ids = scopeIds(sc); const c = counts(ids);
  const n = Math.min(S.getSettings().chunk, sc.type === 'check' ? c.c : ids.length - c.k);
  let h = `<div class="pagehead"><button class="back" data-act="back" aria-label="戻る">←</button><h1>${scopeLabel(sc)}</h1></div>`;
  if (sc.type === 'block') h += `${bar(c.k / ids.length * 100, 'k')}<p class="hint" style="margin:6px 0">覚えた率 ${Math.round(c.k/ids.length*100)}%（覚えた ${c.k}・チェック ${c.c}・未学習 ${c.n+c.l}）</p>`;
  if (!n) h += `<div class="card empty">${sc.type === 'check' ? 'チェックした${KN[K]}はありません。' : 'このセクションは全部「覚えた」です。一覧で見直せます。'}</div>`;
  else {
    h += `<p class="hint">1回 ${n}語（4択は日→英・英→日の${n * 2}問）。聞き流しはこの範囲の全語を流します。語数は設定で変更できます。途中で閉じても続きから再開できます。</p><div class="modes">` +
      MODES.map(m => `<button class="cta mode" data-act="start" data-mode="${m.k}"><b>${m.name}</b><span>${m.desc}</span></button>`).join('') + `</div>`;
  }
  if (sc.type === 'block') h += `<div class="btnrow" style="margin-top:14px"><button class="btn" data-act="listblock" data-n="${sc.n}">このセクションだけ一覧で見る</button></div>`;
  main.innerHTML = h;
}

/* ---------- 単語一覧 ---------- */
function filtered() {
  const q = listState.q.trim().toLowerCase();
  let ws = listState.blk === 'all' ? WORDS : BLOCKS[+listState.blk];
  return ws.filter(w => {
    const s = S.stateOf(w.id);
    if (listState.f === 'n' && s && s !== 'l') return false;
    if (['c', 'k'].includes(listState.f) && s !== listState.f) return false;
    if (listState.f === 'custom' && !w.custom) return false;
    if (listState.hideKnown && s === 'k') return false;
    return !q || w.word.includes(q) || w.meaning.includes(q);
  });
}
function rowHtml(w) {
  const s = S.stateOf(w.id);
  const sec = Math.floor(WORDS.indexOf(w)/BLOCK_SIZE)+1;
  return `<li class="row" data-id="${w.id}"><button class="main" data-act="detail" data-id="${w.id}"><span class="w">${esc(w.word)} ${s === 'c' ? '<span class="tag c">チェック</span>' : s === 'k' ? '<span class="tag k">覚えた</span>' : ''}</span><span class="m">${esc(w.meaning)}</span><span class="hint">${POS[w.pos]||''}・§${sec}</span><span class="chev" aria-hidden="true">›</span></button>
  <button class="spk" data-act="speak" data-id="${w.id}" aria-label="${esc(w.word)}を聞く">🔊</button>
  <button class="mk k" data-act="mark" data-s="k" data-id="${w.id}" aria-pressed="${s === 'k'}" aria-label="覚えた">覚えた</button>
  <button class="mk c" data-act="mark" data-s="c" data-id="${w.id}" aria-pressed="${s === 'c'}" aria-label="チェック">チェック</button></li>`;
}
function renderRows() {
  const ws = filtered();
  const box = document.getElementById('rows');
  box.className = listState.hideMeaning ? 'hidem' : '';
  box.innerHTML = ws.length ? `<ul class="rows">${ws.slice(0, listState.limit).map(rowHtml).join('')}</ul>` + (ws.length > listState.limit ? `<div class="btnrow" style="margin-top:10px"><button class="btn" data-act="more">もっと見る（残り${ws.length - listState.limit}語）</button></div>` : '') : '<div class="empty">該当する${KN[K]}がありません。<br>原形で検索してみてください。<div class="btnrow" style="margin-top:10px"><button class="btn" data-act="clearsearch">検索をクリア</button></div></div>';
  document.getElementById('listCount').textContent = `${ws.length}語`;
}
function renderList() {
  if (!renderList._loaded) { const saved = S.load('liststate', null); if (saved) listState = { ...listState, ...saved }; renderList._loaded = true; }
  if (K !== listState.k) setKind(listState.k);
  setKind(listState.k);
  const cc = counts(allIds()); const kchip = k => `<button class="chip" data-act="kind" data-k="${k}" aria-pressed="${listState.k === k}">${KN[k]} ${DS[k].items.length}</button>`; const chip = (f, t) => `<button class="chip" data-act="filter" data-f="${f}" aria-pressed="${listState.f === f}">${t}</button>`;
  main.innerHTML = `<div class="pagehead"><h1>英語一覧</h1><span class="hint" id="listCount"></span></div>
  <div class="chips">${kchip('w')}${kchip('i')}</div>
  <div class="stickybar" style="margin-top:8px"><input class="search" id="q" type="search" placeholder="英語・日本語で検索" value="${esc(listState.q)}" autocomplete="off" autocapitalize="none"></div>
  <div class="chips" style="margin-top:8px">${chip('all', 'すべて '+WORDS.length)}${chip('c', 'チェック '+cc.c)}${chip('k', '覚えた '+cc.k)}${K === 'w' ? chip('custom', '自分で追加 '+WORDS.filter(w=>w.custom).length) : ''}</div>
  <div class="chips" style="margin-top:6px"><select class="chip" id="blk" aria-label="セクション"><option value="all">全セクション</option>${BLOCKS.map((_, i) => `<option value="${i}" ${String(listState.blk) === String(i) ? 'selected' : ''}>${blockTitle(i)}</option>`).join('')}</select>
  <button class="chip" data-act="toggle" data-k="hideKnown" aria-pressed="${listState.hideKnown}">覚えた${KN[K]}を隠す</button>
  <button class="chip" data-act="toggle" data-k="hideMeaning" aria-pressed="${listState.hideMeaning}">意味を隠す</button></div>
  ${K === 'w' ? '<details class="card" style="margin-top:10px"><summary><b>単語を追加</b></summary><div style="display:grid;gap:8px;margin-top:8px"><input class="search" id="cw" placeholder="英単語" autocapitalize="none"><input class="search" id="cm" placeholder="意味"><p class="hint" id="adderr" style="color:var(--ng)"></p><button class="btn main" data-act="addcustom">追加する</button></div></details>' : ''}<div id="rows"></div>`;
  document.getElementById('q').addEventListener('input', e => { listState.q = e.target.value; listState.limit = 50; renderRows(); });
  document.getElementById('blk').addEventListener('change', e => { listState.blk = e.target.value; listState.limit = 50; renderRows(); });
  renderRows();
}

/* ---------- 単語詳細 ---------- */
function openDetail(id) {
  const w = BY[id]; const s = S.stateOf(id);
  const bg = document.createElement('div'); bg.className = 'sheetbg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(w.word)}の詳細">
    <div style="display:flex;align-items:center;gap:8px"><h2 style="flex:1">${esc(w.word)}</h2><button class="spk" data-s="speak" aria-label="聞く">🔊</button></div>
    <p class="hint">${esc(w.ipa)}　${POS[w.pos]}　<span class="tag">${LV[w.level]}</span></p>
    <div class="dl"><div><div class="lab">意味</div><div style="font-size:20px" id="dmeaning">${listState.hideMeaning&&view.v==='list'?'（隠しています。タップで表示）':esc(w.meaning)}</div></div>
    <div><div class="lab">例文</div><div>${esc(w.example)}</div><div class="hint">${esc(w.example_ja)}</div></div>
    ${w.derived?.length ? `<div><div class="lab">派生語・関連語</div>${w.derived.map(d => `<div>${esc(d)}</div>`).join('')}</div>` : ''}
    <div><div class="lab">状態：<span id="stlbl">${S.STATE_LABEL[s]}</span></div><div class="btnrow" style="margin-top:6px">
      <button class="btn ok" data-s="k">覚えた</button><button class="btn ng" data-s="c">チェック</button><button class="btn" data-s="">未学習に戻す</button></div></div>
    <div class="btnrow"><button class="btn" data-s="prev">← 前の単語</button><button class="btn" data-s="next">次の単語 →</button></div>
    ${w.custom ? '<button class="btn danger" data-s="delcustom">この単語を削除</button>' : ''}
    <button class="btn main" data-s="close">閉じる</button></div></div>`;
  document.body.appendChild(bg);
  { const list = view.v === 'list' ? filtered() : WORDS; const idx = list.findIndex(x => x.id === id);
    const pv=bg.querySelector('[data-s=prev]'), nx=bg.querySelector('[data-s=next]');
    if(pv) pv.disabled = idx<=0; if(nx) nx.disabled = idx<0||idx>=list.length-1;
    const un=bg.querySelector('[data-s=""]'); if(un) un.disabled = !s||s==='l';
    const dm=bg.querySelector('#dmeaning'); if(dm&&listState.hideMeaning&&view.v==='list') dm.addEventListener('click',()=>{dm.textContent=w.meaning;});
  }
  const close = () => { bg.remove(); if (view.v === 'list') renderRows(); else if (view.v === 'result') renderResult(); };
  const nav = dir => { const list = view.v === 'list' ? filtered() : WORDS; const idx = list.findIndex(x => x.id === id); const nx = list[idx + dir]; if (nx) { bg.remove(); openDetail(nx.id); return true; } return false; };
  { // 左スワイプ=次の単語、右スワイプ=前の単語、下スワイプ=閉じる（ボタンも残す）
    const sheet = bg.querySelector('.sheet');
    const hint = document.createElement('p'); hint.className = 'hint'; hint.style.textAlign = 'center';
    hint.textContent = '左スワイプ：次の単語　右スワイプ：前の単語　下スワイプ：閉じる';
    sheet.appendChild(hint);
    let sx = 0, sy = 0, ly = 0, dx = 0, dy = 0, mode = '', swiped = false;
    sheet.addEventListener('touchstart', e => { const t = e.changedTouches[0]; sx = t.clientX; sy = ly = t.clientY; dx = dy = 0; mode = ''; swiped = false; sheet.style.transition = 'none'; }, { passive: true });
    sheet.addEventListener('touchmove', e => {
      const t = e.changedTouches[0]; dx = t.clientX - sx; dy = t.clientY - sy;
      if (!mode) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) mode = 'h';
        else if (dy > 12 && dy > Math.abs(dx) * 1.2 && sheet.scrollTop <= 0) mode = 'v';
        else if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) mode = 'scroll';
        else { ly = t.clientY; return; }
      }
      if (mode === 'scroll') { e.preventDefault(); sheet.scrollTop -= t.clientY - ly; ly = t.clientY; return; }
      ly = t.clientY;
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
    else if (v === 'delcustom') showConfirm('この単語を削除しますか？', '削除する', () => { S.removeCustom(id); DS.w.items = WORDS = WORDS.filter(x => x.id !== id); delete BY[id]; close(); });
    else if (v === 'speak') speakWord(w);
    else { S.setState(id, v); bg.querySelector('#stlbl').textContent = S.STATE_LABEL[v]; const un=bg.querySelector('[data-s=""]'); if(un) un.disabled=!v; toast(v==='k'?'覚えたにしました':v==='c'?'チェックにしました':'未学習に戻しました'); }
  });
  speakAuto(w);
}

/* ---------- セッション ---------- */
function startSession(sc, mode, ids) {
  ids = ids || pickChunk(sc, mode);
  if (!ids.length) return;
  if (mode === 'listen') { go('drill', { listen: { sc, ids } }); return; }
  let queue;
  if (mode === 'quiz') {
    const sh = shuffle(ids), half = Math.ceil(sh.length / 2), A = sh.slice(0, half), B = sh.slice(half);
    queue = [...shuffle([...A.map(id => ({ id, d: 'ej' })), ...B.map(id => ({ id, d: 'je' }))]), ...shuffle([...A.map(id => ({ id, d: 'je' })), ...B.map(id => ({ id, d: 'ej' }))])];
  } else queue = ids.map(id => ({ id, d: mode }));
  SESS = { v: 1, mode, scope: sc, label: scopeLabel(sc), ids, queue, idx: 0, ans: [], ms: 0, at: Date.now() };
  SESSIONS[sessKey(sc, mode)] = SESS; saveSessions();
  go('drill');
}

function finishSession() {
  const ss = SESS;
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
  
  RESULT = { mode: ss.mode, scope: ss.scope, label: ss.label, ids: ss.ids, ans: ss.ans, ms: ss.ms };
  delete SESSIONS[sessKey(ss.scope, ss.mode)]; saveSessions(); SESS = null;
  go('result');
}

/* ---------- 演習 ---------- */
function renderDrill() {
  if (view.listen) return renderListen();
  const ss = SESS;
  if (!ss) return go('home');
  if (ss.idx >= ss.queue.length) return finishSession();
  if (ss.mode.startsWith('flash')) renderFlash(); else renderQuiz();
}
const drillTop = () => `<div class="drill-top"><button class="back" data-act="quit" style="min-height:36px" aria-label="中断">×</button>${bar(SESS.idx / SESS.queue.length * 100)}<span class="cnt">${SESS.idx + 1} / ${SESS.queue.length}</span></div>`;

function distractors(w, kind) {
  const key = kind === 'ja' ? 'dj' : 'de', val = x => (kind === 'ja' ? x.meaning : x.word);
  const correct = val(w);
  let d = [...new Set(w[key].filter(x => x && x !== correct && x.toLowerCase() !== w.word))];
  d = shuffle(d).slice(0, 3);
  const parts = s => String(s).split(/[、・]/).map(x => x.replace(/[〜～をにがはへとで（）()]/g, '').trim()).filter(Boolean);
  const mine = parts(w.meaning);
  const overlaps = r => parts(r.meaning).some(a => mine.some(b => a.includes(b) || b.includes(a)));
  d = d.filter(x => { const r = WORDS.find(y => val(y) === x); return !r || !overlaps(r); });
  const pool = shuffle(BYPOS[w.pos] || WORDS);
  for (const r of pool) { if (d.length >= 3) break; if (r.id !== w.id && val(r) !== correct && !d.includes(val(r)) && !overlaps(r)) d.push(val(r)); }
  return d;
}

function renderQuiz() {
  view.quizSwipeCleanup?.(); view.quizSwipeCleanup = null;
  const ss = SESS, it = ss.queue[ss.idx], w = BY[it.id];
  const mode = ss.mode === 'quiz' ? it.d : ss.mode; // ej / je / cloze / audio
  const meaningChoices = mode === 'ej' || mode === 'audio';
  const correct = meaningChoices ? w.meaning : w.word;
  const choices = shuffle([correct, ...distractors(w, meaningChoices ? 'ja' : 'en')]);
  let q = '';
  if (mode === 'ej') q = `<div class="dirlbl">英語 → 日本語</div><div class="big">${esc(w.word)}</div><div class="ipa">${esc(w.ipa)}</div><button class="spk" data-act="speak" data-id="${w.id}" style="margin:6px auto 0" aria-label="もう一度聞く">🔊</button>`;
  else if (mode === 'je') q = `<div class="dirlbl">日本語 → 英語（${POS[w.pos]}）</div><div class="big ja">${esc(w.meaning)}</div>`;
  else if (mode === 'cloze') {
    const i = w.example.indexOf(w.form);
    q = `<div class="dirlbl">空所に入る語を選ぶ（原形で表示）</div><p class="sent">${esc(w.example.slice(0, i))}<u>&nbsp;</u>${esc(w.example.slice(i + w.form.length))}</p><p class="sub">${esc(w.example_ja)}</p>`;
  } else q = `<div class="dirlbl">音を聞いて、意味を選ぶ</div><button class="btn main" data-act="speak" data-id="${w.id}" style="margin:12px auto;font-size:22px;padding:14px 28px">🔊 もう一度聞く</button>`;
  const timer = S.getSettings().timer ? '<div class="timer"><i id="tbar" style="width:100%"></i></div>' : '';
  main.innerHTML = `${drillTop()}${timer}<div class="q">${q}</div><div class="choices">${choices.map((c, i) => `<button class="choice" data-act="pick" data-i="${i}"><span class="n">${i + 1}</span><span>${esc(c)}</span></button>`).join('')}</div><button class="btn" id="unknownBtn" data-act="unknown" style="width:100%;margin-top:10px;color:var(--ink-soft)">わからない</button><div id="fb"></div>
  <div class="actionbar" id="ab" hidden><div class="in"><p class="hint" style="text-align:center;margin:0 0 6px">左スワイプ：次へ　右スワイプ：1つ前に戻って選び直し</p><button class="btn main" data-act="next" id="nextBtn">次へ</button></div></div>`;
  const t0 = Date.now(); let done = false, tm = null;
  const answer = (i, unknown = false) => {
    if (done) return; done = true; clearInterval(tm);
    const ok = i >= 0 && choices[i] === correct;
    const ms = Math.min(Date.now() - t0, 60000);
    ss.ans.push({ id: w.id, d: mode, ok, ms, prev: S.stateOf(w.id), day: S.today(), ...(unknown ? { unknown: true } : {}) }); ss.ms += ms; if (!ok) S.setState(w.id, 'c'); S.addLog(1, ok ? 1 : 0, 0);
    main.querySelectorAll('.choice').forEach((b, j) => { b.disabled = true; if (choices[j] === correct) b.classList.add('right'); else if (j === i) b.classList.add('wrong'); });
    const ub = document.getElementById('unknownBtn'); if (ub) ub.hidden = true;
    document.getElementById('fb').innerHTML = `<div class="fb"><div class="v ${ok ? 'ok' : 'ng'}">${ok ? '正解' : unknown ? 'わからない' : i < 0 ? '時間切れ' : '不正解'}</div><div><b>${esc(w.word)}</b> <span class="hint">${esc(w.ipa)}</span>　${esc(w.meaning)}</div><div class="ex">${esc(w.example)}</div><div class="exj">${esc(w.example_ja)}</div></div>`;
    ss.idx++; saveSessions();
    const ab = document.getElementById('ab'); ab.hidden = false;
    document.getElementById('nextBtn').textContent = ss.idx >= ss.queue.length ? '結果を見る' : '次へ';
    document.getElementById('nextBtn').focus({ preventScroll: true });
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
        ss.ms = Math.max(0, ss.ms - (a.ms || 0));
        if ((!a.day || a.day === S.today()) && (S.getLog()[S.today()]?.q || 0) > 0) S.addLog(-1, a.ok ? -1 : 0, 0);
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

function renderFlash() {
  const ss = SESS, it = ss.queue[ss.idx], w = BY[it.id], je = ss.mode === 'flashJE';
  const front = je ? `<div class="dirlbl hint">${POS[w.pos]}</div><div class="big ja">${esc(w.meaning)}</div><div class="tap">タップで英語を見る</div>`
    : `<div class="big">${esc(w.word)}</div><div class="ipa hint">${esc(w.ipa)}</div><div class="tap">タップで意味を見る</div>`;
  const back = je ? `<div class="big">${esc(w.word)}</div><div class="ipa hint">${esc(w.ipa)}</div>` : `<div class="big">${esc(w.word)}</div><div class="ipa hint">${esc(w.ipa)}</div><div class="big ja" style="margin-top:6px">${esc(w.meaning)}</div>`;
  main.innerHTML = `${drillTop()}<div class="swipehint"><span>← チェック</span><span>覚えた →</span></div>
  <div class="fc" id="fc"><div id="fcbody">${front}</div></div>
  <div class="btnrow"><button class="btn ng" data-act="rate" data-ok="0">⚑ チェック</button><button class="btn ok" data-act="rate" data-ok="1">覚えた</button></div>
  <div class="btnrow" style="margin-top:8px"><button class="btn" data-act="speak" data-id="${w.id}">🔊 もう一度聞く</button></div>`;
  const fc = document.getElementById('fc'), body = document.getElementById('fcbody');
  const t0 = Date.now(); let flipped = false, x0 = null, dx = 0, finished = false;
  const flip = () => {
    if (flipped) return; flipped = true;
    body.innerHTML = `${back}<div class="more"><div>${esc(w.example)}</div><div class="hint">${esc(w.example_ja)}</div>${je ? `<div class="hint">${esc(w.meaning)}</div>` : ''}</div>`;
    if (je) speakAuto(w);
  };
  const rate = ok => {
    if (finished) return; finished = true;
    const ms = Math.min(Date.now() - t0, 60000);
    ss.ans.push({ id: w.id, d: ss.mode, ok, ms }); ss.ms += ms; S.addLog(0, 0, 1);
    S.setState(w.id, ok ? 'k' : 'c');
    fc.classList.add(ok ? 'tok' : 'tng'); fc.style.transform = `translateX(${ok ? 120 : -120}%)`;
    ss.idx++; saveSessions();
    setTimeout(renderDrill, 160);
  };
  view.rate = rate;
  fc.addEventListener('pointerdown', e => { x0 = e.clientX; dx = 0; fc.classList.add('drag'); fc.setPointerCapture?.(e.pointerId); });
  fc.addEventListener('pointermove', e => { if (x0 === null) return; dx = e.clientX - x0; fc.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`; fc.classList.toggle('tok', dx > 60); fc.classList.toggle('tng', dx < -60); });
  const up = () => { if (x0 === null) return; fc.classList.remove('drag'); x0 = null;
    if (dx > 90) rate(true); else if (dx < -90) rate(false); else { fc.style.transform = ''; fc.classList.remove('tok', 'tng'); if (Math.abs(dx) < 8) flip(); } };
  fc.addEventListener('pointerup', up); fc.addEventListener('pointercancel', () => { x0 = null; fc.style.transform = ''; fc.classList.remove('drag', 'tok', 'tng'); });
  cleanup = () => { view.rate = null; };
  if (!je) setTimeout(() => speakAuto(w), 150);
}

/* ---------- 聞き流し ---------- */
function renderListen() {
  const { sc, ids } = view.listen;
  let order = [...ids], playing = false, token = 0, hideM = false, status = ''; const posKey = 'listenpos:' + (sc.k === 'i' ? 'i:' : '') + sc.type + ':' + (sc.n ?? ''); let i = Math.min(S.load(posKey, 0), ids.length - 1); const pref = S.load('listenpref', { gap: 0.5, speed: 1.25, random: false }); let gap = pref.gap, speed = pref.speed; if (pref.random) order = shuffle(ids);
  const draw = () => {
    main.innerHTML = `<div class="pagehead"><button class="back" data-act="stoplisten" aria-label="戻る">←</button><h1>聞き流し</h1></div><p class="hint">${esc(scopeLabel(sc))}・${order.length}語。英語→日本語を順に流します。</p>
    <div class="listenctl"><div class="q" style="margin-top:10px"><div class="big" id="lw">${esc(BY[order[i]].word)}</div><div class="big ja" id="lm" style="font-size:20px">${hideM?'（意味を隠しています）':esc(BY[order[i]].meaning)}</div><div class="hint">${i + 1} / ${order.length}</div><div class="hint" id="lstatus">${esc(status)}</div></div>
    <div class="lbtns"><button class="btn" data-act="lprev" ${i===0?'disabled':''}>⏮ 前へ</button><button class="btn main" data-act="lplay">${playing ? '⏸ 一時停止' : '▶ 再生'}</button><button class="btn" data-act="lnext" ${i>=order.length-1?'disabled':''}>次へ ⏭</button></div>
    <div class="btnrow" style="margin-top:8px"><button class="btn" data-act="lhide" aria-pressed="${hideM}">意味を${hideM?'表示':'隠す'}</button><button class="btn ok" data-act="lmark" data-s="k">覚えた</button><button class="btn ng" data-act="lmark" data-s="c">チェック</button></div></div>
    <details style="margin-top:10px" ${view.listenOpen ? 'open' : ''}><summary class="btn" style="cursor:pointer;text-align:center">聞き流し設定</summary><div class="set"><span>間隔</span><div class="seg">${[0, 0.5, 1, 2].map(g => `<button data-act="lgap" data-g="${g}" aria-pressed="${gap === g}">${g}秒</button>`).join('')}</div></div>
    <div class="set"><span>読み上げ速度</span><div class="seg">${[0.8, 1, 1.25, 1.5, 2].map(g => `<button data-act="lspeed" data-g="${g}" aria-pressed="${speed === g}">${g}倍</button>`).join('')}</div></div>
    <div class="set"><span>順番</span><div class="seg"><button data-act="lord" data-r="0" aria-pressed="${order.join() === ids.join()}">順番</button><button data-act="lord" data-r="1" aria-pressed="${order.join() !== ids.join()}">ランダム</button></div></div></details>
    <h2 class="sec">この範囲の単語（${order.length}語）</h2><ul class="rows">${order.map((id, idx) => { const w = BY[id]; return `<li class="row"><button class="main" data-act="ljump" data-i="${idx}"><span class="w">${idx === i ? '▶ ' : ''}${esc(w.word)}</span><span class="m">${esc(w.meaning)}</span></button></li>`; }).join('')}</ul>`;
  };
  const upd = () => { draw(); };
  const savePos=()=>S.save(posKey,i);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const loop = async () => {
    const my = ++token;
    while (playing && my === token) {
      const w = BY[order[i]]; draw(); S.touchLearning(w.id);
      preloadNext(order, i);
      try{ await Promise.race([speakWord(w, speed), sleep(15000).then(()=>{throw new Error('timeout')})]); }catch{ status='音声を再生できませんでした。再生ボタンを押し直してください。'; playing=false; draw(); return; }
      if (my !== token) return; await sleep(150); if (my !== token) return;
      try{ await speakMeaning(w, speed); }catch{}
      if (my !== token) return;
      await sleep(gap * 1000); if (my !== token) return;
      if (i >= order.length-1) { playing=false; status='最後まで再生しました。'; savePos(); draw(); return; }
      i++; savePos();
    }
  };
  const L = {
    lplay: () => { playing = !playing; if (playing) loop(); else { token++; stop(); } draw(); },
    lnext: () => { if(i>=order.length-1) return; token++; stop(); i++; savePos(); if (playing) loop(); else draw(); },
    lprev: () => { if(i<=0) return; token++; stop(); i--; savePos(); if (playing) loop(); else draw(); },
    lgap: el => { view.listenOpen = true; gap = +el.dataset.g; S.save('listenpref', { gap, speed, random: order.join() !== ids.join() }); draw(); },
    lspeed: el => { view.listenOpen = true; speed = +el.dataset.g; S.save('listenpref', { gap, speed, random: order.join() !== ids.join() }); draw(); },
    lord: el => { view.listenOpen = true; order = el.dataset.r === '1' ? shuffle(ids) : [...ids]; S.save('listenpref', { gap, speed, random: el.dataset.r === '1' }); i = 0; token++; stop(); if (playing) loop(); draw(); },
    ljump: el => { token++; stop(); i = +el.dataset.i; savePos(); playing=true; loop(); window.scrollTo(0, 0); },
    lhide: () => { hideM=!hideM; draw(); },
    lmark: el => { S.setState(order[i], el.dataset.s); toast(el.dataset.s==='k'?'覚えたにしました':'チェックにしました'); },
    stoplisten: () => goBack(),
  };
  view.L = L;
  cleanup = () => { token++; playing = false; view.L = null; };
  draw();
  if (!canSpeak()) main.insertAdjacentHTML('beforeend', '<p class="hint" style="margin-top:12px">この端末では音声合成が使えません。</p>');
}

/* ---------- 結果 ---------- */
function renderResult() {
  const R = RESULT; if (!R) return go('home');
  const flash = R.mode.startsWith('flash');
  const ok = R.ans.filter(a => a.ok).length, total = R.ans.length;
  const wrongIds = [...new Set(R.ans.filter(a => !a.ok).map(a => a.id))];
  const chk = R.ids.filter(id => S.stateOf(id) === 'c');
  const known = R.ids.filter(id => S.stateOf(id) === 'k').length;
  const sc = R.scope;
  const nextCount = sc.type === 'block' ? pickChunk(sc, R.mode).length : 0;
  const perWord = {}; R.ans.forEach(a => { (perWord[a.id] ||= []).push(a); });
  main.innerHTML = `<div class="pagehead"><h1>結果</h1></div><p class="hint">${esc(R.label)}・${modeName(R.mode)}</p>
  <div class="res"><div class="stat"><div class="num">${flash ? known : total ? Math.round(ok / total * 100) : 0}<small>${flash ? `/${R.ids.length}` : '%'}</small></div><div class="lbl">${flash ? '覚えた' : '正答率'}</div></div>
  <div class="stat"><div class="num">${flash ? chk.length : `${ok}<small>/${total}</small>`}</div><div class="lbl">${flash ? 'チェック' : '正解数'}</div></div>
  <div class="stat"><div class="num" style="font-size:17px">${fmtTime(R.ms)}</div><div class="lbl">所要時間</div></div></div>
  <div class="stack">
  ${wrongIds.length && !flash ? `<button class="cta primary" data-act="retry" data-w="1"><b>間違えた単語だけもう一度</b><span>${wrongIds.length}語</span><i>↻</i></button>` : ''}
  ${chk.length ? `<button class="cta${wrongIds.length && !flash ? '' : ' primary'}" data-act="retry" data-w="0"><b>チェックだけもう一度</b><span>この回のチェック ${chk.length}語</span><i>⚑</i></button>` : ''}
  ${nextCount ? `<button class="cta" data-act="again"><b>次の${nextCount}語へ</b><span>同じモードで続ける</span><i>›</i></button>` : ''}
  <button class="cta" data-act="home"><b>ホームへ</b><span></span><i>⌂</i></button></div>
  <h2 class="sec">解いた単語（${R.ids.length}語）</h2><p class="hint">ここで「覚えた」「チェック」を付け替えられます。</p>
  <ul class="rows">${R.ids.map(id => { const w = BY[id], a = perWord[id] || [], good = a.length && a.every(x => x.ok); const s = S.stateOf(id);
    return `<li class="row" data-id="${id}"><button class="main" data-act="detail" data-id="${id}"><span class="w">${good ? '<span style="color:var(--ok)">○</span>' : '<span style="color:var(--ng)">✗</span>'} ${esc(w.word)}</span><span class="m">${esc(w.meaning)}</span></button>
    <button class="spk" data-act="speak" data-id="${id}" aria-label="聞く">🔊</button>
    <button class="mk k" data-act="rmark" data-s="k" data-id="${id}" aria-pressed="${s === 'k'}">覚えた</button><button class="mk c" data-act="rmark" data-s="c" data-id="${id}" aria-pressed="${s === 'c'}">⚑</button></li>`; }).join('')}</ul>`;
}

/* ---------- 設定 ---------- */
function renderSettings() {
  const s = S.getSettings();
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, t]) => `<button data-act="set" data-k="${key}" data-v="${v}" aria-pressed="${String(s[key]) === String(v)}">${t}</button>`).join('')}</div>`;
  main.innerHTML = `<div class="pagehead"><h1>設定</h1></div>${OLD_SITE ? moveCard(false) : ''}<div class="card">
  <div class="set"><span>音声の自動再生<small>4択・フラッシュ・詳細で単語が出たとき</small></span>${seg('autoPlay', [[true, 'ON'], [false, 'OFF']])}</div>
  <div class="set"><span>再生速度<small>英語の読み上げ</small></span>${seg('rate', [[0.7, '0.7倍'], [0.9, '0.9倍'], [1.1, '1.1倍']])}<button class="btn sm" data-act="ratetest">試聴</button></div>
  <div class="set"><span>出題順<small>1回の中の並び</small></span>${seg('shuffle', [[true, 'シャッフル'], [false, '順番']])}</div>
  <div class="set"><span>1回の語数</span>${seg('chunk', [[5, '5語'], [10, '10語'], [20, '20語'], [30, '30語']])}</div>
  <div class="set"><span>語数を指定<small>1〜100語</small></span><span style="display:flex;gap:6px;align-items:center;flex:none"><input class="search" id="chunkin" type="number" onchange="document.querySelector('[data-act=chunkset]').click()" min="1" max="100" value="${s.chunk}" style="width:64px"><button class="btn" data-act="chunkset">決定</button></span></div>
  <div class="set"><span>制限時間<small>4択の1問あたり</small></span>${seg('timer', [[true, 'ON'], [false, 'OFF']])}</div>
  <div class="set"><span>制限時間の秒数</span>${seg('timerSec', [[5,'5秒'],[10,'10秒'],[15,'15秒'],[20,'20秒']])}</div>
  <div class="set"><span>外観</span>${seg('theme', [['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']])}</div></div>
  <h2 class="sec">バックアップ</h2><div class="card"><p class="hint">記録はこの端末だけに保存されます。書き出すとJSONファイルになります。読み込むと今の記録に上書きされます。他人に渡さないでください。</p>
  <div class="btnrow" style="margin-top:10px"><button class="btn" data-act="export">書き出す</button><label class="btn" style="text-align:center">読み込む<input type="file" id="imp" accept="application/json" hidden></label></div>
  <h2 class="sec">削除</h2><div class="btnrow" style="margin-top:24px"><button class="btn danger" data-act="reset">学習記録をすべて削除</button></div>
  <p class="hint" style="margin-top:8px">共用の端末では、使い終わったら削除してください。</p></div>
  `;
  document.getElementById('imp').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try { S.importAll(await f.text()); SESSIONS = S.load('sessions', {}); showAlert('読み込みました。'); go('home'); } catch (err) { showAlert('読み込めませんでした：' + err.message); }
  });
}

/* ---------- イベント ---------- */
const sc0 = () => (view.v === 'check' ? { type: 'check', k: K } : { type: 'block', n: view.n, k: K });
const ACT = {
  statlist: el => { listState={...listState,k:el.dataset.k==='i'?'i':'w',f:el.dataset.f,blk:'all',q:'',limit:50}; go('list'); },
  kind: el => { listState = { ...listState, k: el.dataset.k === 'i' ? 'i' : 'w', f: 'all', blk: 'all', q: '', limit: 50 }; S.save('liststate', listState); setKind(listState.k); view.k = K; renderList(); },
  clearsearch: () => { listState.q=''; renderList(); },
  ratetest: () => speakWord(DS.w.items.find(w => w.word === 'example') || DS.w.items[0]),
  moveclose: () => { S.save('moveNoticeClosed', true); renderHome(); },
  addhomeclose: () => { S.save('addhomeShown', true); renderHome(); },
  home: () => go('home'), blocks: () => go('blocks'), back: () => goBack(),
  block: el => go('block', { n: +el.dataset.n, k: el.dataset.k || K }),
  blockjump: el => document.getElementById('blk-' + el.dataset.n)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  check: el => go('check', { k: el.dataset.k || K }),
  listenhome: el => go('listenhome', { k: el.dataset.k || K }),
  listenall: () => startSession({ type: 'all', k: K }, 'listen'),
  listencheck: () => startSession({ type: 'check', k: K }, 'listen'),
  listenunlearned: () => startSession({ type: 'unlearned', k: K }, 'listen'),
  listenlevel: el => startSession({ type: 'level', lv: +el.dataset.lv, k: K }, 'listen'),
  listenblock: el => startSession({ type: 'block', n: +el.dataset.n, k: K }, 'listen'),
  listblock: el => { listState = { ...listState, k: K, blk: String(el.dataset.n), f: 'all', q: '', limit: 50 }; S.save('liststate', listState); go('list', { keepList: true }); },
  resume: el => { SESS = SESSIONS[el.dataset.k]; go('drill'); },
  start: el => { const k = sessKey(sc0(), el.dataset.mode); if (SESSIONS[k]) { SESS = SESSIONS[k]; go('drill'); } else startSession(sc0(), el.dataset.mode); },
  quit: () => goBack(),
  pick: el => view.answer?.(+el.dataset.i),
  unknown: () => view.answer?.(-1, true),
  next: () => renderDrill(),
  rate: el => view.rate?.(el.dataset.ok === '1'),
  speak: el => speakWord(BY[el.dataset.id]),
  detail: el => openDetail(el.dataset.id),
  more: () => { listState.limit += 200; renderRows(); },
  addcustom: () => {
    const word = document.getElementById('cw').value.trim(), meaning = document.getElementById('cm').value.trim();
    const err=m=>{const e=document.getElementById('adderr'); if(e)e.textContent=m;}; if (!word || !meaning) { err('英単語と意味を入れてください。'); return; }
    if (!/^[A-Za-z][A-Za-z' -]*$/.test(word)) { err('英単語の欄には英語を入れてください。'); return; }
    if (!/[ぁ-んァ-ヶ一-龠]/.test(meaning)) { err('意味の欄には日本語を入れてください。'); return; }
    const w = { id: 'custom-' + Date.now(), word, meaning, pos: '名', ipa: '', example: '', example_ja: '', level: 1, derived: [], custom: true };
    S.addCustom(w); DS.w.items.push(w); BY[w.id] = w; (DS.w.bypos[w.pos] ||= []).push(w);
    listState.q = ''; listState.f = 'custom'; renderList();
  },
  filter: el => { listState.f = el.dataset.f; listState.limit = 50; document.querySelectorAll('[data-act=filter]').forEach(b => b.setAttribute('aria-pressed', b === el)); renderRows(); },
  toggle: el => { const k = el.dataset.k; listState[k] = !listState[k]; S.save('liststate', listState); el.setAttribute('aria-pressed', listState[k]); renderRows(); },
  mark: el => {
    const id = el.dataset.id, s = el.dataset.s;
    S.setState(id, S.stateOf(id) === s ? '' : s);
    renderRows();
  },
  rmark: el => {
    const id = el.dataset.id, s = el.dataset.s;
    S.setState(id, S.stateOf(id) === s ? '' : s);
    const row = el.closest('.row'), st = S.stateOf(id);
    row.querySelectorAll('.mk').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === st));
  },
  retry: el => {
    const wrong = el.dataset.w === '1';
    const ids = wrong ? [...new Set(RESULT.ans.filter(a => !a.ok).map(a => a.id))] : RESULT.ids.filter(id => S.stateOf(id) === 'c');
    startSession(RESULT.scope, RESULT.mode, ids);
  },
  again: () => startSession(RESULT.scope, RESULT.mode),
  set: el => {
    const v = el.dataset.v, k = el.dataset.k;
    S.setSettings({ [k]: v === 'true' ? true : v === 'false' ? false : isNaN(v) ? v : +v });
    if (k === 'theme') applyTheme();
    renderSettings(); toast('保存しました');
  },
  chunkset: () => { const raw=+document.getElementById('chunkin').value||10; const v = Math.max(1, Math.min(100, raw)); S.setSettings({ chunk: v }); renderSettings(); toast(raw!==v?`1〜100語のため ${v}語にしました`:'保存しました'); },
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([S.exportAll()], { type: 'application/json' }));
    a.download = `qloop-words-backup-${S.today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  reset: () => showConfirm('学習記録をすべて削除します。元に戻せません。よろしいですか？', '削除する', () => { S.resetAll(); SESS = null; SESSIONS = {}; RESULT = null; go('home'); }),
};
main.addEventListener('click', e => {
  if (view.suppressClickUntil && Date.now() < view.suppressClickUntil) return;
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const f = ACT[el.dataset.act] || view.L?.[el.dataset.act];
  f?.(el);
});

/* ---------- 外観・SW ---------- */
function applyTheme() {
  const t = S.getSettings().theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
  document.getElementById('themeIcon').textContent = { auto: '◐', light: '☀', dark: '☾' }[t]; document.getElementById('themeBtn').setAttribute('aria-label','外観：'+{auto:'自動',light:'ライト',dark:'ダーク'}[t]+'（押すと切り替え）'); document.getElementById('themeBtn').title='外観：'+{auto:'自動',light:'ライト',dark:'ダーク'}[t];
}
document.getElementById('themeBtn').addEventListener('click', () => {
  const order = ['auto', 'light', 'dark'], t = S.getSettings().theme;
  S.setSettings({ theme: order[(order.indexOf(t) + 1) % 3] }); applyTheme();
  if (view.v === 'settings') renderSettings();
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
