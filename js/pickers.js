// 選ぶ欄：下から出る一覧、スイッチと問題数は左右になぞって変える
(function () {
  var proto = window.HTMLSelectElement.prototype;
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function fire(target, names) { names.forEach(function (n) { target.dispatchEvent(new Event(n, { bubbles: true })); }); }
  function labelText(sel) {
    var own = sel.getAttribute('aria-label');
    if (own) return own;
    var label = sel.closest('label');
    if (!label) return '選ぶ';
    var first = [].filter.call(label.childNodes, function (n) { return n !== sel && n.textContent.trim() && !(n.classList && n.classList.contains('pk-btn')); })[0];
    return first ? first.textContent.trim() : '選ぶ';
  }

  function open(sel, btn) {
    var dlg = el('dialog', 'pk-sheet');
    var list = el('div', 'pk-list');
    list.setAttribute('role', 'listbox');
    dlg.setAttribute('aria-label', labelText(sel));
    [].forEach.call(sel.options, function (o, i) {
      var b = el('button');
      b.type = 'button';
      b.disabled = o.disabled;
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(i === sel.selectedIndex));
      b.append(el('span', '', o.textContent), el('span', 'pk-check', i === sel.selectedIndex ? '✓' : ''));
      b.addEventListener('click', function () {
        var changed = sel.selectedIndex !== i;
        dlg.close();
        if (changed) { sel.selectedIndex = i; fire(sel, ['input', 'change']); }
      });
      list.append(b);
    });
    var head = el('p', 'pk-head', labelText(sel));
    dlg.append(head, list);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', function () { dlg.remove(); btn.setAttribute('aria-expanded', 'false'); if (btn.isConnected) btn.focus({ preventScroll: true }); });
    document.body.append(dlg);
    btn.setAttribute('aria-expanded', 'true');
    dlg.showModal();
    // 一覧が画面に収まる時は、なぞって選べる（長い一覧はスクロールを優先）
    if (list.scrollHeight <= list.clientHeight + 1) { list.classList.add('pk-fit'); slideList(list); }
    var now = list.querySelector('[aria-selected="true"]');
    if (now) { now.focus({ preventScroll: true }); now.scrollIntoView({ block: 'nearest' }); }
  }

  function slideList(list) {
    var from = null, over = null;
    var clear = function () { if (over) over.classList.remove('over'); over = null; };
    list.addEventListener('pointerdown', function (e) { from = e.target.closest('button'); });
    list.addEventListener('pointermove', function (e) {
      if (!from) return;
      var hit = document.elementFromPoint(e.clientX, e.clientY);
      var b = hit && hit.closest('button');
      if (b && list.contains(b) && b !== over && (b !== from || over)) { clear(); over = b; b.classList.add('over'); }
    });
    list.addEventListener('pointerup', function () { var b = over, start = from; from = null; clear(); if (b && b !== start) b.click(); });
    list.addEventListener('pointercancel', function () { from = null; clear(); });
  }

  function enhanceSelect(sel) {
    if (sel.dataset.pk || sel.multiple) return;
    sel.dataset.pk = '1';
    var btn = el('button', 'pk-btn');
    var text = el('span');
    btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    btn.append(text, el('span', 'pk-arrow', '▾'));
    var sync = function () {
      var o = sel.options[sel.selectedIndex];
      text.textContent = o ? o.textContent : '';
      btn.setAttribute('aria-label', labelText(sel) + '：' + text.textContent);
      btn.disabled = sel.disabled;
      btn.hidden = sel.hidden;
    };
    // 画面側がプログラムで値を変えた時も表示を合わせる
    ['value', 'selectedIndex'].forEach(function (key) {
      var d = Object.getOwnPropertyDescriptor(proto, key);
      Object.defineProperty(sel, key, { configurable: true, get: function () { return d.get.call(this); }, set: function (v) { d.set.call(this, v); sync(); } });
    });
    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'selected'] });
    sel.addEventListener('change', sync);
    btn.addEventListener('click', function () { open(sel, btn); });
    sel.classList.add('pk-native');
    sel.after(btn);
    sync();
  }

  function enhanceCount(input) {
    if (input.dataset.pk) return;
    input.dataset.pk = '1';
    var move = function (d) {
      var min = Number(input.min || 1), max = Number(input.max || 9999);
      var next = Math.min(max, Math.max(min, (Math.round(Number(input.value)) || min) + d));
      if (String(next) === input.value) return;
      input.value = String(next);
      fire(input, ['input', 'change']);
    };
    var make = function (mark, name, d) {
      var b = el('button', 'pk-step', mark);
      b.type = 'button';
      b.setAttribute('aria-label', name);
      b.addEventListener('click', function () { move(d); });
      return b;
    };
    input.before(make('−', '1つ減らす', -1));
    input.after(make('＋', '1つ増やす', 1));
    // 欄の名前を押した時に「−」が押されないようにする
    var label = input.closest('label');
    if (label) label.addEventListener('click', function (e) { if (!e.target.closest('button,input')) { e.preventDefault(); input.focus(); } });
    var x = null;
    input.addEventListener('pointerdown', function (e) { x = e.clientX; });
    input.addEventListener('pointermove', function (e) {
      if (x === null) return;
      var n = Math.trunc((e.clientX - x) / 12);
      if (n) { input.blur(); move(n); x += n * 12; }
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) { input.addEventListener(t, function () { x = null; }); });
  }

  function scan() {
    document.querySelectorAll('select:not([data-pk])').forEach(enhanceSelect);
    document.querySelectorAll('input[type="number"][min="1"]:not([data-pk])').forEach(enhanceCount);
  }

  // スイッチを左右になぞる
  var sw = null, x0 = 0, swiped = null, at = 0;
  document.addEventListener('pointerdown', function (e) {
    sw = e.target.closest && e.target.closest('[role="switch"]');
    x0 = e.clientX;
  });
  document.addEventListener('pointermove', function (e) {
    if (!sw || sw.disabled || Math.abs(e.clientX - x0) < 12) return;
    var on = e.clientX > x0;
    var box = sw.matches('input');
    var now = box ? sw.checked : sw.getAttribute('aria-checked') === 'true';
    swiped = sw; at = Date.now(); x0 = e.clientX;
    if (on === now) return;
    if (box) { sw.checked = on; fire(sw, ['input', 'change']); } else sw.click();
  });
  ['pointerup', 'pointercancel'].forEach(function (t) { document.addEventListener(t, function () { if (swiped) at = Date.now(); sw = null; }); });
  document.addEventListener('click', function (e) {
    if (!e.isTrusted || !swiped || Date.now() - at > 350) return;
    var label = e.target.closest('label');
    if (e.target === swiped || (label && label.contains(swiped))) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // 画面が切り替わったら一覧は閉じる（戻る操作など）
  window.addEventListener('hashchange', function () { document.querySelectorAll('dialog.pk-sheet[open]').forEach(function (d) { d.close(); }); });

  function start() {
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
