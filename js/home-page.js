/* 우리 집에서 몇 분 (home.html, v389) — 집과 가는 곳을 고르면 큰 분 하나 + 서울·경기 칸 지도.
 * 집은 그대로 두고 지도를 누르면 가는 곳이 바뀐다 (S.pick = 'to', 색 = 우리 집에서 걸리는 시간). 반대로 바꿀 수도 있다 ('from').
 * 지도는 셋: 걸리는 시간 · GTX 입구까지 걷기 · 환승 0번 (S.kind). 뒤의 둘은 땅마다 정해진 값이라 집을 바꿔도 색이 그대로다 (js/home-layers.js).
 * 계산은 js/walk-time.js(걷기) + js/route.js(전철) + js/bus-time.js(버스, [버스도] 를 누를 때 받는다). 여기는 그리기와 누르기만.
 * 지도는 두 손가락·휠·단추로 키우고 끌어서 옮긴다 (cam). 키우면 역 이름도 나온다.
 * 주소: ?h=단지번호 (또는 hs=역id · c=칸 자리 x_y) &to=역id (또는 th=단지번호 · tc=칸 자리) &y=2031 &p=from &v=g|z &b=1(버스도)|2(마을버스까지) — 보내기로 받은 사람이 같은 화면을 본다.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LIM = [20, 30, 40, 50, 60, 90, 120], TOP = 120, NONE = 255;
  // 처음 화면 예시는 중립(종로구 → 강남). 특정 수혜 역·단지를 앞세우지 않는다
  var FIRST = { name: '아남1', dong: '명륜2가', dest: '강남' };
  var HOT = ['강남', '광화문', '여의도', '서울', '을지로입구', '잠실', '홍대입구', '구로디지털단지', '성수', '판교'];
  var track = function (n, d) { if (window.KRTrack) window.KRTrack(n, d); };
  var calm = function () { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); };
  var W, geo, apts, dests, tables = new Map(), box, off, ox, img, seq = 0, frame = 0;
  var S = { home: null, dest: null, when: 'now', kind: 'time', pick: 'to', bus: 0, ask: 0 }, view = { from: null, to: null, gain: null, mix: 0, wave: 99 }, route = null, C = {};
  // box = 경기도까지 전체 칸, SV = 처음 보는 서울 자리. cam = 왼쪽 위 칸(box 기준)과 배율 (1 = 서울이 화면에 꼭 참)
  var SV, cam = { x: 0, y: 0, z: 1 }, marks = {}, placedZ = 1, raw = {}, edge = null;
  var bus = { sets: [], made: {}, names: null, ask: 0 };   // 버스 자료: sets[0] = 큰길 버스, sets[1] = 마을버스, made[1|2] = 계산기
  var L = null, centers = null;   // GTX 입구·환승 0번 지도 (처음 누를 때 data/centers.json 을 받는다)

  function colors() {
    var cs = getComputedStyle(document.documentElement), v = function (k) { return cs.getPropertyValue(k).trim(); };
    var rgb = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); };
    var step = [1, 2, 3, 4, 5, 6, 7].map(function (i) { return rgb(v('--s' + i)); });
    C = { step: step, off: rgb(v('--off')), wait: rgb(v('--wait')), g1: rgb(v('--g1')), g2: rgb(v('--g2')), text: v('--text'), bg: v('--bg'), name: v('--name'), namebg: v('--namebg'), river: v('--river') };
    lut();
  }
  function bucket(t) { for (var i = 0; i < 6; i++) if (t <= LIM[i]) return i; return 6; }

  /* ---------- 자료 ---------- */
  function get(u, kind) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r[kind || 'json'](); }); }
  function load() {
    return Promise.all([get('data/lines.geojson'), get('data/stations.geojson'), get('data/transfer-times.json'), get('data/headways.json'),
      get('data/walk-cells.json'), get('data/walk-cells.bin', 'arrayBuffer'), get('data/walk-apts.json')]).then(function (d) {
      RouteFinder.buildGraph(d[0].features, d[1].features); RouteFinder.loadTransfers(d[2]); RouteFinder.loadHeadways(d[3]);
      raw = { RF: RouteFinder, lines: d[0].features, stops: new Map(d[1].features.map(function (f) { return [f.properties.id, f.properties.lines || []]; })), doc: d[4], bin: new Uint8Array(d[5]) }; W = WalkTime.create(raw);
      geo = new Map(d[1].features.map(function (f) { return [f.properties.id, f]; }));
      apts = d[6].apts; dests = destList(d[0].features, d[1].features);
      box = W.box; SV = W.view; home0();
      off = document.createElement('canvas'); off.width = box.w; off.height = box.h; ox = off.getContext('2d'); img = ox.createImageData(box.w, box.h);
    });
  }
  // 경기도는 서울을 먼저 보여 준 뒤 이어 받는다. 서울 칸·역 차례 번호는 그대로라 고른 곳은 안 바뀐다
  function loadMore() {
    return Promise.all([get('data/walk-gg.json'), get('data/walk-gg.bin', 'arrayBuffer')]).then(function (d) {
      raw.more = { doc: d[0], bin: new Uint8Array(d[1]) }; W = WalkTime.create(raw); if (centers) L = HomeLayers.create(W, centers); tables.clear(); bus.made = {}; inSeoul.v = null; borders();
    });
  }
  // 서울 둘레와 시 사이 금 (칸 자리로 한 번만 만든다)
  function borders() {
    var a = new Path2D(), b = new Path2D(), town = function (i) { return i < W.seoul ? 0 : W.dong(i).split(' ')[0]; };
    for (var i = 0; i < W.n; i++) {
      var x = W.x[i], y = W.y[i], t0 = town(i), u = x - box.x, v = y - box.y;
      [[1, 0], [0, 1]].forEach(function (s) {
        var j = W.at(x + s[0], y + s[1]); if (j < 0) return; var t1 = town(j); if (t0 === t1) return;
        var p = t0 === 0 || t1 === 0 ? a : b; p.moveTo(u + s[0], v + s[1]); p.lineTo(u + 1, v + 1);
      });
    }
    edge = { seoul: a, town: b };
  }
  // 직장으로 고를 수 있는 역: 지금 전철이 서는 수도권 역. 1km 안 같은 이름은 한 역으로 묶는다
  function destList(lines, st) {
    var L = new Map(lines.map(function (f) { return [f.properties.id, f.properties]; })), by = new Map(), out = [];
    st.forEach(function (f) {
      var c = f.geometry.coordinates, p = f.properties;
      if (!(c[0] > 126.3 && c[0] < 127.9 && c[1] > 36.85 && c[1] < 38.3)) return;
      var ls = (p.lines || []).map(function (l) { return L.get(l); }).filter(function (l) { return l && (!l.status || l.status === 'open') && l.category !== 'ktx'; });
      if (!ls.length) return;
      var nm = p.name_ko.replace(/역$/, ''), same = (by.get(nm) || []).find(function (q) { return Math.hypot((q.c[0] - c[0]) * 88, (q.c[1] - c[1]) * 111) < 1; });
      var names = ls.map(function (l) { return l.name_ko; });
      if (same) { same.ids.push(p.id); names.forEach(function (n) { if (same.lines.indexOf(n) < 0) same.lines.push(n); }); return; }
      var d = { name: nm, ids: [p.id], c: c, lines: names, xy: W.toCell(c[0], c[1]) }; d.x = d.xy[0]; d.y = d.xy[1]; d.key = 's' + p.id; d.label = nm + '역'; d.place = { ids: d.ids };
      by.set(nm, (by.get(nm) || []).concat(d)); out.push(d);
    });
    return out;
  }
  // 색을 칠하는 표: 집을 붙잡았으면 우리 집 → 모든 칸, 가는 곳을 붙잡았으면 모든 칸 → 그곳
  function rail(when) {
    var hold = S.pick === 'to' ? S.home : S.dest, k = S.pick + hold.key + when, t = tables.get(k);
    if (!t) { t = S.pick === 'to' ? W.from(hold.place, when) : W.to(hold.place, when); t.min = W.fill(t); if (tables.size > 12) tables.clear(); tables.set(k, t); }
    return t;
  }
  function table(when) {   // [버스도] 면 전철만 표에 버스가 든 길을 더한 것
    if (!S.bus) return rail(when);
    var base = rail(when); if (!base.bus || base.bus.lv !== S.bus) { var x = buses().make(base); x.min = buses().fill(x, base.min); x.lv = S.bus; base.bus = x; }
    return base.bus;
  }
  function buses() { return bus.made[S.bus] || (bus.made[S.bus] = BusTime.create({ W: W, stops: bus.stops, sets: bus.sets.slice(0, S.bus) })); }
  function getBus(lv) {
    var code = window.BusTime ? null : new Promise(function (ok, no) { var s = document.createElement('script'); s.src = 'js/bus-time.js'; s.onload = ok; s.onerror = function () { s.remove(); no(new Error('js/bus-time.js')); }; document.head.append(s); });
    var set = function (i, f) { return bus.sets[i] || i >= lv ? null : Promise.all([get('data/' + f + '.json'), get('data/' + f + '.bin', 'arrayBuffer')]).then(function (d) { bus.sets[i] = { doc: d[0], bin: d[1] }; }); };
    if (!bus.names) { bus.names = []; get('data/bus-names.json').then(function (d) { bus.names = d; if (S.bus) show(); }).catch(function () { bus.names = null; }); }
    return Promise.all([code, bus.stops ? null : get('data/bus-stops.bin', 'arrayBuffer').then(function (d) { bus.stops = d; }), set(0, 'bus-main'), set(1, 'bus-town')]);
  }

  function layers() { return L ? Promise.resolve() : get('data/centers.json').then(function (d) { centers = d; L = HomeLayers.create(W, d); }); }
  // 칸마다의 값: 걸리는 분 | GTX 입구까지 걷는 분 | 안 갈아타는 도심 수
  function grid(when) { return S.kind === 'time' ? table(when).min : L.maps(when)[S.kind]; }
  // 색 단계: [위 끝 값, 색 번호]. 환승 0번은 많을수록 진하다
  var STEP = { gate: [[5, 1], [10, 2], [15, 3], [20, 5], [30, 7]], zero: [[0, 7], [1, 5], [2, 3], [3, 1]] };
  var tone = function (kind, v) { return kind === 'time' ? bucket(v) + 1 : STEP[kind].concat([[Infinity, 7]]).find(function (s) { return v <= s[0]; })[1]; };
  function lut() {
    C.lut = []; for (var i = 0; i < 256; i++) C.lut.push(i === NONE || (S.kind !== 'time' && i > STEP[S.kind][STEP[S.kind].length - 1][0]) ? C.off : C.step[tone(S.kind, i) - 1]);
  }

  /* ---------- 그리기 ---------- */
  function paint() {
    var a = view.from, b = view.to, m = view.mix, D = img.data;
    for (var i = 0; i < W.n; i++) {
      var p = ((W.y[i] - box.y) * box.w + W.x[i] - box.x) * 4, u = C.lut[a[i]], q = u;
      if (view.wave < 99 && a[i] !== NONE && a[i] > view.wave) q = C.wait;
      else if (m > 0 && b) {
        var g = S.kind !== 'time' || a[i] === NONE || b[i] === NONE ? 0 : a[i] - b[i], z = g >= 10 ? C.g2 : g >= 3 ? C.g1 : C.lut[b[i]];
        q = [u[0] + (z[0] - u[0]) * m, u[1] + (z[1] - u[1]) * m, u[2] + (z[2] - u[2]) * m];
      }
      D[p] = q[0]; D[p + 1] = q[1]; D[p + 2] = q[2]; D[p + 3] = W.bare[i] ? 140 : 255;
    }
    ox.putImageData(img, 0, 0); draw();
  }
  // 색은 그대로 두고 자리·배율만 다시 그린다 (끌기·키우기 때는 이것만)
  function draw() {
    var c = $('c'), w = $('map').clientWidth, k = scale(), r = Math.min(3, window.devicePixelRatio || 1), cw = Math.round(w * r), ch = Math.round(w / SV.w * SV.h * r);
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    var x = c.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, ch); x.imageSmoothingEnabled = k * r < 1;
    x.setTransform(k * r, 0, 0, k * r, -cam.x * k * r, -cam.y * k * r); x.drawImage(off, 0, 0);
    if (edge) { x.lineCap = 'square'; x.strokeStyle = C.bg; x.lineWidth = 1 / k; x.stroke(edge.town); x.strokeStyle = C.text; x.lineWidth = 1.5 / k; x.stroke(edge.seoul); }
    x.setTransform(r, 0, 0, r, 0, 0);
    names(x, k, w); if (view.wave >= 99) way(x, k);
  }
  var scale = function () { return $('map').clientWidth / SV.w * cam.z; };
  var wp = function (q, k) { return [(q[0] - box.x + 0.5) * k, (q[1] - box.y + 0.5) * k]; };          // 지도 전체에서의 자리
  var px = function (q, k) { return [(q[0] - box.x + 0.5 - cam.x) * k, (q[1] - box.y + 0.5 - cam.y) * k]; };   // 화면에서의 자리
  // 구 이름 25개를 다 적고, 칸이 3px 넘게 커지면 역 점과 이름도 적는다. 이름표·가는 길 선·다른 이름과 겹치면 비켜 적는다.
  // 자리는 지도 기준(칸 + 비킨 px)으로 기억해 끌어도 이름이 튀지 않는다
  var spots = [], dots = [];
  function place() {
    var w = $('map').clientWidth, k = scale(), full = box.w * k, wide = cam.z < 0.6, big = w > 560, near = k >= 3, fs = (big ? 14 : 12) + (near ? 2 : 0), x = $('c').getContext('2d'), used = [], wire = [];
    var hit = function (r, list) { return list.some(function (u) { return r[0] < u[2] && u[0] < r[2] && r[1] < u[3] && u[1] < r[3]; }); };
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0);
    ['pin', 'on', 'goal'].forEach(function (id) {
      var e = $(id), o = marks[id]; if (e.hidden || !o) return; var s = e.firstElementChild, a = wp(o, k), r = s.getBoundingClientRect(), z = e.getBoundingClientRect();
      used.push([a[0] - 9, a[1] - 9, a[0] + 9, a[1] + 9]); if (r.width) used.push([a[0] + r.left - z.left, a[1] + r.top - z.top, a[0] + r.right - z.left, a[1] + r.bottom - z.top]);
    });
    if (route) [[S.home.x, S.home.y]].concat(route.pts, !route.solo && S.dest.place.ends ? [[S.dest.x, S.dest.y]] : []).map(function (q) { return wp(q, k); }).forEach(function (p, i, all) {
      if (!i) return; var a = all[i - 1], n = Math.ceil(Math.hypot(p[0] - a[0], p[1] - a[1]) / Math.min(10, 3 * cam.z)) || 1;
      for (var j = 0; j <= n; j++) { var u = a[0] + (p[0] - a[0]) * j / n, v = a[1] + (p[1] - a[1]) * j / n; wire.push([u - 3, v - 3, u + 3, v + 3]); }
    });
    // 비킬 자리가 없으면 선 위에라도 적는다 — 구 이름은 빠지는 것보다 낫다. 역 이름은 자리가 없으면 점만
    var put = function (o, step, size, must) {
      var q = wp(o.at, k), hw = x.measureText(o.text).width / 2 + 1, hh = size / 2 + 1;
      for (var pass = 0; pass < (must ? 2 : 1); pass++) for (var i = 0; i < step.length; i++) {
        var a = Math.max(hw, Math.min(full - hw, q[0] + step[i][0] + (step[i][2] || 0) * hw)), b = q[1] + step[i][1], r = [a - hw, b - hh, a + hw, b + hh];
        if (!hit(r, used) && (pass || !hit(r, wire))) { used.push(r); o.dx = a - q[0]; o.dy = b - q[1]; spots.push(o); return true; }
      }
    };
    var ring = [[0, 0]]; [7, 13, 19, 25, 31].forEach(function (d) { for (var i = 0; i < 12; i++) ring.push([d * Math.cos(i * Math.PI / 6), d * 0.9 * Math.sin(i * Math.PI / 6)]); });
    spots = []; dots = []; placedZ = cam.z;
    // 자리가 좁은 작은 구부터 — 큰 구는 비켜 설 땅이 넉넉하다
    x.font = font(fs, near ? 700 : 500);
    (wide ? [] : W.gu).slice().sort(function (a, b) { return a[3] - b[3]; }).forEach(function (g) { put({ text: g[0] + (near && g[0] !== '중구' ? '구' : ''), at: [g[1], g[2]], fs: fs, fw: near ? 700 : 500 }, ring, fs, true); });
    $('map').dataset.gu = spots.length;
    if (wide) put({ text: '서울', at: [SV.x + SV.w * 0.53, SV.y + SV.h * 0.52], fs: fs + 2, fw: 700 }, ring, fs + 2, true);
    W.cities.slice().sort(function (a, b) { return b[3] - a[3]; }).forEach(function (g) { put({ text: near ? g[4] : g[0], at: [g[1], g[2]], fs: fs, fw: near ? 700 : 500 }, ring, fs); });
    x.font = font(fs, 500); if (!wide) put({ text: '한강', at: W.toCell(126.9635, 37.5165), fs: fs, fw: 500, river: 1 }, [[0, 0]], fs);
    if (near) {
      var ss = big ? 13 : 12, around = [[7, 0, 1], [-7, 0, -1], [0, 13], [0, -13]]; x.font = font(ss, 500);
      var skip = [marks.goal, $('on').hidden ? null : marks.on].filter(Boolean);
      var L = cam.x + box.x - SV.w / cam.z, R = L + 3 * SV.w / cam.z, T = cam.y + box.y - SV.h / cam.z, U = T + 3 * SV.h / cam.z;   // 보이는 곳 둘레만
      dots = inSeoul().filter(function (d) { return d.x > L && d.x < R && d.y > T && d.y < U && !skip.some(function (q) { return Math.hypot(q[0] - d.xy[0], q[1] - d.xy[1]) < 2.5; }); });
      dots.forEach(function (d) { var a = wp(d.xy, k); used.push([a[0] - 4, a[1] - 4, a[0] + 4, a[1] + 4]); });
      dots.forEach(function (d) { put({ text: d.name, at: d.xy, fs: ss, fw: 500 }, around, ss); });
    }
    x.restore();
  }
  // 칸 위에 있는 역, 갈아타는 역부터 (좁을 때 이름이 먼저 남게)
  function inSeoul() {
    return inSeoul.v || (inSeoul.v = dests.filter(function (d) { return W.near(d.xy[0], d.xy[1]) >= 0; }).sort(function (a, b) { return b.lines.length - a.lines.length; }));
  }
  var font = function (s, w) { return w + ' ' + s + 'px "Pretendard Variable",Pretendard,sans-serif'; };
  function names(x, k, w) {
    var h = $('map').clientHeight, out = function (p, m) { return p[0] < -m || p[1] < -m || p[0] > w + m || p[1] > h + m; };
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    dots.forEach(function (d) { var p = px(d.xy, k); if (out(p, 6)) return; x.beginPath(); x.arc(p[0], p[1], 3, 0, 7); x.fillStyle = C.name; x.fill(); x.lineWidth = 1.5; x.strokeStyle = C.namebg; x.stroke(); });
    x.lineWidth = 3;
    spots.forEach(function (s) {
      var p = px(s.at, k); if (out(p, 90)) return;
      x.font = font(s.fs, s.fw); x.strokeStyle = s.river ? C.bg : C.namebg; x.fillStyle = s.river ? C.river : C.name;
      x.save(); x.translate(p[0] + s.dx, p[1] + s.dy); if (s.river) x.rotate(-0.12); x.strokeText(s.text, 0, 0); x.fillText(s.text, 0, 0); x.restore();
    });
  }

  /* ---------- 키우기·옮기기 ---------- */
  var tick = 0, rest = 0, glide = 0;
  var most = function () { return Math.max(4, 16 / ($('map').clientWidth / SV.w)); };   // 칸 하나(100m)가 16px 될 때까지
  var least = function () { return Math.min(SV.w / box.w, SV.h / box.h) * 0.98; };       // 경기도가 다 보일 때까지
  var pinZ = function (z) { return Math.max(least(), Math.min(most(), z)); };
  var home0 = function () { cam = { x: SV.x - box.x, y: SV.y - box.y, z: 1 }; };
  var away = function () { return Math.abs(cam.z - 1) > 0.005 || Math.abs(cam.x - SV.x + box.x) > 0.5 || Math.abs(cam.y - SV.y + box.y) > 0.5; };   // 처음 자리(서울)가 아닌가
  var hold = function (v, all, see) { return see >= all ? (all - see) / 2 : Math.max(0, Math.min(all - see, v)); };
  function look(x, y, z) {
    z = pinZ(z); cam.z = z; cam.x = hold(x, box.w, SV.w / z); cam.y = hold(y, box.h, SV.h / z);
    if (!tick) tick = requestAnimationFrame(function () { tick = 0; moved(); });
    if (document.hidden) moved();
  }
  function moved() {
    var m = $('map'), k = scale(), go = away(); m.classList.toggle('zoomed', go);
    $('zout').disabled = cam.z <= least() + 0.001; $('zin').disabled = cam.z >= most() - 0.01; $('zall').textContent = go ? '서울' : '경기'; $('zall').setAttribute('aria-label', go ? '서울 전체 보기' : '경기도까지 보기');
    ['pin', 'on', 'goal'].forEach(function (id) { if (marks[id]) { var p = px(marks[id], k); $(id).style.left = p[0] + 'px'; $(id).style.top = p[1] + 'px'; } });
    if (cam.z / placedZ > 1.2 || placedZ / cam.z > 1.2) place();
    draw(); clearTimeout(rest); rest = setTimeout(settle, 120);
  }
  function settle() { pins(); place(); draw(); }
  // 화면 자리 (sx, sy) 밑의 땅이 그대로 있게 키운다
  function zoomAt(sx, sy, z) { var k = scale(), gx = cam.x + sx / k, gy = cam.y + sy / k; z = pinZ(z); var n = $('map').clientWidth / SV.w * z; look(gx - sx / n, gy - sy / n, z); }
  function glideTo(x, y, z) {
    cancelAnimationFrame(glide); z = pinZ(z); x = hold(x, box.w, SV.w / z); y = hold(y, box.h, SV.h / z);
    var a = { x: cam.x, y: cam.y, z: cam.z }, t0 = 0; if (calm() || document.hidden) { look(x, y, z); return; }
    // 가운데와 배율을 함께 옮긴다 (배율은 곱으로 — 처음과 끝 빠르기가 같게)
    var A = [a.x + SV.w / a.z / 2, a.y + SV.h / a.z / 2], B = [x + SV.w / z / 2, y + SV.h / z / 2], iz = 1 / a.z - 1 / z;
    glide = requestAnimationFrame(function f(t) {
      if (!t0) t0 = t; var e = Math.min(1, (t - t0) / 260), s = 1 - Math.pow(1 - e, 3), q = a.z * Math.pow(z / a.z, s), u = Math.abs(iz) > 1e-6 ? (1 / a.z - 1 / q) / iz : s;
      look(A[0] + (B[0] - A[0]) * u - SV.w / q / 2, A[1] + (B[1] - A[1]) * u - SV.h / q / 2, q);
      if (e < 1) glide = requestAnimationFrame(f);
    });
  }
  // 단추: 우리 집이 보이면 집을 붙잡고, 안 보이면 화면 가운데를 붙잡고 키운다
  function zoomBy(f) {
    var m = $('map'), k = scale(), p = px([S.home.x, S.home.y], k), w = m.clientWidth, h = m.clientHeight; if (p[0] < 0 || p[1] < 0 || p[0] > w || p[1] > h) p = [w / 2, h / 2];
    var z = pinZ(cam.z * f); if (Math.abs(z - 1) < 0.12) z = 1; var n = w / SV.w * z; glideTo(cam.x + p[0] / k - p[0] / n, cam.y + p[1] / k - p[1] / n, z);
  }
  // 이름으로 바꾼 곳이 화면 밖이면 집과 가는 곳이 다 보이게 물러난다
  function follow() {
    var m = $('map'), w = m.clientWidth, h = m.clientHeight, k = scale(), P = [S.home, S.dest], ok = P.every(function (o) { var p = px([o.x, o.y], k); return p[0] > 14 && p[1] > 14 && p[0] < w - 14 && p[1] < h - 14; });
    if (ok) return; var x0 = Math.min(P[0].x, P[1].x), x1 = Math.max(P[0].x, P[1].x), y0 = Math.min(P[0].y, P[1].y), y1 = Math.max(P[0].y, P[1].y);
    var z = Math.min(cam.z, SV.w / Math.max(20, (x1 - x0) * 1.35), SV.h / Math.max(20, (y1 - y0) * 1.35)); glideTo((x0 + x1) / 2 - box.x - SV.w / z / 2, (y0 + y1) / 2 - box.y - SV.h / z / 2, z);
  }

  // 가는 길: 집 → 타는 역은 점선(걷기), 그다음은 실제로 지나는 역을 차례로 잇는다
  function way(x, k) {
    if (!route) return;
    var h = px([S.home.x, S.home.y], k), P = route.pts.map(function (q) { return px(q, k); });
    var line = function (pts, w, col, dash) { x.beginPath(); pts.forEach(function (p, i) { x[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }); x.setLineDash(dash || []); x.lineWidth = w; x.strokeStyle = col; x.stroke(); };
    x.lineCap = x.lineJoin = 'round';
    if (route.segs) { busWay(x, k, line); return; }
    var walks = [[h, P[0]]]; if (!route.solo && S.dest.place.ends) walks.push([P[P.length - 1], px([S.dest.x, S.dest.y], k)]);
    walks.forEach(function (s) { line(s, 4.5, C.bg); line(s, 2, C.text, [1, 4]); });
    if (P.length > 1) { line(P, 5, C.bg); line(P, 2, C.text); }
    x.setLineDash([]);
    route.turn.forEach(function (i) { x.beginPath(); x.arc(P[i][0], P[i][1], 3.5, 0, 7); x.fillStyle = C.bg; x.fill(); x.lineWidth = 2; x.strokeStyle = C.text; x.stroke(); });
  }
  // 버스가 든 길: 걷기 = 점선, 전철 = 가는 선, 버스 = 속이 빈 굵은 선
  function busWay(x, k, line) {
    var S2 = route.segs.map(function (s) { return { k: s.k, p: s.pts.map(function (q) { return px(q, k); }) }; });
    S2.forEach(function (s) { if (s.k === 'walk') { line(s.p, 4.5, C.bg); line(s.p, 2, C.text, [1, 4]); } else line(s.p, s.k === 'bus' ? 8 : 5, C.bg); });
    S2.forEach(function (s) { if (s.k === 'rail') line(s.p, 2, C.text); if (s.k === 'bus') { line(s.p, 5, C.text); line(s.p, 2, C.bg); } });
    x.setLineDash([]);
    S2.forEach(function (s, i) { if (s.k === 'walk') return; [s.p[0], s.p[s.p.length - 1]].forEach(function (p) { x.beginPath(); x.arc(p[0], p[1], 3.5, 0, 7); x.fillStyle = C.bg; x.fill(); x.lineWidth = 2; x.strokeStyle = C.text; x.stroke(); }); });
  }
  function point(id, q, text, hide) { marks[id] = hide ? null : q; $(id).hidden = !!hide; if (!hide) $(id).firstElementChild.textContent = text; }
  function pins() { ['goal', 'on', 'pin'].forEach(pin1); untangle(); }
  function pin1(id) {
    var e = $(id); if (!marks[id]) return;
    var w = $('map').clientWidth, p = px(marks[id], scale()), s = e.firstElementChild;
    e.style.left = p[0] + 'px'; e.style.top = p[1] + 'px';
    e.classList.remove('low'); e.classList.toggle('flip', p[0] + 16 + s.offsetWidth > w);
  }
  // 이름표 셋이 겹치면 아래쪽 점의 이름표를 점 밑으로 내리고, 그래도 겹치면 타는 역 이름표를 감춘다
  function untangle() {
    var hit = function (a, b) { a = $(a); b = $(b); if (a.hidden || b.hidden) return false; var p = a.firstElementChild.getBoundingClientRect(), q = b.firstElementChild.getBoundingClientRect(); return p.width && q.width && p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom; };
    $('on').firstElementChild.style.display = '';
    if (hit('pin', 'goal')) { var lower = S.home.y > S.dest.y ? 'pin' : 'goal'; $(lower).classList.add('low'); }
    if (hit('on', 'pin') || hit('on', 'goal')) $('on').classList.add('low');
    if (hit('on', 'pin') || hit('on', 'goal')) $('on').firstElementChild.style.display = 'none';
  }
  function size() {
    var wide = window.innerWidth >= 900, m = $('map'); m.style.width = '';
    if (wide) { var room = m.parentElement.clientWidth - 40 - 380 - 40, h = window.innerHeight - document.querySelector('header.top').offsetHeight - 34; m.style.width = Math.max(420, Math.min(room, h * SV.w / SV.h)) + 'px'; }
    m.style.height = m.clientWidth * SV.h / SV.w + 'px'; $('c').style.height = m.style.height;
  }
  function fitInput(e) {
    var x = fitInput.x || (fitInput.x = document.createElement('canvas').getContext('2d')), cs = getComputedStyle(e), room = e.closest('.say').clientWidth - 40 - (e.id === 'home' ? $('gate').offsetWidth : 60);
    x.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    e.style.width = Math.min(room, Math.ceil(x.measureText(e.value || ' ').width) + 23) + 'px';
  }

  /* ---------- 상태 → 화면 ---------- */
  function add(box, cls, parts) {
    var d = document.createElement('div'); if (cls) d.className = cls;
    parts.forEach(function (t, i) { if (i % 2) { var s = document.createElement('strong'); s.textContent = t; d.append(s); } else d.append(t); }); box.append(d);
  }
  function answer(when) { var q = (S.pick === 'to' ? S.dest : S.home).place; return S.bus ? buses().meet(table(when), q) : W.meet(table(when), q); }
  // 버스가 든 길을 줄로 적고 지도에 그을 토막을 만든다
  function busLines(r, how, stn) {
    var xy = function (id) { var c = geo.get(id).geometry.coordinates; return W.toCell(c[0], c[1]); }, segs = [], at = [S.home.x, S.home.y], walk = 0, first = null, B = buses();
    var stop = function (i) { var n = bus.names && bus.names[i]; return n ? n + ' 정류장' : '정류장'; };
    var to = function (q) { if (Math.hypot(q[0] - at[0], q[1] - at[1]) > 0.05) segs.push({ k: 'walk', pts: [at, q] }); };
    r.legs.forEach(function (g) {
      if (g.k === 'walk') { walk = g.min; return; }
      var name, pts, ride, last;
      if (g.k === 'bus') { pts = B.line(g); name = stop(g.from); ride = [g.name + '번 버스 ', g.min + '분']; last = pts[pts.length - 1]; }
      else {
        var p = W.path(rail(S.when), { from: { i: g.ai, ids: [g.a] }, to: { i: g.bi, ids: g.b ? [g.b] : W.ids(g.bi) }, floor: g.floor }), tf = p ? p.legs.length - 1 : 0, ids = p ? p.path : [g.a || W.ids(g.ai)[0], g.b || W.ids(g.bi)[0]];
        pts = ids.map(xy); name = stn(ids[0]); ride = ['전철 ', g.min + '분', tf > 0 ? ' · ' + tf + '번 갈아탐' : '']; last = pts[pts.length - 1];
      }
      add(how, '', walk > 0 ? [name + '까지 걸어서 ', walk + '분', ', ' + ride[0], ride[1], ride[2] || ''] : [name + '에서 ' + ride[0], ride[1], ride[2] || '']);
      to(pts[0]); segs.push({ k: g.k, pts: pts }); at = last; walk = 0; if (!first) first = { q: pts[0], name: g.k === 'bus' ? (bus.names && bus.names[g.from] || '정류장') : name };
    });
    if (walk > 0) add(how, '', ['내려서 걸어서 ', walk + '분']); var only = W.meet(rail(S.when), (S.pick === 'to' ? S.dest : S.home).place); add(how, '', only ? ['전철만 타면 ', only.min + '분'] : ['전철만으로는 갈 수 없습니다']); if (S.dest.place.ends) to([S.dest.x, S.dest.y]);
    route = { segs: segs, solo: true, pts: segs.reduce(function (a, s) { return a.concat(s.pts); }, []), path: [], legs: [], turn: [], first: first };
  }
  function show() {
    if (S.kind !== 'time') { showLayer(); return; }
    var r = answer(S.when), now = S.when === 'now' ? r : answer('now'), how = $('how'), big = $('big'), H = S.home, D = S.dest, sn = '';
    var stn = function (id) { return geo.get(id).properties.name_ko.replace(/역$/, '') + '역'; };
    how.textContent = ''; $('num').classList.toggle('none', !r); big.textContent = ''; route = null;
    if (!r) {
      var a1 = W.served(H.place, S.when), a2 = W.served(D.place, S.when), later = S.when === 'now' ? answer('then') : null; big.style.color = '';
      big.textContent = S.bus ? '전철이나 버스로 가는 길을 찾지 못했습니다' : a1 && a2 ? '두 곳을 잇는 전철이 없습니다' : (a1 ? '가는 곳에서' : a2 ? '우리 집에서' : '두 곳 모두') + ' 걸어서 30분 안에 다니는 역이 없습니다';
      if (later) add(how, 'up', ['2031년에는 ' + later.min + '분']);
    }
    else {
      var u = document.createElement('i'); u.textContent = '분'; big.append(String(r.min), u); big.style.color = 'var(--t' + (bucket(r.min) + 1) + ')';
      if (r.bus) busLines(r, how, stn);
      else if (r.foot) add(how, '', ['가까워서 걸어서 ', r.walk + '분']);
      else {
        route = W.path(rail(S.when), r); sn = stn(route ? route.path[0] : r.from.ids[0]);
        if (r.walk > 0 || H.place.ends) add(how, '', [sn + '까지 걸어서 ', r.walk + '분']);
        var tf = route ? route.legs.length - 1 : 0;
        if (r.ride > 0) add(how, '', ['전철로 ', r.ride + '분', tf > 0 ? ' · ' + tf + '번 갈아탐' : '']);
        if (r.walk2 > 0) add(how, '', [(r.ride > 0 ? stn(route ? route.path[route.path.length - 1] : r.to.ids[0]) + '에서' : '거기서') + ' 걸어서 ', r.walk2 + '분']);
      }
      if (S.bus && !r.bus && !r.foot) add(how, '', ['버스를 타도 더 빠르지 않습니다']);
      if (S.when === 'then' && now && now.min > r.min) add(how, 'up', ['지금보다 ' + (now.min - r.min) + '분 빨라짐']);
      if (S.when === 'then' && now && now.min < r.min) add(how, '', ['지금보다 ' + (r.min - now.min) + '분 늦어짐']);
      if (route && !route.segs) {
        var at = new Map(route.path.map(function (id, i) { return [id, i]; }));
        route.pts = route.path.map(function (id) { var c = geo.get(id).geometry.coordinates; return W.toCell(c[0], c[1]); });
        route.turn = route.legs.slice(1).map(function (l) { return at.get(l.from); }).filter(function (i) { return i > 0; });
        if (D.place.ends) route.turn.push(route.pts.length - 1);
      }
    }
    heads();
    $('basis').textContent = ['정문을 찾지 못해 단지 가운데에서 쟀습니다. 걷기', '정문에서 잰 걷기', '정문은 주소로 짐작한 자리라 실제 문과 조금 다를 수 있습니다. 걷기', (H.mid ? '동네 가운데에서 잰 걷기' : '짚은 곳에서 잰 걷기'), ''][H.apt ? H.apt[5] : H.ids ? 4 : 3] + (H.ids ? '' : '에 ') + (S.bus ? '출근 시간 전철과 버스(기다리는 시간도 넣음)' : '출근 시간 전철(역에서 열차를 기다리는 시간도 넣음)') + (H.ids ? '으로 잰 추정값입니다. 역까지 걷는 시간은 없습니다.' : '을 더한 추정값입니다.') + ([H, D].some(function (o) { return o.cell != null && W.bare[o.cell]; }) ? ' 건물이 없는 땅이라 걷는 시간은 어림입니다.' : '') + (r && r.foot ? ' 두 곳이 가까워 걷는 길은 어림한 값입니다.' : '');
    $('means').textContent = S.pick === 'to' ? '색 = 우리 집에서 그곳까지 걸리는 시간' : '색 = 그곳에서 ' + D.label + '까지 걸리는 시간';
    point('goal', [D.x, D.y], D.label); if (route && route.first) point('on', route.first.q, route.first.name); else point('on', route ? route.pts[0] : [0, 0], sn, !route || route.path.length < 2); point('pin', [H.x, H.y], H.name);
    pins(); place();
    var u2 = $('rule').querySelector('u'); u2.style.display = r ? '' : 'none'; if (r) u2.style.left = Math.min(r.min, TOP) / TOP * 100 + '%';
    $('c').setAttribute('aria-label', '서울·경기 100미터 칸 지도, ' + $('means').textContent + ', ' + (S.when === 'now' ? '지금' : '2031년'));
    diff(); paint();
  }
  // 세 지도가 같이 쓰는 윗줄과 단추
  function heads() {
    var H = S.home, t = S.kind === 'time'; $('plan').hidden = S.when !== 'then';
    $('home').value = H.name; $('dest').value = S.dest.label; $('tail').textContent = t ? '까지' : '하고 견주기';
    $('gate').textContent = !H.apt || !H.apt[5] ? '에서' : H.apt[5] === 1 ? ' 정문에서' : ' 정문 근처에서';   // 2 = 주소로 짐작한 자리 (회장 결정 12-25)
    document.querySelectorAll('#pick button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.p === S.pick)); if (b.dataset.p === 'to') b.textContent = t ? '가는 곳' : '견줄 곳'; });
    document.querySelectorAll('#kind button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.v === S.kind)); });
    document.querySelectorAll('#by button').forEach(function (b) { b.setAttribute('aria-pressed', String((b.dataset.b === '1') === (S.bus > 0))); });
    $('town').hidden = !S.bus; $('town').firstElementChild.setAttribute('aria-pressed', String(S.bus === 2)); busNote();
    document.body.classList.toggle('layer', !t); $('more').hidden = t; $('offkey').textContent = t && S.bus ? '전철로도 버스로도 닿지 못하는 곳' : S.kind === 'gate' ? '걸어서 30분 안에 GTX 입구가 없는 곳' : '걸어서 30분 안에 다니는 역이 없는 곳';
    fitInput($('home')); fitInput($('dest'));
  }
  function busNote(x) {
    var r = S.bus && S.kind === 'time' ? answer(S.when) : null;
    $('bus').textContent = x || (!S.bus ? '걷기와 전철만 잰 시간입니다. 「버스도」를 누르면 버스를 넣습니다.'
      : (r && r.guess ? '이 길의 버스 시간에는 어림이 섞여 있습니다. ' : '') + '버스 시간은 서울시가 잰 실제 운행 기록이고, 기록이 없는 구간은 어림입니다. 정류장까지 걸어서 10분 안, 버스는 두 번까지 탄다고 봤습니다.' + (S.when === 'then' ? ' 2031년에도 버스는 지금 그대로라고 봤습니다.' : '') + (S.bus === 1 ? ' 마을버스는 빠져 있습니다.' : '') + ' 경기도는 역에서 걸어서 30분 안인 땅만 칠합니다.');
  }
  var stName = function (i) { return geo.get(W.ids(i)[0]).properties.name_ko.replace(/역$/, '') + '역'; };
  var endsOf = function (o) { if (o.place.ends) return o.place.ends; var c = W.near(o.x, o.y); return c < 0 ? [] : W.ends(c); };   // 역을 고르면 그 역이 있는 칸
  var gtx = function (g, when) { return g.name.replace(/역$/, '') + '역 ' + g[when].split('').join('·') + '노선'; };
  function showLayer() {
    var H = S.home, D = S.dest, w = S.when, how = $('how'), big = $('big'), mark = null, sn = '', eh = endsOf(H), ed = endsOf(D), zero = S.kind === 'zero';
    var put = function (n, unit) { var u = document.createElement('i'); u.textContent = unit; big.append(String(n), u); big.style.color = 'var(--t' + tone(S.kind, n) + ')'; mark = n; };
    how.textContent = big.textContent = ''; big.style.color = ''; route = null; $('num').classList.remove('none');
    if (zero) {
      var hs = L.hubs(eh, w), count = function (q) { return q.filter(function (h) { return h.zero != null; }).length; }, none = !(hs[0].best < Infinity), hd = L.hubs(ed, w), n0 = count(L.hubs(eh, 'now'));
      if (none) { $('num').classList.add('none'); big.textContent = '우리 집에서 걸어서 30분 안에 다니는 역이 없습니다'; }
      else {
        put(count(hs), '곳'); add(how, '', ['안 갈아타고 가는 도심']);
        hs.forEach(function (h) { add(how, '', h.zero != null ? [h.name + ' ', Math.round(h.zero) + '분', ' · ' + (h.zero - h.walk < 0.5 ? stName(h.i) + '까지 걸어서' : stName(h.i) + '에서 바로')] : [h.name + ' ' + Math.round(h.best) + '분 · ' + (h.slow != null ? '바로 가면 ' + Math.round(h.slow) + '분이라 안 셈' : '갈아타야 함')]); });
        if (w === 'then' && count(hs) > n0) add(how, 'up', ['지금은 ' + n0 + '곳']);
      }
      add(how, '', [D.label + (hd[0].best < Infinity ? '에서는 ' : '에는 걸어갈 역이 없습니다'), hd[0].best < Infinity ? count(hd) + '곳' : '']);
    } else {
      var g = L.gate(eh, w), later = w === 'now' && !g ? L.gate(eh, 'then') : null, gd = L.gate(ed, w), was = L.gate(eh, 'now');
      if (!g) { $('num').classList.add('none'); big.textContent = '걸어서 30분 안에 GTX 입구가 없습니다'; if (later) add(how, 'up', ['2031년에는 ' + gtx(later.g, 'then') + ' 입구까지 ' + Math.round(later.min) + '분']); }
      else {
        put(Math.round(g.min), '분'); sn = g.g.name.replace(/역$/, '') + '역'; add(how, '', ['걸어서 GTX 입구까지']); add(how, '', ['', gtx(g.g, w) + g.also.map(function (o) { return ' · ' + o.g[w].split('').join('·') + '노선은 ' + Math.round(o.min) + '분'; }).join('')]);
        if (w === 'then' && !(was && was.min <= g.min)) add(how, 'up', [was ? '지금은 ' + Math.round(was.min) + '분' : '지금은 30분 안에 없음']);
        route = { solo: true, pts: [[g.g.x, g.g.y]], path: [], legs: [], turn: [] };
      }
      add(how, '', gd ? [D.label + '에서는 ', Math.round(gd.min) + '분', ' · ' + gtx(gd.g, w)] : [D.label + '에서는 30분 안에 없음']);
    }
    heads();
    $('means').textContent = zero ? '색 = 세 도심(도심·여의도·강남) 가운데 안 갈아타고 가는 곳의 수' : '색 = 그곳에서 가장 가까운 GTX 입구까지 걷는 시간';
    $('basis').textContent = zero ? '걸어서 10분 안의 역에서 바로 타고 가는 곳만 셉니다. 도심 역까지 걸어서 15분 안이면 걸어가는 것도 셉니다. 9호선 일반과 급행, 2031년 청량리·삼성역 GTX끼리는 같은 승강장에서 바꿔 타므로 안 갈아탄 것으로 봅니다. 가장 빠른 길보다 10분 넘게 돌아가면 빼지만, 지금 바로 가는 곳은 2031년에도 셉니다. 시간은 걷기와 출근 시간 전철을 더한 추정값입니다.'
      : 'GTX 입구까지 걷는 시간은 추정값입니다. GTX 입구를 따로 재지 못한 역은 그 역 출구까지 쟀습니다. 아직 안 연 입구는 실제 자리와 다를 수 있습니다. 창릉(A노선)·왕숙(B노선)역은 걷는 시간을 재는 중이라 아직 없습니다.';
    point('goal', [D.x, D.y], D.label); point('on', route ? route.pts[0] : [0, 0], sn, !route); point('pin', [H.x, H.y], H.name);
    pins(); place(); ruler(mark);
    $('c').setAttribute('aria-label', '서울·경기 100미터 칸 지도, ' + $('means').textContent + ', ' + (w === 'now' ? '지금' : '2031년'));
    $('gain').style.visibility = 'hidden';
    var pc = function (v) { return (v < 0.05 ? '0' : v.toFixed(1)) + '%'; }, land = function (q) { var s = L.share(function (c) { return zero ? L.maps(q).zero[c] === 3 : L.maps(q).gate[c] <= 10; }); return '서울 ' + pc(s.seoul) + (raw.more ? ', 경기도 ' + pc(s.gg) : ''); };
    $('diff').textContent = (zero ? '세 도심을 모두 안 갈아타고 가는 땅: ' : 'GTX 입구까지 걸어서 10분 안인 땅: ') + land(w) + (w === 'then' ? ' (지금은 ' + land('now') + ')' : '') + '. 역까지 걸어서 30분 안이고 건물이 있는 땅 가운데의 몫입니다.' + (raw.more || raw.lost ? '' : ' 경기도는 받는 중입니다.');
    more(); paint();
  }
  // 지도 아래 표와 목록. 누르면 그곳이 견줄 곳이 된다
  function more() {
    var box = $('more'), w = S.when, key = S.kind + w + W.n; if (box.dataset.k === key) return; box.dataset.k = key; box.textContent = '';
    var el = function (t, x, to) { var e = document.createElement(t); if (x) e.textContent = x; (to || box).append(e); return e; }, m = function (v) { return Math.round(v); }, gap = function (r) { return w === 'then' && r.now < Infinity ? m(r.now) + ' → ' + m(r.then) + '분' : m(r.then) + '분'; };
    var list = function (rows, name, sub, go) {
      var u = el('ul'); u.className = 'places'; rows.forEach(function (r) { var b = el('button', '', el('li', '', u)), s = el('span', name(r), b); b.type = 'button'; if (sub(r)) el('small', sub(r), s); el('span', gap(r), b); b.addEventListener('click', function () { var c = go(r), d = typeof c === 'number' ? (c < 0 ? null : cellOf(c)) : c; if (d) { setDest(d); follow(); track('우리 집 몇분', { 한일: '목록에서 고름' }); } }); });
    };
    if (S.kind === 'gate') {
      var B = L.bands(w).filter(function (r) { return r.n; }), top = Math.max.apply(null, B.map(function (r) { return r.now; }));
      if (B.length) {
        el('h2', 'GTX 입구 거리마다 세 도심까지 평균'); el('p', '지금 세 도심(도심·여의도·강남)까지 평균 40분 넘게 걸리는 땅만 모았습니다.' + (w === 'then' ? ' 옅은 막대는 지금입니다.' : ''));
        var d = el('div'); d.className = 'bands'; B.forEach(function (r) { el('span', r.to === Infinity ? '30분 넘음' : '걸어서 ' + r.to + '분 안', d); var i = el('i', '', d); i.style.setProperty('--a', r.now / top * 100 + '%'); i.style.setProperty('--b', r.then / top * 100 + '%'); el('b', gap(r), d); });
      }
      var T = L.stations(w); el('h2', w === 'then' ? '역 앞 5분 동네가 많이 빨라지는 차례 (' + T.length + '곳)' : 'GTX역 앞 5분 동네, 세 도심까지 평균 (' + T.length + '곳)'); el('p', '누르면 그 역 앞과 견줍니다.');
      list(T, function (r) { return r.g.name.replace(/역$/, '') + '역'; }, function (r) { return r.lines.split('').join('·') + '노선'; }, function (r) { return dests.find(function (d) { return d.name === r.g.name.replace(/역$/, '') && Math.hypot(d.x - r.g.x, d.y - r.g.y) < 10; }) || W.near(r.g.x, r.g.y); });
    } else {
      var Z = L.towns(w); el('h2', w === 'then' ? '2031년에 새로 환승 0번이 되는 동네 (' + Z.length + '곳)' : '지금 환승 0번인 동네 (' + Z.length + '곳)'); el('p', '세 도심을 모두 안 갈아타고 가는 땅이 있는 동네입니다. 시간은 세 도심까지의 평균입니다. 누르면 그 동네와 견줍니다.');
      list(Z, function (r) { return r.name; }, function () { return ''; }, function (r) { return r.c; });
    }
  }
  function diff() {
    var on = S.when === 'then'; $('gain').style.visibility = on ? '' : 'hidden';
    if (!on) { $('diff').textContent = S.pick === 'to' ? '2031년을 누르면 새 노선 덕분에 우리 집에서 가까워지는 동네가 보입니다.' : '2031년을 누르면 새 노선이 열려 빨라지는 동네가 보입니다.'; return; }
    var a = table('now').min, b = table('then').min, all = 0, up = 0, sum = 0;
    for (var i = 0; i < W.n; i++) { if (a[i] === NONE) continue; all++; if (b[i] < a[i]) { up++; sum += a[i] - b[i]; } }
    var n = answer('now'), t = answer('then'), mine = n && t ? (n.min > t.min ? '이 길은 ' + (n.min - t.min) + '분 빨라집니다. ' : n.min < t.min ? '중간에 새 역이 생겨 ' + (t.min - n.min) + '분 늦어집니다. ' : '이 길은 지금과 같습니다. ') : '';
    $('diff').textContent = mine + (up ? '지도에 칠한 땅의 ' + Math.max(1, Math.round(up / all * 100)) + '%가 평균 ' + Math.round(sum / up) + '분 빨라집니다.' : '빨라지는 땅이 없습니다.');
  }
  function run(ms, step, done) {
    cancelAnimationFrame(frame); var my = ++seq;
    if (calm() || document.hidden) { step(1); done(); return; }
    var t0 = 0; (function f(t) { if (my !== seq) return; if (!t0) t0 = t || performance.now(); var k = Math.min(1, ((t || t0) - t0) / ms); step(k); if (k < 1) frame = requestAnimationFrame(f); else done(); })(0);
  }
  // 역에서 떠날 때 (경기도 단지 자료가 들어오기 전에는 역 이름으로도 집을 정할 수 있게)
  function depart(d) { return Object.assign({}, d, { name: d.label }); }
  // 붙잡은 곳이 바뀌면 색을 다시 칠한다: 가까운 칸부터 분 차례로 번진다 — 노선을 따라 뻗어 나가 '몇 분'이 눈에 보인다
  function recolor() {
    lut(); ruler(); view.from = table('now').min; view.to = S.when === 'then' ? table('then').min : null; view.mix = 0; view.wave = 0; show();
    run(700, function (k) { view.wave = 80 * k; paint(); }, function () { view.wave = 99; if (view.to) fade(1); else paint(); });
  }
  function setHome(h) { S.home = h; if (S.kind === 'time' && S.pick === 'to') recolor(); else show(); save(); }
  function setDest(d) { S.dest = d; if (S.kind === 'time' && S.pick === 'from') recolor(); else show(); save(); }
  function setPick(p) { if (S.pick === p) return; S.pick = p; if (S.kind === 'time') recolor(); else show(); save(); track('우리 집 몇분', { 한일: p === 'to' ? '가는 곳 고르기' : '우리 집 고르기' }); }
  // 0 = 전철만, 1 = 버스도, 2 = 마을버스까지. 자료를 못 받으면 하던 대로 둔다
  function setBus(b) {
    var my = ++bus.ask, go = function () { if (my !== bus.ask) return; S.bus = b; if (S.kind === 'time') recolor(); else still(); save(); track('우리 집 몇분', { 한일: ['전철만 보기', '버스도 보기', '마을버스도 보기'][b] }); };
    if (S.bus === b) { busNote(); return; }   // 받는 사이에 되돌려 누르면 앞서 누른 것은 없던 일이 된다 (++bus.ask)
    if (!b) { go(); return; }
    busNote('버스 자료를 받는 중입니다.'); getBus(b).then(function () { if (my === bus.ask) { busNote('버스 길을 계산하는 중입니다.'); setTimeout(go, 30); } })
      .catch(function (e) { if (my === bus.ask) busNote('버스 자료를 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); if (window.console) console.warn(e); });
  }
  // 지도 셋 가운데 고르기
  function setKind(k) {
    var my = ++S.ask; if (S.kind === k) return;   // 받는 사이에 되돌려 누르면 앞서 누른 것은 없던 일이 된다
    (k === 'time' ? Promise.resolve() : layers()).then(function () {
      if (my !== S.ask) return;
      S.kind = k; save(); track('우리 집 몇분', { 한일: k === 'gate' ? 'GTX 입구 보기' : k === 'zero' ? '환승 0번 보기' : '걸리는 시간 보기' }); if (k === 'time') recolor(); else still();
    }).catch(function (e) { $('diff').textContent = '자료를 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.'; if (window.console) console.warn(e); });
  }
  // 번지는 움직임 없이 바로 칠한다
  function still() { seq++; cancelAnimationFrame(frame); lut(); view.wave = 99; view.from = grid('now'); view.to = S.when === 'then' ? grid('then') : null; view.mix = view.to ? 1 : 0; show(); }
  function fade(to) { var a = view.mix; run(420, function (k) { view.mix = a + (to - a) * (1 - Math.pow(1 - k, 3)); paint(); }, function () { view.mix = to; paint(); }); }
  function setWhen(w) {
    if (S.when === w) return; S.when = w; view.wave = 99;
    document.querySelectorAll('#seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.y === w)); });
    view.from = grid('now'); if (w === 'then') view.to = grid('then');
    show(); fade(w === 'then' ? 1 : 0); save(); track('우리 집 몇분', { 한일: w === 'then' ? '2031년 보기' : '지금 보기' });
  }
  var label = function (a) { return a[1].length < 5 ? a[3] + ' ' + a[1] : a[1]; };
  function aptOf(a) { var n = label(a); return { apt: a, key: 'a' + a[0], name: n, label: n, x: a[6], y: a[7], place: W.aptPlace(a) }; }
  // 동마다 가운데 칸 하나 (역이 있는 칸 가운데, 되도록 건물이 있는 칸) — 아파트 이름 자료가 없는 경기도도 동 이름으로 찾게
  var mids = null;
  function middles() {
    if (mids && mids.n === W.n) return mids;
    var by = new Map(), i, d, m; for (i = 0; i < W.n; i++) if (W.stops(i)) { d = W.dong(i); m = by.get(d) || { x: 0, y: 0, c: 0, b: Infinity, i: -1 }; m.x += W.x[i]; m.y += W.y[i]; m.c++; by.set(d, m); }
    for (i = 0; i < W.n; i++) if (W.stops(i)) { m = by.get(W.dong(i)); var far = Math.hypot(W.x[i] - m.x / m.c, W.y[i] - m.y / m.c) + (W.bare[i] ? 1000 : 0); if (far < m.b) { m.b = far; m.i = i; } }
    mids = { n: W.n, list: [], at: new Set() }; by.forEach(function (v, k) { var p = k.split(' '), t = p.pop(); mids.list.push({ i: v.i, t: t, s: p.join(' '), k: flat(k), j: flat(k).replace(/[\d.·]/g, '') }); mids.at.add(v.i); });
    return mids;
  }
  function findDong(q, max, go) {
    var rank = function (d) { var t = flat(d.t), u = t.replace(/[\d.·]/g, ''); return t === q || u === q ? 0 : t.indexOf(q) === 0 || u.indexOf(q) === 0 ? 1 : d.k.indexOf(q) >= 0 || d.j.indexOf(q) >= 0 ? 2 : 9; };
    var L = middles().list.map(function (d) { return [rank(d), d]; }).filter(function (r) { return r[0] < 9; }).sort(function (a, b) { return a[0] - b[0] || a[1].k.localeCompare(b[1].k, 'ko'); }).slice(0, max)
      .map(function (r) { return { t: r[1].t, s: r[1].s, go: function () { go(cellOf(r[1].i)); } }; });
    if (L.length) L[0].head = '동네 (가운데에서 잽니다)'; return L;
  }
  function cellOf(i) {
    var full = W.dong(i).split(' '), mid = middles().at.has(i), n = full[full.length - 1] + (mid ? ' 가운데' : ' 짚은 곳'), k = W.x[i] + '_' + W.y[i]; return { cell: i, mid: mid, spot: k, key: 'c' + k, name: n, label: n, x: W.x[i], y: W.y[i], place: W.cellPlace(i) };
  }
  function save() {
    var q = new URLSearchParams(), H = S.home, D = S.dest; if (H.apt) q.set('h', H.apt[0]); else if (H.ids) q.set('hs', H.ids[0]); else q.set('c', H.spot);
    if (D.ids) q.set('to', D.ids[0]); else if (D.apt) q.set('th', D.apt[0]); else q.set('tc', D.spot);
    if (S.when === 'then') q.set('y', '2031'); if (S.pick === 'from') q.set('p', 'from'); if (S.kind !== 'time') q.set('v', S.kind.charAt(0)); if (S.bus) q.set('b', S.bus);
    try { history.replaceState(null, '', location.pathname + '?' + q); } catch (e) { /* 주소를 못 바꿔도 화면은 그대로 */ }
  }

  /* ---------- 고르기 ---------- */
  var open = null, rows = [], cur = -1;
  var flat = function (s) { return String(s).toLowerCase().replace(/\s/g, ''); };
  function findApt(q, max, go) {
    return apts.map(function (a) { var n = flat(a[1]), full = flat(a[2] + a[3] + a[1]); var s = n === q ? 0 : n.indexOf(q) === 0 ? 1 : flat(a[3]).indexOf(q) === 0 ? 2 : full.indexOf(q) >= 0 || flat(a[3] + a[1]).indexOf(q) >= 0 ? 3 : -1; return [s, a]; })
      .filter(function (r) { return r[0] >= 0; }).sort(function (a, b) { return a[0] - b[0] || b[1][4] - a[1][4]; }).slice(0, max)
      .map(function (r) { var a = r[1]; return { t: a[1], s: a[2] + ' ' + a[3] + (a[4] ? ' · ' + a[4].toLocaleString() + '세대' : ''), go: function () { go(aptOf(a)); } }; });
  }
  function find(kind, q) {
    if (kind === 'home') {
      if (!q) return []; var goHome = function (h) { setHome(h); follow(); track('우리 집 몇분', { 한일: '집 바꿈' }); }, H = findApt(q, 40, goHome), q1 = q.replace(/역$/, '') || q;
      var T = dests.filter(function (d) { return flat(d.name).indexOf(q1) >= 0; }).sort(function (a, b) { return flat(a.name).indexOf(q1) - flat(b.name).indexOf(q1) || a.name.length - b.name.length; }).slice(0, 12)
        .map(function (d) { return { t: d.label, s: d.lines.slice(0, 2).join(' · '), go: function () { goHome(depart(d)); } }; });
      if (T.length) { T[0].head = '역에서 떠나기'; if (H.length) H[0].head = '아파트 (서울)'; } var N = findDong(q, 40, goHome); return /역$/.test(q) ? T.concat(H, N) : H.length ? H.concat(T, N) : N.length && !T.some(function (r) { return flat(r.t) === q1 + '역'; }) ? N.concat(T) : T.concat(N);
    }
    var word = q;
    q = q.replace(/역$/, '') || q;
    var row = function (d) { return { t: d.name + '역', s: d.lines.slice(0, 2).join(' · ') + (d.lines.length > 2 ? ' 외 ' + (d.lines.length - 2) : ''), go: function () { setDest(d); follow(); track('우리 집 몇분', { 한일: '가는 곳 바꿈' }); } }; };
    if (!q) {   // 처음 열면 많이 찾는 곳 다음에 모든 역을 가나다로 — 10곳만 보이면 그것뿐인 줄 안다 (회장 지적 12-25)
      var hot = HOT.map(function (n) { return dests.find(function (d) { return d.name === n; }); }).filter(Boolean), all = dests.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
      var L = hot.concat(all).map(row); L[0].head = '많이 찾는 곳'; L[hot.length].head = '모든 역 ' + all.length + '곳 · 아파트나 호선으로도 찾습니다'; return L;
    }
    var by = function (d) { return flat(d.name).indexOf(q); }, line = function (d) { return d.lines.some(function (l) { return flat(l).indexOf(q) >= 0; }); };
    var A = dests.filter(function (d) { return by(d) >= 0; }).sort(function (a, b) { return by(a) - by(b) || a.name.length - b.name.length; })
      .concat(dests.filter(function (d) { return by(d) < 0 && line(d); }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); })).map(row);
    var B = findApt(word, 30, function (d) { setDest(d); follow(); track('우리 집 몇분', { 한일: '가는 곳 바꿈' }); });
    if (A.length) A[0].head = '역'; if (B.length) B[0].head = '아파트 (서울)';
    return A.concat(B, findDong(word, 40, function (d) { setDest(d); follow(); track('우리 집 몇분', { 한일: '가는 곳 바꿈' }); }));
  }
  function list(e, q) {
    open = e; rows = find(e.id, flat(q)); cur = -1; var u = $('sug'); u.textContent = '';
    if (!rows.length) { var no = document.createElement('li'); no.className = 'no'; no.textContent = e.id === 'home' ? (q ? '찾는 곳이 없습니다. 아파트 이름은 아직 서울만 됩니다. 경기도는 동이나 역 이름을 적거나, 「우리 집」을 누르고 지도를 짚으세요.' : '단지·동·역 이름을 적어 주세요.') : '찾는 곳이 없습니다. 아파트 이름은 아직 서울만 됩니다. 경기도는 동이나 역 이름을 적거나 지도를 짚으세요.'; u.append(no); }
    rows.forEach(function (r, i) {
      if (r.head) { var hd = document.createElement('li'); hd.className = 'hd'; hd.setAttribute('role', 'presentation'); hd.textContent = r.head; u.append(hd); }
      var l = r.li = document.createElement('li'), s = document.createElement('span'); l.id = 'sg' + i; l.setAttribute('role', 'option'); l.setAttribute('aria-selected', 'false');
      l.append(r.t, s); s.textContent = r.s; l.addEventListener('pointerdown', function (ev) { ev.preventDefault(); }); l.addEventListener('click', function () { choose(i); }); u.append(l);
    });
    u.style.top = e.closest('.f').offsetTop + 42 + 'px'; u.hidden = false; u.scrollTop = 0; e.setAttribute('aria-expanded', 'true');
  }
  function shut() { if (!open) return; var e = open; open = null; $('sug').hidden = true; e.setAttribute('aria-expanded', 'false'); e.removeAttribute('aria-activedescendant'); e.value = e.id === 'home' ? S.home.name : S.dest.label; fitInput(e); }
  function choose(i) { var r = rows[i], e = open; if (!r) return; shut(); e.blur(); r.go(); }
  function move(d) {
    if (!rows.length) return; var u = $('sug'); if (cur >= 0) rows[cur].li.setAttribute('aria-selected', 'false');
    cur = (cur + d + rows.length) % rows.length; var l = rows[cur].li; l.setAttribute('aria-selected', 'true'); l.scrollIntoView({ block: 'nearest' }); open.setAttribute('aria-activedescendant', l.id);
  }
  function bind() {
    ['home', 'dest'].forEach(function (id) {
      var e = $(id);
      e.addEventListener('focus', function () { e.style.width = Math.min(260, e.closest('.say').clientWidth - 40) + 'px'; e.select(); list(e, ''); });
      e.addEventListener('input', function () { list(e, e.value); });
      e.addEventListener('blur', shut);
      e.addEventListener('keydown', function (k) {
        if (k.isComposing) return;
        if (k.key === 'ArrowDown') { k.preventDefault(); if (!open) list(e, ''); move(1); } else if (k.key === 'ArrowUp') { k.preventDefault(); move(-1); }
        else if (k.key === 'Enter') { k.preventDefault(); choose(cur < 0 ? 0 : cur); } else if (k.key === 'Escape') { shut(); e.blur(); }
      });
    });
    document.querySelectorAll('#seg button').forEach(function (b) { b.addEventListener('click', function () { setWhen(b.dataset.y); }); });
    document.querySelectorAll('#by button').forEach(function (b) { b.addEventListener('click', function () { setBus(b.dataset.b === '1' ? S.bus || 1 : 0); }); });
    $('town').firstElementChild.addEventListener('click', function () { setBus(S.bus === 2 ? 1 : 2); });
    document.querySelectorAll('#kind button').forEach(function (b) { b.addEventListener('click', function () { setKind(b.dataset.v); }); });
    document.querySelectorAll('#pick button').forEach(function (b) { b.addEventListener('click', function () { setPick(b.dataset.p); }); });
    var m = $('map'), drag = null, slid = false, pinch = null, told = false;
    var tell = function () { if (!told) { told = true; track('우리 집 몇분', { 한일: '지도 키움' }); } };
    var at = function (e) { var r = $('c').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    m.addEventListener('click', function (ev) {
      if (slid) { slid = false; return; }
      var p = at(ev), k = scale(), i = W.near(p[0] / k + cam.x - 0.5 + box.x, p[1] / k + cam.y - 0.5 + box.y);
      if (i < 0) return; if (S.pick === 'to') { if (S.dest.cell === i) return; setDest(cellOf(i)); } else { if (S.home.cell === i) return; setHome(cellOf(i)); } track('우리 집 몇분', { 한일: '지도에서 짚음' });
    });
    // 마우스: 끌면 옮기고, 휠로 키운다. 위아래로 넘어가는 화면이면 처음 자리의 휠은 화면 넘기기로 둔다 (아래로, 또는 내려온 뒤 위로)
    m.addEventListener('pointerdown', function (ev) { slid = false; if (ev.pointerType !== 'mouse' || ev.button) return; cancelAnimationFrame(glide); drag = { x: ev.clientX, y: ev.clientY, cx: cam.x, cy: cam.y }; });
    window.addEventListener('pointermove', function (ev) {
      if (!drag) return; if (!(ev.buttons & 1)) { drag = null; m.classList.remove('drag'); return; }
      var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y, k = scale(); if (!slid && Math.hypot(dx, dy) < 4) return;
      slid = true; m.classList.add('drag'); look(drag.cx - dx / k, drag.cy - dy / k, cam.z);
    });
    window.addEventListener('pointerup', function () { drag = null; m.classList.remove('drag'); });
    m.addEventListener('wheel', function (ev) {
      if (!away() && !ev.ctrlKey && document.documentElement.scrollHeight > window.innerHeight + 4 && (ev.deltaY > 0 || window.scrollY > 0)) return;
      ev.preventDefault(); cancelAnimationFrame(glide); var d = ev.deltaY * (ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 300 : 1) * (ev.ctrlKey ? 5 : 1), p = at(ev);
      zoomAt(p[0], p[1], cam.z * Math.exp(-Math.max(-240, Math.min(240, d)) * 0.0022)); tell();
    }, { passive: false });
    // 손가락: 둘이면 언제나 키우기, 하나는 키운 뒤에만 옮기기 (처음 자리에서는 화면 넘기기)
    var mid = function (T) { var a = at(T[0]), b = at(T[1]); return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])) }; };
    var touch = function (ev) {
      var T = ev.targetTouches; pinch = drag = null; cancelAnimationFrame(glide);
      if (T.length === 2) { ev.preventDefault(); var c = mid(T), k = scale(); pinch = { d: c.d, z: cam.z, gx: cam.x + c.x / k, gy: cam.y + c.y / k }; }
      else if (T.length === 1 && away()) pinch = { one: true, x: T[0].clientX, y: T[0].clientY, cx: cam.x, cy: cam.y, on: false };
    };
    m.addEventListener('touchstart', function (ev) { if (!ev.target.closest('.zoom')) touch(ev); }, { passive: false });
    m.addEventListener('touchmove', function (ev) {
      if (!pinch) return; var T = ev.targetTouches; if (ev.cancelable) ev.preventDefault();
      if (pinch.one) { var dx = T[0].clientX - pinch.x, dy = T[0].clientY - pinch.y, k = scale(); if (!pinch.on && Math.hypot(dx, dy) < 6) return; pinch.on = true; look(pinch.cx - dx / k, pinch.cy - dy / k, cam.z); return; }
      if (T.length < 2) return; var c = mid(T), z = pinZ(pinch.z * c.d / pinch.d), n = m.clientWidth / SV.w * z; look(pinch.gx - c.x / n, pinch.gy - c.y / n, z); tell();
    }, { passive: false });
    ['touchend', 'touchcancel'].forEach(function (n) { m.addEventListener(n, function (ev) { if (pinch && (pinch.on || !pinch.one) && ev.cancelable) ev.preventDefault(); touch(ev); }, { passive: false }); });
    m.querySelector('.zoom').addEventListener('click', function (ev) { ev.stopPropagation(); });
    m.querySelector('.zoom').addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
    $('zin').addEventListener('click', function () { zoomBy(2); tell(); });
    $('zout').addEventListener('click', function () { zoomBy(0.5); });
    $('zall').addEventListener('click', function () { if (away()) glideTo(SV.x - box.x, SV.y - box.y, 1); else { glideTo(0, 0, least()); tell(); } });
    $('send').addEventListener('click', function () {
      save(); var r = answer(S.when), t = (S.kind === 'gate' ? S.home.name + '에서 GTX 입구까지 걷기' : S.kind === 'zero' ? S.home.name + '에서 안 갈아타고 가는 도심' : S.home.name + '에서 ' + S.dest.label + '까지 ' + (r ? r.min + '분' : '')) + (S.when === 'then' ? ' (2031년)' : ''), b = $('send');
      track('우리 집 몇분', { 한일: '보내기' });
      var done = function (x) { b.textContent = x; setTimeout(function () { b.textContent = '이 화면 보내기'; }, 1800); };
      if (navigator.share) { navigator.share({ title: '몇분컷', text: t, url: location.href }).catch(function () { }); return; }
      var cp = navigator.clipboard ? navigator.clipboard.writeText(t + '\n' + location.href) : Promise.reject();
      cp.then(function () { done('주소를 복사했습니다'); }, function () { done('주소창의 주소를 복사해 주세요'); });
    });
    var rs = 0; window.addEventListener('resize', function () { clearTimeout(rs); rs = setTimeout(function () { colors(); size(); show(); look(cam.x, cam.y, cam.z); }, 80); });
    if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { colors(); paint(); });
  }
  function ruler(v) {
    if (S.kind !== 'time') {
      var P = STEP[S.kind], n = P.length, k = v == null ? -1 : P.findIndex(function (s) { return v <= s[0]; }), z = S.kind === 'zero';
      $('rule').innerHTML = '<div class="bar">' + P.map(function (s) { return '<i style="background:var(--s' + s[1] + ');width:' + 100 / n + '%"></i>'; }).join('') + '</div>' +
        P.map(function (s, i) { return '<em style="left:' + (i + (z ? 0.5 : 1)) / n * 100 + '%' + (!z && i === n - 1 ? ';transform:translateX(-100%)' : '') + '">' + s[0] + (z ? '곳' : '분') + '</em>'; }).join('') + (k < 0 ? '' : '<u style="left:' + (z ? k + 0.5 : k + (v - (k ? P[k - 1][0] : 0)) / (P[k][0] - (k ? P[k - 1][0] : 0))) / n * 100 + '%"></u>');
      return;
    }
    var h = '<div class="bar">' + LIM.map(function (l, i) { return '<i style="background:var(--s' + (i + 1) + ');width:' + (l - (i ? LIM[i - 1] : 0)) / TOP * 100 + '%"></i>'; }).join('') + '</div>';
    h += LIM.slice(0, 6).map(function (l) { return '<em style="left:' + l / TOP * 100 + '%">' + l + '분</em>'; }).join('') + '<u></u>';
    $('rule').innerHTML = h;
  }
  ruler(); colors();
  load().then(function () {
    // 보내 준 주소가 경기도 칸이면 경기도까지 받고 시작한다
    var far = ['c', 'tc'].some(function (k) { var c = /^(-?\d+)_(-?\d+)$/.exec(new URLSearchParams(location.search).get(k) || ''); return c && W.at(+c[1], +c[2]) < 0; });
    return far ? loadMore().catch(function (e) { if (window.console) console.warn(e); }) : null;
  }).then(function () {
    var q = new URLSearchParams(location.search);
    var apt = function (k) { var h = +q.get(k), a = h && apts.find(function (x) { return x[0] === h; }); return a ? aptOf(a) : null; };
    var cell = function (k) { var c = /^(-?\d+)_(-?\d+)$/.exec(q.get(k) || ''), i = c ? W.at(+c[1], +c[2]) : -1; return i >= 0 ? cellOf(i) : null; };
    var stop = function (k) { var s = q.get(k); return s ? dests.find(function (d) { return d.ids.indexOf(s) >= 0; }) : null; };
    S.home = apt('h') || (stop('hs') && depart(stop('hs'))) || cell('c') || aptOf(apts.find(function (x) { return x[1] === FIRST.name && x[3] === FIRST.dong; }) || apts[0]);
    S.dest = stop('to') || apt('th') || cell('tc') || dests.find(function (d) { return d.name === FIRST.dest; });
    if (q.get('p') === 'from') S.pick = 'from';
    if (q.get('y') === '2031') { S.when = 'then'; document.querySelectorAll('#seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.y === 'then')); }); }
    size(); bind(); var mk = ++S.ask, kind = { g: 'gate', z: 'zero' }[q.get('v')], first = function () { if (S.kind === 'time') recolor(); else still(); follow(); moved(); document.body.dataset.ready = '1'; };
    var my = ++bus.ask, b0 = { 1: 1, 2: 2 }[q.get('b')] || 0; if (b0 && !kind) busNote('버스 자료를 받는 중입니다.');
    Promise.all([kind ? layers().then(function () { if (mk === S.ask) S.kind = kind; }).catch(function (e) { if (window.console) console.warn(e); }) : null, b0 ? getBus(b0).then(function () { if (my === bus.ask) S.bus = b0; }).catch(function (e) { b0 = -1; if (window.console) console.warn(e); }) : null]).then(first).then(function () { if (b0 < 0 && my === bus.ask) busNote('버스 자료를 받지 못해 전철만 보입니다.'); });
    if (!raw.more) loadMore().then(function () {
      still(); document.body.dataset.gg = '1';
    }).catch(function (e) { raw.lost = true; if (S.kind !== 'time') show(); $('gg').textContent = '경기도 자료를 받지 못해 서울만 보입니다. '; if (window.console) console.warn(e); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fitInput($('home')); fitInput($('dest')); });
  }).catch(function (e) {
    $('num').classList.add('none'); $('big').textContent = '자료를 받지 못했습니다'; $('how').textContent = '인터넷 연결을 확인하고 새로고침해 주세요.'; if (window.console) console.warn(e);
  });
})();
