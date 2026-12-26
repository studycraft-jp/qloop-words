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
    function follow(x) {
      var b = bar.getBoundingClientRect(), list = tabs(), t = nearest(x), r = t.getBoundingClientRect();
      var min = list[0].getBoundingClientRect().left, max = list[list.length - 1].getBoundingClientRect().right;
      var left = Math.max(min, Math.min(max - r.width, x - r.width / 2));
      pill.style.width = r.width + 'px';
      pill.style.height = r.height + 'px';
      pill.style.transform = 'translate(' + (left - b.left - bar.clientLeft) + 'px,' + (r.top - b.top - bar.clientTop) + 'px)';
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
