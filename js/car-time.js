/* CarTime — 「차로 가면?」 서울 안에서 차로 몇 분 (화면 home.html, v391). 질문을 누를 때나 첫 화면이 뜬 뒤 한가할 때 받는다
 *
 * 찻길 그물 위 가장 짧은 시간(다익스트라). 칸마다 가까운 찻길 점 하나~셋에 붙고, 붙는 데 걸리는 초를 앞뒤로 더한다.
 * 때 0 = 출근(7~9시) · 1 = 낮(13~16시) · 2 = 저녁(18~20시). tunnel = 동부간선 지하도로까지 쓰는가 (2031년)
 * 주차하고 걷는 시간, 갈림길에서 도는 시간, 좌회전 금지는 없다. 서울 칸끼리만 된다 (경기도는 null).
 * 자료 모양은 data/build_car.js. 화면(document)을 안 쓴다 — node 시험이 그대로 부른다.
 */
(function (global) {
  'use strict';
  var NONE = 255;
  function create(o) {   // o = { doc, bin: ArrayBuffer, W }
    var d = o.doc, n = d.n, e = d.e, W = o.W, p = 0, even = function () { p += p % 2; };
    var take = function (T, len) { var a = new T(o.bin, p, len); p += len * T.BYTES_PER_ELEMENT; return a; };
    var X = take(Int16Array, n), Y = take(Int16Array, n), deg = take(Uint8Array, n); even();
    var to = new Uint16Array(e), hop = take(Int16Array, e), sec = [take(Uint16Array, e), new Uint16Array(e), new Uint16Array(e)], more = [take(Int16Array, e), take(Int16Array, e)], cn = take(Uint8Array, d.c); even();
    var cp = take(Uint16Array, d.k), cs = take(Uint16Array, d.k), i, k;
    var out = new Uint32Array(n + 1), from = new Uint16Array(e), c0 = new Uint32Array(d.c + 1), under = new Uint8Array(e);
    for (i = 0; i < n; i++) { out[i + 1] = out[i] + deg[i]; for (k = out[i]; k < out[i + 1]; k++) { from[k] = i; to[k] = i + hop[k] & 65535; sec[1][k] = sec[0][k] + more[0][k]; sec[2][k] = sec[0][k] + more[1][k]; } }
    for (i = 0; i < d.c; i++) c0[i + 1] = c0[i] + cn[i];
    d.tunnel.forEach(function (t) { under[t] = 1; });
    var inn = new Uint32Array(n + 1), back = new Uint32Array(e), pos; for (k = 0; k < e; k++) inn[to[k] + 1]++; for (i = 0; i < n; i++) inn[i + 1] += inn[i];
    pos = inn.slice(); for (k = 0; k < e; k++) back[pos[to[k]]++] = k;

    // cell 에서 모든 점으로(dir 1), 모든 점에서 cell 로(-1). 초×2
    function run(cell, slot, tunnel, dir) {
      var D = new Float64Array(n).fill(Infinity), via = new Int32Array(n).fill(-1), S = sec[slot], hk = [], hv = [], size = 0;
      function push(key, v) { var j = size++; while (j > 0) { var u = (j - 1) >> 1; if (hk[u] <= key) break; hk[j] = hk[u]; hv[j] = hv[u]; j = u; } hk[j] = key; hv[j] = v; }
      function pop() { var v = hv[0], key = hk[--size], w = hv[size], j = 0; for (;;) { var c = 2 * j + 1; if (c >= size) break; if (c + 1 < size && hk[c + 1] < hk[c]) c++; if (hk[c] >= key) break; hk[j] = hk[c]; hv[j] = hv[c]; j = c; } hk[j] = key; hv[j] = w; return v; }
      for (var q = c0[cell]; q < c0[cell + 1]; q++) if (cs[q] < D[cp[q]]) { D[cp[q]] = cs[q]; push(cs[q], cp[q]); }
      while (size) {
        var key = hk[0], v = pop(); if (key > D[v]) continue;
        for (var a = dir > 0 ? out[v] : inn[v], z = dir > 0 ? out[v + 1] : inn[v + 1]; a < z; a++) {
          var r = dir > 0 ? a : back[a]; if (under[r] && !tunnel) continue;
          var w = dir > 0 ? to[r] : from[r], t = key + S[r]; if (t < D[w]) { D[w] = t; via[w] = r; push(t, w); }
        }
      }
      return { cell: cell, slot: slot, tunnel: !!tunnel, dir: dir, D: D, via: via };
    }
    function end(t, c) { var b = Infinity, at = -1; for (var q = c0[c]; q < c0[c + 1]; q++) { var v = t.D[cp[q]] + cs[q]; if (v < b) { b = v; at = cp[q]; } } return [b, at]; }
    function ok(c) { return c >= 0 && c < d.c; }
    // 표에서 그 칸의 분. 서울 밖이면 null
    function min(t, c) { if (!t || !ok(c)) return null; if (c === t.cell) return 1; var b = end(t, c)[0]; return b < Infinity ? Math.max(1, Math.round(b / 120)) : null; }
    function fill(t) { var o2 = new Uint8Array(W.n).fill(NONE); for (var c = 0; c < d.c; c++) { var v = min(t, c); if (v != null) o2[c] = Math.min(250, v); } return o2; }
    // 지도에 그을 길 [[칸 x, 칸 y]…] 과 지하도로를 지나는가
    function path(t, c) {
      if (!ok(c) || c === t.cell) return null; var v = end(t, c)[1], pts = [], deep = false; if (v < 0) return null;
      for (var guard = 0; v >= 0 && guard < n; guard++) { pts.push([X[v] / 20, Y[v] / 20]); var r = t.via[v]; if (r < 0) break; if (under[r]) deep = true; v = t.dir > 0 ? from[r] : to[r]; }
      if (t.dir > 0) pts.reverse(); return { pts: pts, tunnel: deep };
    }
    return { from: function (c, slot, tn) { return ok(c) ? run(c, slot, tn, 1) : null; }, to: function (c, slot, tn) { return ok(c) ? run(c, slot, tn, -1) : null; }, min: min, fill: fill, path: path, ok: ok, _: { X: X, Y: Y, to: to, from: from, sec: sec, under: under, c0: c0, cp: cp, cs: cs, n: n, e: e } };
  }
  var api = { create: create };
  global.CarTime = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
