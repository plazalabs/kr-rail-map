/* HomeDuel — 「맞대결」 셈: 두 집의 분 표 둘 → 어느 땅은 어느 집이 더 빠른가 (화면 home.html, v393)
 *
 * 분 표 = 칸마다 1바이트(255 = 못 감). 3분 안쪽 차이는 비슷한 것으로 본다 (추정값이라 1~2분은 뒤집힐 수 있다).
 * map 의 값: 0 우리 집이 10분↑ 빠름 · 1 우리 집이 3분↑ 빠름 · 2 비슷 · 3 견줄 집이 3분↑ · 4 견줄 집이 10분↑ · 255 둘 다 못 감
 * 화면(document)을 안 쓴다 — node 시험이 그대로 부른다. */
(function (global) {
  'use strict';
  var NONE = 255, NEAR = 3, FAR = 10, APART = 3, SOME = 0.7, MORE = 1.4;
  function side(a, b) { if (a === NONE && b === NONE) return NONE; if (a === NONE) return 4; if (b === NONE) return 0; var d = b - a; return d >= FAR ? 0 : d >= NEAR ? 1 : d > -NEAR ? 2 : d > -FAR ? 3 : 4; }
  function map(A, B) { var o = new Uint8Array(A.length); for (var i = 0; i < o.length; i++) o[i] = side(A[i], B[i]); return o; }
  // 건물 있는 서울 땅 가운데 우리 집이 빠른 몫 · 비슷한 몫 · 견줄 집이 빠른 몫 (%). 셋을 더하면 100
  function share(m, n, bare) {
    var c = [0, 0, 0], t = 0, i; for (i = 0; i < n; i++) if (!bare[i] && m[i] !== NONE) { t++; c[m[i] < 2 ? 0 : m[i] > 2 ? 2 : 1]++; }
    if (!t) return null; var p = c[0] / t * 100, q = c[2] / t * 100, a = Math.round(p), b = Math.round(q); if (a + b > 100) { if (p % 1 < q % 1) a--; else b--; } return { a: a, b: b, same: Math.max(0, 100 - a - b) };
  }
  // 처음 견줄 집: 3km 넘게 떨어진 단지 가운데 세대수가 비슷하고(0.7~1.4배) 가장 가까운 곳. 세대수를 모르면 300세대 넘는 곳
  function rival(list, home) {
    var n = home.apt ? home.apt[4] : 0, best = null, m = Infinity;
    list.forEach(function (o) { var a = o.a, d = Math.hypot(a[6] - home.x, a[7] - home.y) / 10; if (a === home.apt || d < APART || d >= m || (n ? a[4] < n * SOME || a[4] > n * MORE : a[4] < 300)) return; m = d; best = a; });
    return best;
  }
  // 두 값 가운데 나은 쪽: -1 우리 집 · 1 견줄 집 · 0 비슷하거나 모름. gap 안쪽 차이는 비슷한 것
  function better(a, b, gap, high) { if (a == null && b == null) return 0; if (a == null) return 1; if (b == null) return -1; var d = high ? b - a : a - b; return Math.abs(d) < gap ? 0 : d > 0 ? 1 : -1; }
  var api = { side: side, map: map, share: share, rival: rival, better: better };
  global.HomeDuel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
