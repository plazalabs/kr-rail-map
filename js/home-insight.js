/* HomeInsight — 교통과 집값 겹쳐 보기 (화면 home.html, v397). 자료 = data/insight.json (만드는 법 data/build_insight.js). 서울 동만
 * 동마다 [지금 분, 2031년 분, 예상보다 더 빨라지는 분, 집값 %, 아래 %, 위 %], 모르면 null.
 *  - 교통이 앞선 동: 예상보다 fast(4)분 넘게 더 빨라짐
 *  - 집값이 앞선 동: dear(3)% 넘게 앞서고, 믿을 범위의 아래쪽도 0보다 큼. 단지가 한두 곳뿐이라 범위가 없으면 앞섰다고 하지 않는다
 * 한쪽이 다른 쪽의 까닭이라고 말하지 않는다. 화면을 안 쓴다 */
(function (global) {
  'use strict';
  function create(doc) {
    var list = Object.keys(doc.dongs).map(function (k) { var v = doc.dongs[k]; return { name: k, now: v[0], then: v[1], gain: v[2], price: v[3], low: v[4], high: v[5] }; }), by = new Map(list.map(function (r) { return [r.name, r]; }));
    list.forEach(function (r) { r.fast = r.gain != null && r.gain >= doc.fast; r.dear = r.price != null && r.price >= doc.dear && r.low != null && r.low > 0; r.group = r.fast ? r.dear ? 1 : 2 : r.dear ? 3 : r.gain == null && r.price == null ? 0 : 4; });
    // 믿을 범위가 없는(단지가 한두 곳뿐인) 집값은 값이 커도 맨 뒤로
    function order(key) { return list.filter(function (r) { return r[key] != null; }).sort(function (a, b) { return (key === 'price' ? (a.low == null) - (b.low == null) : 0) || b[key] - a[key] || (a.name < b.name ? -1 : 1); }); }
    // 칸마다 무리 번호(1 둘 다 · 2 교통 · 3 집값 · 4 그 밖), 자료 없음 = 255
    function fill(len, n, dong) { var o = new Uint8Array(len).fill(255); for (var i = 0; i < n; i++) { var r = by.get(dong(i)); if (r && r.group) o[i] = r.group; } return o; }
    return { of: function (name) { return by.get(name) || null; }, order: order, fill: fill, list: list, fast: doc.fast, dear: doc.dear };
  }
  var api = { create: create };
  global.HomeInsight = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
