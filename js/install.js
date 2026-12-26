// ホーム画面への追加案内。はじめて開いたときからホームの一番上に出す。
import { inAppName } from './inapp.js';
import { installButton } from './install-button.js';

const APPLE = `<ol>
        <li>画面の下または上にある<strong>共有ボタン</strong>
          <svg class="install-guide-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m-4 4 4-4 4 4M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8"/></svg>
          をタップします。</li>
        <li><strong>「ホーム画面に追加」</strong>を選びます。
          <span class="install-guide-note">見当たらないときは、下にスクロールするか「その他」を開きます。</span>
        </li>
        <li>ホーム画面の<strong>「Q Loop Words」</strong>アイコンから開きます。</li>
      </ol>`;
const ANDROID = `<ol>
      <li>Chrome の<strong>メニュー（︙）</strong>をタップします。</li>
      <li><strong>「ホーム画面に追加」</strong>または<strong>「アプリをインストール」</strong>を選びます。</li>
      <li>ホーム画面の<strong>「Q Loop Words」</strong>アイコンから開きます。</li>
    </ol>`;

// 出せる端末なら手順を返す。アプリ内ブラウザからは追加できないので出さない
function steps() {
  const ua = navigator.userAgent;
  if (inAppName(ua) || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) return '';
  if (/iPhone|iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return APPLE;
  if (/Android/i.test(ua) && /Chrome\//i.test(ua) && !/EdgA\/|OPR\/|SamsungBrowser\/|\bwv\b/i.test(ua)) return ANDROID;
  return '';
}
export const canInstall = () => !!steps();

export function installGuide() {
  const body = steps();
  return body && `<details class="install-guide" open><summary>ホーム画面への追加方法</summary>
    <p>はじめに<strong>ホーム画面に追加</strong>してください。アイコンからすぐに単語学習を始められます。</p>
    ${body === ANDROID ? installButton() : ''}
    ${body}
    <div class="install-guide-actions"><button type="button" data-act="addhomeclose">追加せずにこのまま使う</button></div></details>`;
}
