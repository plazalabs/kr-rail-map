/* WalkTime — '우리 집 정문 → 걷기 → 전철 → 걷기 → 가는 곳' 시간 계산 (화면 home.html, v388)
 *
 * 표는 두 방향이다 (회장 지적 12-25: 집은 그대로 두고 가는 곳을 바꿔 가며 본다).
 *  - from(집)  : 우리 집 → 모든 칸. 지도를 누르면 가는 곳이 바뀐다 (기본)
 *  - to(가는 곳): 모든 칸 → 가는 곳 하나. 지도를 누르면 집이 바뀐다
 * 곳(place) = { ids:[역 id…] } 역 하나 | { ends:[[역 차례 번호, 걷는 분]…], x, y } 칸이나 아파트
 *
 * 자료에는 '걷는 분'만 있고 전철 시간은 js/route.js 로 그 자리에서 더한다 → 길찾기와 숫자가 갈라지지 않고 어느 역이든 직장으로 고를 수 있다.
 * 역마다 분 표(table)를 한 번 만들면 칸 39,710개와 아파트가 그 표를 같이 쓴다.
 *  - GTX 승강장(only)은 일반 출구와 걷는 시간이 다르다 → 그 노선을 '처음 탈 때'의 시간만 쓰고, 일반 출구 쪽에서는 그 노선 첫 승차를 뺀다.
 *  - 2031년 값은 '정차역만 늘어난 지금 길'보다 길지 않다 (data/build_access.js 의 바닥값과 같은 규칙).
 * 칸은 서울(doc·bin) 뒤에 경기도(more)를 이어 붙인다 — 서울만 먼저 만들었다가 다시 만들어도 서울 칸·역 차례 번호는 그대로다.
 * 화면(document)을 안 쓴다 — node 시험이 그대로 부른다.
 */
(function (global) {
  'use strict';
  var NONE = 255, YEAR = 2031;

  function create(o) {
    var RF = o.RF, doc = o.doc, parts = [{ doc: doc, bin: o.bin }].concat(o.more ? [o.more] : []);
    var n = 0, lines = 0, S = [], only = {}, dongs = [];
    parts.forEach(function (p) { n += p.doc.n; lines += p.doc.total; });
    var X = new Int16Array(n), Y = new Int16Array(n), D = new Uint16Array(n), bare = new Uint8Array(n), start = new Uint32Array(n + 1), bin = new Uint8Array(lines * 3), c0 = 0, b0 = 0;
    parts.forEach(function (p) {
      var d = p.doc, k = c0; S = S.concat(d.stations); Object.assign(only, d.only);
      for (var r = 0; r < d.runs.length; r += 4) for (var j = 0; j < d.runs[r + 2]; j++) { Y[k] = d.runs[r]; X[k] = d.runs[r + 1] + j; D[k] = dongs.length + d.runs[r + 3]; k++; }
      for (var i = 0; i < d.n; i++) { bare[c0 + i] = p.bin[i] >> 7; start[c0 + i + 1] = start[c0 + i] + (p.bin[i] & 127) * 3; }
      bin.set(p.bin.subarray(d.n), b0); b0 += d.total * 3; c0 += d.n; dongs = dongs.concat(d.dongs);
    });
    var where = new Map();   // 역 id → 이 역의 GTX 전용 노선들 (일반 출구 쪽에서 뺄 것)
    Object.keys(only).forEach(function (i) {
      S[i].forEach(function (id) { var s = where.get(id) || new Set(); only[i].forEach(function (l) { s.add(l); }); where.set(id, s); });
    });
    var till = new Set(), stage = new Set(RF.stageIds ? RF.stageIds() : []);
    o.lines.forEach(function (f) {
      var p = f.properties;
      if (p.status && p.status !== 'open' && p.open_year != null && +p.open_year <= YEAR) till.add(p.id);
    });
    (RF.stopStages ? RF.stopStages() : []).forEach(function (s) { if (s.year != null && s.year <= YEAR) till.add(s.by); });
    var stageTill = new Set(Array.from(till).filter(function (x) { return stage.has(x); }));
    var OPT = {
      now: { openOnly: true, peakWait: true },
      then: { openOnly: true, peakWait: true, allow: till },
      floor: { openOnly: true, peakWait: true, allow: stageTill }
    };

    var sets = {}; Object.keys(only).forEach(function (i) { sets[i] = new Set(only[i]); });
    // 그때 그 GTX 승강장이 열려 있는가. 열려 있으면 승강장까지 걸어간 것도 그 역에 닿은 것이다 (안 보면 서울역 GTX 입구 앞이 서울역까지 37분이 된다)
    var openNow = new Set(); o.lines.forEach(function (f) { var p = f.properties; if (!p.status || p.status === 'open') openNow.add(p.id); });
    function live(i, when) { return S[i].some(function (id) { return ((o.stops && o.stops.get(id)) || []).some(function (l) { return sets[i].has(l) && (openNow.has(l) || (when === 'then' && till.has(l))); }); }); }   // 역이 실제로 서는 노선(stops)으로 본다: 삼성역은 A노선이 다녀도 아직 안 선다
    // 곳 → 탐색을 시작할(끝낼) 역들. 역을 고르면 어느 승강장이든 되고, 칸·아파트는 GTX 승강장과 일반 출구의 걷는 시간이 다르다
    function gates(pl) {
      if (pl.ids) return pl.ids.map(function (id) { return { id: id, w: 0, i: -1, only: null, not: null }; });
      var o = []; pl.ends.forEach(function (e) { S[e[0]].forEach(function (id) { o.push({ id: id, w: e[1], i: e[0], only: sets[e[0]] || null, not: only[e[0]] ? null : where.get(id) || null }); }); });
      return o;
    }
    // dir: 1 = 이 곳에서 모든 역으로, -1 = 모든 역에서 이 곳으로. 돌려주는 t 에는 이 곳 쪽 걷는 분(g.w)까지 들어 있다
    function scan(pl, opt, dir, tb, floor) {   // 역을 고른 쪽(g.i = -1)만 승강장 = 역으로 본다
      gates(pl).forEach(function (g) {
        var side = new Map(), per = new Map(), all = dir > 0 ? RF.allTimesFrom(g.id, Object.assign({ lastRide: side, firstOnly: g.only, firstNot: g.not }, opt))
          : RF.allTimesTo(g.id, Object.assign({ firstRide: side, lastOnly: g.only, lastNot: g.not }, opt));
        side.forEach(function (v, k) {
          var c = k.indexOf('|'), id = k.slice(0, c); if (!where.has(id)) return;
          var a = per.get(id) || []; a.push([k.slice(c + 1), v[1]]); per.set(id, a);
        });
        for (var i = 0; i < S.length; i++) for (var j = 0; j < S[i].length; j++) {
          var id = S[i][j], b = Infinity;
          if (only[i]) (per.get(id) || []).forEach(function (r) { if (sets[i].has(r[0])) b = Math.min(b, Math.round(r[1])); });
          if (id === g.id && (g.i < 0 ? !only[i] || live(i, tb.when) : !only[i] && !g.only)) b = 0;   // GTX 승강장으로 들어가 같은 역 일반 출구로 0분에 나오는 길은 없다
          else if (only[i]) { /* 위에서 정함 */ }
          else if (!where.has(id)) { var v = all.get(id); if (v != null) b = v; }
          else (per.get(id) || []).forEach(function (r) { if (!where.get(id).has(r[0])) b = Math.min(b, Math.round(r[1])); });
          if (b + g.w < tb.t[i]) { tb.t[i] = b + g.w; tb.w[i] = g.w; tb.g[i] = g; tb.src[i] = floor; }
        }
        // 역을 고른 쪽과 만날 때 쓴다. 두 방향 다 담아야 한다 — 한쪽만 담아서 '우리 집' 단추를 누르면 역에서 떠나는 길이 사라졌다 (로컬 검사 12-25)
        all.forEach(function (m, id) { if (g.only && id === g.id) return; var p = tb.at.get(id); if (!p || m + g.w < p.b) tb.at.set(id, { b: m + g.w, g: g, floor: floor }); });
      });
    }
    // when: 'now' | 'then'. 표의 t = 역 차례 번호마다 분(Infinity = 못 감), w·g = 이 곳 쪽 걷는 분과 역, src = 1 이면 바닥값 조건
    function make(pl, when, dir, plus) {
      var tb = { t: new Float64Array(S.length).fill(Infinity), w: new Float64Array(S.length), g: [], src: [], at: new Map(), when: when, dir: dir, place: pl };
      scan(pl, Object.assign({}, OPT[when], plus), dir, tb, 0); if (when === 'then') scan(pl, Object.assign({}, OPT.floor, plus), dir, tb, 1);
      return tb;
    }
    // 버스에서 내려 전철을 타는 것 (js/bus-time.js). E = 역 차례 번호마다 그 역에 닿은 분(Infinity = 안 닿음) → 전철을 타고 내린 분.
    // src = 바닥값인가, a·b = 떠난(내려야 할) 쪽 역 id 와 닿은 쪽 역 id, i = 떠난 쪽 역 차례 번호. scan 과 같은 규칙이고 역만 여럿이다
    function ride(E, when, dir) {
      var N = S.length, o = { t: new Float64Array(N).fill(Infinity), src: new Uint8Array(N), i: new Int32Array(N).fill(-1), a: [], b: [] };
      (when === 'then' ? [OPT.then, OPT.floor] : [OPT.now]).forEach(function (opt, floor) { [false, true].forEach(function (gtx) {
        var seeds = new Map(), own = new Map(), per = new Map(), L = new Map();
        for (var i = 0; i < N; i++) if (E[i] < Infinity && !!only[i] === gtx) S[i].forEach(function (id) { if (!(seeds.get(id) <= E[i])) { seeds.set(id, E[i]); own.set(id, i); } });
        if (!seeds.size) return;
        var arg = { seeds: seeds, gate: function (id, l) { var s = where.get(id), g = !!(s && l && s.has(l)); return gtx ? g : !g; } };
        if (dir > 0) RF.allTimesFrom(null, Object.assign(arg, { lastRide: L }, opt)); else RF.allTimesTo(null, Object.assign(arg, { firstRide: L }, opt));
        L.forEach(function (v, k) { var c = k.indexOf('|'), id = k.slice(0, c), a = per.get(id); if (!a) per.set(id, a = []); a.push([k.slice(c + 1), v]); });
        for (i = 0; i < N; i++) for (var j = 0; j < S[i].length; j++) {
          var id = S[i][j], W = where.get(id), best = null, k = W ? 1 : 0;   // GTX 가 서는 역은 승강장을 가린 뒤 분이 가장 짧은 것, 아니면 비용이 가장 싼 것의 분 (scan 과 같음)
          (per.get(id) || []).forEach(function (r) { if (only[i] ? !sets[i].has(r[0]) : W && W.has(r[0])) return; if (!best || r[1][k] < best[k]) best = r[1]; });
          if (best && best[1] < o.t[i]) { o.t[i] = best[1]; o.src[i] = floor; o.a[i] = best[2]; o.b[i] = id; o.i[i] = own.get(best[2]); }
        }
      }); });
      return o;
    }
    // 이 곳에서 걸어갈 수 있는 역 가운데 다니는 역이 하나라도 있는가
    function served(pl, when) { var own = new Set(gates(pl).map(function (g) { return g.id; })), ok = false; if (own.size) make(pl, when, 1).at.forEach(function (v, id) { if (!own.has(id)) ok = true; }); return ok; }
    // 모든 역 차례 번호 → 이 곳, 갈아타지 않고 가는 길만 (환승 0번 지도 자료 만들기, data/build_centers.js)
    function direct(pl, when) { return make(pl, when, -1, { direct: true, decisionExtra: 0 }).t; }
    // GTX 가 서는 자리 [{ i: 역 차례 번호, now, then: 그때 서는 노선 글자 'AC' }]. 승강장을 따로 잰 역은 그 승강장, 아니면 일반 출구
    function gtxStops() {
      var L = new Map(o.lines.map(function (f) { return [f.properties.id, f.properties]; })), out = [], tag = function (l) { return l === 'great-train-express-line-a' ? 'A' : (/^gtx-([a-z])(-|$)/.exec(l) || [])[1]; };
      S.forEach(function (ids, i) {
        if (!only[i] && ids.some(function (id) { return where.has(id); })) return;
        var a = new Set(), b = new Set();
        ids.forEach(function (id) { (o.stops.get(id) || []).forEach(function (l) { var t = tag(l), p = L.get(l); if (!t || !p || (sets[i] && !sets[i].has(l))) return; t = t.toUpperCase(); if (!p.status || p.status === 'open') { a.add(t); b.add(t); } else if (till.has(l)) b.add(t); }); });
        if (b.size) out.push({ i: i, ids: ids, now: Array.from(a).sort().join(''), then: Array.from(b).sort().join('') });
      });
      return out;
    }
    function table(ids, when) { return make({ ids: ids }, when, -1); }

    // 아파트 표에는 일반역 셋과 GTX 승강장 하나(가장 가까운 것)뿐이라 나머지는 그 아파트가 선 칸의 걷기로 채운다.
    // 표에 없는 일반역은 표에 있는 셋보다 가까울 수 없다 → 셋 가운데 가장 먼 것보다 짧게 잡지 않는다
    var B = doc.box, grid = new Int32Array(B.w * B.h).fill(-1); for (var g = 0; g < n; g++) grid[(Y[g] - B.y) * B.w + X[g] - B.x] = g;
    function at(x, y) { x -= B.x; y -= B.y; return x < 0 || y < 0 || x >= B.w || y >= B.h ? -1 : grid[y * B.w + x]; }   // 그 자리의 칸 번호, 없으면 -1
    function near(x, y, far) {
      var cx = Math.round(x), cy = Math.round(y), hit = at(cx, cy); if (hit >= 0) return hit;
      var R = far || 6, b = R * R, k = -1;
      for (var v = cy - R; v <= cy + R; v++) for (var u = cx - R; u <= cx + R; u++) { var i = at(u, v), d = (u - x) * (u - x) + (v - y) * (v - y); if (i >= 0 && d < b) { b = d; k = i; } }
      return k;
    }
    function cellEnds(i) { var o = []; for (var p = start[i]; p < start[i + 1]; p += 3) o.push([bin[p] | bin[p + 1] << 8, bin[p + 2] / 5]); return o; }
    function aptEnds(a) {
      var m = new Map(), c = near(a[6], a[7], 2), far = 0, own = 0;
      for (var p = 8; p < a.length; p += 2) { m.set(a[p], a[p + 1] / 5); if (!only[a[p]]) { own++; far = Math.max(far, a[p + 1] / 5); } }
      if (c >= 0) cellEnds(c).forEach(function (e) {
        if (only[e[0]]) { if (!(m.get(e[0]) <= e[1])) m.set(e[0], e[1]); }
        else if (own >= 3 && !m.has(e[0])) m.set(e[0], Math.max(far, e[1]));
      });
      return Array.from(m);
    }
    function cellPlace(i) { return { ends: cellEnds(i), x: X[i], y: Y[i] }; }
    function aptPlace(a) { return { ends: aptEnds(a), x: a[6], y: a[7] }; }
    // 1km 안이면 전철보다 그냥 걷는 게 빠를 수 있다. 두 곳 사이 길은 자료에 없어 곧은 거리 × 1.25 로 어림하되,
    // 같은 역까지 걷는 시간의 차이보다 짧을 수는 없다 (철길·담으로 갈린 곳을 가깝다고 하지 않게)
    function stroll(p, q) {
      if (!p.ends || !q.ends) return Infinity; var d = Math.hypot(p.x - q.x, p.y - q.y); if (d > 10) return Infinity;
      var m = d * 100 * 1.25 / 67, by = p.by || (p.by = new Map(p.ends)); q.ends.forEach(function (e) { var w = by.get(e[0]); if (w != null) m = Math.max(m, Math.abs(w - e[1])); });
      return m;
    }
    // 표의 곳 ↔ 다른 곳(q). walk = 집 쪽 걷기, walk2 = 가는 곳 쪽 걷기, st·en = 타는 역·내리는 역 (차례 번호, 역을 고른 쪽은 -1)
    function meet(tb, q) {
      var b = Infinity, k = 0, i = -1, id = null, g = null, fl = 0;
      if (q.ids) q.ids.forEach(function (x) {
        // 역을 고른 쪽: 그 역으로 바로 걸어가면 전철을 안 탄다
        gates(tb.place).forEach(function (h) { if (h.id === x && h.w < b && !(h.only && !live(h.i, tb.when))) { b = h.w; g = h; id = x; fl = 0; } });
        var p = tb.at.get(x); if (p && p.b < b) { b = p.b; g = p.g; id = x; fl = p.floor; }
      });
      else for (var n1 = 0; n1 < q.ends.length; n1++) { var e = q.ends[n1], v = tb.t[e[0]] + e[1]; if (v < b) { b = v; k = e[1]; i = e[0]; g = tb.g[i]; fl = tb.src[i]; } }
      var foot = stroll(tb.place, q);
      if (foot <= b && foot < Infinity) return { min: Math.round(foot), walk: Math.round(foot), ride: 0, walk2: 0, foot: true };
      if (!g || b === Infinity) return null;
      var mine = tb.dir > 0 ? g.w : k, his = tb.dir > 0 ? k : g.w, min = Math.round(b), w1 = Math.round(mine), same = b - mine - his < 0.5, w2 = same ? min - w1 : Math.round(his);
      var A = { i: g.i, ids: [g.id] }, B = { i: i, ids: id ? [id] : S[i] };
      return { min: min, walk: w1, walk2: w2, ride: Math.max(0, min - w1 - w2), from: tb.dir > 0 ? A : B, to: tb.dir > 0 ? B : A, floor: fl === 1 };
    }
    function fill(tb) {
      var o = new Uint8Array(n), P = tb.place, T = tb.t;
      for (var i = 0; i < n; i++) {
        var b = Infinity; for (var p = start[i]; p < start[i + 1]; p += 3) { var v = T[bin[p] | bin[p + 1] << 8] + bin[p + 2] / 5; if (v < b) b = v; }
        if (P.ends && Math.abs(X[i] - P.x) <= 10 && Math.abs(Y[i] - P.y) <= 10) b = Math.min(b, stroll(P, cellPlace(i)));
        o[i] = b === Infinity ? NONE : Math.min(250, Math.round(b));
      }
      return o;
    }
    // 화면에 그을 길: 타는 역 → … → 내리는 역 (역 id 차례 + 갈아타는 역). GTX 승강장이면 그 노선을 타는(내리는) 길일 때만.
    function path(tb, r) {
      if (r.foot) return null;
      var opt = tb.when === 'now' ? OPT.now : r.floor ? OPT.floor : OPT.then, best = null;
      var ok = function (i, id, l) { return i < 0 || (sets[i] ? sets[i].has(l) : !(where.has(id) && where.get(id).has(l))); };
      r.from.ids.forEach(function (a) { r.to.ids.forEach(function (z) {
        if (a === z) { best = { path: [a], legs: [], minutes: 0 }; return; }
        var q = RF.findRoute(a, z, opt); if (!q || !q.legs.length) return;
        if (!ok(r.from.i, a, q.legs[0].lineId) || !ok(r.to.i, z, q.legs[q.legs.length - 1].lineId)) return;
        if (!best || q.minutes < best.minutes) best = q;
      }); });
      return best ? { path: best.path, legs: best.legs.filter(function (l) { return !l.walk; }), minutes: best.minutes } : null;
    }
    function toCell(lng, lat) {
      var g = lng - 127, l = lat - 37.55, v = [1, g, l, g * l, l * l, g * g, g * g * l, g * l * l, l * l * l, g * g * g];
      return ['x', 'y'].map(function (k) { return doc.fit[k].reduce(function (s, a, i) { return s + a * v[i]; }, 0); });
    }
    return { n: n, seoul: doc.n, x: X, y: Y, bare: bare, gu: doc.gu, cities: o.more ? o.more.doc.cities : [], view: doc.view, box: doc.box, dong: function (i) { return dongs[D[i]]; }, at: at, from: function (pl, when) { return make(pl, when, 1); }, to: function (pl, when) { return make(pl, when, -1); }, table: table, direct: direct, gtxStops: gtxStops, ends: cellEnds, ids: function (i) { return S[i]; }, meet: meet, cellPlace: cellPlace, aptPlace: aptPlace, fill: fill, path: path, near: near, toCell: toCell, served: served, stops: function (i) { return (start[i + 1] - start[i]) / 3; }, ride: ride, live: live, only: function (i) { return !!only[i]; }, stations: S.length, start: start, bin: bin };
  }
  var api = { create: create, NONE: NONE, YEAR: YEAR };
  global.WalkTime = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
