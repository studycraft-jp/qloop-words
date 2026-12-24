// X・Instagram・LINE などのアプリ内ブラウザで開いた人へ、ふだんのブラウザで開き直す案内を出す。
// アプリ内の記録は Safari / Chrome とは別になるため。
const KEY = 'qlw.inappClosed';

export function inAppName(ua) {
  if (/\bLine\/\d/i.test(ua)) return 'line';
  if (/Instagram|FBAN|FBAV|FB_IAB|Twitter|; wv\)/i.test(ua)) return 'other';
  return '';
}

export function initInAppNotice() {
  const ua = navigator.userAgent;
  const app = inAppName(ua);
  if (!app) return;
  try { if (sessionStorage.getItem(KEY)) return; } catch { /* 保存できなくても案内は出す */ }
  const browser = /Android/i.test(ua) ? 'Chrome' : 'Safari';
  const box = document.createElement('div');
  box.className = 'inapp-notice';
  box.setAttribute('role', 'note');
  const text = document.createElement('span');
  text.textContent = app === 'line'
    ? `記録を残すには、${browser} で開いてください。`
    : `記録を残すには、メニューの「ブラウザで開く」から ${browser} で開いてください。`;
  box.append(text);
  if (app === 'line') {
    // LINE はこのパラメータが付いたリンクを、ふだんのブラウザで開く
    const url = new URL(location.href);
    url.searchParams.set('openExternalBrowser', '1');
    const open = document.createElement('a');
    open.className = 'btn sm';
    open.href = url.href;
    open.textContent = `${browser}で開く`;
    box.append(open);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn sm';
  close.textContent = '閉じる';
  close.onclick = () => {
    box.remove();
    try { sessionStorage.setItem(KEY, '1'); } catch { /* 次も出るだけ */ }
  };
  box.append(close);
  document.getElementById('updateNotice').before(box);
}
