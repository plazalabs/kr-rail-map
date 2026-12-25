/* HomePair — 「그때 이 집」 카드: 2016년에 값이 같던 집들이 지금은 얼마인가 (화면 home.html, 자료 data/pair.json, v401)
 *
 * 자료 = { old, now, few, groups: [[단지번호, 전용㎡, 2016년 평균(만원), 지금 평균(만원), 지금 거래 수]], pairs: [[더 오른 쪽 묶음들, 덜 오른 쪽 묶음들]] }
 *   pairs 의 차례 = groups 앞쪽의 차례. 짝은 지금 거래가 few(5)건 이상인 것이 앞에 온다 (data/build_pair.py 가 줄 세움).
 * 값만 다룬다. 걸리는 분은 화면이 앱의 계산으로 채운다. 「오른다」「사라」는 뜻의 말은 쓰지 않는다.
 * 화면(document)을 안 쓴다 — node 시험이 그대로 부른다.
 */
(function (global) {
  'use strict';
  function create(doc) {
    var G = doc.groups, P = doc.pairs, by = new Map();
    P.forEach(function (_, g) { var id = G[g][0]; if (!by.has(id)) by.set(id, []); by.get(id).push(g); });
    by.forEach(function (L) { L.sort(function (a, b) { return G[a][1] - G[b][1]; }); });
    var solid = function (g) { return G[g][4] >= doc.few; };
    // 이 단지의 크기 묶음들 (작은 것부터). 짝이 없으면 []. same = 우리 목록에 번호 두 개로 든 단지
    function sizes(id) { return by.get(doc.same && doc.same[id] || id) || []; }
    // 처음 보일 크기: 양쪽 짝이 다 있는 것 → 거래가 넉넉한 짝이 있는 쪽이 많은 것 → 우리 집 거래가 많은 것
    function best(id) {
      var rate = function (g) { return P[g].filter(function (s) { return s.length; }).length * 1e6 + (solid(g) ? P[g].filter(function (s) { return s.some(solid); }).length : 0) * 1e5 + G[g][4]; };
      return sizes(id).reduce(function (a, b) { return a == null || rate(b) > rate(a) ? b : a; }, null);
    }
    function turns(g) { return Math.max(P[g][0].length, P[g][1].length); }
    // i 번째 짝: [더 오른 집, 덜 오른 집] 가운데 있는 것만
    function pick(g, i) { return P[g].filter(function (s) { return s.length; }).map(function (s) { return s[i % s.length]; }); }
    function info(g) { var x = G[g]; return { id: x[0], area: x[1], old: x[2], now: x[3], deals: x[4], few: !solid(g) }; }
    return { sizes: sizes, best: best, turns: turns, pick: pick, info: info };
  }
  // 만원 → 「14억 4,500만」
  function won(v) { var a = Math.floor(v / 10000), b = Math.round(v % 10000); return (a ? a + '억' : '') + (b ? (a ? ' ' : '') + b.toLocaleString('en-US') + '만' : a ? '' : '0'); }
  // 지금 값들이 벌어진 정도를 한 문장으로
  function spread(now) {
    var r = Math.max.apply(null, now) / Math.min.apply(null, now), who = '값이 같던 ' + (now.length > 2 ? '세' : '두') + ' 집이 지금은 ', t = Math.floor(r * 10) / 10;
    if (r < 1.1) return who.replace(/이 지금은 $/, '은 지금도') + ' 값이 비슷합니다.';
    if (r >= 3) return who + (r > 3 ? '세 배 넘게' : '세 배로') + ' 벌어졌습니다.'; if (r >= 2) return who + (r > 2 ? '두 배 넘게' : '두 배로') + ' 벌어졌습니다.'; if (r >= 1.8) return who + '두 배 가까이 벌어졌습니다.';
    return who + t.toFixed(1) + '배로 벌어졌습니다.';
  }
  // 이름표가 겹치지 않게: at = 바라는 가운데 자리, h = 높이, [lo, hi] 안. 돌려주는 것 = 위쪽 자리 (at 의 차례 그대로)
  function place(at, h, gap, lo, hi) {
    var L = at.map(function (_, i) { return i; }).sort(function (a, b) { return at[a] - at[b] || a - b; }), top = [], y = lo;
    L.forEach(function (i) { top[i] = Math.max(y, at[i] - h[i] / 2); y = top[i] + h[i] + gap; });
    y = hi; L.slice().reverse().forEach(function (i) { top[i] = Math.min(top[i], y - h[i]); y = top[i] - gap; }); return top;
  }
  // 그때 그 집을 골랐다면: 지금 값의 차이 [앞 글, 큰 글] (신고된 거래의 평균끼리 뺀 것)
  function regret(name, now, own) { var d = now - own; if (!d) return ['그때 ' + name + '에 갔어도 지금 ', '같은 값']; return ['그때 ' + name + '에 갔다면 지금 ', won(Math.abs(d)) + (d > 0 ? ' 더' : ' 덜')]; }
  // 지금 분 → 2031년 분 (null = 길 없음, 차는 none 의 글): [적을 글, 배지]
  function minutes(a, b, none) {
    var t = function (v) { return v == null ? none || '길 없음' : v + '분'; };
    if (a === b) return [a == null ? t(a) : t(a) + ' 그대로', '']; return [t(a) + ' → ' + t(b), a == null || b == null ? '' : Math.abs(a - b) + '분 ' + (b < a ? '빨라짐' : '늦어짐')];
  }
  var api = { create: create, won: won, regret: regret, spread: spread, place: place, minutes: minutes };
  global.HomePair = api; if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
