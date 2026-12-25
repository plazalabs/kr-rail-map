/* HomePair — 「그때 이 집」 카드: 2016년에 값이 같던 집들이 지금은 얼마인가 (화면 home.html, 자료 data/pair.json, v401)
 *
 * 자료 = { old, now, few, groups: [[단지번호, 전용㎡, 2016년 평균(만원), 지금 평균(만원), 지금 거래 수]], pairs: [[더 오른 쪽 묶음들, 덜 오른 쪽 묶음들]] }
 *   pairs 의 차례 = groups 앞쪽의 차례. 짝은 지금도 값이 비슷한 것이 맨 뒤, 나머지는 거래가 few(5)건 이상 → 차이가 큰 차례 (data/build_pair.py 가 줄 세움).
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
    // 짝이 없는 단지의 지금 집값 (없으면 null): ym 이 있으면 평균이 아니라 마지막 거래 하나
    function solo(id) { var x = doc.solo && doc.solo[doc.same && doc.same[id] || id]; return x ? { area: x[0], now: x[1], deals: x[2], ym: x[3] || 0 } : null; }
    return { sizes: sizes, best: best, turns: turns, pick: pick, info: info, solo: solo };
  }
  // 만원 → 「14억 4,500만」
  function won(v) { var a = Math.floor(v / 10000), b = Math.round(v % 10000); return (a ? a + '억' : '') + (b ? (a ? ' ' : '') + b.toLocaleString('en-US') + '만' : a ? '' : '0'); }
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
  // 노선 이름을 짧게: 「GTX-A 서울역~수서」 → GTX-A, 「7호선 도봉산~옥정 연장」 → 7호선 연장, 「위례선(트램)」 → 위례선
  function shortLine(n) { var g = /^GTX-[A-Z]/.exec(n); if (g) return g[0]; n = n.replace(/\(.*?\)/g, '').trim(); return n.split(' ')[0] + (/ 연장$/.test(n) ? ' 연장' : / 직결$/.test(n) ? ' 직결' : ''); }
  function by(w) { var c = w.charCodeAt(w.length - 1) - 0xac00, t = c >= 0 && c < 11172 ? c % 28 : 0; return w + (t && t !== 8 ? '으로' : '로'); }
  // 새 노선으로 빨라진 것을 한마디로: 「창동역 GTX-C로 20분 빨라짐」. line = { stn, name } | null (모르면 「지금보다」)
  function faster(line, a, b) { return (line ? line.stn + ' ' + by(line.name) : '지금보다') + ' ' + (a - b) + '분 빨라짐'; }
  // 「GTX가 열리면」 칸. rows = [{ name, me, a: 지금 분, b: 2031년 분, line }] (우리 집이 처음, null = 길 없음) → { title, rows: [{ me, text, sub, min }] 달라지는 집과 우리 집, same: 그대로인 집들 한 줄 }
  function soon(rows, dest, car) {
    var none = car ? '차 시간 없음' : '길 없음', bare = function (r) { return r.name.replace(/ \(예\)$/, ''); }, num = function (r) { return bare(r) + ' ' + (r.a == null ? none : r.a + '분'); };
    var up = function (r) { return r.b != null && (r.a == null || r.b < r.a); }, moved = rows.filter(function (r) { return r.a !== r.b; }), used = moved.filter(function (r) { return r.line && up(r); }), still = rows.filter(function (r) { return r.a === r.b && r.a != null; }), lost = rows.filter(function (r) { return r.a == null && r.b == null; });
    // GTX 를 타는 집이 하나도 없는데 다른 새 노선으로 빨라지면 「GTX가 열리면」은 거짓말이 된다
    var title = car ? '동부간선 지하도로가 열리면' : !moved.length || used.some(function (r) { return /^GTX/.test(r.line.name); }) ? 'GTX가 열리면' : used.length ? '새 노선이 열리면' : '2031년에는';
    if (!moved.length) return { title: title, rows: [], same: rows.length > 1 ? (lost.length ? '' : (rows.length > 2 ? '세' : '두') + ' 집 모두 ') + dest + '까지 그대로: ' + rows.map(num).join(', ') : dest + '까지 ' + (rows[0].a == null ? none : rows[0].a + '분 그대로') };
    var out = rows.filter(function (r) { return r.a !== r.b; }).map(function (r) {
      return { me: !!r.me, text: bare(r) + (r.me && r.a != null && rows.length > 1 && moved.length === 1 ? '만 ' : ' ') + (r.a == null ? '갈 수 있게 됨' : r.b == null ? '길이 없어짐' : Math.abs(r.a - r.b) + '분 ' + (up(r) ? '빨라짐' : '늦어짐')), sub: (r.line && up(r) ? r.line.stn + ' ' + r.line.name + ' · ' : '') + dest + '까지', min: minutes(r.a, r.b, none)[0] };
    });
    return { title: title, rows: out, same: [still.length ? still.map(num).join(', ') + '은 그대로' : ''].concat(lost.map(num)).filter(Boolean).join(', ') };
  }
  var api = { create: create, shortLine: shortLine, faster: faster, soon: soon, won: won, regret: regret, place: place, minutes: minutes };
  global.HomePair = api; if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
