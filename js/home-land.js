/* HomeLand — 「집 둘레는 어떤 땅?」 용도지역 · 중심지 · 큰길 · 정비구역 (화면 home.html, v392). 질문을 누를 때 받는다
 *
 * at(x, y) = 그 자리가 어느 안에 있는지와 가장 가까운 것까지의 곧은 거리(m, 10m 단위). x·y = 칸 자리(100m), js/walk-time.js 와 같은 자리.
 * draw(ctx, sub, k, dx, dy, C) = 지도 위에 덧그리기. sub: z 용도지역 · c 중심지 · w 큰길 · r 정비구역. 모양은 Path2D 로 한 번만 만든다.
 * 중심지와 정비구역은 서울만 자리가 있다. 경기도는 시·군 계획에 적힌 중심지 이름만 있다(cities).
 * 자료 모양은 data/build_land.js. at 은 화면(document)을 안 쓴다 — node 시험이 그대로 부른다.
 */
(function (global) {
  'use strict';
  function create(o) {
    var Q = o.zone.scale, M = 100 / Q, GROUP = [0, 0, 0, 0, 1, 2];   // 상업 · 준주거 · 준공업
    function open(d) { var a = new Float64Array(d.length), x = 0, y = 0; for (var i = 0; i < d.length; i += 2) { a[i] = x += d[i]; a[i + 1] = y += d[i + 1]; } return a; }
    function box(a, b) { for (var i = 0; i < a.length; i += 2) { if (a[i] < b[0]) b[0] = a[i]; if (a[i + 1] < b[1]) b[1] = a[i + 1]; if (a[i] > b[2]) b[2] = a[i]; if (a[i + 1] > b[3]) b[3] = a[i + 1]; } return b; }
    function shape(polys) { var P = polys.map(function (p) { return p.map(open); }), b = [Infinity, Infinity, -Infinity, -Infinity]; P.forEach(function (p) { box(p[0], b); }); return { polys: P, box: b }; }
    var zone = o.zone.zone.map(function (z) { var s = shape([z[1]]); s.k = z[0]; return s; });
    var center = o.zone.center.map(function (c) { var s = shape(c[4]); s.grade = c[0]; s.name = c[1]; s.at = [c[2], c[3]]; return s; });
    var road = o.road.road.map(function (r) { var l = open(r[2]); return { name: o.road.names[r[0]], w: r[1], line: l, box: box(l, [Infinity, Infinity, -Infinity, -Infinity]) }; });
    var redev = o.redev.redev.map(function (r) { var s = shape(r[6]); s.stage = r[0]; s.wide = !!r[1]; s.name = r[2]; s.type = o.redev.types[r[3]]; s.step = o.redev.steps[r[4]]; s.homes = r[5]; return s; });

    function seg(a, i, j, x, y) { var ax = a[i], ay = a[i + 1], dx = a[j] - ax, dy = a[j + 1] - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0; return Math.hypot(ax + t * dx - x, ay + t * dy - y); }
    function edge(a, ring, x, y) { var m = Infinity, n = a.length; for (var i = 0; i + 3 < n; i += 2) { var d = seg(a, i, i + 2, x, y); if (d < m) m = d; } if (ring) m = Math.min(m, seg(a, n - 2, 0, x, y)); return m; }
    function hit(a, x, y) { var c = false, n = a.length; for (var i = 0, j = n - 2; i < n; j = i, i += 2) if ((a[i + 1] > y) !== (a[j + 1] > y) && x < (a[j] - a[i]) * (y - a[i + 1]) / (a[j + 1] - a[i + 1]) + a[i]) c = !c; return c; }
    function far(b, x, y) { return Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3])); }
    function inside(s, x, y) { return far(s.box, x, y) === 0 && s.polys.some(function (p) { return p.reduce(function (c, r) { return hit(r, x, y) ? !c : c; }, false); }); }
    function gap(s, x, y) { if (inside(s, x, y)) return 0; var m = Infinity; s.polys.forEach(function (p) { p.forEach(function (r) { m = Math.min(m, edge(r, true, x, y)); }); }); return m; }
    function nearest(list, x, y, dist) { var best = null, m = Infinity; list.forEach(function (s) { if (far(s.box, x, y) >= m) return; var d = dist(s, x, y); if (d < m) { m = d; best = s; } }); return best ? { it: best, m: Math.round(m * M / 10) * 10 } : null; }
    function at(cx, cy) {
      var x = cx * Q, y = cy * Q, z = zone.find(function (s) { return inside(s, x, y); });
      var own = redev.filter(function (s) { return inside(s, x, y); }).sort(function (a, b) { return a.wide - b.wide || b.stage - a.stage; });
      return {
        zone: z ? o.zone.kinds[z.k] : null, group: z ? GROUP[z.k] : -1,
        near: [0, 1, 2].map(function (g) { return nearest(zone.filter(function (s) { return GROUP[s.k] === g; }), x, y, gap); }),
        center: nearest(center, x, y, gap), road: nearest(road, x, y, function (r) { return edge(r.line, false, x, y); }),
        redev: own, redevNear: nearest(redev.filter(function (s) { return !s.wide && own.indexOf(s) < 0; }), x, y, gap)
      };
    }

    var paths = {};
    function trace(p, a, ring) { p.moveTo(a[0], a[1]); for (var i = 2; i < a.length; i += 2) p.lineTo(a[i], a[i + 1]); if (ring) p.closePath(); }
    function group(key, list, test) { if (!paths[key]) { var p = paths[key] = new Path2D(); list.forEach(function (s) { if (!test(s)) return; if (s.line) trace(p, s.line, false); else s.polys.forEach(function (q) { q.forEach(function (r) { trace(p, r, true); }); }); }); } return paths[key]; }
    function draw(c, sub, k, dx, dy, C) {
      c.save(); c.translate(dx, dy); c.scale(k / Q, k / Q); var px = Q / k; c.lineJoin = c.lineCap = 'round';
      var area = function (p, col, a, w) { c.globalAlpha = a; c.fillStyle = col; c.fill(p, 'evenodd'); if (w) { c.globalAlpha = 1; c.lineWidth = w * px; c.strokeStyle = col; c.stroke(p); } };
      if (sub === 'z') [0, 1, 2].forEach(function (g) { area(group('z' + g, zone, function (s) { return GROUP[s.k] === g; }), C.zone[g], 0.85, 0.6); });
      if (sub === 'c') [3, 2, 1, 0].forEach(function (g) { area(group('c' + g, center, function (s) { return s.grade === g; }), C.grade[g], 0.55, 1.2); });
      if (sub === 'w') [[0, 1.2], [25, 1.6], [35, 2.6], [50, 4]].forEach(function (w, i, all) { var p = group('w' + i, road, function (r) { return r.w >= w[0] && (i === 3 || r.w < all[i + 1][0]); }), z = Math.max(1, Math.min(2.2, Math.sqrt(k / 2))); c.globalAlpha = 1; c.lineWidth = w[1] * z * px; c.strokeStyle = C.road[i]; c.stroke(p); });
      if (sub === 'r') {
        var wide = group('rw', redev, function (s) { return s.wide; }); c.globalAlpha = 0.8; c.lineWidth = px; c.strokeStyle = C.wide; c.stroke(wide);
        [5, 0, 1, 2, 3, 4].forEach(function (g) { var p = group('r' + g, redev, function (s) { return !s.wide && s.stage === g; }); if (g === 0) { c.globalAlpha = 1; c.lineWidth = px; c.strokeStyle = C.stage[0]; c.stroke(p); } else area(p, C.stage[g], 0.9, 0.6); });
      }
      c.restore();
    }
    return { at: at, draw: draw, centers: center, scale: Q, kinds: o.zone.kinds, grades: o.zone.grades, stages: o.redev.stages, cities: o.zone.cities, _: { zone: zone, road: road, redev: redev, inside: inside } };
  }
  var api = { create: create };
  global.HomeLand = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
