/* index.html 에 인라인으로 있던 스크립트 — CSP(script-src 'self') 때문에 파일로 뺐다 (6차 K15 ①B3, 2026-11-14) */
// 이 화면의 판 이름 — sw.js 의 APP_CACHE 와 늘 같아야 한다 (tests/data/regression/sw-version.test.mjs 가 확인)
const PAGE_VERSION = 'kr-rail-map-app-v359';
if ('serviceWorker' in navigator) {
  // 이미 옛 워커가 이 화면을 맡고 있었으면, 새 워커가 넘겨받을 때 '새 버전' 알림 (올린 직후 첫 방문이 옛 화면인 문제, 2026-11-14)
  const hadController = !!navigator.serviceWorker.controller;
  // 워커에게 판 이름(APP_CACHE)을 묻는다 — 답이 없으면(옛 워커) null
  const askVersion = w => new Promise(res => {
    if (!w) return res(null);
    const ch = new MessageChannel(); const to = setTimeout(() => res(null), 1500);
    ch.port1.onmessage = e => { clearTimeout(to); res(e.data); };
    try { w.postMessage('app-version?', [ch.port2]); } catch (e) { clearTimeout(to); res(null); }
  });
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (!hadController || document.getElementById('update-toast')) return;
    // 새로 맡은 워커의 판이 '지금 이 화면의 판'과 같으면 이미 새 화면이다 — 띠를 띄우지 않는다.
    // (캐시만 지운 뒤 옛 워커가 인터넷에서 새 화면을 받아 주고, 곧이어 새 워커가 넘겨받던 경우 — 로컬 검사 v347 작은 것 3)
    const v = await askVersion(navigator.serviceWorker.controller);
    if (v && v === PAGE_VERSION) return;
    if (document.getElementById('update-toast')) return;
    const t = document.createElement('div');
    t.id = 'update-toast'; t.setAttribute('role', 'status');
    t.innerHTML = '<span>새 버전이 있어요</span><button type="button">새로고침</button>';
    t.querySelector('button').addEventListener('click', () => location.reload());
    document.body.appendChild(t);
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err => {
      console.warn('ServiceWorker 등록 실패:', err);
    });
  });
}
