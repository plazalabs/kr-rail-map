/* HomeLayers — 「GTX 입구」·「환승 0번」 지도 계산 (화면 home.html, v388)
 *
 * 역마다의 값(3도심까지 분, 갈아타지 않는 길의 분, GTX 가 서는 자리)은 data/centers.json, 걷는 분은 js/walk-time.js 의 칸 자료 → 여기서 더하기만 한다.
 *  - GTX 입구: 칸에서 그때(지금·2031년) GTX 가 서는 가장 가까운 자리까지 걷는 분
 *  - 환승 0번: 걸어서 10분 안의 역에서 한 번도 안 갈아타고 닿는 도심이 셋(도심·여의도·강남) 가운데 몇 곳인가.
 *    같은 승강장 맞은편으로 10초 만에 건너는 것(2031년 청량리·삼성 GTX)과 9호선 일반↔급행은 0번으로 친다.
 *    도심 역까지 걸어서 15분 안이면 전철을 안 타도 0번. 가장 빠른 길보다 10분 넘게 돌아가면 세지 않고 slow 에 그 분을 남긴다.
 *  - '몇 분 안'은 화면에 보이는 분(반올림)으로 가른다. 땅의 % 는 역까지 걸어서 30분 안인, 건물 있는 땅 가운데의 몫이다 (경기도 자료가 그 땅만 담고 있어 서울도 같게).
 *    새 노선이 생겨 가장 빠른 길이 더 빨라져도 지금 바로 가던 열차는 그대로 다닌다 → 지금 0번인 곳은 2031년에도 0번.
 * 화면(document)을 안 쓴다 — node 시험이 그대로 부른다.
 */
(function (global) {
  'use strict';
  var NONE = 255, NEAR = 10, FOOT = 15, FAR = 30, SLOW = 10, BANDS = [5, 10, 15, 20, 30];

  function create(W, doc) {
    var stop = { now: new Map(), then: new Map() }, at = { now: 0, then: 3 };
    doc.gates.forEach(function (g) { if (g.now) stop.now.set(g.i, g); stop.then.set(g.i, g); });

    // 가장 가까운 GTX 자리 { min: 걷는 분, g: 자리 } — 걸어서 30분 안에 없으면 null (단지 자료에는 50분 거리까지 들어 있다)
    function gate(ends, when) {
      var b = null; ends.forEach(function (e) { var g = stop[when].get(e[0]); if (g && Math.round(e[1]) <= FAR && (!b || e[1] < b.min)) b = { min: e[1], g: g }; });
      // 같은 역의 다른 노선 승강장 (서울역 A·B, 삼성역 A·C, 청량리역 B·C)
      if (b) b.also = ends.filter(function (e) { var g = stop[when].get(e[0]); return g && g !== b.g && g.name === b.g.name; }).map(function (e) { return { min: e[1], g: stop[when].get(e[0]) }; });
      return b;
    }
    // 세 도심 저마다 { best: 가장 빠른 분, zero: 안 갈아타는 분(없으면 null), slow: 바로 가지만 너무 돌아 안 센 분, i: 그때 타는 역, walk: 걷는 분 }
    function hubs(ends, when) {
      var was = when === 'then' ? hubs(ends, 'now') : null;
      return doc.hubs.map(function (name, h) {
        var k = at[when] + h, best = Infinity, zero = Infinity, slow = null, i = -1, walk = 0;
        ends.forEach(function (e) {
          var a = doc.best[e[0]][k], z = doc.zero[e[0]][k];
          if (a !== NONE && a + e[1] < best) best = a + e[1];
          if (z !== NONE && Math.round(e[1]) <= (z ? NEAR : FOOT) && z + e[1] < zero) { zero = z + e[1]; i = e[0]; walk = e[1]; }
        });
        if (zero > best + SLOW && !(was && was[h].zero != null) && zero < Infinity) { slow = zero; zero = Infinity; }
        return { name: name, best: best, zero: zero === Infinity ? null : zero, slow: slow, i: zero === Infinity ? -1 : i, walk: walk };
      });
    }
    function mean(hs) { return (hs[0].best + hs[1].best + hs[2].best) / 3; }

    // 칸마다의 값을 한 번에 — gate: 걷는 분(반올림, 없으면 255) · zero: 0~3곳(걸어갈 역이 없으면 255) · avg: 세 도심 평균 분
    var made = {};
    function maps(when) {
      if (made[when]) return made[when];
      var n = W.n, m = { gate: new Uint8Array(n).fill(NONE), zero: new Uint8Array(n).fill(NONE), avg: new Float32Array(n).fill(Infinity), g: new Int16Array(n).fill(-1) };
      for (var c = 0; c < n; c++) {
        var ends = W.ends(c); if (!ends.length) continue;
        var g = gate(ends, when), hs = hubs(ends, when); if (g) { m.gate[c] = Math.round(g.min); m.g[c] = g.g.i; }
        m.avg[c] = mean(hs); if (m.avg[c] < Infinity) m.zero[c] = (hs[0].zero != null) + (hs[1].zero != null) + (hs[2].zero != null);
      }
      return (made[when] = m);
    }
    // 건물이 있고 역까지 걸어서 30분 안인 땅만 센다. 서울(앞쪽 칸)과 경기도를 따로
    function each(f) { for (var c = 0; c < W.n; c++) if (!W.bare[c] && W.ends(c).length) f(c, c < W.seoul); }

    // 지금 세 도심까지 평균 40분 넘는 바깥 동네가, 그때 GTX 입구 거리에 따라 평균 몇 분이 되는가
    function bands(when) {
      var a = maps('now'), b = maps(when), out = BANDS.concat(Infinity).map(function (lim, k) { return { from: k ? BANDS[k - 1] : 0, to: lim, n: 0, now: 0, then: 0 }; });
      each(function (c) {
        if (!(a.avg[c] > 40 && a.avg[c] < Infinity && b.avg[c] < Infinity)) return;
        var r = b.gate[c] === NONE ? out[5] : out[BANDS.findIndex(function (l) { return b.gate[c] <= l; })]; r.n++; r.now += a.avg[c]; r.then += b.avg[c];
      });
      out.forEach(function (r) { if (r.n) { r.now /= r.n; r.then /= r.n; } }); return out;
    }
    function lines(name, when) { var s = ''; stop[when].forEach(function (g) { if (g.name === name) s += g[when]; }); return Array.from(new Set(s)).sort().join(''); }
    // GTX역마다(노선 승강장이 둘이어도 한 역으로): 걸어서 5분 안 칸들의 세 도심 평균이 지금 → 그때 얼마나 줄었나
    function stations(when) {
      var a = maps('now'), b = maps(when), by = new Map();
      each(function (c) { if (b.gate[c] > 5 || !(a.avg[c] < Infinity) || !(b.avg[c] < Infinity)) return; var g = stop[when].get(b.g[c]), r = by.get(g.name) || { g: g, lines: lines(g.name, when), n: 0, now: 0, then: 0 }; r.n++; r.now += a.avg[c]; r.then += b.avg[c]; by.set(g.name, r); });
      return Array.from(by.values()).filter(function (r) { return r.n >= 3; }).map(function (r) { r.now /= r.n; r.then /= r.n; return r; })
        .sort(when === 'now' ? function (p, q) { return p.then - q.then; } : function (p, q) { return (q.now - q.then) - (p.now - p.then); });
    }
    // 땅의 몇 % 인가 (몫 = ok 인 칸 / 건물 있는 칸)
    function share(ok) { var s = [0, 0], t = [0, 0]; each(function (c, seoul) { var k = seoul ? 0 : 1; t[k]++; if (ok(c)) s[k]++; }); return { seoul: t[0] ? s[0] / t[0] * 100 : 0, gg: t[1] ? s[1] / t[1] * 100 : 0 }; }
    // 세 도심이 모두 0번인 동네, 칸 3개 넘는 곳만. 지금 = 빠른 차례, 2031년 = 새로 0번이 되며 많이 빨라진 차례
    function towns(when) {
      var a = maps('now'), b = maps(when), by = new Map();
      each(function (c) { if (b.zero[c] !== 3) return; var d = W.dong(c), r = by.get(d) || { name: d, n: 0, now: 0, then: 0, had: 0, fresh: 0, best: Infinity, c: -1 }; r.n++; if (a.avg[c] < Infinity) { r.now += a.avg[c]; r.had++; } r.then += b.avg[c]; if (a.zero[c] !== 3) r.fresh++; if (b.avg[c] < r.best) { r.best = b.avg[c]; r.c = c; } by.set(d, r); });
      var L = Array.from(by.values()).filter(function (r) { return r.n >= 3; }); L.forEach(function (r) { r.now = r.had ? r.now / r.had : Infinity; r.then /= r.n; });
      if (when === 'now') return L.sort(function (p, q) { return p.best - q.best; });
      return L.filter(function (r) { return r.fresh >= 3; }).sort(function (p, q) { return (q.now - q.then) - (p.now - p.then); });
    }
    return { gate: gate, hubs: hubs, mean: mean, maps: maps, bands: bands, stations: stations, share: share, towns: towns };
  }
  var api = { create: create, BANDS: BANDS, NONE: NONE };
  global.HomeLayers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
