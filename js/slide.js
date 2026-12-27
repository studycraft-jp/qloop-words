// 下のメニューを指でなぞって切り替える（タップは今までどおり）
(function () {
  function start() {
    var bar = document.querySelector('.tabbar');
    if (!bar) return;
    var id = null, x0 = 0, pill = null, over = null, dragged = 0;
    var tabs = function () { return [].slice.call(bar.querySelectorAll('.tab')).filter(function (t) { return t.offsetWidth; }); };
    var nearest = function (x) {
      return tabs().reduce(function (best, t) {
        var r = t.getBoundingClientRect(), d = Math.abs(x - (r.left + r.width / 2));
        return !best || d < best.d ? { t: t, d: d } : best;
      }, null).t;
    };
    // 位置と大きさは offset* で測る。getBoundingClientRect は拡大中(.over / :active)の大きさを返し、ゆっくりなぞると丸がふくらんで枠からはみ出る
    function follow(x) {
      var b = bar.getBoundingClientRect(), list = tabs(), t = nearest(x), row = t.offsetParent;
      var first = list[0], last = list[list.length - 1];
      var min = row.offsetLeft + first.offsetLeft, max = row.offsetLeft + last.offsetLeft + last.offsetWidth;
      var left = Math.max(min, Math.min(max - t.offsetWidth, x - b.left - bar.clientLeft - t.offsetWidth / 2));
      pill.style.width = t.offsetWidth + 'px';
      pill.style.height = t.offsetHeight + 'px';
      pill.style.transform = 'translate(' + left + 'px,' + (row.offsetTop + t.offsetTop) + 'px)';
      if (t !== over) { if (over) over.classList.remove('over'); over = t; t.classList.add('over'); }
    }
    function end(go) {
      var t = over, slid = !!pill;
      id = null;
      if (!slid) return;
      pill.remove(); pill = null; over = null;
      bar.classList.remove('sliding');
      if (t) t.classList.remove('over');
      dragged = Date.now();
      if (go && t && !t.hasAttribute('aria-current')) t.click();
    }
    bar.addEventListener('pointerdown', function (e) { if (id === null && e.isPrimary && e.button === 0) { id = e.pointerId; x0 = e.clientX; } });
    window.addEventListener('pointermove', function (e) {
      if (e.pointerId !== id) return;
      if (!pill) {
        if (Math.abs(e.clientX - x0) < 8) return;
        pill = document.createElement('div'); pill.className = 'slidepill'; bar.appendChild(pill);
        bar.classList.add('sliding');
        try { bar.setPointerCapture(id); } catch (err) {}
      }
      follow(e.clientX);
    });
    window.addEventListener('pointerup', function (e) { if (e.pointerId === id) end(true); });
    window.addEventListener('pointercancel', function (e) { if (e.pointerId === id) end(false); });
    // なぞった直後に指の下のボタンが二重に押されないようにする
    bar.addEventListener('click', function (e) { if (e.isTrusted && Date.now() - dragged < 350) { e.stopPropagation(); e.preventDefault(); } }, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// ボタンの並びを指でなぞって選ぶ（横になぞり始めた時だけ。縦は今までどおりスクロール）
(function () {
  var ITEMS = '.chips > .chip, .seg > button, .lseg > button, .st-pick > button, .lbox > button';
  var id = null, x0 = 0, y0 = 0, box = null, over = null, sliding = false, dragged = 0;
  function mark(t) { if (t === over) return; if (over) over.classList.remove('over'); over = t; if (t) t.classList.add('over'); }
  function tileAt(x, y) {
    var found = null;
    [].forEach.call(box.querySelectorAll(':scope > button'), function (t) {
      var r = t.getBoundingClientRect();
      if (x >= r.left - 5 && x <= r.right + 5 && y >= r.top - 5 && y <= r.bottom + 5) found = t;
    });
    return found;
  }
  function end(go) {
    var t = over, slid = sliding;
    id = null; sliding = false; mark(null);
    var panel = box && box.closest('.drawer-panel');
    if (panel) panel.classList.remove('picking');
    if (!slid) return;
    dragged = Date.now();
    if (go && t) t.click();
  }
  document.addEventListener('pointerdown', function (e) {
    var t = e.target.closest && e.target.closest(ITEMS);
    if (!t || id !== null || !e.isPrimary || e.button !== 0) return;
    id = e.pointerId; x0 = e.clientX; y0 = e.clientY; box = t.parentNode;
  });
  window.addEventListener('pointermove', function (e) {
    if (e.pointerId !== id) return;
    if (!sliding) {
      var dx = Math.abs(e.clientX - x0), dy = Math.abs(e.clientY - y0);
      if (dx < 10 || dx <= dy) return;
      var panel = box.closest('.drawer-panel');
      if (panel) {
        if (e.clientX < x0) { id = null; return; }
        panel.classList.add('picking');
      }
      sliding = true;
    }
    mark(tileAt(e.clientX, e.clientY));
  });
  window.addEventListener('pointerup', function (e) { if (e.pointerId === id) end(true); });
  window.addEventListener('pointercancel', function (e) { if (e.pointerId === id) end(false); });
  // なぞった直後に指の下のタイルが二重に押されないようにする
  document.addEventListener('click', function (e) { if (e.isTrusted && Date.now() - dragged < 350) { e.stopPropagation(); e.preventDefault(); } }, true);
})();
