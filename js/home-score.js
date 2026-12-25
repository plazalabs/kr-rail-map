/* HomeScore — 교통 종합 점수 (화면 home.html, v395). 자료·배점은 data/build_score.js, 누를 때 받는다. 서울 칸만
 * parts(i, then) = 여섯 몫의 점수 [전철, 차, GTX, 버스, 나들목, 큰길], total = 그 합(0~100), towns = 동마다의 평균과 차례. 화면을 안 쓴다 */
(function (global) {
  'use strict';
  function create(doc, buf, dong, bare) {
    var P = new Uint8Array(buf), n = doc.n, F = doc.full, w = doc.weights, LEAST = 30;   // 30칸(0.3㎢)보다 작은 동은 차례에서 뺀다
    if (P.length !== n * doc.planes.length) throw new Error('점수 자료 크기가 다름');
    function parts(i, then) { var t = then ? 1 : 0; return [t, 2 + t, 4 + t, 6, 7, 8].map(function (p, k) { return p === 7 && !then ? 0 : P[p * n + i] / F * w[k]; }); }
    function total(i, then) { var t = then ? 1 : 0; return (P[t * n + i] * w[0] + P[(2 + t) * n + i] * w[1] + P[(4 + t) * n + i] * w[2] + P[6 * n + i] * w[3] + (then ? P[7 * n + i] * w[4] : 0) + P[8 * n + i] * w[5]) / F; }
    var made = null;
    function towns() {   // [{ name, now, then, a: 지금 차례, b: 2031년 차례 }]
      if (made) return made; var by = new Map(), i; for (i = 0; i < n; i++) { if (bare[i]) continue; var k = dong(i), r = by.get(k); if (!r) by.set(k, r = { name: k, n: 0, now: 0, then: 0, x: i }); r.n++; r.now += total(i, false); r.then += total(i, true); }
      made = Array.from(by.values()).filter(function (r) { return r.n >= LEAST; }); made.forEach(function (r) { r.now /= r.n; r.then /= r.n; });
      ['now', 'then'].forEach(function (key, q) { made.slice().sort(function (a, b) { return b[key] - a[key]; }).forEach(function (r, j) { r[q ? 'b' : 'a'] = j + 1; }); }); return made;
    }
    function fill(len, then) { var o = new Uint8Array(len).fill(255); for (var i = 0; i < n; i++) o[i] = Math.round(total(i, then)); return o; }
    return { parts: parts, total: total, towns: towns, fill: fill, names: doc.names, weights: w, n: n };
  }
  var api = { create: create };
  global.HomeScore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
