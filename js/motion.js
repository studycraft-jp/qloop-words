// 動きの共通部品。長さはすべてここを通し、端末の「視差効果を減らす」がオンのときは動かさず結果だけ見せる。
const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
export const ms = t => (mq?.matches ? 0 : t);
const EASE = 'cubic-bezier(.2,.8,.2,1)';
// すぐその状態にする
export function put(el, css) { el.style.transition = 'none'; Object.assign(el.style, css); void el.offsetWidth; }
// t ミリ秒かけてその状態にする
export function move(el, css, t, ease = EASE) {
  void el.offsetWidth;
  el.style.transition = ms(t) ? `all ${t}ms ${ease}` : 'none';
  Object.assign(el.style, css);
}
export function bump(el) {
  if (el && ms(1)) el.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
}

// 横に払う操作。縦スクロールは touch-action: pan-y でブラウザに任せ、画面の左端20pxから始めた指はiPhoneの「戻る」に譲る。
// pick(event) が返した要素を動かす。払ったあとの click は1回だけ止める。
export function swipe(root, { pick, drag, end, tap, off }) {
  let s = null, draggedAt = 0;
  const cancel = () => { const k = s; s = null; if (k?.on) end(k.el, 0); };
  root.addEventListener('pointerdown', e => {
    if (e.isPrimary === false || e.button > 0 || (e.pointerType === 'touch' && e.clientX < 20)) return;
    const el = pick(e);
    if (el) s = { el, id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, t: e.timeStamp, v: 0, on: false };
  });
  root.addEventListener('pointermove', e => {
    if (!s || e.pointerId !== s.id) return;
    if (e.pointerType === 'mouse' && !e.buttons) return cancel();
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s = null; return; }
      if (Math.abs(dx) < 8) return;
      // 設定で払う操作を切っているときは、横になぞっても何もしない（タップとも数えない）
      if (off?.()) { s = null; return; }
      s.on = true;
      try { s.el.setPointerCapture(e.pointerId); } catch {}
    }
    const dt = e.timeStamp - s.t;
    if (dt > 0) { s.v = .6 * (e.clientX - s.lx) / dt + .4 * s.v; s.lx = e.clientX; s.t = e.timeStamp; }
    drag(s.el, dx);
  });
  root.addEventListener('pointerup', e => {
    if (!s || e.pointerId !== s.id) return;
    const k = s; s = null;
    if (!k.on) { tap?.(k.el, e); return; }
    draggedAt = Date.now();
    const dx = e.clientX - k.x, v = e.timeStamp - k.t > 90 ? 0 : k.v;
    const go = Math.abs(dx) > 80 || (Math.abs(dx) > 24 && Math.abs(v) > .45 && Math.sign(v) === Math.sign(dx));
    end(k.el, go ? Math.sign(dx) : 0);
  });
  root.addEventListener('pointercancel', cancel);
  root.addEventListener('click', e => { if (Date.now() - draggedAt < 350) { draggedAt = 0; e.stopPropagation(); e.preventDefault(); } }, true);
}
