/* KRJosa — 한국어 받침에 맞춰 조사를 고르고 붙인다.
 *
 * 지원 짝: 으로/로 · 은/는 · 이/가 · 을/를 · 과/와
 * - 으로/로: 받침이 없거나 ㄹ 받침이면 '로', 그 밖의 받침은 '으로' (서울로·의정부로·망원동으로·강남으로).
 * - 한글 완성형으로 끝나지 않으면(숫자·영문 등) 받침 없는 쪽('로'·'는'·'가'·'를'·'와')을 고른다.
 */
(function () {
  'use strict';

  var PAIRS = {
    '으로': ['으로', '로'], '로': ['으로', '로'],
    '은': ['은', '는'], '는': ['은', '는'],
    '이': ['이', '가'], '가': ['이', '가'],
    '을': ['을', '를'], '를': ['을', '를'],
    '과': ['과', '와'], '와': ['과', '와'],
  };

  function pick(word, josa) {
    var pair = PAIRS[josa];
    if (!pair) return String(josa == null ? '' : josa);
    var s = String(word == null ? '' : word).trim();
    if (!s) return pair[1];
    var code = s.charCodeAt(s.length - 1);
    if (code < 0xAC00 || code > 0xD7A3) return pair[1];
    var jong = (code - 0xAC00) % 28;
    if (pair[0] === '으로') return (jong === 0 || jong === 8) ? '로' : '으로';
    return jong ? pair[0] : pair[1];
  }

  function attach(word, josa) {
    var s = String(word == null ? '' : word);
    if (!s) return '';
    return s + pick(s, josa);
  }

  var api = { attach: attach, pick: pick };
  if (typeof globalThis !== 'undefined') globalThis.KRJosa = api;
  if (typeof window !== 'undefined') window.KRJosa = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
