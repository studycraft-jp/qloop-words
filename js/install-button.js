// Android の Chrome では、ボタンからホーム画面への追加まで進める（iPhone はこの仕組みがない）。
let ready = null;
const sync = () => document.querySelectorAll('[data-install]').forEach(b => { b.hidden = !ready; });

window.addEventListener('beforeinstallprompt', event => {
  if (!/Android/i.test(navigator.userAgent)) return;
  event.preventDefault();
  ready = event;
  sync();
});
window.addEventListener('appinstalled', () => {
  ready = null;
  sync();
  document.querySelectorAll('.install-guide').forEach(guide => { guide.hidden = true; });
});
document.addEventListener('click', event => {
  if (!ready || !event.target.closest('[data-install]')) return;
  // 確認画面は1回の受け取りにつき1度しか出せない。
  const prompt = ready;
  ready = null;
  prompt.prompt();
  prompt.userChoice.finally(sync);
});

export const installButton = () => `<button type="button" class="install-now" data-install ${ready ? '' : 'hidden'}>ホーム画面に追加する</button>`;
