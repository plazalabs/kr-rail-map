/* HomeTowns — 「구마다 견주면?」·「30분 물결」 셈 (화면 home.html, v394)
 *
 * T = 칸마다 가는 곳까지의 분(1바이트, 255 = 걸어서 30분 안에 역이 없거나 못 감). name[i] = 칸이 든 구·시·군 번호.
 * 건물 없는 칸(bare)은 빼고, 넓이로 평균 낸다(사람 수가 아니다). 화면을 안 쓴다 — node 시험이 그대로 부른다. */
(function (global) {
  'use strict';
  var NONE = 255;
  function names(n, dong) { var at = new Map(), list = [], id = new Uint8Array(n); for (var i = 0; i < n; i++) { var k = dong(i).split(' ')[0]; if (!at.has(k)) { at.set(k, list.length); list.push(k); } id[i] = at.get(k); } return { id: id, list: list }; }
  // 구마다 [평균 분(없으면 null), 갈 수 있는 땅의 몫 %]
  function mean(T, N, bare) {
    var s = N.list.map(function () { return [0, 0, 0]; }); for (var i = 0; i < T.length; i++) { if (bare[i]) continue; var q = s[N.id[i]]; q[2]++; if (T[i] !== NONE) { q[0] += T[i]; q[1]++; } }
    return s.map(function (q) { return { avg: q[1] ? q[0] / q[1] : null, has: q[2] ? Math.round(q[1] / q[2] * 100) : 0 }; });
  }
  function paint(M, N, n) { var o = new Uint8Array(n); for (var i = 0; i < n; i++) { var a = M[N.id[i]].avg; o[i] = a == null ? NONE : Math.min(250, Math.round(a)); } return o; }
  // lim 분 안에 닿는 땅의 몫 (%), 앞 n 칸
  function within(T, lim, n, bare) { var a = 0, t = 0; for (var i = 0; i < n; i++) if (!bare[i]) { t++; if (T[i] <= lim) a++; } return t ? a / t * 100 : 0; }
  var api = { names: names, mean: mean, paint: paint, within: within };
  global.HomeTowns = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
