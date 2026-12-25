/* BusTime — '우리 집에서 몇 분' 에 버스를 더한 시간 (화면 home.html [버스도], v389). [버스도] 를 누를 때만 받는다
 *
 * 허용하는 길: 버스는 모두 두 번까지, 전철은 한 묶음. 버스 / 버스→버스 / 버스→전철 / 전철→버스 / 버스→전철→버스 / 버스→버스→전철 / 전철→버스→버스
 * 전철만·걷기만 가는 길은 js/walk-time.js 의 표 그대로다. 이 파일은 버스가 든 길을 더할 뿐이고 끝에서 둘 가운데 빠른 쪽을 쓴다 → [전철만] 값은 안 바뀐다.
 *  - 기다림 = 출퇴근 배차의 절반 (한 시간에 한 대도 안 오는 노선은 자료에서 뺐다)
 *  - 정류소까지 걷기 10분 안, 버스끼리 갈아타기 3분 안. 곧은 거리 × 1.25 ÷ 67m, 단 두 곳에서 같은 역까지 걷는 시간의 차이보다 짧지 않다 (하천·철길을 건너지 않게)
 *  - 경기 광역버스는 서울에서 타고 서울에서 내리지 못한다
 *  - 경기 버스는 회차지에서 끊는다. 회차지를 지나 계속 타지 못한다 (한 바퀴 도는 노선은 회차지가 끝 정류소라 안 끊긴다. 서울 버스는 회차지 자료가 없고 시간에 쉬는 시간이 들어 있다)
 *  - dir 1 = 집에서 모든 칸으로, -1 = 모든 칸에서 이 곳으로 (노선을 뒤에서 앞으로 훑는다. 달린 시간은 원래 방향)
 * 자료 모양은 data/build_bus.js. 화면(document)을 안 쓴다 — node 시험이 그대로 부른다.
 */
(function (global) {
  'use strict';
  var NONE = 255, K = 125 / 67, WALK = 10, HOP = 3, FAR = WALK / K, REGIONAL = 4;

  function create(o) {   // o = { W, stops: ArrayBuffer, sets: [{ doc, bin }…] }
    var W = o.W, n = o.sets[0].doc.stops, dv = new DataView(o.stops), sx = new Float64Array(n), sy = new Float64Array(n), seoul = new Uint8Array(n), i;
    for (i = 0; i < n; i++) { sx[i] = dv.getInt16(i * 4, true) / 10; sy[i] = dv.getInt16(i * 4 + 2, true) / 10; seoul[i] = dv.getUint8(n * 4 + (i >> 3)) >> (i & 7) & 1; }
    var rows = 0, R = [], c0 = 0; o.sets.forEach(function (s) { rows += s.doc.n; });
    var at = new Uint16Array(rows), run = new Float64Array(rows), soft = new Uint8Array(rows), skip = new Uint8Array(rows), used = new Uint8Array(n);
    o.sets.forEach(function (s) {
      var v = new DataView(s.bin); s.doc.routes.forEach(function (r) { R.push({ name: r[0], kind: r[1], a: c0, z: c0 + r[2], wait: r[3] / 4, turn: r[4] ? c0 + r[4] - 1 : -1 }); c0 += r[2]; });
      for (var k = 0, p = c0 - s.doc.n; k < s.doc.n; k++, p++) { var b = v.getUint16(k * 4 + 2, true); at[p] = v.getUint16(k * 4, true); run[p] = (b & 16383) / 60; soft[p] = b >> 14 & 1; skip[p] = b >> 15; if (!skip[p]) used[at[p]] = 1; }
    });

    // 정류소가 선 칸의 '역까지 걷기' 를 물려받는다. 칸이 없으면(찻길 위) 300m 안 가장 가까운 칸 + 거기까지
    var cell = new Int32Array(n), off = new Float64Array(n), S0 = W.start, SB = W.bin;
    for (i = 0; i < n; i++) { cell[i] = used[i] ? W.near(sx[i], sy[i], 3) : -1; if (cell[i] >= 0 && W.at(Math.round(sx[i]), Math.round(sy[i])) !== cell[i]) off[i] = Math.hypot(W.x[cell[i]] - sx[i], W.y[cell[i]] - sy[i]) * K; }
    var mark = new Int32Array(W.stations).fill(-1), way = new Float64Array(W.stations);
    function hold(ends, key) { for (var j = 0; j < ends.length; j++) { mark[ends[j][0]] = key; way[ends[j][0]] = ends[j][1]; } }
    // hold 로 잡아 둔 곳에서 칸 c 까지, 역 걷기로 본 가장 짧을 수 있는 분
    function least(key, c, slack) { var m = -1; for (var p = S0[c]; p < S0[c + 1]; p += 3) { var s = SB[p] | SB[p + 1] << 8; if (mark[s] === key) { var d = Math.abs(way[s] - SB[p + 2] / 5) - slack; if (d > m) m = d; if (m < 0) m = 0; } } return m; }
    // 두 곳 사이 걷는 분. d = 곧은 거리로 본 분. 같이 닿는 역이 없어 견줄 수 없으면, 칸이 없는 땅(하천·철길·산)을 300m 넘게 건너는 길은 못 간다고 본다
    function foot(key, x, y, c, u, v, q, slack, d) {
      var m = c >= 0 && q >= 0 ? least(key, q, slack) : -1; if (m >= 0) return Math.max(d, m);
      for (var i = 1, z = Math.ceil(Math.hypot(u - x, v - y) * 2), g = 0; i < z; i++) { g = W.at(Math.round(x + (u - x) * i / z), Math.round(y + (v - y) * i / z)) < 0 ? g + 1 : 0; if (g >= 6) return Infinity; }
      return d;
    }

    // 격자(500m)로 정류소 찾기
    var box = new Map(), G = 5; for (i = 0; i < n; i++) if (used[i]) { var bk = Math.floor(sx[i] / G) * 4096 + Math.floor(sy[i] / G), bl = box.get(bk); if (bl) bl.push(i); else box.set(bk, [i]); }
    function around(x, y, far, f) { for (var u = Math.floor((x - far) / G); u <= Math.floor((x + far) / G); u++) for (var v = Math.floor((y - far) / G); v <= Math.floor((y + far) / G); v++) { var l = box.get(u * 4096 + v); if (l) for (var q = 0; q < l.length; q++) { var d = Math.hypot(sx[l[q]] - x, sy[l[q]] - y); if (d <= far) f(l[q], d * K); } } }

    // 한 번만 셈: 정류소 → 역(10분 안) · 정류소 → 정류소(3분 안) · 정류소 → 칸(10분 안)
    var eA = new Uint32Array(n + 1), eI = [], eW = [], hA = new Uint32Array(n + 1), hI = [], hW = [], cA = new Uint32Array(n + 1), cap = 1 << 20, cI = new Uint32Array(cap), cW = new Uint8Array(cap), cn = 0;
    var reach = Math.ceil(FAR), key = 0;
    for (i = 0; i < n; i++) {
      if (used[i]) {
        var c = cell[i], x = sx[i], y = sy[i]; key++;
        if (c >= 0) { var en = W.ends(c); hold(en, key); en.forEach(function (e) { if (e[1] + off[i] <= WALK) { eI.push(e[0]); eW.push(e[1] + off[i]); } }); }
        around(x, y, HOP / K, function (j, d) { if (j === i) return; var m = foot(key, x, y, c, sx[j], sy[j], cell[j], off[i] + off[j], d); if (m <= HOP) { hI.push(j); hW.push(m); } });
        for (var v = Math.round(y) - reach; v <= Math.round(y) + reach; v++) for (var u = Math.round(x) - reach; u <= Math.round(x) + reach; u++) {
          var d2 = Math.hypot(u - x, v - y); if (d2 > FAR) continue; var q = W.at(u, v); if (q < 0) continue;
          var m2 = foot(key, x, y, c, u, v, q, off[i], d2 * K); if (m2 > WALK) continue;
          if (cn === cap) { cap *= 2; var a2 = new Uint32Array(cap), b2 = new Uint8Array(cap); a2.set(cI); b2.set(cW); cI = a2; cW = b2; }
          cI[cn] = q; cW[cn++] = Math.round(m2 * 20);
        }
      }
      eA[i + 1] = eI.length; hA[i + 1] = hI.length; cA[i + 1] = cn;
    }
    eI = Uint16Array.from(eI); eW = Float32Array.from(eW); hI = Uint16Array.from(hI); hW = Float32Array.from(hW); cI = cI.slice(0, cn); cW = cW.slice(0, cn);

    // 곳 ↔ 정류소 걷기 [정류소, 분]. 칸·아파트는 자리로, 역은 정류소에서 그 역까지 걷기로
    function feet(pl, when) {
      var out = [];
      if (pl.ids) { for (var s = 0; s < n; s++) { var b = Infinity; for (var p = eA[s]; p < eA[s + 1]; p++) if (eW[p] < b && (!W.only(eI[p]) || W.live(eI[p], when)) && W.ids(eI[p]).some(function (id) { return pl.ids.indexOf(id) >= 0; })) b = eW[p]; if (b < Infinity) out.push([s, b]); } return out; }
      key++; hold(pl.ends, key);
      around(pl.x, pl.y, FAR, function (s, d) { var m = foot(key, sx[s], sy[s], pl.ends.length ? 0 : -1, pl.x, pl.y, cell[s], off[s], d); if (m <= WALK) out.push([s, m]); });
      return out;
    }
    function blank(len) { return new Float64Array(len).fill(Infinity); }
    // 정류소마다 A(그 정류소에 닿은 분) → 버스를 한 번 탄 뒤 정류소마다의 분. on·of = 탄(먼저)·내린(나중) 자리(노선을 이어 붙인 줄의 차례)
    function bus(A, dir, only) {   // only = 노선 하나만
      var t = blank(n), on = new Int32Array(n), of = new Int32Array(n);
      for (var k = only == null ? 0 : only, kz = only == null ? R.length : only + 1; k < kz; k++) {
        var r = R[k], ban = r.kind === REGIONAL, cut = o.through ? -1 : r.turn, x = Infinity, y = Infinity, px = 0, py = 0, p, s, v, g;   // x = 서울 밖(광역이 아니면 아무 데나)에서 탄 것, y = 광역버스를 서울에서 탄 것
        if (dir > 0) for (p = r.a; p < r.z; p++) {
          x += run[p]; y += run[p]; if (skip[p]) { if (p === cut) x = y = Infinity; continue; } s = at[p]; g = ban && seoul[s];
          if (x < t[s]) { t[s] = x; on[s] = px; of[s] = p; } if (!g && y < t[s]) { t[s] = y; on[s] = py; of[s] = p; }
          if (p === cut) x = y = Infinity;
          v = A[s] + r.wait; if (g) { if (v < y) { y = v; py = p; } } else if (v < x) { x = v; px = p; }
        } else for (p = r.z - 1; p >= r.a; p--) {
          if (!skip[p]) { s = at[p]; g = ban && seoul[s];
            v = x + r.wait; if (v < t[s]) { t[s] = v; on[s] = p; of[s] = px; } v = y + r.wait; if (!g && v < t[s]) { t[s] = v; on[s] = p; of[s] = py; }
            if (p === cut) x = y = Infinity;
            v = A[s]; if (g) { if (v < y) { y = v; py = p; } } else if (v < x) { x = v; px = p; } }
          else if (p === cut) x = y = Infinity;
          x += run[p]; y += run[p];
        }
      }
      return { t: t, on: on, of: of };
    }
    // 정류소 → 3분 안 정류소. by = 걸어온 정류소
    function hop(B) { var t = blank(n), by = new Int32Array(n).fill(-1); for (var s = 0; s < n; s++) { var v = B.t[s]; if (v === Infinity) continue; if (v < t[s]) { t[s] = v; by[s] = s; } for (var p = hA[s]; p < hA[s + 1]; p++) if (v + hW[p] < t[hI[p]]) { t[hI[p]] = v + hW[p]; by[hI[p]] = s; } } return { t: t, by: by }; }
    // 정류소 → 10분 안 역 / 역 → 10분 안 정류소
    function toRail(B) { var t = blank(W.stations), by = new Int32Array(W.stations).fill(-1); for (var s = 0; s < n; s++) if (B.t[s] < Infinity) for (var p = eA[s]; p < eA[s + 1]; p++) if (B.t[s] + eW[p] < t[eI[p]]) { t[eI[p]] = B.t[s] + eW[p]; by[eI[p]] = s; } return { t: t, by: by }; }
    function toStop(T) { var t = blank(n), by = new Int32Array(n).fill(-1); for (var s = 0; s < n; s++) for (var p = eA[s]; p < eA[s + 1]; p++) if (T[eI[p]] + eW[p] < t[s]) { t[s] = T[eI[p]] + eW[p]; by[s] = eI[p]; } return { t: t, by: by }; }

    // tb = WalkTime 의 표(전철만). 돌려주는 것도 표처럼 쓴다
    function make(tb) {
      var dir = tb.dir, when = tb.when, H = { t: blank(n) }, s, j; feet(tb.place, when).forEach(function (f) { H.t[f[0]] = f[1]; });
      var B1 = bus(H.t, dir), E1 = toRail(B1), R1 = W.ride(E1.t, when, dir);
      var h1 = hop(B1), B2 = bus(h1.t, dir), E2 = toRail(B2); for (j = 0; j < W.stations; j++) if (!(E2.t[j] < E1.t[j])) E2.t[j] = Infinity; var R2 = W.ride(E2.t, when, dir);
      var T0 = Float64Array.from(tb.t, function (v, q) { return v - tb.w[q] < 0.5 ? Infinity : v; }), a0 = toStop(T0), C1 = bus(a0.t, dir);   // 안 타고 걸어서 닿은 역은 뺀다
      var h2 = hop(C1), a1 = toStop(R1.t), mix = new Float64Array(n); for (s = 0; s < n; s++) mix[s] = Math.min(h2.t[s], a1.t[s]); var C2 = bus(mix, dir);
      var F = blank(n), fk = new Uint8Array(n), Z = [B1, B2, C1, C2]; for (var z = 0; z < 4; z++) for (s = 0; s < n; s++) if (Z[z].t[s] < F[s]) { F[s] = Z[z].t[s]; fk[s] = z; }
      var T = blank(W.stations), tk = new Uint8Array(W.stations); for (j = 0; j < W.stations; j++) { T[j] = R1.t[j]; if (R2.t[j] < T[j]) { T[j] = R2.t[j]; tk[j] = 1; } }
      return { base: tb, dir: dir, when: when, place: tb.place, H: H, B: Z, E: [E1, E2], R: [R1, R2], h: [h1, h2], a: [a0, a1], F: F, fk: fk, T: T, tk: tk };
    }
    // 칸마다 분: 전철만 칠한 것(min)과 버스가 든 길 가운데 짧은 쪽
    function fill(x, min) {
      var o = W.fill({ t: x.T, place: {} }), f = new Float64Array(W.n).fill(Infinity), s, p, i;
      for (s = 0; s < n; s++) if (x.F[s] < 254) for (p = cA[s]; p < cA[s + 1]; p++) { var v = x.F[s] + cW[p] / 20; if (v < f[cI[p]]) f[cI[p]] = v; }
      for (i = 0; i < W.n; i++) { if (f[i] < Infinity) o[i] = Math.min(o[i], Math.min(250, Math.round(f[i]))); if (min[i] < o[i]) o[i] = min[i]; }
      return o;
    }

    // ---- 길 하나 풀어 쓰기: 끝에서 거꾸로 따라간다. 한 토막 = { k: 'walk'|'bus'|'rail', t: 이 토막까지의 분 … }
    function busLeg(x, z, s) { var B = x.B[z], a = B.on[s], b = B.of[s], r = 0; while (R[r].z <= a) r++; var g = false; for (var p = a + 1; p <= b; p++) if (soft[p]) g = true; return { k: 'bus', name: R[r].name, kind: R[r].kind, wait: R[r].wait, a: a, b: b, from: at[a], to: at[b], guess: g, end: B.t[s] }; }
    function backStop(x, z, s, L) {   // 정류소 s 에 버스로 닿기까지
      var g = busLeg(x, z, s), q = x.dir > 0 ? g.from : g.to; L.push(g);
      if (z === 0) { L.push({ k: 'walk', end: x.H.t[q] }); return; }
      if (z === 1 || (z === 3 && x.h[1].t[q] <= x.a[1].t[q])) { var h = x.h[z === 1 ? 0 : 1]; L.push({ k: 'walk', end: h.t[q] }); backStop(x, z === 1 ? 0 : 2, h.by[q], L); return; }
      var A = x.a[z === 2 ? 0 : 1], j = A.by[q]; L.push({ k: 'walk', end: A.t[q] });
      if (z === 2) { var tb = x.base; L.push({ k: 'rail', end: tb.t[j], a: tb.g[j].id, ai: tb.g[j].i, b: null, bi: j, floor: tb.src[j] === 1 }); L.push({ k: 'walk', end: tb.w[j] }); } else backRail(x, 0, j, L);
    }
    function backRail(x, z, j, L) { var r = x.R[z], i = r.i[j], E = x.E[z]; L.push({ k: 'rail', end: r.t[j], a: r.a[j], ai: i, b: r.b[j], bi: j, floor: r.src[j] === 1 }); L.push({ k: 'walk', end: E.t[i] }); backStop(x, z, E.by[i], L); }
    // 표의 곳 ↔ 다른 곳 q. 전철만 가는 길이 같거나 빠르면 WalkTime 의 답을 그대로, 아니면 { min, legs: 집에서 가는 차례 }
    function meet(x, q) {
      var rail = W.meet(x.base, q), b = Infinity, s = -1, j = -1, p;
      feet(q, x.when).forEach(function (f) { if (x.F[f[0]] + f[1] < b) { b = x.F[f[0]] + f[1]; s = f[0]; } });
      if (q.ids) for (p = 0; p < W.stations; p++) { if (x.T[p] < b && (!W.only(p) || W.live(p, x.when)) && W.ids(p).some(function (id) { return q.ids.indexOf(id) >= 0; })) { b = x.T[p]; j = p; } }
      else q.ends.forEach(function (e) { if (x.T[e[0]] + e[1] < b) { b = x.T[e[0]] + e[1]; j = e[0]; } });
      if (b === Infinity || Math.round(b) >= 250 || (rail && rail.min <= Math.round(b))) return rail;
      var L = [{ k: 'walk', end: b }]; if (j >= 0) backRail(x, x.tk[j], j, L); else backStop(x, x.fk[s], s, L);
      L.forEach(function (g, i) { g.min = Math.round(g.end) - (i + 1 < L.length ? Math.round(L[i + 1].end) : 0); });   // 토막을 더하면 꼭 전체가 된다
      if (x.dir > 0) L.reverse(); else L.forEach(function (g) { if (g.k === 'rail') { var a = g.a, i = g.ai; g.a = g.b; g.ai = g.bi; g.b = a; g.bi = i; } });
      return { min: Math.round(b), bus: true, legs: L.filter(function (g) { return g.k !== 'walk' || g.min > 0; }), guess: L.some(function (g) { return g.guess; }) };
    }
    // ---- 버스 보기(v398): 이 곳에서 걸어서 10분 안에 서는 노선들과, 버스 한 번으로 닿는 분
    // 자리 p 에서 타면 내릴 데가 있는가: 마지막·돌아 나오는 곳에서는 못 타고, 경기도 광역버스는 서울에서 타고 서울에서 못 내린다 (bus() 의 규칙과 같다)
    function boards(r, p) {
      if (skip[p]) return false; var cut = o.through ? -1 : r.turn, ban = r.kind === REGIONAL && seoul[at[p]];
      for (var q = p + 1; q < r.z; q++) { if (!skip[q] && !(ban && seoul[at[q]])) return true; if (q === cut) return false; } return false;
    }
    function here(pl) {
      var H = blank(n), list = []; feet(pl, 'now').forEach(function (f) { H[f[0]] = f[1]; });
      R.forEach(function (r, k) { var m = Infinity, s = -1; for (var p = r.a; p < r.z - 1; p++) if (H[at[p]] < m && boards(r, p)) { m = H[at[p]]; s = at[p]; } if (s >= 0) list.push({ k: k, name: r.name, kind: r.kind, every: r.wait * 2, walk: m, stop: s }); });
      return { H: H, list: list.sort(function (a, b) { return a.walk + a.every / 2 - b.walk - b.every / 2 || a.k - b.k; }) };
    }
    function once(h, only) { return bus(h.H, 1, only); }
    // 한 번 타고 q 까지 { min, k: 노선 } | null
    function direct(T, q) { var b = Infinity, s = -1; feet(q, 'now').forEach(function (f) { if (T.t[f[0]] + f[1] < b) { b = T.t[f[0]] + f[1]; s = f[0]; } }); if (!(b < 250)) return null; var k = 0; while (R[k].z <= T.on[s]) k++; return { min: Math.round(b), k: k, stop: at[T.on[s]] }; }   // stop = 타는 정류소
    function paint(T) { var o = new Uint8Array(W.n).fill(NONE); for (var s = 0; s < n; s++) if (T.t[s] < 250) for (var p = cA[s]; p < cA[s + 1]; p++) { var v = Math.min(250, Math.round(T.t[s] + cW[p] / 20)); if (v < o[cI[p]]) o[cI[p]] = v; } return o; }
    // 노선이 서는 구·시 (서는 차례)
    function towns(k) { var o = [], r = R[k]; for (var p = r.a; p < r.z; p++) { var c = skip[p] ? -1 : cell[at[p]]; if (c < 0) continue; var g = W.dong(c).split(' ')[0]; if (o.indexOf(g) < 0) o.push(g); } return o; }
    function whole(k) { return line({ a: R[k].a, b: R[k].z - 1 }); }
    function line(g) { var o = []; for (var p = g.a; p <= g.b; p++) o.push([sx[at[p]], sy[at[p]]]); return o; }   // 버스 토막이 지나는 정류소 자리(칸 자리 단위)
    return { here: here, once: once, direct: direct, paint: paint, towns: towns, whole: whole, make: make, fill: fill, meet: meet, line: line, routes: R, n: n, x: sx, y: sy, pairs: cn, _: { bus: bus, feet: feet, at: at, run: run, skip: skip, seoul: seoul, eA: eA, eI: eI, eW: eW, hA: hA, hI: hI, hW: hW } };
  }
  var api = { create: create, NONE: NONE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else global.BusTime = api;
})(typeof window !== 'undefined' ? window : globalThis);
