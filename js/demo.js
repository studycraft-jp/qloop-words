// セクション画面の「お手本」。やり方ごとに、これから出る語で操作を小さく実演する。記録には触れない。
import { ms } from './motion.js';
import { getSettings } from './store.js';

const el = (cls, ...kids) => { const e = document.createElement('span'); e.className = cls; e.append(...kids); return e; };
// 長い訳は最初の1つだけ見せる
const gloss = m => (m.length <= 10 ? m : m.split('、')[0]);
const fits = w => w.word === w.form && w.word.length <= 16 && w.example.length <= 58 && w.example.includes(w.form)
  && gloss(w.meaning).length <= 10 && !gloss(w.meaning).includes('（')
  && w.de?.length > 2 && w.de.every(x => x.length <= 17) && w.dj?.length > 2 && w.dj.every(x => gloss(x).length <= 14);
// 小さい枠に収まる語を選ぶ。残りの語に無ければ、範囲を広げて探す。
export function demoWords(...lists) {
  const out = [];
  for (const l of lists) for (const w of l) { if (out.length < 6 && fits(w) && !out.includes(w)) out.push(w); }
  return out;
}

// 1場面を作る。返すのは [置く要素, 完成形にする関数, 動かす関数]。動かす関数は T(待ち時間, すること) を並べ、最後の時刻を返す。
const SCENES = {
  flash: (ws, n) => card(ws[n], n, false),
  flashJE: (ws, n) => card(ws[n], n, true),
  quiz(ws, n) {
    const w = ws[n], je = n > 0, right = el('', je ? w.word : gloss(w.meaning));
    const opts = (je ? w.de : w.dj.map(gloss)).slice(0, 3).map(x => el('', x)); opts.splice(n + 1, 0, right);
    return [[el(je ? 'dm-q ja' : 'dm-q', je ? gloss(w.meaning) : w.word), el('dm-opts', ...opts)], () => right.classList.add('ok'),
      ({ T, tap }) => { tap(right, 600); T(1120, () => right.classList.add('ok')); return 2500; }];
  },
  cloze(ws, n) {
    const w = ws[n], i = w.example.indexOf(w.form), hole = el('dm-hole', w.form), right = el('', w.word);
    const opts = w.de.slice(0, 3).map(x => el('', x)); opts.splice(n ? 0 : 1, 0, right);
    const fill = () => { hole.classList.add('on'); right.classList.add('ok'); };
    return [[el('dm-sent', w.example.slice(0, i), hole, w.example.slice(i + w.form.length)), el('dm-opts two', ...opts)], fill,
      ({ T, tap, ani }) => {
        tap(right, 700);
        T(1220, () => { const a = right.getBoundingClientRect(), b = hole.getBoundingClientRect(), fly = el('dm-fly', w.word); right.append(fly); right.classList.add('ok');
          ani(fly, [{ transform: 'none' }, { transform: `translate(${b.left + b.width / 2 - a.left - a.width / 2}px,${b.top + b.height / 2 - a.top - a.height / 2}px)` }], 340);
          T(340, () => { fly.remove(); fill(); }); });
        return 3000;
      }];
  },
  listen(ws, n) {
    const rows = ws.slice(0, 5).map(w => el('dm-row', el('en', w.word), el('ja', gloss(w.meaning)))), roll = el('dm-roll', ...rows);
    const on = i => rows.forEach((r, j) => r.classList.toggle('on', j === i));
    return [[roll], () => { rows.slice(0, 2).forEach(r => r.classList.add('said')); on(1); }, ({ T, ani }) => {
      const steps = Math.min(4, rows.length);
      for (let i = 0; i < steps; i++) {
        T(300 + i * 1300, () => { on(i); if (i > 1) ani(roll, [{ transform: `translateY(${(1 - (i - 1)) * 33.33}%)` }, { transform: `translateY(${(1 - i) * 33.33}%)` }], 320); });
        T(850 + i * 1300, () => rows[i].classList.add('said'));
      }
      return n ? 0 : 300 + steps * 1300;
    }];
  },
};
function card(w, n, je) {
  const ja = gloss(w.meaning), back = el(je ? 'w' : 'ja', je ? w.word : ja), c = el('dm-card', el(je ? 'ja' : 'w', je ? ja : w.word), back);
  const flick = getSettings().flick;
  const ends = el('dm-ends', el('ng', flick ? '← チェック' : 'チェック'), el('ok', flick ? '覚えた →' : '覚えた')), good = !n;
  return [[c, ends], () => back.classList.add('on'), ({ T, tap, drag, ani }) => {
    tap(c, 500); T(1020, () => back.classList.add('on'));
    const s = good ? 1 : -1;
    if (!flick) tap(ends.children[good ? 1 : 0], 1700);
    T(2000, () => { c.classList.add(good ? 'ok' : 'ng'); ends.children[good ? 1 : 0].classList.add('on'); if (flick) drag(c, s * 110);
      ani(c, [{ transform: 'none' }, { transform: 'none', offset: .25 }, { transform: `translateX(${s * 110}px) rotate(${s * 6}deg)`, offset: .75 }, { transform: `translateX(${s * 420}px) rotate(${s * 14}deg)` }], 950, 'ease-in-out'); });
    return 3150;
  }];
}

// box に mode のお手本を置く。play なら2回見せて止め、end を呼ぶ。返り値で止める。
export function demo(box, mode, ws, play, end) {
  const timers = [], T = (t, f) => timers.push(setTimeout(f, t));
  const stop = () => timers.splice(0).forEach(clearTimeout);
  const set = n => { const s = SCENES[mode](ws, n); box.replaceChildren(...s[0]); return s; };
  const still = () => { stop(); set(0)[1](); };
  if (!play || !ms(1)) { still(); return stop; }
  const ani = (e, frames, t, easing = 'cubic-bezier(.2,.8,.2,1)') => e.animate?.(frames, { duration: t, easing, fill: 'both' });
  const run = n => {
    const s = set(n), finger = el('dm-finger'); box.append(finger);
    const at = e => { const a = box.getBoundingClientRect(), b = e.getBoundingClientRect(); return [b.left - a.left + b.width / 2 - 17, b.top - a.top + b.height / 2 - 8]; };
    const go = (x, y, k = 1) => `translate(${x}px,${y}px) scale(${k})`;
    const tap = (e, t) => T(t, () => { const [x, y] = at(e); ani(finger, [{ opacity: 0, transform: go(x + 30, y + 40) }, { opacity: 1, transform: go(x, y), offset: .5 }, { opacity: 1, transform: go(x, y, .7), offset: .75 }, { opacity: 0, transform: go(x, y) }], 700); });
    const drag = (e, d) => { const [x, y] = at(e); ani(finger, [{ opacity: 0, transform: go(x, y) }, { opacity: 1, transform: go(x, y, .8), offset: .25 }, { opacity: 1, transform: go(x + d, y, .8), offset: .75 }, { opacity: 0, transform: go(x + d * 1.4, y) }], 950, 'ease-in-out'); };
    const len = s[2]({ T, tap, drag, ani });
    T(len, () => { if (!n && mode !== 'listen' && ws[1]) run(1); else { still(); end?.(); } });
  };
  run(0);
  return stop;
}
