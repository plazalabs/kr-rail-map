/* 우리 집에서 몇 분 (home.html, v401) — 집과 가는 곳을 고르면 큰 분 하나 + 서울·경기 칸 지도.
 * 집은 그대로 두고 지도를 누르면 가는 곳이 바뀐다 (S.pick = 'to', 색 = 우리 집에서 걸리는 시간). 반대로 바꿀 수도 있다 ('from').
 * 화면 = 지도 하나 + 답 한 장 + 다음에 궁금한 것 셋 (회장 결정 12-25). 질문을 누르면 S 가 바뀌고 답과 지도가 같이 바뀐다. 지나온 상태는 trail 에 담아 되돌아간다. 질문 고르기 = js/home-asks.js
 * 지도는 셋: 걸리는 시간 · GTX 입구까지 걷기 · 환승 0번 (S.kind). 뒤의 둘은 땅마다 정해진 값이라 집을 바꿔도 색이 그대로다 (js/home-layers.js).
 * 계산은 js/walk-time.js(걷기) + js/route.js(전철) + js/bus-time.js(버스, 버스 질문을 누를 때나 역이 멀 때 받는다). 여기는 그리기와 누르기만.
 * 지도는 두 손가락·휠·단추로 키우고 끌어서 옮긴다 (cam). 키우면 역 이름도 나온다.
 * 주소: ?h=단지번호 (또는 hs=역id · c=칸 자리 x_y) &to=역id (또는 th=단지번호 · tc=칸 자리) &y=2031 &p=from &v=g|z|l(땅)&s=z|c|w|r &b=1(버스도)|2(마을버스까지) &r=1(차 출근)|2(낮)|3(저녁) &k=l(비슷한 단지)|r(30분 안 동네)|i(단지) — 보내기로 받은 사람이 같은 화면을 본다.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LIM = [20, 30, 40, 50, 60, 90, 120], TOP = 120, NONE = 255;
  // 처음 화면 예시는 창동 쌍용 → 강남 (회장 결정 12-25: 「그때 이 집」 짝이 고르게 있는 단지)
  var FIRST = { name: '쌍용', dong: '창동', dest: '강남' };
  var HOT = ['강남', '광화문', '여의도', '서울', '을지로입구', '잠실', '홍대입구', '구로디지털단지', '성수', '판교'];
  var track = function (n, d) { if (window.KRTrack) window.KRTrack(n, d); };
  var calm = function () { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); };
  var W, geo, apts, dests, tables = new Map(), box, off, ox, img, seq = 0, frame = 0;
  var S = { home: null, dest: null, when: 'now', kind: 'time', pick: 'to', bus: 0, car: 0, sub: '', vs: null, card: null, ask: 0 }, view = { from: null, to: null, gain: null, mix: 0, wave: 99 }, route = null, C = {};
  // box = 경기도까지 전체 칸, SV = 처음 보는 서울 자리. cam = 왼쪽 위 칸(box 기준)과 배율 (1 = 서울이 화면에 꼭 참)
  var SV, cam = { x: 0, y: 0, z: 1 }, marks = {}, placedZ = 1, raw = {}, edge = null;
  var bus = { sets: [], made: {}, names: null, ask: 0 };   // 버스 자료: sets[0] = 큰길 버스, sets[1] = 마을버스, made[1|2] = 계산기
  var trail = [], seen = [], places = new Map(), years = new Map(), spotsOf = [], paper = null;   // 지나온 상태 · 본 질문 · 단지 자리 · 준공 연도 · 목록에 뜬 단지 자리 · 허가 자료
  var car = { made: null, wait: null, tables: new Map() };   // 찻길 그물 계산기 (js/car-time.js) — S.car 1 = 출근, 2 = 낮, 3 = 저녁. 서울 안끼리만
  var turning = false;   // 다른 카드로 옮기려고 자료를 받는 중인가
  var land = null;   // 용도지역·중심지·큰길·정비구역 (js/home-land.js) — S.kind 'land', S.sub = z·c·w·r
  var pair = null, chosen = {};   // 「그때 이 집」 짝 자료 (js/home-pair.js) · 고른 크기와 몇 번째 짝
  var L = null, centers = null;   // GTX 입구·환승 0번 지도 (처음 누를 때 data/centers.json 을 받는다)

  function colors() {
    var cs = getComputedStyle(document.documentElement), v = function (k) { return cs.getPropertyValue(k).trim(); };
    var rgb = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); };
    var step = [1, 2, 3, 4, 5, 6, 7].map(function (i) { return rgb(v('--s' + i)); });
    C = { step: step, off: rgb(v('--off')), wait: rgb(v('--wait')), g1: rgb(v('--g1')), g2: rgb(v('--g2')), text: v('--text'), bg: v('--bg'), name: v('--name'), namebg: v('--namebg'), river: v('--river') };
    C.land = { zone: ['--z1', '--z2', '--z3'].map(v), grade: ['--c1', '--c2', '--c3', '--c4'].map(v), road: ['--w1', '--w2', '--w3', '--w4'].map(v), stage: ['--r1', '--r2', '--r3', '--r4', '--r5', '--r6'].map(v), wide: v('--r1') }; C.mix = ['--z3', '--s3', '--z2', '--d3'].map(function (k) { return rgb(v(k)); }); C.duel = ['--d1', '--d2', '--d3', '--d4', '--d5'].map(function (k) { return rgb(v(k)); });
    lut();
  }
  function bucket(t) { for (var i = 0; i < 6; i++) if (t <= LIM[i]) return i; return 6; }

  /* ---------- 자료 ---------- */
  var seoulApts = 0;
  // 받는 중인 것을 또 부르면 같이 기다린다 (미리 받는 사이에 누르면 두 번 받던 것)
  var going = new Map();
  function once(k, f) { if (!going.has(k)) { var p = f(), end = function () { going.delete(k); }; going.set(k, p); p.then(end, end); } return going.get(k); }
  function get(u, kind) { return once(u, function () { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r[kind || 'json'](); }); }); }
  function load() {
    return Promise.all([get('data/lines.geojson'), get('data/stations.geojson'), get('data/transfer-times.json'), get('data/headways.json'),
      get('data/walk-cells.json'), get('data/walk-cells.bin', 'arrayBuffer'), get('data/walk-apts.json'),
      get('data/pair.json').catch(function (e) { if (window.console) console.warn(e); return null; })]).then(function (d) {   // 짝 자료는 못 받아도 나머지는 그대로
      if (d[7] && window.HomePair) pair = HomePair.create(d[7]);
      RouteFinder.buildGraph(d[0].features, d[1].features); RouteFinder.loadTransfers(d[2]); RouteFinder.loadHeadways(d[3]);
      raw = { RF: RouteFinder, lines: d[0].features, stops: new Map(d[1].features.map(function (f) { return [f.properties.id, f.properties.lines || []]; })), doc: d[4], bin: new Uint8Array(d[5]) }; W = WalkTime.create(raw);
      geo = new Map(d[1].features.map(function (f) { return [f.properties.id, f]; }));
      apts = d[6].apts; apts.forEach(function (a, i) { years.set(a[0], d[6].years[i]); }); seoulApts = apts.length; dests = destList(d[0].features, d[1].features);
      box = W.box; SV = W.view; home0();
      off = document.createElement('canvas'); off.width = box.w; off.height = box.h; ox = off.getContext('2d'); img = ox.createImageData(box.w, box.h);
    });
  }
  // 경기도는 서울을 먼저 보여 준 뒤 이어 받는다. 서울 칸·역 차례 번호는 그대로라 고른 곳은 안 바뀐다
  function loadMore() {
    return Promise.all([get('data/walk-gg.json'), get('data/walk-gg.bin', 'arrayBuffer'), get('data/walk-apts-gg.json').catch(function (e) { if (window.console) console.warn(e); return null; })]).then(function (d) {
      if (d[2]) { apts = apts.concat(d[2].apts); d[2].apts.forEach(function (a, i) { years.set(a[0], d[2].years[i]); }); } places.clear();
      raw.more = { doc: d[0], bin: new Uint8Array(d[1]) }; W = WalkTime.create(raw); if (centers) L = HomeLayers.create(W, centers); tables.clear(); bus.made = {}; if (car.made) buildCar(); inSeoul.v = null; borders();
      if (view.from) { fresh(); paint(); }   // 번지던 색은 옛 칸 수로 셈한 것이다. 멈추고 새 칸 수로 다시 채운다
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
  function rail(when, pick) {
    pick = pick || S.pick; var hold = pick === 'to' ? S.home : S.dest, k = pick + hold.key + when, t = tables.get(k);
    if (!t) { t = pick === 'to' ? W.from(hold.place, when) : W.to(hold.place, when); if (tables.size > 12) tables.clear(); tables.set(k, t); }
    return t;
  }
  function table(when, pick) {   // 버스를 넣었으면 전철만 표에 버스가 든 길을 더한 것
    var base = rail(when, pick); if (!S.bus) return base;
    if (!base.bus) base.bus = {}; return base.bus[S.bus] || (base.bus[S.bus] = buses().make(base));
  }
  // 칸마다의 분은 지도를 칠할 때만 만든다
  function filled(when) { if (S.car) { var c = carTable(when); return { min: c ? c.min || (c.min = car.made.fill(c)) : new Uint8Array(W.n).fill(NONE) }; } var t = table(when), b = rail(when); if (!b.min) b.min = W.fill(b); if (S.bus && !t.min) t.min = buses().fill(t, b.min); return t; }
  function buses() { return bus.made[S.bus] || (bus.made[S.bus] = BusTime.create({ W: W, stops: bus.stops, sets: bus.sets.slice(0, S.bus) })); }
  function buildCar() { car.made = CarTime.create({ doc: car.doc, bin: car.bin, W: W }); car.tables.clear(); }
  function getCar() {
    if (car.made) return Promise.resolve(); if (car.wait) return car.wait;
    var code = window.CarTime ? null : script('js/car-time.js');
    return car.wait = Promise.all([get('data/car-road.json'), get('data/car-road.bin', 'arrayBuffer'), code]).then(function (d) { car.doc = d[0]; car.bin = d[1]; buildCar(); car.wait = null; }).catch(function (e) { car.wait = null; throw e; });
  }
  // 차를 타는 칸 (서울 밖이면 -1)
  function spot(o) { if (o.cc === undefined || o.cn !== W.n) { o.cn = W.n; o.cc = W.near(o.x, o.y, 5); } return o.cc < W.seoul ? o.cc : -1; }
  function carTable(when, pick, slot) {
    pick = pick || S.pick; slot = slot || S.car; var c = spot(pick === 'to' ? S.home : S.dest); if (c < 0 || !car.made) return null; var k = [pick, c, slot, when].join('|'), t = car.tables.get(k);
    if (!t) { if (car.tables.size > 16) car.tables.clear(); car.tables.set(k, t = car.made[pick === 'to' ? 'from' : 'to'](c, slot - 1, when === 'then')); } return t;
  }
  // 차로 잴 수 없는 카드·곳이면 차를 끈다. 「몇 분」 화면만은 그대로 두고 까닭을 적는다
  function carFit(t) { if (t.car && (['time', 'gu', 'wave'].indexOf(t.kind) < 0 || (t.kind !== 'time' || t.card) && (spot(t.home) < 0 || spot(t.dest) < 0))) t.car = 0; return t; }
  function carMin(when, slot) { var q = spot(S.pick === 'to' ? S.dest : S.home), t = carTable(when, null, slot); return t && q >= 0 ? car.made.min(t, q) : null; }
  function busReady(lv) { return !!(window.BusTime && bus.stops && bus.sets[0] && (lv < 2 || bus.sets[1])); }
  function getBus(lv) {
    var code = window.BusTime ? null : script('js/bus-time.js');
    var set = function (i, f) { return bus.sets[i] || i >= lv ? null : Promise.all([get('data/' + f + '.json'), get('data/' + f + '.bin', 'arrayBuffer')]).then(function (d) { bus.sets[i] = { doc: d[0], bin: d[1] }; }); };
    if (!bus.names) { bus.names = []; get('data/bus-names.json').then(function (d) { bus.names = d; if (!turning && (S.bus || S.kind === 'lines')) show(true); }).catch(function () { bus.names = null; }); }
    return Promise.all([code, bus.stops ? null : get('data/bus-stops.bin', 'arrayBuffer').then(function (d) { bus.stops = d; }), set(0, 'bus-main'), set(1, 'bus-town')]);
  }

  function layers() { return L ? Promise.resolve() : get('data/centers.json').then(function (d) { centers = d; L = HomeLayers.create(W, d); }); }
  // 칸마다의 값: 걸리는 분 | GTX 입구까지 걷는 분 | 안 갈아타는 도심 수
  function getLand() {
    if (land) return Promise.resolve(); var code = window.HomeLand ? null : script('js/home-land.js');
    return Promise.all([get('data/land-zone.json'), get('data/land-road.json'), get('data/land-redev.json'), code]).then(function (d) { land = HomeLand.create({ zone: d[0], road: d[1], redev: d[2] }); });
  }
  function grid(when) { return S.kind === 'lines' ? stopsAt().B.paint(ridden()) : S.kind === 'insight' ? insight.fill(W.n, W.seoul, W.dong) : S.kind === 'score' ? score.fill(W.n, when === 'then') : S.kind === 'gu' ? HomeTowns.paint(towns(when), guNames(), W.n) : S.kind === 'wave' ? flow(when) : S.kind === 'duel' ? sides(when) : S.kind === 'land' ? new Uint8Array(W.n).fill(NONE) : S.kind === 'time' ? filled(when).min : L.maps(when)[S.kind]; }
  // 색 단계: [위 끝 값, 색 번호]. 환승 0번은 많을수록 진하다
  var STEP = { gate: [[5, 1], [10, 2], [15, 3], [20, 5], [30, 7]], zero: [[0, 7], [1, 5], [2, 3], [3, 1]], land: [[255, 7]] };
  var timed = function () { return S.kind === 'time' || S.kind === 'gu' || S.kind === 'lines'; };   // 색이 분인 지도
  var tone = function (kind, v) { return kind === 'time' || kind === 'gu' || kind === 'lines' ? bucket(v) + 1 : STEP[kind].concat([[Infinity, 7]]).find(function (s) { return v <= s[0]; })[1]; };
  function lut() {
    if (S.kind === 'insight') { C.lut = []; for (var n = 0; n < 256; n++) C.lut.push(C.mix[n - 1] || C.off); return; }
    if (S.kind === 'score') { C.lut = []; for (var m = 0; m < 256; m++) { var q = MARKS.find(function (r) { return m <= r[0]; }); C.lut.push(q ? C.step[q[1] - 1] : C.off); } return; }
    if (S.kind === 'wave') { C.lut = []; for (var u = 0; u < 256; u++) C.lut.push(u <= +S.sub ? C.step[bucket(u)] : C.wait); return; }
    if (S.kind === 'duel') { C.lut = []; for (var j = 0; j < 256; j++) C.lut.push(C.duel[j] || C.wait); return; }
    C.lut = []; for (var i = 0; i < 256; i++) C.lut.push(i === NONE || (!timed() && i > STEP[S.kind][STEP[S.kind].length - 1][0]) ? C.off : C.step[tone(S.kind, i) - 1]);
  }

  /* ---------- 그리기 ---------- */
  function paint() {
    var a = view.from, b = view.to, m = view.mix, D = img.data;
    for (var i = 0; i < W.n; i++) {
      var p = ((W.y[i] - box.y) * box.w + W.x[i] - box.x) * 4, u = C.lut[a[i]], q = u;
      if (view.wave < 99 && a[i] !== NONE && a[i] > view.wave) q = C.wait;
      else if (m > 0 && b) {
        var g = S.kind !== 'time' || a[i] === NONE || b[i] === NONE ? 0 : a[i] - b[i], z = S.kind === 'wave' ? (a[i] > +S.sub && b[i] <= +S.sub ? C.duel[4] : C.lut[Math.min(a[i], b[i])]) : g >= 10 ? C.g2 : g >= 3 ? C.g1 : C.lut[b[i]];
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
    if (S.kind === 'land' && land) land.draw(x, S.sub, k, (0.5 - box.x - cam.x) * k, (0.5 - box.y - cam.y) * k, C.land);
    names(x, k, w); if (view.wave >= 99) { way(x, k); found(x, k); }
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
    ['pin', 'foe', 'on', 'goal'].forEach(function (id) {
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
    ['pin', 'on', 'goal', 'foe'].forEach(function (id) { if (marks[id]) { var p = px(marks[id], k); $(id).style.left = p[0] + 'px'; $(id).style.top = p[1] + 'px'; } });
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
    var m = $('map'), w = m.clientWidth, h = m.clientHeight, k = scale(), P = [S.home, S.dest].concat(S.kind === 'duel' ? S.vs : []), ok = P.every(function (o) { var p = px([o.x, o.y], k); return p[0] > 14 && p[1] > 14 && p[0] < w - 14 && p[1] < h - 14; });
    if (ok) return; var ext = function (f, k) { return f.apply(null, P.map(function (o) { return o[k]; })); }, x0 = ext(Math.min, 'x'), x1 = ext(Math.max, 'x'), y0 = ext(Math.min, 'y'), y1 = ext(Math.max, 'y');
    var z = Math.min(cam.z, SV.w / Math.max(20, (x1 - x0) * 1.35), SV.h / Math.max(20, (y1 - y0) * 1.35)); glideTo((x0 + x1) / 2 - box.x - SV.w / z / 2, (y0 + y1) / 2 - box.y - SV.h / z / 2, z);
  }

  // 비슷한 단지 목록에 뜬 자리: 번호가 적힌 점
  function found(x, k) {
    spotsOf.forEach(function (o, i) { var p = px(o, k); x.beginPath(); x.arc(p[0], p[1], 9, 0, 7); x.fillStyle = C.bg; x.fill(); x.lineWidth = 2; x.strokeStyle = C.text; x.stroke(); x.font = font(12, 700); x.fillStyle = C.text; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(i + 1), p[0], p[1] + 0.5); });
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
  function point(id, q, text, hide) { if (id === 'pin' && demo()) text = '예: ' + text; marks[id] = hide ? null : q; $(id).hidden = !!hide; if (!hide) $(id).firstElementChild.textContent = text; }
  function pins() { ['goal', 'on', 'foe', 'pin'].forEach(pin1); untangle(); }
  function pin1(id) {
    var e = $(id); if (!marks[id]) return;
    var w = $('map').clientWidth, p = px(marks[id], scale()), s = e.firstElementChild;
    e.style.left = p[0] + 'px'; e.style.top = p[1] + 'px';
    e.classList.remove('low', 'high'); e.classList.toggle('flip', p[0] + 16 + s.offsetWidth > w);
  }
  // 이름표 셋이 겹치면 아래쪽 점의 이름표를 점 밑으로 내리고, 그래도 겹치면 타는 역 이름표를 감춘다
  function untangle() {
    var hit = function (a, b) { a = $(a); b = $(b); if (a.hidden || b.hidden) return false; var p = a.firstElementChild.getBoundingClientRect(), q = b.firstElementChild.getBoundingClientRect(); return p.width && q.width && p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom; };
    // 이름표끼리만이 아니라 남의 점을 가리는 것도 겹친 것
    var over = function (a, b) { if (hit(a, b)) return true; return [[a, b], [b, a]].some(function (o) { var t = $(o[0]), z = $(o[1]); if (t.hidden || z.hidden) return false; var r = t.firstElementChild.getBoundingClientRect(), q = z.getBoundingClientRect(); return r.width && q.left + 8 > r.left && q.left - 8 < r.right && q.top + 8 > r.top && q.top - 8 < r.bottom; }); };
    $('on').firstElementChild.style.display = '';
    if (!$('foe').hidden) { seat(['pin', 'foe', 'goal']); return; }
    if (over('pin', 'goal')) { var lower = S.home.y > S.dest.y ? 'pin' : 'goal'; $(lower).classList.add('low'); }
    ['pin', 'goal'].forEach(function (id) { if (!over('foe', id)) return; var under = marks.foe[1] > marks[id][1] ? 'foe' : id; $(under).classList.add('low'); if (hit('foe', id)) $(under === 'foe' ? id : 'foe').classList.remove('low'); });
    if (hit('on', 'pin') || hit('on', 'goal')) $('on').classList.add('low');
    if (hit('on', 'pin') || hit('on', 'goal')) $('on').firstElementChild.style.display = 'none';
  }
  // 이름표마다 자리 여섯(오른쪽·왼쪽·아래·위) 가운데, 점과 이름표를 가장 덜 가리는 짝을 고른다
  var SIDES = ['', 'flip', 'low', 'low flip', 'high', 'high flip'];
  function seat(ids) {
    var k = scale(), w = $('map').clientWidth, h = $('map').clientHeight, best = null, min = Infinity;
    var P = ids.map(function (id) { var s = $(id).firstElementChild; return { p: px(marks[id], k), w: s.offsetWidth, h: s.offsetHeight }; });
    var rect = function (o, j) { var up = j > 3, low = j === 2 || j === 3, left = j % 2, x = j < 2 ? (left ? o.p[0] - 12 - o.w : o.p[0] + 12) : left ? o.p[0] + 6 - o.w : o.p[0] - 6, y = up ? o.p[1] - 9 - o.h : low ? o.p[1] + 9 : o.p[1] - 11; return [x, y, x + o.w, y + o.h]; };
    var both = function (a, b) { return Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])); };
    var dot = P.map(function (o) { return [o.p[0] - 10, o.p[1] - 10, o.p[0] + 10, o.p[1] + 10]; });
    for (var n = 0; n < Math.pow(6, ids.length); n++) {
      var J = ids.map(function (_, i) { return Math.floor(n / Math.pow(6, i)) % 6; }), R = J.map(function (j, i) { return rect(P[i], j); }), c = 0;
      R.forEach(function (r, i) {
        c += J[i] * 0.5 + (r[2] - r[0]) * (r[3] - r[1]) - both(r, [0, 0, w, h]);
        dot.forEach(function (d, q) { if (q !== i) c += both(r, d) * 4; }); for (var q = 0; q < i; q++) c += both(r, R[q]) * 2;
      });
      if (c < min) { min = c; best = J; }
    }
    ids.forEach(function (id, i) { ['flip', 'low', 'high'].forEach(function (x) { $(id).classList.toggle(x, SIDES[best[i]].split(' ').indexOf(x) >= 0); }); });
  }
  function size() {
    size.w = window.innerWidth;
    var wide = window.innerWidth >= 900, m = $('map'), box2 = $('mapbox'); box2.style.width = '';
    if (wide) { var room = box2.parentElement.clientWidth - 40 - 380 - 40, h = window.innerHeight - document.querySelector('header.top').offsetHeight - 34 - 72; box2.style.width = Math.max(420, Math.min(room, h * SV.w / SV.h)) + 'px'; }
    m.style.height = m.clientWidth * SV.h / SV.w + 'px'; $('c').style.height = m.style.height;
  }
  function fitInput(e) {
    var x = fitInput.x || (fitInput.x = document.createElement('canvas').getContext('2d')), cs = getComputedStyle(e), room = e.closest('.say').clientWidth - 40 - (e.id === 'home' ? $('gate').offsetWidth + 8 : 60);
    x.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    e.style.width = Math.min(room, Math.ceil(x.measureText(e.value || e.placeholder || ' ').width) + 23) + 'px';
  }

  /* ---------- 상태 → 화면 ---------- */
  function add(box, cls, parts) {
    var d = document.createElement('div'); if (cls) d.className = cls;
    parts.forEach(function (t, i) { if (i % 2) { var s = document.createElement('strong'); s.textContent = t; d.append(s); } else d.append(t); }); box.append(d);
  }
  // 버스 단계를 잠깐 바꿔 셈한다 (0 = 전철만)
  function withBus(lv, f) { var b = S.bus, c = S.car; S.bus = lv; S.car = 0; try { return f(); } finally { S.bus = b; S.car = c; } }
  function answer(when) { if (S.car) { var m = carMin(when, S.car); return m == null ? null : { min: m, walk: 0, ride: m, walk2: 0, car: true }; } var q = (S.pick === 'to' ? S.dest : S.home).place; return S.bus ? buses().meet(table(when), q) : W.meet(table(when), q); }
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
        var p = railLeg(g, rail(S.when)), tf = p ? p.legs.length - 1 : 0, ids = p ? p.path : [g.a || W.ids(g.ai)[0], g.b || W.ids(g.bi)[0]];
        pts = ids.map(xy); name = stn(ids[0]); ride = ['전철 ', g.min + '분', tf > 0 ? ' · ' + tf + '번 갈아탐' : '']; last = pts[pts.length - 1];
      }
      add(how, '', walk > 0 ? [name + '까지 걸어서 ', walk + '분', ', ' + ride[0], ride[1], ride[2] || ''] : [name + '에서 ' + ride[0], ride[1], ride[2] || '']);
      to(pts[0]); segs.push({ k: g.k, pts: pts }); at = last; walk = 0; if (!first) first = { q: pts[0], name: g.k === 'bus' ? (bus.names && bus.names[g.from] || '정류장') : name };
    });
    if (walk > 0) add(how, '', ['내려서 걸어서 ', walk + '분']); if (!W.meet(rail(S.when), (S.pick === 'to' ? S.dest : S.home).place)) add(how, '', ['전철만으로는 갈 수 없습니다']); if (S.dest.place.ends) to([S.dest.x, S.dest.y]);
    route = { segs: segs, solo: true, pts: segs.reduce(function (a, s) { return a.concat(s.pts); }, []), path: [], legs: [], turn: [], first: first };
  }
  var SLOT = ['', '아침 7~9시', '낮 1~4시', '저녁 6~8시'];
  function byWhat() { return (S.car ? '차로' : S.bus ? '전철과 버스로' : '전철로') + (S.when === 'then' ? ', 2031년' : '') + ' (' + (S.car ? SLOT[S.car] : '출근 시간') + ')'; }
  // 차: 하루 세 때의 분. 누르면 지도도 그때로 바뀐다
  function carRows(r, how) {
    var t = carTable(S.when), q = t && car.made.path(t, spot(S.pick === 'to' ? S.dest : S.home)), u = $('rows'), ul = document.createElement('ul'); u.hidden = false; ul.className = 'places hours'; u.append(ul);
    if (q && q.pts.length > 1) route = { pts: q.pts, turn: [], path: [''], car: true };
    var rail0 = withBus(0, function () { return answer(S.when); });
    if (rail0) { var d = rail0.min - r.min; add(how, d > 0 ? 'up' : '', [(S.car > 1 ? '아침 전철' : '전철') + (d ? '보다 ' + Math.abs(d) + '분 ' + (d > 0 ? '빠름' : '늦음') : '과 같음')]); }
    if (S.when === 'then' && q && q.tunnel) add(how, '', ['동부간선 지하도로로 감']); add(how, '', ['주차하는 시간은 빠짐']);
    [1, 2, 3].forEach(function (i) { var li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), v = document.createElement('span'); b.type = 'button'; b.setAttribute('aria-pressed', String(S.car === i)); s.textContent = SLOT[i]; v.textContent = carMin(S.when, i) + '분'; b.append(s, v); li.append(b); ul.append(li); b.addEventListener('click', function () { if (S.car !== i) go(['', 'morn', 'noon', 'eve'][i]); }); });
  }
  function show(keep) {   // keep = 질문은 그대로 두고 화면만
    $('num').classList.remove('long'); $('rows').hidden = true; $('rows').textContent = ''; spotsOf = []; if (keep !== true) { crumbs(); ask(); }
    showPast(); if (S.kind !== 'duel') point('foe', [0, 0], '', true);
    if (S.kind === 'duel') { showDuel(); return; }
    if (S.kind === 'gu') { showGu(); return; }
    if (S.kind === 'wave') { showWave(); return; }
    if (S.kind === 'score') { showScore(); return; }
    if (S.kind === 'insight') { showInsight(); return; }
    if (S.kind === 'lines') { showLines(); return; }
    if (S.kind === 'land') { showLand(); return; }
    if (S.kind !== 'time') { showLayer(); return; }
    var r = answer(S.when), now = S.when === 'now' ? r : answer('now'), how = $('how'), big = $('big'), H = S.home, D = S.dest, sn = '';
    var stn = function (id) { return geo.get(id).properties.name_ko.replace(/역$/, '') + '역'; };
    $('cap').textContent = (demo() ? '예: ' + H.name + '에서 ' : '') + D.label + '까지 ' + byWhat();
    how.textContent = ''; $('num').classList.toggle('none', !r); big.textContent = ''; route = null;
    if (!r && S.car) { big.style.color = ''; big.textContent = spot(S.home) < 0 && S.home.apt && apts.indexOf(S.home.apt) < seoulApts && spot(S.dest) >= 0 ? '이 단지는 아직 차 시간을 재지 못했습니다' : spot(S.home) < 0 || spot(S.dest) < 0 ? '차 시간은 아직 서울 안끼리만 셉니다' : '차로 가는 길을 찾지 못했습니다'; }
    else if (!r) {
      var a1 = W.served(H.place, S.when), a2 = W.served(D.place, S.when), later = S.when === 'now' ? answer('then') : null; big.style.color = '';
      big.textContent = S.bus ? '전철이나 버스로 가는 길을 찾지 못했습니다' : a1 && a2 ? '두 곳을 잇는 전철이 없습니다' : (a1 ? '가는 곳에서' : a2 ? '우리 집에서' : '두 곳 모두') + ' 걸어서 30분 안에 다니는 역이 없습니다';
      if (later) add(how, 'up', ['2031년에는 ' + later.min + '분']);
    }
    else {
      var u = document.createElement('i'); u.textContent = '분'; big.append(String(r.min), u); big.style.color = 'var(--t' + (bucket(r.min) + 1) + ')';
      if (r.car) { if (!S.card) carRows(r, how); }
      else if (r.bus) busLines(r, how, stn);
      else if (r.foot) add(how, '', ['가까워서 걸어서 ', r.walk + '분']);
      else {
        route = W.path(rail(S.when), r); sn = stn(route ? route.path[0] : r.from.ids[0]);
        if (r.walk > 0 || H.place.ends) add(how, '', [sn + '까지 걸어서 ', r.walk + '분']);
        var tf = route ? Math.max(0, route.legs.length - 1) : 0;
        if (r.ride > 0) add(how, '', ['전철로 ', r.ride + '분', tf > 0 ? ' · ' + tf + '번 갈아탐' : '']);
        if (r.walk2 > 0) add(how, '', [(r.ride > 0 ? stn(route ? route.path[route.path.length - 1] : r.to.ids[0]) + '에서' : '거기서') + ' 걸어서 ', r.walk2 + '분']);
      }
      if (S.bus && !r.bus && !r.foot) add(how, '', ['버스를 타도 더 빠르지 않습니다']);
      if (S.bus && r.bus) { var only = W.meet(rail(S.when), (S.pick === 'to' ? D : H).place); if (only && only.min > r.min) add(how, 'up', ['전철만 탈 때보다 ' + (only.min - r.min) + '분 빠름']); }
      if (S.when === 'then' && now && now.min > r.min) add(how, 'up', [HomePair.faster(newLine(r, rail('then')), now.min, r.min)]);
      if (S.when === 'then' && now && now.min < r.min) add(how, '', ['지금보다 ' + (r.min - now.min) + '분 늦어짐']);
      if (route && !route.segs && !route.car) {
        var at = new Map(route.path.map(function (id, i) { return [id, i]; }));
        route.pts = route.path.map(function (id) { var c = geo.get(id).geometry.coordinates; return W.toCell(c[0], c[1]); });
        route.turn = route.legs.slice(1).map(function (l) { return at.get(l.from); }).filter(function (i) { return i > 0; });
        if (D.place.ends) route.turn.push(route.pts.length - 1);
      }
    }
    if (S.card) sheet(r);
    heads();
    $('basis').textContent = ['정문을 찾지 못해 단지 가운데에서 쟀습니다. 걷기', '정문에서 잰 걷기', '정문은 주소로 짐작한 자리라 실제 문과 조금 다를 수 있습니다. 걷기', (H.mid ? '동네 가운데에서 잰 걷기' : '짚은 곳에서 잰 걷기'), ''][H.apt ? H.apt[5] : H.ids ? 4 : 3] + (H.ids ? '' : '에 ') + (S.bus ? '출근 시간 전철과 버스(기다리는 시간도 넣음)' : '출근 시간 전철(역에서 열차를 기다리는 시간도 넣음)') + (H.ids ? '으로 잰 추정값입니다. 역까지 걷는 시간은 없습니다.' : '을 더한 추정값입니다.') + ([H, D].some(function (o) { return o.cell != null && W.bare[o.cell]; }) ? ' 건물이 없는 땅이라 걷는 시간은 어림입니다.' : '') + (r && r.foot ? ' 두 곳이 가까워 걷는 길은 어림한 값입니다.' : '');
    $('means').textContent = S.pick === 'to' ? '색 = 우리 집에서 그곳까지 걸리는 시간' : '색 = 그곳에서 ' + D.label + '까지 걸리는 시간';
    if (S.car) $('basis').textContent = '집과 가는 곳에서 가장 가까운 찻길까지, 그리고 찻길로 달리는 시간을 더한 추정값입니다.';
    point('goal', [D.x, D.y], D.label); if (route && route.first) point('on', route.first.q, route.first.name); else point('on', route ? route.pts[0] : [0, 0], sn, !route || route.path.length < 2); point('pin', [H.x, H.y], H.name);
    pins(); place();
    var u2 = $('rule').querySelector('u'); u2.style.display = r ? '' : 'none'; if (r) u2.style.left = Math.min(r.min, TOP) / TOP * 100 + '%';
    $('c').setAttribute('aria-label', '서울·경기 100미터 칸 지도, ' + $('means').textContent + ', ' + (S.when === 'now' ? '지금' : '2031년'));
    diff(); paint();
  }
  /* ---------- 그때 이 집: 2016년에 값이 같던 집, 지금은? (회장 결정 12-25: 몇 분 답 바로 아래, 누르지 않아도 보이게. 짝이 없는 집은 있는 것만) ---------- */
  var SEND = navigator.share ? '친구에게 보내기' : '주소 복사해서 보내기';
  function cardOn() { return S.kind === 'time' && !S.card && !!S.home.apt; }   // 카드가 뜨나. 짝이 없으면 지금 집값과 「GTX가 열리면」만, 집값도 없으면 「GTX가 열리면」만 (12-25 점검: 말없이 사라지지 않게)
  function pastOn() { return !!pair && cardOn() && pair.sizes(S.home.apt[0]).length > 0; }
  function solo() { return pair && cardOn() && !pastOn() ? pair.solo(S.home.apt[0]) : null; }
  function setPair(id, g, i) { if (g == null) g = pair.best(id); if (g != null) chosen = { id: id, g: g, i: Math.max(0, Math.floor(i) || 0) % pair.turns(g) }; }
  // 주소의 크기(a)와 짝(n)으로. 그 집에 없는 값이면 처음 것으로
  function readPair(search, h) {
    if (!pair || !h.apt || !pair.sizes(h.apt[0]).length) return; var q = new URLSearchParams(search), id = h.apt[0], n = +q.get('n') || 0, g = q.get('a') ? pair.sizes(id).find(function (x) { return pair.info(x).area === +q.get('a'); }) : pair.best(id);
    if (g == null || !(n > 0 && n < pair.turns(g))) n = 0; setPair(id, g, n);
  }
  function picked() { var id = S.home.apt[0]; if (chosen.id !== id) setPair(id, null, 0); return chosen; }
  function extra() { if (!pastOn()) return ''; var c = picked(); return (c.g === pair.best(c.id) ? '' : '&a=' + pair.info(c.g).area) + (c.i ? '&n=' + c.i : ''); }   // 고른 크기와 짝: 처음 것이면 안 적는다
  function dongName(a) { return a[1].indexOf(a[3]) === 0 ? a[1] : a[3] + ' ' + a[1]; }   // 「창동 쌍용」
  function pastHomes() { var c = picked(), own = pair.info(c.g); return [Object.assign(own, { me: true, name: demo() ? dongName(S.home.apt) + ' (예)' : '우리 집' })].concat(pair.pick(c.g, c.i).map(function (g) { var o = pair.info(g), a = apts.find(function (x) { return x[0] === o.id; }); o.apt = a; o.short = label(a); o.name = dongName(a) + (Math.abs(o.area - own.area) > 1 ? ' ' + o.area + '㎡' : ''); return o; })); }
  function pastSay() { if (!pastOn()) return ''; var P = pastHomes(); return '\n2016년에 값이 같던 집(전용 ' + P[0].area + '㎡), 지금은? ' + P.map(function (o) { return (o.me ? dongName(S.home.apt) : o.name) + ' ' + HomePair.won(o.now); }).join(' · ') + '\n' + HomePair.regret(P[1].name, P[1].now, P[0].now).join(''); }
  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function showPast() {
    var box = $('past'), on = cardOn(), my = ++showPast.my, at = box.contains(document.activeElement) ? document.activeElement.dataset.a ? '[data-a="' + document.activeElement.dataset.a + '"]' : '.pa-next' : '', one = solo(), two = pastOn(); clearTimeout(showPast.wait);
    (on ? $('sendin') : $('sendout')).append($('send')); box.hidden = $('sendin').hidden = !on; $('etc').hidden = !two && !one; $('match').hidden = !two; box.textContent = ''; if (!on) return;
    var id = S.home.apt[0], P = two ? pastHomes() : [{ me: true, name: demo() ? dongName(S.home.apt) + ' (예)' : '우리 집' }];
    if (showPast.id !== id) { if (showPast.id) $('etc').open = false; showPast.id = id; }   // 집이 바뀌면 「더 보기」는 접는다
    if (two) then2(box, P);
    else if (one) {
      box.append(make('p', 'pa-k', '그때'), make('h2', '', '그때 같은 값이던 짝을 못 찾았습니다')); var pr = make('p', 'pa-if', dongName(S.home.apt) + ' ' + Math.round(one.area) + '㎡, ' + (one.ym ? '가장 최근 거래' : '지금')); pr.append(make('b', '', HomePair.won(one.now))); box.append(pr);
      box.append(make('p', 'pa-note', one.ym ? '국토교통부 실거래가, ' + (2000 + Math.floor(one.ym / 100)) + '년 ' + one.ym % 100 + '월 거래 하나.' : '국토교통부 실거래가 평균(2026년 6~11월 거래 ' + one.deals + '건).'));
    }
    var after = make('div', 'pa-after' + (two || one ? '' : ' first')), h = make('h2', '', S.car ? '동부간선 지하도로가 열리면' : 'GTX가 열리면'), out = make('div', 'pa-soon'); out.append(make('p', 'pa-same', '세는 중입니다.')); after.append(make('p', 'pa-k', '앞으로'), h, out); box.append(after);
    var outside = S.car && (spot(S.dest) < 0 || apts.indexOf(S.home.apt) >= seoulApts); if (outside) out.firstChild.textContent = '차 시간은 아직 서울 안끼리만 셉니다.';
    after.append(make('p', 'pa-note', '2031년에 계획대로 열렸을 때의 추정. 값이 오르거나 내린다는 뜻이 아닙니다.'));
    // 분은 색이 다 번진 뒤 한 집씩 센다. 우리 집은 위의 큰 숫자와 같은 셈, 나머지는 가는 곳을 붙잡은 표 하나로
    var key = [S.dest.key, S.bus, S.car, W.n].join('|'), look = [S.dest.key, S.bus, S.car].join('|'), k = 0, tell = function () {
      var r = HomePair.soon(P.map(function (o) { return { me: o.me, name: o.short || o.name, a: o.a, b: o.b, line: o.line }; }), S.dest.label, S.car > 0); h.textContent = r.title; out.textContent = '';
      r.rows.forEach(function (o) { var d = make('div', 'pa-go' + (o.me ? ' me' : '')), s = make('span'); s.append(make('strong', '', o.text), make('small', '', o.sub)); d.append(s, make('b', '', o.min)); out.append(d); }); if (r.same) out.append(make('p', 'pa-same', r.same));
    }, step1 = function () {
      if (my !== showPast.my) return; var o = P[k], get2 = function (w) { if (o.me) { var m = answer(w); return { min: m ? m.min : null, line: w === 'then' ? newLine(m, rail(w)) : null }; } return memo('past', key + '|' + w + '|' + o.id, function () { var m = timer(w, true)(o.apt); return { min: m ? m.min : null, line: w === 'then' ? newLine(m, rail(w, 'from')) : null }; }); };
      try { var a = get2('now'), b = get2('then'); o.a = a.min; o.b = b.min; o.line = b.line; } catch (e) { o.a = o.b = null; if (window.console) console.warn(e); }
      if (++k < P.length) showPast.wait = setTimeout(step1, 12); else tell();
    };
    if (!outside) showPast.wait = setTimeout(step1, calm() || document.hidden || seenPast === look ? 0 : 780); seenPast = look;
    if (at && box.querySelector(at)) box.querySelector(at).focus({ preventScroll: true });
    $('ladder').href = 'ladder.html?gu=' + encodeURIComponent(S.home.apt[2]); openPrice();
  }
  // 「그때」 칸: 기울기 그림과 후회 한 줄. 더 오른 집을 크게, 덜 오른 집은 작은 한 줄로
  function then2(box, P) {
    var c = picked(), sizes = pair.sizes(c.id), own = P[0], again = function (f) { f(); save(); showPast(); };
    box.append(make('p', 'pa-k', '그때'), make('h2', '', '그때 같은 값이던 집, 지금은?'));
    var line = make('p', 'pa-size', dongName(S.home.apt) + ' 전용 '); box.append(line);
    if (sizes.length < 2) line.append(own.area + '㎡');
    else sizes.forEach(function (g) { var a = pair.info(g).area, b = make('button', '', a + '㎡'); b.type = 'button'; b.dataset.a = a; b.setAttribute('aria-pressed', String(g === c.g)); b.addEventListener('click', function () { if (g !== c.g) { again(function () { setPair(c.id, g, 0); }); track('우리 집 몇분', { 한일: '그때 이 집: 크기' }); } }); line.append(b); });
    slope(box, P); var g = HomePair.regret(P[1].name, P[1].now, own.now), big = make('p', 'pa-if' + (P[1].now > own.now ? ' up' : ''), g[0]), row = make('div', 'pa-row'); big.append(make('b', '', g[1])); box.append(big);
    if (P[2]) { var g2 = HomePair.regret(P[2].short, P[2].now, own.now), less = make('p', '', g2[0].replace('갔다면 지금', '갔다면')); less.append(make('span', 'pa-won', g2[1])); row.append(less); }
    if (pair.turns(c.g) > 1) { var nx = make('button', 'pa-next', '다른 짝'); nx.type = 'button'; nx.setAttribute('aria-label', '다른 짝 보기 (' + (c.i + 1) + '/' + pair.turns(c.g) + ')'); nx.addEventListener('click', function () { again(function () { setPair(c.id, c.g, c.i + 1); }); track('우리 집 몇분', { 한일: '그때 이 집: 다른 짝' }); }); row.append(nx); }
    if (row.firstChild) box.append(row); box.append(make('p', 'pa-note', '값은 국토교통부 실거래가 평균(지금 = 2026년 6~11월).'));
  }
  // 2031년 길에서 새로 타는 노선: { stn: 타는 역, name: 'GTX-C' } | null. GTX 를 타면 그것부터. 같은 열차로 이어 타 온 길이면 처음 탄 역
  function newLine(r, tb) {
    if (!r || r.foot || r.car) return null; if (!newLine.by) newLine.by = new Map(raw.lines.map(function (f) { return [f.properties.id, f.properties]; }));
    var best = null, nameOf = function (l) { var p = newLine.by.get(l.lineId); return p ? HomePair.shortLine(p.name_ko) : ''; }, root = function (n) { return n.replace(/ (연장|직결)$/, ''); };
    (r.bus ? r.legs.filter(function (g) { return g.k === 'rail'; }).map(function (g) { return railLeg(g, tb); }) : [W.path(tb, r)]).forEach(function (p) {
      if (p) p.legs.forEach(function (l, i) { var q = newLine.by.get(l.lineId), n = nameOf(l); if (!q || !q.status || q.status === 'open' || best && (/^GTX/.test(best.name) || !/^GTX/.test(n))) return; while (i > 0 && root(nameOf(p.legs[i - 1])) === root(n)) i--; best = { stn: geo.get(p.legs[i].from).properties.name_ko.replace(/역$/, '') + '역', name: n }; });
    });
    return best;
  }
  function railLeg(g, tb) { return W.path(tb, { from: { i: g.ai, ids: [g.a] }, to: { i: g.bi, ids: g.b ? [g.b] : W.ids(g.bi) }, floor: g.floor }); }
  // 갈아타는 횟수: 탄 것(버스와 전철)의 수에서 하나를 뺀 것
  function turns(r, w) {
    var n = function (p) { return p ? Math.max(1, p.legs.length) : 1; }; if (r.foot) return 0; if (!r.bus) return n(W.path(rail(w), r)) - 1;
    return Math.max(0, r.legs.reduce(function (s, g) { return s + (g.k === 'walk' ? 0 : g.k === 'bus' ? 1 : n(railLeg(g, rail(w)))); }, 0) - 1);
  }
  showPast.my = 0; var seenPast = '';
  // 단지 집값 (js/home-price.js): 「더 보기」를 펴거나 「이 단지는 어떤 곳?」을 열 때만 받는다
  var price = null;
  function getPrice() { return price ? Promise.resolve() : Promise.all([get('data/apt-price.json'), window.HomePrice ? null : script('js/home-price.js')]).then(function (d) { price = HomePrice.create(d[0]); }); }
  function showPrice(box, a) {
    var name = function (id) { var x = apts.find(function (q) { return q[0] === id; }); return x ? dongName(x) : ''; }, near = all().filter(function (o) { return o.a[2] === a[2] && o.a[3] === a[3] && o.a !== a; }).map(function (o) { return o.a[0]; }), k = null;
    var one = solo(), ar = pastOn() ? pair.info(picked().g).area : one ? one.area : 0, m = ar && price.of(a[0]).filter(function (x) { return Math.abs((one && one.ym ? x.size : x.area) - ar) <= 3; }).sort(function (x, y) { return Math.abs((one && one.ym ? x.size : x.area) - ar) - Math.abs((one && one.ym ? y.size : y.area) - ar); })[0]; if (m) k = m.kind;   // 카드에서 고른 크기 그대로
    return HomePrice.draw(box, { price: price, id: a[0], year: years.get(a[0]), kind: k, won: HomePair.won, nameOf: name, near: near, go: function (id) { track('우리 집 몇분', { 한일: '목록에서 고름' }); var h = aptAt(id), t = leave(snap(h.name.length > 9 ? h.name.slice(0, 8) + '…' : h.name)); t.card = null; t.home = h; step(t).then(function () { top2(); }); }, pick: function () { track('우리 집 몇분', { 한일: '단지 집값: 크기' }); } });
  }
  function openPrice() {
    var box = $('price'), now = function () { return !$('etc').open ? '' : pastOn() ? S.home.apt[0] + '|' + picked().g : solo() ? S.home.apt[0] + '|' : ''; }, id = now(); if (!id || box.dataset.id === id) return; box.dataset.id = ''; if (!price) box.textContent = '자료를 받는 중입니다.';
    getPrice().then(function () { var k = now(); if (!k || box.dataset.id === k) return; showPrice(box, S.home.apt); box.dataset.id = k; }).catch(function (e) { box.dataset.id = ''; box.textContent = '집값 자료를 받지 못했습니다. 접었다가 다시 펴 주세요.'; if (window.console) console.warn(e); });
  }
  // 기울기 그림: 왼쪽 2016년, 오른쪽 지금. 이름표는 글자 높이를 잰 뒤 안 겹치게 놓는다
  function slope(box, P) {
    var w = Math.min(box.clientWidth || 350, 400), x1 = P.some(function (o) { return o.old >= 1e5; }) ? 100 : 86, x2 = Math.round(w * 0.56), fig = make('div', 'pa-fig'), all2 = P.reduce(function (a, o) { return a.concat(o.old, o.now); }, []), lo = Math.min.apply(null, all2), hi = Math.max.apply(null, all2), wide = Math.max(0, lo * 0.35 - (hi - lo)) / 2, NS = 'http://www.w3.org/2000/svg';
    lo -= wide; hi += wide; fig.setAttribute('role', 'img'); fig.setAttribute('aria-label', P.map(function (o) { return o.name + ' 2016년 ' + HomePair.won(o.old) + ', 지금 ' + HomePair.won(o.now); }).join('. ')); fig.style.width = w + 'px'; box.append(fig);
    [['2016년', x1], ['지금', x2]].forEach(function (h) { var e = make('span', 'pa-h', h[0]); e.style.left = h[1] + 'px'; fig.append(e); });
    var R = P.map(function (o) { var e = make('span', 'pa-r' + (o.me ? ' me' : '')); e.append(make('em', '', o.name), make('b', '', HomePair.won(o.now))); if (o.few) e.append(make('small', '', '거래 ' + o.deals + '건뿐')); e.style.left = x2 + 14 + 'px'; e.style.width = w - x2 - 14 + 'px'; fig.append(e); return e; });
    var Lf = P.map(function (o) { var e = make('span', 'pa-l' + (o.me ? ' me' : ''), HomePair.won(o.old)); e.style.width = x1 - 14 + 'px'; fig.append(e); return e; });
    var tall = function (e) { return e.offsetHeight; }, rh = R.map(tall), lh = Lf.map(tall), top = 30, H = Math.max(230, top + rh.reduce(function (a, b) { return a + b + 8; }, 0)), y = function (v) { return hi === lo ? (top + H) / 2 : H - 26 - (v - lo) / (hi - lo) * (H - 26 - top - 24); };
    fig.style.height = H + 'px'; HomePair.place(P.map(function (o) { return y(o.now); }), rh, 8, top, H).forEach(function (t, i) { R[i].style.top = t + 'px'; }); HomePair.place(P.map(function (o) { return y(o.old); }), lh, 1, top, H).forEach(function (t, i) { Lf[i].style.top = t + 'px'; });
    var s = document.createElementNS(NS, 'svg'), draw = function (n, a, cls) { var e = document.createElementNS(NS, n); Object.keys(a).forEach(function (k) { e.setAttribute(k, a[k]); }); if (cls) e.setAttribute('class', cls); s.append(e); }; s.setAttribute('width', w); s.setAttribute('height', H); s.setAttribute('aria-hidden', 'true');
    [x1, x2].forEach(function (x) { draw('line', { x1: x, x2: x, y1: top - 4, y2: H }, 'ax'); });
    P.slice().reverse().forEach(function (o) { var c = o.me ? 'me' : ''; draw('line', { x1: x1, y1: y(o.old), x2: x2, y2: y(o.now) }, c + (o.few ? ' few' : '')); [[x1, o.old], [x2, o.now]].forEach(function (d) { draw('circle', { cx: d[0], cy: y(d[1]), r: o.me ? 6 : 4 }, c); }); });
    fig.prepend(s);
  }
  // 세 지도가 같이 쓰는 윗줄과 단추
  function heads() {
    var H = S.home, t = S.kind === 'time'; $('plan').hidden = S.when !== 'then' || S.car > 0 || S.kind === 'lines'; document.body.classList.toggle('still', S.kind === 'lines');
    var d0 = demo(); if (d0 && S.kind !== 'wave' && S.card !== 'reach' && $('cap').textContent.indexOf('예: ') !== 0) $('cap').textContent = '예: ' + H.name + ' · ' + $('cap').textContent;
    $('home').value = d0 ? '' : H.name; $('home').placeholder = d0 ? INVITE : ''; $('home').parentNode.classList.toggle('new', d0); $('dest').value = S.dest.label; var du = S.kind === 'duel', go1 = S.kind === 'gu' || S.kind === 'wave' || S.kind === 'score' || S.kind === 'insight' || S.kind === 'lines', solo = S.kind === 'score' || S.kind === 'insight'; $('tail').textContent = t || du || go1 && !solo ? '까지' : '하고 견주기'; $('vsl').hidden = !du; if (du) $('vs').value = S.vs.name;
    document.querySelectorAll('#seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.y === S.when)); });
    $('gate').textContent = d0 ? '' : !H.apt || !H.apt[5] ? '에서' : H.apt[5] === 1 ? ' 정문에서' : ' 정문 근처에서';   // 2 = 주소로 짐작한 자리 (회장 결정 12-25)
    document.querySelectorAll('#pick button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.p === S.pick)); if (b.dataset.p === 'to') b.textContent = t || go1 && !solo ? '가는 곳' : du ? '견줄 집' : '견줄 곳'; });
    busNote(['land', 'lines', 'insight', 'score'].indexOf(S.kind) >= 0 ? ' ' : '');
    document.body.classList.toggle('layer', !t); $('more').hidden = t || du || go1 || S.kind === 'land'; document.body.classList.toggle('land', S.kind === 'land' || S.kind === 'insight'); document.body.classList.toggle('duel', du || S.kind === 'wave'); $('offkey').parentNode.parentNode.style.display = S.kind === 'land' ? 'none' : ''; $('offkey').closest('details').classList.toggle('flat', S.kind === 'land'); $('offkey').textContent = S.kind === 'gu' ? '자료가 없는 곳' : S.kind === 'lines' ? '버스 한 번으로 못 가는 곳' : S.kind === 'insight' ? '견주지 않은 곳(서울 밖, 작고 거래가 적은 동)' : S.kind === 'score' ? '점수가 아직 없는 곳(서울 밖)' : du ? '두 집 다 닿지 못하는 곳' : t && S.car ? '차 시간이 아직 없는 곳(서울 밖)' : t && S.bus ? '전철로도 버스로도 닿지 못하는 곳' : S.kind === 'gate' ? '걸어서 30분 안에 GTX 입구가 없는 곳' : '걸어서 30분 안에 다니는 역이 없는 곳';
    fitInput($('home')); fitInput($('dest')); if (du) fitInput($('vs'));
  }
  /* ---------- 카드와 질문 ---------- */
  function crumbs() {
    var u = $('trail'); u.textContent = ''; u.hidden = trail.length < 2; if (u.hidden) return;
    trail.forEach(function (t, i) {
      var last = i === trail.length - 1, e = document.createElement(last ? 'b' : 'button'); e.textContent = t.name; if (i) { var g = document.createElement('i'); g.textContent = '›'; g.setAttribute('aria-hidden', 'true'); u.append(g); }
      if (last) e.setAttribute('aria-current', 'step'); else { e.type = 'button'; e.addEventListener('click', function () { back(i); }); } u.append(e);
    });
  }
  function fold() { $('other').hidden = $('asks2').hidden = true; $('asks2').textContent = ''; }
  function hush(text) { clearTimeout(ask.wait); ask.my++; var u = $('asks'); u.textContent = ''; var p = document.createElement('p'); p.textContent = text; u.prepend(p); fold(); }
  // 우리 집 말고 다른 단지들의 답: 가는 곳을 붙잡은 표 하나로 다 셈한다
  var placeOf = function (a) { var p = places.get(a[0]); if (!p) { p = W.aptPlace(a); p.c = W.near(a[6], a[7], 2); places.set(a[0], p); } return p; };
  function timer(when, whole) {   // whole = 분만이 아니라 답 전체
    if (S.car) { var ct = carTable(when, 'from'); return function (a) { var p = placeOf(a), c = p.car === undefined || p.carN !== W.n ? (p.carN = W.n, p.car = W.near(a[6], a[7], 5)) : p.car; var v = ct && c >= 0 && c < W.seoul ? car.made.min(ct, c) : null; return whole ? v == null ? null : { min: v, car: true } : v; }; }
    var t = table(when, 'from'), B = S.bus ? buses() : null, rough = null; if (B) { var b0 = rail(when, 'from'); if (!b0.min) b0.min = W.fill(b0); rough = t.min || (t.min = B.fill(t, b0.min)); }
    return function (a, cap) { var p = placeOf(a), r; if (rough && cap && p.c >= 0 && rough[p.c] > cap + 6 && !near200(rough, p.c, cap + 6)) return null; r = B ? B.meet(t, p) : W.meet(t, p); return whole ? r : r ? r.min : null; };
  }
  var all = function () { return all.n === apts.length ? all.v : (all.n = apts.length, all.v = apts.map(function (a, i) { return { a: a, y: years.get(a[0]) || 0, s: i < seoulApts }; })); };
  var stateKey = function () { return [S.home.key, S.dest.key, S.when, S.bus, S.car, S.pick, apts.length, W.n].join('|'); };
  function memo(name, k, f) { var m = memo[name] || (memo[name] = new Map()); if (!m.has(k)) { if (m.size > 20) m.clear(); m.set(k, f()); } return m.get(k); }
  // 정문이 옆 칸이면 정류장 10분 안에 들 수 있어 둘레 200m 칸까지 본 뒤에 뺀다
  function near200(rough, c, cap) { for (var v = -2; v <= 2; v++) for (var u = -2; u <= 2; u++) { var q = W.at(W.x[c] + u, W.y[c] + v); if (q >= 0 && rough[q] <= cap) return true; } return false; }
  function likes() { return memo('like', stateKey(), function () { if (!S.home.apt) return []; var t = timer(S.when), me = all().find(function (o) { return o.a === S.home.apt; }), r = answer(S.when); return HomeAsks.similar(all(), me, r ? r.min : null, t, 5); }); }
  function reached(when) { return memo('reach', [S.dest.key, when, S.bus, S.car, apts.length, W.n].join('|'), function () { var t = timer(when), n = new Set(apts.slice(0, seoulApts)); return HomeAsks.reach(all(), function (a) { return t(a, HomeAsks.REACH); }, function (a) { return n.has(a); }); }); }
  function papers() { return paper ? Promise.resolve() : get('data/permit.json').then(function (d) { paper = d; }).catch(function (e) { if (window.console) console.warn(e); }); }
  var aptSub = function (a) { return [a[2] + ' ' + a[3], a[4] ? a[4].toLocaleString() + '세대' : '', years.get(a[0]) ? years.get(a[0]) + '년' : ''].filter(Boolean).join(' · '); };
  function rowsOf(u, L2) {   // 누르면 그곳을 우리 집으로 놓고 본다
    var ul = document.createElement('ul'); ul.className = 'places'; u.append(ul);
    L2.forEach(function (o) { var li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), m = document.createElement('small'), t = document.createElement('span'); b.type = 'button'; s.append(o.name, m); m.textContent = o.sub; t.textContent = o.min + '분'; b.append(s, t); li.append(b); ul.append(li); b.addEventListener('click', function () { track('우리 집 몇분', { 한일: '목록에서 고름' }); setHome(o.go()); }); });
  }
  // 걸리는 시간 지도 위의 세 카드: 비슷한 단지 · 30분 안 동네 · 이 단지
  function sheet(r) {
    var u = $('rows'), big = $('big'), how = $('how'), H = S.home, D = S.dest, num = function (n, unit) { var i = document.createElement('i'); i.textContent = unit; big.append(n, i); }, say = function (x) { var p = document.createElement('p'); p.textContent = x; u.append(p); };
    var by = byWhat();
    how.textContent = big.textContent = ''; big.style.color = ''; $('num').classList.remove('none'); $('num').classList.toggle('long', S.card !== 'like'); u.hidden = false;
    if (S.card === 'like') {
      var T = likes(); route = null; $('cap').textContent = '세대수와 나이가 비슷하고 ' + D.label + '까지 더 빨리 가는 단지';
      if (!T.length) { $('num').classList.add('none'); big.textContent = H.apt && H.apt[4] && years.get(H.apt[0]) ? '비슷하면서 5분 이상 빨리 가는 단지가 없습니다' : '세대수나 준공 연도 자료가 없어 비슷한 단지를 못 찾습니다'; u.hidden = true; return; }
      num(String(T[0].min), '분'); big.style.color = 'var(--t' + (bucket(T[0].min) + 1) + ')'; if (r) add(how, '', ['우리 집은 ', r.min + '분']); add(how, '', [by]);
      say('세대수 0.7~1.4배, 준공 7년 안쪽 차이, 5분 이상 빠른 곳. 우리 집에서 가까운 차례입니다.');
      rowsOf(u, T.map(function (t, i) { return { name: (i + 1) + '. ' + label(t.o.a), sub: aptSub(t.o.a) + ' · 여기서 ' + (t.d < 10 ? t.d.toFixed(1) : Math.round(t.d)) + 'km', min: t.min, go: function () { return aptOf(t.o.a); } }; }));
      spotsOf = T.map(function (t) { return [t.o.a[6], t.o.a[7]]; });
    } else if (S.card === 'reach') {
      var Q = reached(S.when); route = null; $('cap').textContent = D.label + '까지 30분 안, ' + by; num(Q.n.toLocaleString(), '단지');
      add(how, '', ['서울 ', Q.seoul.toLocaleString() + '']); if (S.car) add(how, '', ['경기도는 차 시간이 아직 없음']); else add(how, '', raw.more ? ['경기도 ', Q.gg.toLocaleString() + ''] : ['경기도는 받는 중입니다']);
      if (S.when === 'then') { var was = reached('now').n; add(how, Q.n > was ? 'up' : '', [Q.n > was ? '지금보다 ' + (Q.n - was).toLocaleString() + '단지 많음' : '지금은 ' + was.toLocaleString() + '단지']); }
      if (!Q.n) { u.hidden = true; return; }
      say('단지가 많은 동네 차례입니다. 분은 그 동네에서 가장 빠른 단지의 시간입니다. 누르면 그 단지로 봅니다.');
      rowsOf(u, Q.towns.map(function (t) { return { name: t.name, sub: t.n + '단지 · 가장 빠른 곳 ' + t.a[1], min: t.min, go: function () { return aptOf(t.a); } }; }));
    } else {
      var a = H.apt, y = years.get(a[0]), dl = document.createElement('dl'), near = null, day = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10), P = HomeAsks.permit(paper, a[2], day);
      $('num').classList.add('none'); $('cap').textContent = '이 단지는 어떤 곳?'; big.textContent = a[1]; add(how, '', [a[2] + ' ' + a[3]]); u.append(dl);
      var row = function (k, v, sub) { var d = document.createElement('div'), t = document.createElement('dt'), e = document.createElement('dd'); t.textContent = k; e.textContent = v; if (sub) { var m = document.createElement('small'); m.textContent = sub; e.append(m); } d.append(t, e); dl.append(d); };
      row('세대수', a[4] ? a[4].toLocaleString() + '세대' : '자료 없음'); row('준공', y ? y + '년' : '자료 없음', y ? (+day.slice(0, 4) - y + 1) + '년째' : '');
      H.place.ends.forEach(function (e) { if (!W.only(e[0]) && (!near || e[1] < near[1]) && W.ids(e[0]).some(function (id) { return dests.some(function (d) { return d.ids.indexOf(id) >= 0; }); })) near = e; });
      row('가장 가까운 역', near && near[1] <= 30 ? stName(near[0]) + '까지 걸어서 ' + Math.round(near[1]) + '분' : '걸어서 30분 안에 없음');
      if (L) { var g1 = L.gate(H.place.ends, 'now'), g2 = L.gate(H.place.ends, 'then'); row('GTX 입구', g1 ? gtx(g1.g, 'now') + ' ' + Math.round(g1.min) + '분' : '걸어서 30분 안에 없음', g2 && (!g1 || g2.min < g1.min) ? '2031년에는 ' + gtx(g2.g, 'then') + ' ' + Math.round(g2.min) + '분' : ''); }
      row('살 때 구청 허가', !paper ? '자료를 못 받음' : P ? P.old ? '다시 확인 필요' : '필요함' : '시·군·구 전체 지정은 없음', !paper ? '' : P ? (P.old ? '확인한 기간이 ' + dayOf(P.to) + '에 끝났습니다' : dayOf(P.to) + '까지 (토지거래허가구역)') : '작은 구역은 토지이음에서 확인하세요');
      if (!price) row('집값', '자료를 못 받음', '잠시 뒤 다시 열어 주세요');
      if (price) { var pb = document.createElement('div'); pb.className = 'pr'; u.append(pb); if (!showPrice(pb, a)) { pb.remove(); row('집값', spot(H) < 0 ? '서울 단지만 있음' : '자료 없음', spot(H) < 0 ? '' : '2006~2016년에 팔린 적이 적거나 새로 지은 단지입니다'); } }
      say('구청 허가는 ' + dayOf(paper ? paper.checked : day) + '에 확인한 내용입니다. 허가구역은 자주 바뀌니 계약 전에 구청이나 토지이음에서 다시 확인하세요.');
    }
  }
  var dayOf = function (d) { var p = d.split('-'); return p[0] + '년 ' + +p[1] + '월 ' + +p[2] + '일'; };
  // 질문 셋: 화면을 먼저 그리고, 숨 돌린 뒤 답을 조금씩 센다 (폰에서 지도가 멈칫하지 않게)
  function thrifty() { var c = navigator.connection || {}; return !!c.saveData || /2g|3g/.test(c.effectiveType || ''); }
  function ask(note) {
    clearTimeout(ask.wait); var my = ++ask.my, f = { seen: seen }, u = $('asks'), jobs, t0 = calm() || document.hidden ? 0 : 760;
    u.textContent = ''; fold(); var p = document.createElement('p'); p.textContent = note || '답을 세는 중입니다.'; u.append(p); if (!trail.length) return;
    jobs = [
      function () { var r = answer(S.when), H = S.home, w = r && !r.foot ? r.walk : 0; f.card = S.card; f.kind = S.kind; f.past = pastOn() || !!solo(); f.soon = cardOn(); f.auto = S.how === 'auto'; var r0 = railNow(); f.far = !r0 || !r0.foot && r0.walk > 15; f.car = S.car; f.carOk = spot(H) >= 0 && spot(S.dest) >= 0; f.seoul = spot(H) >= 0; f.score = myScore(); f.when = S.when; f.bus = S.bus; f.dest = S.dest.label; f.apt = !!H.apt; f.min = r ? r.min : null; f.walk = w; var q = r && !r.bus && !r.foot && !r.car ? W.path(rail(S.when), r) : null; f.tf = q ? Math.max(0, q.legs.length - 1) : 0; if (S.bus || S.car) { var o = withBus(0, function () { return answer(S.when); }); f.railMin = o ? o.min : null; } },
      function () { var o = answer(S.when === 'now' ? 'then' : 'now'); f.other = o ? o.min : null; },
      function () { return layers().catch(function () { }); },
      function () { if (!L) return; var e = endsOf(S.home), g = function (w) { var x = L.gate(e, w); return x ? Math.round(x.min) : null; }, z = function (w) { var h = L.hubs(e, w); return h[0].best < Infinity ? h.filter(function (x) { return x.zero != null; }).map(function (x) { return x.name; }) : null; }; f.gate = g('now'); f.gateThen = g('then'); f.zero = z('now'); f.zeroThen = z('then'); },
      function () { var l = likes(); f.like = l.length ? l[0].min : null; },
      function () { f.reach = reached(S.when).n; if (S.card === 'reach') f.reach2 = reached(S.when === 'now' ? 'then' : 'now').n; },
      function () { if (S.home.apt) f.info = S.home.apt[4] ? S.home.apt[4].toLocaleString() + '세대' : years.get(S.home.apt[0]) ? years.get(S.home.apt[0]) + '년' : ''; },
      // 역이 멀거나 전철 길이 없으면 버스 답까지 미리 센다. 나머지는 이미 받은 자료가 있을 때만
      function () { if (S.bus || S.kind !== 'time') return; var on = busReady(1); return !S.car && (on || f.min == null || f.walk > 15 || f.far) ? getBus(1).catch(function () { return false; }) : null; },
      // 차 자료(약 70만 바이트)는 첫 화면이 뜬 뒤 한가할 때 받는다. 데이터 절약이나 느린 통신이면 안 받고 「재 보기」
      function () { return f.carOk && !car.made && !car.lost && !thrifty() ? getCar().catch(function () { car.lost = true; }) : null; },
      function () { if (!car.made || !f.carOk) return; f.carMin = [1, 2, 3].map(function (i) { return carMin(S.when, i); }); f.carThen = S.car ? carMin('then', S.car) : null; },
      function () { if (S.kind !== 'time') return; var lv = S.bus ? S.bus === 1 && busReady(2) ? 2 : 0 : busReady(1) ? 1 : 0; if (!lv) return; var b = withBus(lv, function () { return answer(S.when); }); f[lv === 2 ? 'townMin' : 'busMin'] = b ? b.min : null; if (lv === 1) byBus(); }
    ];
    var run1 = function (i) {
      if (my !== ask.my) return; if (i === jobs.length) { asks(f); if (note) { var n = document.createElement('p'); n.textContent = note; u.prepend(n); } return; }
      var x; try { x = jobs[i](); } catch (e) { if (window.console) console.warn(e); }
      if (x && x.then) x.then(function () { run1(i + 1); }); else ask.wait = setTimeout(function () { run1(i + 1); }, document.hidden ? 0 : 12);
    };
    ask.wait = setTimeout(function () { run1(0); }, t0);
  }
  ask.my = 0;
  /* 역이 멀어(지금 걸어서 15분 넘음) 버스가 더 빠른 집은 처음부터 버스로 답한다 (12-25 점검: 큰 글자 102분 아래 버스 62분). 전철은 「전철만 타면?」 줄로.
   * how = 상태마다 담는 표시: auto 저절로 버스 | only 「전철만 타면?」을 고름(다시 안 바꿈) | '' 손수 고름. 집이나 가는 곳이 바뀌면 leave 가 지우고 전철부터 다시 본다 */
  function leave(t) { if (t.how === 'auto') t.bus = 0; t.how = ''; return t; }
  function railNow() { return withBus(0, function () { return answer('now'); }); }
  function byBus() {
    if (turning || S.bus || S.car || S.card || S.kind !== 'time' || S.how === 'only' || !busReady(1)) return; var r = railNow(), b = withBus(1, function () { return answer('now'); });
    if (!b || !b.bus || r && !(r.walk > 15 && b.min < r.min)) return;
    S.bus = 1; S.how = 'auto'; if (trail.length) { trail[trail.length - 1].bus = 1; trail[trail.length - 1].how = 'auto'; } recolor(); save();
  }
  function asks(f) {
    var A = HomeAsks.asks(f), u = $('asks'), o = $('other'), u2 = $('asks2'), put = function (to, q) {
      var b = document.createElement('button'), s = document.createElement('span'), v = document.createElement('b'), say = function () { v.textContent = q.a == null ? '재 보기' : q.a; v.className = q.a == null || !/\d/.test(q.a) ? 'no' : ''; };
      b.type = 'button'; b.dataset.k = q.k; s.textContent = q.q; say(); b.append(s, v); to.append(b); b.addEventListener('click', function () { go(q.k); top2(); });
      // 점수 자료(약 35만 바이트)는 그 질문이 든 묶음을 펼 때(첫 화면이 아니면 바로) 받아 숫자로 바꾼다. 데이터 절약이면 「재 보기」 그대로
      if (q.k === 'score' && q.a == null && (S.kind !== 'time' || to === u2) && !thrifty()) { var my = ask.my; getScore().then(function () { if (my !== ask.my) return; var n = myScore(); if (n != null) { q.a = n.toFixed(1) + '점'; say(); } }).catch(function (e) { if (window.console) console.warn(e); }); }
    };
    u.textContent = ''; A.top.forEach(function (q) { put(u, q); }); fold(); o.textContent = ''; o.hidden = !A.groups.length;
    A.groups.forEach(function (g) {   // 묶음은 한 번에 하나만 편다
      var b = document.createElement('button'); b.type = 'button'; b.textContent = g.name; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'asks2'); o.append(b);
      b.addEventListener('click', function () {
        var on = b.getAttribute('aria-expanded') !== 'true'; Array.from(o.children).forEach(function (x) { x.setAttribute('aria-expanded', String(on && x === b)); });
        u2.textContent = ''; u2.hidden = !on; if (on) { g.list.forEach(function (q) { put(u2, q); }); track('우리 집 몇분', { 한일: '다른 질문: ' + g.name }); }
      });
    });
    document.body.dataset.asks = ask.my;
  }
  function myScore() { var c = score && S.home ? spot(S.home) : -1; return c >= 0 ? score.total(c, S.when === 'then') : null; }
  // 질문을 누른 뒤 답(카드 머리)이 화면 밖이면 보이게 올린다
  function top2(now) { var c = window.innerWidth < 900 ? $('map') : document.querySelector('.card'), r = c.getBoundingClientRect(); if (r.top < 0) c.scrollIntoView({ block: 'start', behavior: now === true || calm() ? 'instant' : 'smooth' }); }
  function busNote(x) {
    var r = S.bus && S.kind === 'time' ? answer(S.when) : null;
    var off = !S.car && !S.bus && trail.some(function (t) { return t.car; }) && (spot(S.home) < 0 || spot(S.dest) < 0);
    $('bus').textContent = x || (off ? '차 시간은 아직 서울 안끼리만 세어서, 여기는 전철로 잰 시간입니다. ' : '') + (S.car ? '달리는 시간은 서울시가 잰 2026년 11월 평일 평균 속도로 셌습니다. 골목은 시속 13km로 어림했고, 갈림길에서 도는 시간과 주차는 넣지 않았습니다.' + (S.when === 'then' ? ' 2031년은 동부간선 지하도로(월릉~대치)만 더한 어림입니다. 지하도로는 2029년 9월 목표였지만 늦어질 것으로 보이고 새 날짜는 아직 없습니다. 그밖에, 다른 길의 속도는 지금과 같다고 봤습니다.' : '') : !S.bus ? '걷기와 전철만 잰 시간입니다.'
      : (r && r.guess ? '이 길의 버스 시간에는 어림이 섞여 있습니다. ' : '') + '버스 시간은 서울시가 잰 실제 운행 기록이고, 기록이 없는 구간은 어림입니다. 정류장까지 걸어서 10분 안, 버스는 두 번까지 탄다고 봤습니다.' + (S.when === 'then' ? ' 2031년에도 버스는 지금 그대로라고 봤습니다.' : '') + (S.bus === 1 ? ' 마을버스는 빠져 있습니다.' : '') + ' 경기도는 역에서 걸어서 30분 안인 땅만 칠합니다.');
  }
  var stName = function (i) { return geo.get(W.ids(i)[0]).properties.name_ko.replace(/역$/, '') + '역'; };
  var endsOf = function (o) { if (o.place.ends) return o.place.ends; var c = W.near(o.x, o.y); return c < 0 ? [] : W.ends(c); };   // 역을 고르면 그 역이 있는 칸
  var gtx = function (g, when) { return g.name.replace(/역$/, '') + '역 ' + g[when].split('').join('·') + '노선'; };
  /* ---------- 집 둘레는 어떤 땅? ---------- */
  var LAND = { z: '용도지역', c: '중심지', w: '큰길', r: '정비구역' }, GRP = ['상업지역', '준주거지역', '준공업지역'];
  function apart(m) { return m < 30 ? '바로 옆' : m < 1000 ? m + 'm' : (m / 1000).toFixed(1) + 'km'; }
  function landRows(o) { return memo('land', o.key + '|' + W.n, function () { return landRows1(o); }); }
  function landRows1(o) {
    if (W.near(o.x, o.y, 5) < 0) return Object.keys(LAND).map(function (k) { return { k: k, v: raw.more ? '자료 없음' : '경기도 자료를 받는 중', s: '' }; });
    var r = land.at(o.x, o.y), seoul = spot(o) >= 0, city = seoul ? '' : (W.dong(o.cc) || '').split(' ')[0], R = [];
    // 큰길 위(역 자리 따위)는 어느 땅도 아니게 나온다. 바로 옆 땅의 쓰임으로 적는다
    var by = r.group < 0 ? r.near.map(function (q, g) { return q && q.m < 30 ? g : -1; }).filter(function (g) { return g >= 0; }) : [];
    var n = r.near.map(function (q, g) { return q && { g: g, m: q.m }; }).filter(function (q) { return q && q.g !== r.group && by.indexOf(q.g) < 0 && q.m <= 2000; }).sort(function (a, b) { return a.m - b.m; });
    R.push({ k: 'z', v: r.zone ? r.zone + ' 안' : by.length ? by.map(function (g) { return GRP[g]; }).join('·') + ' 바로 옆' : '상업·준주거·준공업 아님', s: n.length ? '가까운 ' + n.slice(0, 2).map(function (q) { return GRP[q.g] + ' ' + apart(q.m); }).join(' · ') : '2km 안에 상업·준주거·준공업지역 없음' });
    if (seoul) { var c = r.center, full = c.it.name + ' ' + land.grades[c.it.grade]; R.push({ k: 'c', v: c.m ? full + ' ' + apart(c.m) : full + ' 안', s: '서울 도시기본계획의 중심지 75곳, 2021년 기준' }); }
    else { var L2 = land.cities[city] || land.cities[city.replace(/ .*/, '')], top = L2 && L2[0]; R.push({ k: 'c', v: top ? city + '의 ' + top[0] + ': ' + top[1].join(', ') : '자료 없음', s: top ? '시·군 도시기본계획에 적힌 이름입니다. 자리는 자료에 없어 지도에 못 그립니다' : '' }); }
    var w = r.road; R.push({ k: 'w', v: w && w.m <= 3000 ? (w.it.name || '이름 모르는 큰길') + ' ' + apart(w.m) : '3km 안에 없음', s: w && w.m <= 3000 && w.it.w ? '폭 약 ' + w.it.w + 'm (보도까지)' : '폭 25m가 넘는 길' });
    var d = r.redev[0] || (r.redevNear && r.redevNear.m <= 1000 ? r.redevNear.it : null), say = function (s) { return [s.type, s.step, s.homes ? s.homes.toLocaleString() + '세대 계획' : '', s.stage ? '' : '정해진 곳 아님'].filter(Boolean).join(' · '); };
    if (!seoul) R.push({ k: 'r', v: '경기도는 아직 없음', s: '구역의 자리 자료를 찾는 중입니다' });
    else R.push({ k: 'r', v: r.redev[0] ? d.name + ' 안' : d ? d.name + ' ' + apart(r.redevNear.m) : '1km 안에 없음', s: d ? say(d) : '' });
    return R;
  }
  function showLand() {
    var H = S.home, D = S.dest, big = $('big'), how = $('how'), u = $('rows'), ul = document.createElement('ul'), mine = landRows(H), his = landRows(D), i = Object.keys(LAND).indexOf(S.sub);
    route = null; $('num').classList.add('none', 'long'); big.style.color = ''; how.textContent = ''; $('cap').textContent = '집 둘레는 어떤 땅?'; big.textContent = mine[i].v; add(how, '', [mine[i].s]);
    if (S.sub !== 'c' || spot(D) >= 0) add(how, '', [D.label + ': ', his[i].v]);
    ul.className = 'places hours'; u.hidden = false; u.append(ul);
    mine.forEach(function (r) { var li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), v = document.createElement('span'); b.type = 'button'; b.setAttribute('aria-pressed', String(r.k === S.sub)); s.textContent = LAND[r.k]; v.textContent = r.v; b.append(s, v); li.append(b); ul.append(li); b.addEventListener('click', function () { if (S.sub === r.k) return; var t = snap(NAME.land); t.sub = r.k; track('우리 집 몇분', { 한일: '땅: ' + LAND[r.k] }); step(t); }); });
    heads(); point('goal', [D.x, D.y], D.label); point('on', [0, 0], '', true); point('pin', [H.x, H.y], H.name); pins(); place();
    chips({ z: [['--z1', '상업지역'], ['--z2', '준주거지역'], ['--z3', '준공업지역']], c: [['--c1', '도심 3'], ['--c2', '광역중심 7'], ['--c3', '지역중심 12'], ['--c4', '지구중심 53']], w: [['--w4', '폭 50m부터'], ['--w3', '35~50m'], ['--w2', '25~35m'], ['--w1', '폭이 고르지 않아 모름']], r: [['--r1', '준비·큰 묶음(테두리만)'], ['--r2', '구역 정함'], ['--r3', '조합'], ['--r4', '허가'], ['--r5', '공사 중'], ['--r6', '끝남']] }[S.sub]);
    $('means').textContent = { z: '색 = 도시계획으로 정한 땅의 쓰임', c: '색 = 서울시가 정한 중심지', w: '선 = 폭 25m가 넘는 큰길 (광로·대로)', r: '색 = 재개발·재건축 따위가 나아간 단계 (서울)' }[S.sub];
    $('basis').textContent = { z: '서울시(2026년 9월)와 국토교통부 토지이음(경기도, 2026년 11월) 자료입니다. 거리는 곧은 거리입니다. 참고용이며, 땅 하나하나는 토지이음에서 확인하세요.', c: '서울 도시기본계획의 중심지는 2021년 그림입니다. 경기도는 시·군마다 등급의 뜻이 달라 이름만 적습니다.', w: '서울시와 국토교통부 토지이음의 도시계획 도로 자료입니다. 폭은 도로 경계에서 잰 어림이고 보도까지 넣은 값입니다. 길 선의 일부는 © OpenStreetMap contributors.', r: '서울시 자료(서울플랜+, 2026년 9월과 12월)입니다. 참고용이며, 자세한 것은 구청에서 확인하세요. 풀린 구역은 자료에 없습니다. 「준비」는 정해진 곳이 아닙니다.' }[S.sub];
    $('c').setAttribute('aria-label', '서울·경기 지도, ' + $('means').textContent); $('gain').hidden = true; $('diff').textContent = ''; paint();
  }
  /* ---------- 맞대결: 우리 집과 견줄 집 (S.vs) ---------- */
  function as(o, f) { var h = S.home, p = S.pick; S.home = o; S.pick = 'to'; try { return f(); } finally { S.home = h; S.pick = p; } }
  function both(f) { return [as(S.home, f), as(S.vs, f)]; }
  function foe(home) { var a = HomeDuel.rival(all(), home); return a ? aptOf(a) : aptOf(all().find(function (o) { return o.a !== home.apt; }).a); }
  function sides(when) { return memo('duel', [S.home.key, S.vs.key, when, S.bus, S.car, W.n].join('|'), function () { var q = both(function () { return filled(when).min; }); return HomeDuel.map(q[0], q[1]); }); }
  function setVs(o) { ++S.ask; S.vs = o; trail.forEach(function (t) { if (t.kind === 'duel') t.vs = o; }); still(); follow(); save(); track('우리 집 몇분', { 한일: '견줄 집 바꿈' }); }
  function showDuel() {
    if (S.vs.key === S.home.key) { S.vs = foe(S.home); trail.forEach(function (t) { if (t.kind === 'duel') t.vs = S.vs; }); view.from = sides('now'); if (S.when === 'then') view.to = sides('then'); }
    var H = S.home, V = S.vs, D = S.dest, w = S.when, big = $('big'), how = $('how'), u = $('rows'), T = document.createElement('table'), one = function (r) { return r ? r.min : null; }, m = both(function () { return one(answer(w)); }), o = both(function () { return one(answer(w === 'now' ? 'then' : 'now')); });
    var say = function (v, unit) { return v == null ? '없음' : v + unit; }, row = function (name, v, unit, gap, high, sub) {
      var r = document.createElement('tr'), h = document.createElement('th'), win = gap ? HomeDuel.better(v[0], v[1], gap, high) : 0; h.scope = 'row'; h.textContent = name; if (sub) { var s = document.createElement('small'); s.textContent = sub; h.append(s); } r.append(h);
      v.forEach(function (x, i) { var c = document.createElement('td'); c.textContent = typeof x === 'string' ? x : say(x, unit); if (win && (win < 0) === !i) c.className = 'win' + i; r.append(c); }); body.append(r);
    }, body = document.createElement('tbody'), head = document.createElement('thead'), hr = document.createElement('tr');
    route = null; $('num').classList.add('none', 'long'); how.textContent = ''; big.style.color = ''; $('cap').textContent = D.label + '까지 ' + byWhat();
    var d = m[0] == null || m[1] == null ? null : m[1] - m[0];
    big.textContent = d === null ? (m[0] == null && m[1] == null ? '두 집 다 갈 길을 찾지 못했습니다' : (m[0] == null ? '견줄 집' : '우리 집') + '에서만 갈 수 있습니다') : !d ? '두 집이 똑같습니다' : (d > 0 ? '우리 집' : V.name) + ' 쪽이 ' + Math.abs(d) + '분 빠름';
    [H, V].forEach(function (q, i) { var c = document.createElement('span'), k = document.createElement('i'), b = document.createElement('strong'); c.className = 'who' + i; b.textContent = say(m[i], '분'); c.append(k, q.name + ' ', b); how.append(c); });
    ['', H.name, V.name].forEach(function (x, i) { var c = document.createElement('th'); if (i) { c.scope = 'col'; c.className = 'who' + (i - 1); } c.textContent = x; hr.append(c); }); head.append(hr); T.append(head, body); T.className = 'duel';
    row(D.label + '까지, 지금', w === 'now' ? m : o, '분', 1); row('2031년에는', w === 'now' ? o : m, '분', 1);
    var rl = both(function () { var r = answer(w); return r && { min: r.min, tf: turns(r, w) }; });   // 위의 「까지」 줄과 같은 길로 센다 (버스를 넣었으면 버스까지)
    row(S.bus ? '갈아타기' : '전철 갈아타기', rl.map(function (r) { return r && r.tf; }), '번', 1); row('한 번에 10분씩 더 얹으면', rl.map(function (r) { return r && r.min + r.tf * 10; }), '분', 1, false, '갈아타는 수고까지 넣은 셈' + (S.bus ? ', 전철과 버스로' : ''));
    if (L) {
      var hb = [H, V].map(function (q) { return L.hubs(endsOf(q), w); }), ok = hb.map(function (h) { return h.every(function (x) { return x.best < Infinity; }); });
      row('세 도심 평균', hb.map(function (h, i) { return ok[i] ? Math.round(h.reduce(function (s, x) { return s + x.best; }, 0) / h.length) : null; }), '분', 1, false, '도심·여의도·강남, 전철로');
      row('안 갈아타고 가는 도심', hb.map(function (h) { return h.filter(function (x) { return x.zero != null; }).length; }), '곳', 1, true, '전철로');
      row('걸어서 GTX 입구까지', [H, V].map(function (q) { var g = L.gate(endsOf(q), w); return g ? Math.round(g.min) : '30분 넘음'; }), '분', 0);
      var g2 = [H, V].map(function (q) { var g = L.gate(endsOf(q), w); return g ? g.min : null; }), wg = HomeDuel.better(g2[0], g2[1], 1); if (wg) body.lastChild.children[wg < 0 ? 1 : 2].className = 'win' + (wg < 0 ? 0 : 1);
    }
    if (car.made && spot(D) >= 0 && spot(H) >= 0 && spot(V) >= 0) [[1, '차로 아침'], [3, '차로 저녁']].forEach(function (s) { row(s[1], both(function () { return carMin(w, s[0]); }), '분', 1); });
    if (H.apt && V.apt) { var y = [H, V].map(function (q) { return years.get(q.apt[0]); }); row('세대수', [H, V].map(function (q) { return q.apt[4] ? q.apt[4].toLocaleString() + '세대' : '모름'; }), '', 0); row('준공', y.map(function (x) { return x ? x + '년' : '모름'; }), '', 0); }
    var sh = HomeDuel.share(sides(w), W.seoul, W.bare), p = document.createElement('p'); p.className = 'lead'; if (sh) { p.textContent = '서울에서 우리 집이 더 빨리 닿는 땅 ' + sh.a + '%, 견줄 집이 더 빠른 땅 ' + sh.b + '%, 비슷한 땅 ' + sh.same + '%'; u.append(p); }
    u.hidden = false; u.append(T);
    heads(); point('goal', [D.x, D.y], D.label); point('on', [0, 0], '', true); point('pin', [H.x, H.y], H.name); point('foe', [V.x, V.y], V.name); pins(); place();
    chips([['--d1', '우리 집이 10분 이상 빠름'], ['--d2', '우리 집이 빠름'], ['--d3', '비슷'], ['--d4', '견줄 집이 빠름'], ['--d5', '견줄 집이 10분 이상 빠름']]);
    $('means').textContent = '색 = 그 땅까지 어느 집이 더 빨리 가나 (3분 안쪽 차이는 비슷)'; $('basis').textContent = (S.car ? SLOT[S.car] + ' ' : '걷기와 출근 시간 ') + (S.car ? '찻길' : S.bus ? '전철·버스' : '전철') + '로 잰 추정값입니다. 처음 견줄 집은 3km 넘게 떨어진 단지 가운데 세대수가 비슷하고 가장 가까운 곳이고, 이름을 누르면 바꿀 수 있습니다. 땅의 몫은 건물이 있는 서울 땅만 셉니다.';
    $('c').setAttribute('aria-label', '서울·경기 지도, ' + $('means').textContent); $('gain').hidden = true; $('diff').textContent = ''; paint();
  }
  function chips(key) { var u = $('rule'); u.className = 'rule chips'; u.textContent = ''; key.forEach(function (q) { var s = document.createElement('span'), c = document.createElement('i'); c.style.background = 'var(' + q[0] + ')'; s.append(c, q[1]); u.append(s); }); }
  /* ---------- 구마다 견주면 · 30분 안에 가는 곳 지도: 모든 칸 → 가는 곳 ---------- */
  function flow(when) { var p = S.pick; S.pick = 'from'; try { return filled(when).min; } finally { S.pick = p; } }
  function guNames() { return memo('gun', W.n, function () { return HomeTowns.names(W.n, W.dong); }); }
  function towns(when) { return memo('gu', [S.dest.key, when, S.bus, S.car, W.n].join('|'), function () { var N = guNames(); return HomeTowns.mean(flow(when), N, W.bare); }); }
  function press(u, list) {   // 고르는 줄: [글, 값, 눌림, 할 일]
    var ul = document.createElement('ul'); ul.className = 'places hours'; u.append(ul);
    list.forEach(function (r) { var li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), v = document.createElement('span'); b.type = 'button'; if (r[2] !== null) b.setAttribute('aria-pressed', String(r[2])); s.textContent = r[0]; v.textContent = r[1]; if (r[4]) { var m = document.createElement('small'); m.textContent = r[4]; s.append(m); } b.append(s, v); b.addEventListener('click', r[3]); li.append(b); ul.append(li); });
  }
  function plain(how) { route = null; heads(); point('goal', [S.dest.x, S.dest.y], S.dest.label); point('on', [0, 0], '', true); point('pin', [S.home.x, S.home.y], S.home.name); pins(); place(); $('gain').hidden = true; $('diff').textContent = ''; $('means').textContent = how; $('c').setAttribute('aria-label', '서울·경기 지도, ' + how); }
  function showGu() {
    var N = guNames(), M = towns(S.when), more = S.when === 'then' ? HomeTowns.gain(flow('now'), flow('then'), N, W.bare) : [], D = S.dest, u = $('rows'), big = $('big'), how = $('how'), me = W.near(S.home.x, S.home.y, 5), mine = me < 0 ? -1 : N.id[me];
    var R = N.list.map(function (n, i) { return { n: n, i: i, m: M[i], d: more[i], s: /구$/.test(n) }; }).filter(function (r) { return r.m.avg != null; }).sort(function (a, b) { return a.m.avg - b.m.avg; });
    var S1 = R.filter(function (r) { return r.s; }), S2 = R.filter(function (r) { return !r.s; }), my = R.find(function (r) { return r.i === mine; });
    $('num').classList.add('long'); $('num').classList.toggle('none', !my); how.textContent = big.textContent = ''; big.style.color = ''; $('cap').textContent = D.label + '까지 구마다 평균, ' + byWhat();
    if (my) { var x = document.createElement('i'); x.textContent = '분'; big.append(String(Math.round(my.m.avg)), x); big.style.color = 'var(--t' + (bucket(Math.round(my.m.avg)) + 1) + ')'; add(how, '', [my.n + ' 평균']); add(how, '', my.s ? ['서울 25개 구 가운데 ', S1.indexOf(my) + 1 + '번째', '로 빠름'] : ['경기도 ' + S2.length + '곳 가운데 ', S2.indexOf(my) + 1 + '번째', '로 빠름']); }
    else big.textContent = '우리 집이 있는 곳의 평균은 아직 없습니다';
    if (my && S.when === 'then' && my.d > 0) add(how, 'up', ['지금보다 ' + my.d + '분 빠름']);
    var row = function (r, j) { return [j + 1 + '. ' + r.n, Math.round(r.m.avg) + '분', r === my, function () { var g = W.gu.concat(W.cities).find(function (q) { return q[4] === r.n || r.n.indexOf(q[0]) === 0; }); if (g) { var z = 2.4; glideTo(g[1] - box.x - SV.w / z / 2, g[2] - box.y - SV.h / z / 2, z); top2(); } }, [S.when === 'then' && r.d > 0 ? '지금보다 ' + r.d + '분 빠름' : '', S.car || !r.s ? '' : (S.bus ? '전철이나 버스로 갈 수 있는 땅 ' : '걸어서 30분 안에 역이 있는 땅 ') + r.m.has + '%'].filter(Boolean).join(' · ')]; };
    u.hidden = false; press(u, S1.map(row)); if (S2.length) { var h = document.createElement('p'); h.textContent = '경기도'; h.className = 'lead'; u.append(h); press(u, S2.map(row)); }
    plain('색 = 그 구에서 ' + D.label + '까지 걸리는 평균 시간'); $('basis').textContent = '구 안의 100m 칸마다 잰 시간을 땅 넓이로 평균한 값이라 역 앞보다 깁니다. 건물 없는 땅과 갈 수 없는 땅은 평균에서 뺐습니다. 누르면 지도가 그 구로 갑니다.'; ruler(my ? Math.round(my.m.avg) : null); paint();
  }
  var LIMS = [20, 30, 40, 50, 60];
  function showWave() {
    var lim = +S.sub, D = S.dest, A = flow('now'), B = flow('then'), u = $('rows'), big = $('big'), how = $('how'), then = S.when === 'then', pc = function (T, l) { return HomeTowns.within(T, l, W.seoul, W.bare); }, f = function (v) { return v.toFixed(1) + '%'; }, t = then ? B : A, x = document.createElement('i');
    $('num').classList.add('long'); $('num').classList.remove('none'); how.textContent = big.textContent = ''; big.style.color = ''; x.textContent = '%'; $('cap').textContent = D.label + '까지 ' + lim + '분 안에 닿는 서울 땅, ' + byWhat(); big.append(f(pc(t, lim)).slice(0, -1), x);
    add(how, then && pc(B, lim) - pc(A, lim) >= 0.05 ? 'up' : '', [then ? '지금은 ' + f(pc(A, lim)) : '2031년에는 ' + f(pc(B, lim))]); var hm = answer(S.when); add(how, '', hm ? ['우리 집은 ', hm.min + '분', hm.min <= lim ? ' · ' + lim + '분 안' : ' · ' + lim + '분 넘음'] : ['우리 집에서는 갈 길을 못 찾음']);
    u.hidden = false; press(u, LIMS.map(function (l) { return [l + '분 안', f(pc(A, l)) + ' → ' + f(pc(B, l)), l === lim, function () { if (l === lim) return; var q = snap(NAME.wave); q.sub = String(l); step(q); top2(); }]; }));
    var p = document.createElement('p'); p.textContent = '앞은 지금, 뒤는 2031년입니다. 건물이 있는 서울 땅만 셉니다.'; u.append(p);
    plain('색 = ' + D.label + '까지 ' + lim + '분 안에 닿는 땅'); chips([['--s3', lim + '분 안'], ['--d5', '2031년에 새로 ' + lim + '분 안'], ['--wait', lim + '분 넘음']].filter(function (q, i) { return i !== 1 || then; }));
    $('basis').textContent = (S.car ? SLOT[S.car] + ' ' : '걷기와 출근 시간 ') + (S.car ? '찻길' : S.bus ? '전철·버스' : '전철') + '로 잰 추정값입니다. 진한 파랑일수록 가깝습니다.'; paint();
  }
  /* ---------- 교통 종합 점수 (서울) ---------- */
  var score = null, MARKS = [[24, 7], [32, 6], [40, 5], [47, 4], [55, 3], [65, 2], [100, 1]];   // [위 끝 점수, 색]
  function getScore() { return score ? Promise.resolve() : Promise.all([get('data/score.json'), get('data/score.bin', 'arrayBuffer'), window.HomeScore ? null : script('js/home-score.js')]).then(function (d) { score = HomeScore.create(d[0], d[1], W.dong, W.bare); }); }
  function script(src) { return once(src, function () { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { s.remove(); no(new Error(src)); }; document.head.append(s); }); }); }
  function showScore() {
    var then = S.when === 'then', H = S.home, D = S.dest, c = spot(H), d = spot(D), big = $('big'), how = $('how'), u = $('rows'), T = score.towns(), f = function (v) { return v.toFixed(1); }, up = function (v) { return (v >= 0.05 ? '+' : v <= -0.05 ? '−' : '') + f(Math.abs(v)) + '점'; }, mine = c >= 0 ? T.find(function (r) { return r.name === W.dong(c); }) : null, grow = S.sub === 'g' && then;
    $('num').classList.add('long'); $('num').classList.toggle('none', c < 0); how.textContent = big.textContent = ''; big.style.color = ''; $('cap').textContent = '우리 집 자리의 교통 종합 점수' + (then ? ', 2031년' : '') + ' (100점 만점)'; u.hidden = false;
    if (c < 0) big.textContent = '종합 점수는 서울 자리만 셉니다';
    else {
      var v = score.total(c, then), x = document.createElement('i'); x.textContent = '점'; big.append(f(v), x); if (then) add(how, v - score.total(c, false) >= 0.05 ? 'up' : '', ['지금은 ' + f(score.total(c, false)) + '점']);
      if (mine) add(how, '', [mine.name.split(' ').pop() + ' 평균 ' + f(then ? mine.then : mine.now) + '점, 서울 동 ' + T.length + '곳 가운데 ', (then ? mine.b : mine.a) + '번째']);
      if (d >= 0) add(how, '', [D.label + ' 자리는 ', f(score.total(d, then)) + '점']);
      var dl = document.createElement('dl'); dl.className = 'bars'; score.parts(c, then).forEach(function (p, i) { if (i === 4 && !then) return; var r = document.createElement('div'), t = document.createElement('dt'), e = document.createElement('dd'), b = document.createElement('i'); t.textContent = score.names[i]; e.textContent = f(p) + ' / ' + score.weights[i]; b.style.width = p / score.weights[i] * 100 + '%'; r.append(t, e, b); dl.append(r); }); u.append(dl);
      if (!then) { var q = document.createElement('p'); q.textContent = '지하도로 나들목 10점은 2031년부터 셉니다.'; u.append(q); }
    }
    var h = document.createElement('p'); h.className = 'lead'; h.textContent = grow ? '계획대로 열리면 점수가 많이 높아질 동 차례' : '동 평균 점수 차례'; u.append(h);
    if (then) press(u, [[grow ? '점수 높은 차례로 보기' : '많이 높아질 차례로 보기', '', null, function () { var t = snap(NAME.score); t.sub = grow ? 's' : 'g'; step(t); top2(); }]]);
    press(u, T.slice().sort(function (a, b) { return grow ? (b.then - b.now) - (a.then - a.now) : then ? a.b - b.b : a.a - b.a; }).map(function (r, j) { return [j + 1 + '. ' + r.name, grow ? up(+f(r.then) - f(r.now)) : f(then ? r.then : r.now) + '점', r === mine, function () { var z = 4; glideTo(W.x[r.x] - box.x - SV.w / z / 2, W.y[r.x] - box.y - SV.h / z / 2, z); top2(); }, then ? grow ? f(r.now) + ' → ' + f(r.then) + '점' : '지금보다 ' + up(+f(r.then) - f(r.now)) + ', 지금 ' + r.a + '번째' : '']; }));
    plain('색 = 그 자리의 교통 종합 점수'); chips(MARKS.slice().reverse().map(function (m, i, all) { return ['--s' + m[1], i ? i === all.length - 1 ? m[0] + '점까지' : all[i + 1][0] + 1 + '~' + m[0] : all[1][0] + 1 + '점부터']; }));
    $('basis').textContent = '배점은 몇분컷이 정한 것입니다: 전철 35, 차 25, GTX 15, 버스 10, 지하도로 10, 큰길 5. 세 도심은 도심·여의도·강남입니다. 교통만 본 점수이고 집값·학교·살기 좋은지는 넣지 않았습니다. 0.3㎢보다 작은 동은 차례에서 뺐습니다.'; paint();
  }
  /* ---------- 버스 보기: 집 앞에 서는 버스와, 한 번 타고 가는 곳 ---------- */
  var BUS = ['서울 광역', '간선', '지선', '마을', '경기 광역', '경기 일반', '경기 농어촌', '경기 마을'];
  function near4() { return withBus(2, function () { var B = buses(), P = B.here(S.home.place); return { B: B, list: P.list, P: P }; }); }
  function stopsAt() { return memo('here', [S.home.key, W.n].join('|'), near4); }
  // 주소에 적는 노선 이름. 번호가 같은 다른 노선이 또 서면 차례를 붙여 가른다
  function lineId(o) { return stopsAt().list.find(function (r) { return r.name === o.name; }) === o ? o.name : o.name + '~' + o.k; }
  function lineOn() { return S.sub ? stopsAt().list.find(function (r) { return lineId(r) === S.sub; }) || null : null; }
  function ridden() { var r = lineOn(); return memo('once', [S.home.key, W.n, r ? r.k : ''].join('|'), function () { var h = stopsAt(); return h.B.once(h.P, r ? r.k : null); }); }
  function showLines() {
    var h = stopsAt(), r = lineOn(), T = ridden(), D = S.dest, q = h.B.direct(T, D.place), u = $('rows'), big = $('big'), how = $('how'), n = h.list.length, km = function (v) { return Math.max(1, Math.round(v)) + '분'; };
    var stop = function (i) { var s = bus.names && bus.names[i]; return s ? s + ' 정류장' : '정류장'; }, tag = function (x) { return /번$/.test(x.name) ? x.name : /\d$/.test(x.name) ? x.name + '번' : x.name; };
    $('num').classList.add('long', 'none'); how.textContent = big.textContent = ''; big.style.color = ''; u.hidden = false; $('cap').textContent = '집에서 걸어서 10분 안에 서는 버스';
    if (r && q) r = Object.assign({}, r, { stop: q.stop, walk: h.P.H[q.stop] });   // 가는 곳 쪽으로 타는 정류장 (가까운 정류장이 반대편일 수 있다)
    if (!n) { big.textContent = '걸어서 10분 안에 서는 버스가 없습니다'; add(how, '', ['한 시간에 한 대도 안 오는 노선은 셈에서 뺐습니다']); }
    else if (r) {
      big.textContent = tag(r) + ' ' + BUS[r.kind] + '버스'; add(how, '', [stop(r.stop) + '까지 걸어서 ', km(r.walk), ', ' + Math.round(r.every) + '분마다 한 대']);
      add(how, '', q ? [D.label + '까지 이 버스 한 번으로 ', q.min + '분'] : [D.label + '까지는 이 버스 한 번으로 못 감']);
      var g = h.B.towns(r.k), p = document.createElement('p'); p.className = 'lead'; p.textContent = '서는 곳: ' + g.join(', '); if (g.length) u.append(p);
    } else {
      big.textContent = n + '개 노선'; var x = q && h.B.routes[q.k];
      add(how, '', q ? [D.label + '까지 버스 한 번으로 ', q.min + '분', ' (' + tag(x) + ')'] : [D.label + '까지는 버스 한 번으로 못 감']);
    }
    if (r) press(u, [['버스 모두 보기', '', null, function () { var t = snap(NAME.lines); t.sub = ''; step(t); top2(); }]]);
    if (n) press(u, h.list.map(function (o) { if (r && o.k === r.k) o = r; return [tag(o) + ' ' + BUS[o.kind], Math.round(o.every) + '분마다', o === r, function () { if (o === r) return; var t = snap(NAME.lines); t.sub = lineId(o); step(t); top2(); }, stop(o.stop) + '까지 ' + km(o.walk)]; }));
    plain('색 = 집에서 ' + (r ? tag(r) + ' 버스' : '버스') + ' 한 번으로 걸리는 시간');
    if (r) { var pts = h.B.whole(r.k), at = [h.B.x[r.stop], h.B.y[r.stop]]; route = { segs: [{ k: 'walk', pts: [[S.home.x, S.home.y], at] }, { k: 'bus', pts: pts }], solo: true, pts: pts, path: [], legs: [], turn: [] }; point('on', at, stop(r.stop)); pins(); place(); }
    ruler(); $('basis').textContent = '정류장까지 걷기, 배차 간격의 절반만큼 기다림, 출근 시간에 달리는 시간을 더한 추정값입니다. 마을버스까지 넣었고, 한 시간에 한 대도 안 오는 노선은 뺐습니다. 경기도 광역버스는 서울에서 타고 서울에서 내릴 수 없는 것으로 봤습니다. 서울 버스는 종점에서 내려야 하는지 자료가 없어, 종점을 지나는 시간은 실제와 다를 수 있습니다. 배차와 노선은 바뀔 수 있으니 타기 전에 버스 앱에서 확인하세요.'; paint();
  }
  /* ---------- 교통과 집값 겹쳐 보기 (서울 동) ---------- */
  var insight = null;
  function getInsight() { return insight ? Promise.resolve() : Promise.all([get('data/insight.json'), window.HomeInsight ? null : script('js/home-insight.js')]).then(function (d) { insight = HomeInsight.create(d[0]); }); }
  function showInsight() {
    var c = spot(S.home), u = $('rows'), big = $('big'), how = $('how'), sign = function (v, x) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + x; }, H0 = S.home.apt, r = c >= 0 ? H0 && insight.of(H0[2] + ' ' + H0[3]) || insight.of(W.dong(c)) : null, short = r ? r.name.split(' ').pop() : '', price = S.sub === 'p';
    $('num').classList.add('long', 'none'); how.textContent = ''; big.style.color = ''; u.hidden = false; $('cap').textContent = '2031년의 교통과 지금까지의 집값, 서울 동마다';
    var why = function (x) { return x.price == null ? '거래가 적어 모름' : x.low == null ? sign(x.price, '%') + ' (단지가 적어 참고만)' : sign(x.price, '%'); };
    if (!r) big.textContent = '교통과 집값은 서울 동만 견줍니다';
    else {
      big.textContent = r.gain == null ? short + ': 작거나 역이 먼 동이라 교통은 견주지 않습니다' : r.group === 1 ? short + ': 교통도 집값도 앞선 동' : r.group === 2 ? short + ': 교통이 앞선 동' : r.group === 3 ? short + ': 집값이 앞선 동' : r.price == null ? short + ': 집값은 거래가 적어 모르는 동' : short + ': 둘 다 보통이거나 뒤인 동';
      var dl = document.createElement('dl'), row = function (a, b, s) { var d = document.createElement('div'), t = document.createElement('dt'), e = document.createElement('dd'); t.textContent = a; e.textContent = b; if (s) { var m = document.createElement('small'); m.textContent = s; e.append(m); } d.append(t, e); dl.append(d); };
      if (r.gain != null) { row('세 도심까지 전철로', Math.round(r.now) + '분 → ' + Math.round(r.then) + '분', '지금 → 2031년, 동 평균'); row('비슷한 동네의 2031년', Math.round(r.then + r.gain) + '분', '지금 걸리는 시간이 비슷한 동끼리'); row('교통, 비슷한 동네보다', Math.abs(r.gain).toFixed(1) + '분 ' + (r.gain >= 0 ? '빠름' : '느림')); }
      row('집값이 오른 폭, 비슷한 아파트보다', why(r), r.low == null ? '2006~2016년과 요즘 값을 견줌' : '2006~2016년과 요즘 값을 견줌 · 믿을 범위 ' + sign(r.low, '%') + ' ~ ' + sign(r.high, '%')); u.append(dl);
    }
    var no = document.createElement('p'); no.textContent = '교통 때문에 집값이 움직였다는 뜻도, 앞으로 오르거나 내린다는 뜻도 아닙니다.'; u.append(no);
    var L1 = insight.order(price ? 'price' : 'gain'), p = document.createElement('p'); p.className = 'lead'; p.textContent = price ? '비슷한 아파트보다 집값이 더 오른 차례' : '계획대로 열리면 비슷한 동네보다 더 빨라질 차례'; u.append(p);
    press(u, [[price ? '교통이 앞선 차례로 보기' : '집값이 앞선 차례로 보기', '', null, function () { var t = snap(NAME.insight); t.sub = price ? 'f' : 'p'; step(t); top2(); }]]);
    press(u, L1.map(function (x, j) { return [j + 1 + '. ' + x.name, price ? why(x).split(' (')[0] : Math.abs(x.gain).toFixed(1) + '분 ' + (x.gain >= 0 ? '빠름' : '느림'), x === r, function () { var z = 4, g = middle(x.name); if (g) { glideTo(g[0] - box.x - SV.w / z / 2, g[1] - box.y - SV.h / z / 2, z); top2(); } }, price ? (x.low == null ? '단지가 적어 참고만 · ' : '') + (x.gain == null ? '교통은 견주지 않음' : '교통 ' + Math.abs(x.gain).toFixed(1) + '분 ' + (x.gain >= 0 ? '빠름' : '느림')) : '집값 ' + why(x)]; }));
    plain('색 = 비슷한 곳보다 앞선 것'); chips([['--z3', '교통도 집값도'], ['--s3', '교통'], ['--z2', '집값'], ['--d3', '그 밖']]);
    $('basis').textContent = '교통은 지금 걸리는 시간이 비슷한 동끼리 견줘 ' + insight.fast + '분 이상 더 빨라지면 앞선 것으로 봅니다. 집값은 2006~2016년과 2025년 1월~2026년 11월 사이의 서울 아파트 매매를 크기, 지은 때, 옛날 값이 비슷한 아파트끼리 견준 값이고, ' + insight.dear + '% 이상 앞서면서 믿을 범위도 0%보다 높을 때만 앞선 것으로 봅니다. 새 노선은 발표된 목표대로 열린다고 본 것입니다.'; paint();
  }
  // 동 한가운데 (건물 있는 칸의 평균 자리)
  function middle(name) { var x = 0, y = 0, n = 0; for (var i = 0; i < W.seoul; i++) if (!W.bare[i] && W.dong(i) === name) { x += W.x[i]; y += W.y[i]; n++; } return n ? [x / n, y / n] : null; }
  function showLayer() {
    var H = S.home, D = S.dest, w = S.when, how = $('how'), big = $('big'), mark = null, sn = '', eh = endsOf(H), ed = endsOf(D), zero = S.kind === 'zero';
    var put = function (n, unit) { var u = document.createElement('i'); u.textContent = unit; big.append(String(n), u); big.style.color = 'var(--t' + tone(S.kind, n) + ')'; mark = n; };
    $('cap').textContent = zero ? '안 갈아타고 가는 도심' + (w === 'then' ? ', 2031년' : '') : '우리 집에서 걸어서 GTX 입구까지' + (w === 'then' ? ', 2031년' : '');
    how.textContent = big.textContent = ''; big.style.color = ''; route = null; $('num').classList.remove('none');
    if (zero) {
      var hs = L.hubs(eh, w), count = function (q) { return q.filter(function (h) { return h.zero != null; }).length; }, none = !(hs[0].best < Infinity), hd = L.hubs(ed, w), n0 = count(L.hubs(eh, 'now'));
      if (none) { $('num').classList.add('none'); big.textContent = '우리 집에서 걸어서 30분 안에 다니는 역이 없습니다'; }
      else {
        put(count(hs), '곳');
        hs.forEach(function (h) { add(how, '', h.zero != null ? [h.name + ' ', Math.round(h.zero) + '분', ' · ' + (h.zero - h.walk < 0.5 ? stName(h.i) + '까지 걸어서' : stName(h.i) + '에서 바로')] : [h.name + ' ' + Math.round(h.best) + '분 · ' + (h.slow != null ? '바로 가면 ' + Math.round(h.slow) + '분이라 안 셈' : '갈아타야 함')]); });
        if (w === 'then' && count(hs) > n0) add(how, 'up', ['지금은 ' + n0 + '곳']);
      }
      add(how, '', [D.label + (hd[0].best < Infinity ? '에서는 ' : '에는 걸어갈 역이 없습니다'), hd[0].best < Infinity ? count(hd) + '곳' : '']);
    } else {
      var g = L.gate(eh, w), later = w === 'now' && !g ? L.gate(eh, 'then') : null, gd = L.gate(ed, w), was = L.gate(eh, 'now');
      if (!g) { $('num').classList.add('none'); big.textContent = '걸어서 30분 안에 GTX 입구가 없습니다'; if (later) add(how, 'up', ['2031년에는 ' + gtx(later.g, 'then') + ' 입구까지 ' + Math.round(later.min) + '분']); }
      else {
        put(Math.round(g.min), '분'); sn = g.g.name.replace(/역$/, '') + '역'; add(how, '', ['', gtx(g.g, w) + g.also.map(function (o) { return ' · ' + o.g[w].split('').join('·') + '노선은 ' + Math.round(o.min) + '분'; }).join('')]);
        if (w === 'then' && !(was && was.min <= g.min)) add(how, 'up', [was ? '지금은 ' + Math.round(was.min) + '분' : '지금은 30분 안에 없음']);
        route = { solo: true, pts: [[g.g.x, g.g.y]], path: [], legs: [], turn: [] };
      }
      add(how, '', gd ? [D.label + '에서는 ', Math.round(gd.min) + '분', ' · ' + gtx(gd.g, w)] : [D.label + '에서는 30분 안에 없음']);
    }
    heads();
    $('means').textContent = zero ? '색 = 세 도심(도심·여의도·강남) 가운데 안 갈아타고 가는 곳의 수' : '색 = 그곳에서 가장 가까운 GTX 입구까지 걷는 시간';
    $('basis').textContent = zero ? '걸어서 10분 안의 역에서 바로 타고 가는 곳만 셉니다. 도심 역까지 걸어서 15분 안이면 걸어가는 것도 셉니다. 9호선 일반과 급행, 2031년 청량리·삼성역 GTX끼리는 같은 승강장에서 바꿔 타므로 안 갈아탄 것으로 봅니다. 가장 빠른 길보다 10분 넘게 돌아가면 빼지만, 지금 바로 가는 곳은 2031년에도 셉니다. 시간은 걷기와 출근 시간 전철을 더한 추정값입니다.'
      : 'GTX 입구까지 걷는 시간은 추정값입니다. GTX 입구를 따로 재지 못한 역은 그 역 출구까지 쟀습니다. 아직 안 연 입구는 실제 자리와 다를 수 있습니다. 창릉(A노선)·왕숙(B노선)역 둘레는 지금 있는 길로 잰 값이라, 새 길이 생기면 더 가까워질 수 있습니다.';
    point('goal', [D.x, D.y], D.label); point('on', route ? route.pts[0] : [0, 0], sn, !route); point('pin', [H.x, H.y], H.name);
    pins(); place(); ruler(mark);
    $('c').setAttribute('aria-label', '서울·경기 100미터 칸 지도, ' + $('means').textContent + ', ' + (w === 'now' ? '지금' : '2031년'));
    $('gain').hidden = true;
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
    var on = S.when === 'then'; $('gain').hidden = !on;
    if (!on && S.car) { $('diff').textContent = '2031년을 누르면 동부간선 지하도로가 열려 빨라지는 동네가 보입니다.'; return; }
    if (!on) { $('diff').textContent = S.pick === 'to' ? '2031년을 누르면 새 노선 덕분에 우리 집에서 가까워지는 동네가 보입니다.' : '2031년을 누르면 새 노선이 열려 빨라지는 동네가 보입니다.'; return; }
    var a = filled('now').min, b = filled('then').min, all = 0, up = 0, sum = 0;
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
    lut(); ruler(); view.from = grid('now'); view.to = S.when === 'then' ? grid('then') : null; view.mix = 0; view.wave = 0; show();
    var W1 = S.kind === 'wave'; run(W1 ? 1700 : 700, function (k) { view.wave = (W1 ? +S.sub : 80) * k; paint(); }, function () { view.wave = 99; if (view.to) fade(1); else paint(); });
  }
  var ONE = ['how', 'kind', 'when', 'bus', 'car', 'sub', 'card', 'pick', 'home', 'dest', 'vs'];
  function snap(name) { var t = { name: name }; ONE.forEach(function (k) { t[k] = S[k]; }); return t; }
  function alike(a, b) { return ONE.every(function (k) { return k === 'how' || (k === 'vs' ? a.kind !== 'duel' || a.vs.key === b.vs.key : k === 'home' || k === 'dest' ? a[k].key === b[k].key : a[k] === b[k]); }); }
  // 상태 하나로 옮긴다. 모자란 자료를 받는 사이에 다른 것을 누르면 앞서 누른 것은 없던 일이 된다 (++S.ask)
  function turn(t, done, push) {
    carFit(t); turning = true; var my = ++S.ask, need = [t.kind === 'time' || t.kind === 'gu' || t.kind === 'wave' ? null : t.kind === 'score' ? getScore() : t.kind === 'insight' ? getInsight() : t.kind === 'lines' ? getBus(2) : t.kind === 'land' ? getLand() : t.kind === 'duel' ? Promise.all([layers(), thrifty() || car.lost ? null : getCar().catch(function () { car.lost = true; })]) : layers(), t.bus ? getBus(t.bus) : null, t.car ? getCar() : null, t.card === 'info' ? Promise.all([papers(), layers().catch(function () { }), getPrice().catch(function (e) { if (window.console) console.warn(e); })]) : null], wait = (t.kind === 'land' ? !land : t.kind === 'score' ? !score : t.kind === 'insight' ? !insight : t.kind === 'lines' ? !busReady(2) : ['time', 'gu', 'wave'].indexOf(t.kind) < 0 && !L) || t.card === 'info' && !price || (t.car && !car.made) || (t.bus && !busReady(t.bus));
    if (wait) hush('자료를 받는 중입니다.');
    return Promise.all(need).then(function () { if (my === S.ask && (t.bus && !bus.made[t.bus] || t.kind === 'lines' && !bus.made[2])) { hush('버스 길을 계산하는 중입니다.'); return new Promise(function (ok) { setTimeout(ok, 30); }); } }).then(function () {
      if (my !== S.ask) return; turning = false;
      var was = snap(''); ONE.forEach(function (k) { S[k] = t[k]; }); if (done) done(); if (!trail.length) trail = [snap('처음')];
      var far = was.home.key !== S.home.key || was.dest.key !== S.dest.key;
      if (S.kind === 'wave' || S.kind === 'time' && (far || was.kind !== 'time' || was.pick !== S.pick || was.bus !== S.bus || was.car !== S.car)) recolor(); else still();
      if (far) follow(); save(push); if (push) setTimeout(function () { top2(true); }, 60);   // 카드가 바뀌며 높이가 달라지면 부드럽게 올라가던 것이 중간에 끊긴다 → 다 그린 뒤 한 번 맞춘다
    }).catch(function (e) { if (my === S.ask) { turning = false; seen.pop(); ask('자료를 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); } if (window.console) console.warn(e); });
  }
  var KEY = { gate: 'g', zero: 'z', land: 'l', duel: 'd', gu: 'u', wave: 'w', score: 's', insight: 'i', lines: 'b' };   // 주소에 적는 지도 이름
  var NAME = { car: '차', morn: '차 아침', noon: '차 낮', eve: '차 저녁', bus: '버스', town: '마을버스', rail: '전철만', then: '2031년', now: '지금', gate: 'GTX 입구', gate31: 'GTX 입구', zero: '환승 0번', land: '땅', duel: '맞대결', gu: '구별', wave: '30분 지도', score: '종합 점수', insight: '교통과 집값', lines: '집 앞 버스', swap: '맞대결', like: '비슷한 단지', reach: '30분 안 동네', info: '단지', time: '몇 분' };
  // 질문을 누름
  function go(k) {
    var t = snap(NAME[k]), base = trail[0]; if (S.kind === 'lines') t.sub = '';   // 버스 번호(60번 따위)를 다음 지도의 분으로 읽지 않게
    if (S.card === 'reach' && k !== 'reach' && k !== 'then' && k !== 'now') t.pick = base.pick;
    if (k === 'bus' || k === 'town' || k === 'rail') { t.bus = k === 'bus' ? 1 : k === 'town' ? 2 : 0; t.how = k === 'rail' ? 'only' : ''; t.car = 0; t.kind = 'time'; t.card = null; }
    else if (k === 'car' || k === 'morn' || k === 'noon' || k === 'eve') { t.car = k === 'noon' ? 2 : k === 'eve' ? 3 : 1; t.bus = 0; t.how = ''; t.kind = 'time'; t.card = null; }
    else if (k === 'then' || k === 'now') t.when = k;
    else if (k === 'gate' || k === 'gate31' || k === 'zero') { t.kind = k === 'zero' ? 'zero' : 'gate'; t.car = 0; t.card = null; if (k === 'gate31') t.when = 'then'; }
    else if (k === 'land') { t.kind = 'land'; t.sub = LAND[t.sub] ? t.sub : 'z'; t.card = null; }
    else if (k === 'duel') { t.kind = 'duel'; t.card = null; t.car = 0; t.pick = 'to'; if (!t.vs || t.vs.key === t.home.key) t.vs = foe(t.home); }
    else if (k === 'lines') { t.kind = 'lines'; t.card = null; t.sub = ''; t.car = 0; }
    else if (k === 'insight') { t.kind = 'insight'; t.card = null; t.sub = 'f'; }
    else if (k === 'score') { t.kind = 'score'; t.card = null; t.sub = 's'; }
    else if (k === 'gu') { t.kind = 'gu'; t.card = null; }
    else if (k === 'wave') { t.kind = 'wave'; t.card = null; t.sub = LIMS.indexOf(+t.sub) >= 0 ? t.sub : '30'; }
    else if (k === 'swap') { t.home = S.vs; t.vs = S.home; t.how = ''; }
    else if (k === 'time') { t.kind = 'time'; t.card = null; }
    else { t.kind = 'time'; t.card = k; if (k === 'reach') t.pick = 'from'; }
    seen.push(k); track('우리 집 몇분', { 한일: '질문: ' + NAME[k] }); step(t);
  }
  // 버스 ↔ 마을버스, 지금 ↔ 2031년처럼 같은 것을 바꾼 걸음은 잇지 않고 갈아 끼운다
  function twin(a, b) { return [['버스', '마을버스', '전철만'], ['차', '차 아침', '차 낮', '차 저녁'], ['지금', '2031년'], ['GTX 입구', '환승 0번']].some(function (g) { return g.indexOf(a) >= 0 && g.indexOf(b) >= 0; }); }
  // 앞에 지나온 것과 같으면 거기로 돌아가고, 아니면 뒤에 잇는다
  function step(t) { var at = trail.findIndex(function (o) { return alike(o, t); }); return turn(t, function () { trail = at >= 0 ? trail.slice(0, at + 1) : trail.slice(0, trail.length > 1 && twin(trail[trail.length - 1].name, t.name) ? -1 : trail.length).filter(function (o, i) { return !i || o.name !== t.name; }).concat(t); if (trail.length > 5) trail.splice(1, 1); }, !trail.length || trail[trail.length - 1].name !== t.name || trail[trail.length - 1].home.key !== t.home.key); }
  function back(i) { var t = trail[i]; turn(t, function () { trail = trail.slice(0, i + 1); }, true); track('우리 집 몇분', { 한일: '지나온 질문으로' }); }
  // 이름을 적거나 지도를 짚어 곳을 바꿈: 지나온 것도 새 곳으로 다시 본다. 목록 카드에서는 그 곳의 답으로 옮긴다
  function move2(key, o) {
    if (S.card) { var t = leave(snap(o.name.length > 9 ? o.name.slice(0, 8) + '…' : o.name)); t.card = null; t[key] = o; if (S.card === 'reach') t.pick = trail[0].pick; step(t); return; }
    var mixed = trail.some(function (t) { return t[key].key !== trail[0][key].key; });   // 목록에서 골라 온 길이면 이름이 안 맞으니 새로 시작
    var bus0 = S.bus; trail.concat(S).forEach(leave); ++S.ask; turning = false; S[key] = o; if (key === 'home') trail.concat(S).forEach(function (t) { if (t.kind === 'lines') t.sub = ''; }); if (mixed) trail = [snap('처음')]; trail.forEach(function (t) { t[key] = o; carFit(t); }); carFit(S); seen = []; if (S.kind === 'time' && ((S.pick === 'to') === (key === 'home') || S.bus !== bus0)) recolor(); else if (S.kind === 'gu' || S.kind === 'wave' || S.kind === 'lines') still(); else if (S.kind === 'duel') { if (S.vs.key === S.home.key) { S.vs = foe(S.home); trail.forEach(function (t) { if (t.kind === 'duel') t.vs = S.vs; }); } still(); } else show(); save();
  }
  function setHome(h) { move2('home', h); }
  function setDest(d) { move2('dest', d); }
  function setPick(p) {
    if (S.pick === p) return; turning = false; if (S.card === 'reach') { var t = snap('몇 분'); t.pick = p; t.card = null; step(t); return; }
    ++S.ask; S.pick = p; if (trail.length) trail[trail.length - 1].pick = p; if (S.kind === 'time') recolor(); else show(); save(); track('우리 집 몇분', { 한일: p === 'to' ? '가는 곳 고르기' : '우리 집 고르기' });
  }
  // 번지는 움직임 없이 바로 칠한다
  function fresh() { seq++; cancelAnimationFrame(frame); lut(); view.wave = 99; view.from = grid('now'); view.to = S.when === 'then' ? grid('then') : null; view.mix = view.to ? 1 : 0; }
  function still() { fresh(); show(); }
  function fade(to) { var a = view.mix; run(420, function (k) { view.mix = a + (to - a) * (1 - Math.pow(1 - k, 3)); paint(); }, function () { view.mix = to; paint(); }); }
  function setWhen(w) {
    if (S.when === w) return; turning = false; ++S.ask; S.when = w; view.wave = 99; 
    var n = trail.length, t = trail[n - 1]; if (t) { t.when = w; if (t.name === '지금' || t.name === '2031년') t.name = w === 'then' ? '2031년' : '지금'; if (n > 1 && alike(trail[n - 2], t)) trail.pop(); }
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
  // 상태 → 주소. all = 화면 주소에는 안 적는 것(견줄 집, 고른 갈래)까지: 방문 기록에 담는 쪽
  function url(t, all) {
    var dated = ['lines', 'land', 'insight'].indexOf(t.kind) < 0;   // 지금/2031년을 가르는 지도인가
    var q = new URLSearchParams(), put = function (o, a, b, c) { if (o.apt) q.set(a, o.apt[0]); else if (o.ids) q.set(b, o.ids[0]); else q.set(c, o.spot); }, D = t.dest;
    var ex = eg && sample(t.home); if (all || !ex) put(t.home, 'h', 'hs', 'c'); if (all && ex) q.set('x', 1); if (D.ids) q.set('to', D.ids[0]); else if (D.apt) q.set('th', D.apt[0]); else q.set('tc', D.spot);
    if (t.when === 'then' && (all || dated)) q.set('y', '2031'); if (t.pick === 'from') q.set('p', 'from'); if (t.kind !== 'time') q.set('v', KEY[t.kind]); if (t.bus && (all || t.how !== 'auto' || t.kind !== 'time' || t.card)) q.set('b', t.bus); else if (!t.bus && !t.car && t.how === 'only') q.set('b', 0); if (all && t.bus && t.how === 'auto') q.set('ab', 1); if (t.car) q.set('r', t.car);
    if (['land', 'wave', 'score', 'insight', 'lines'].indexOf(t.kind) >= 0 || (all && t.sub)) q.set('s', t.sub); if (t.vs && (all || t.kind === 'duel')) put(t.vs, 'e', 'es', 'ec'); if (t.card) q.set('k', t.card.charAt(0));
    return q.toString();
  }
  /* 고른 집은 이 기기에만 담아 두고(OWN) 다시 오면 그 집을 보여 준다. 주소에 집이 있으면 주소가 먼저이고, 받은 집은 고른 것으로 치지 않는다.
   * eg = 이 기기에서 집을 고른 적이 없다 → 보기 집일 때는 맨 위 칸에 「우리 집 이름을 써 보세요」를 보이고, 화면 주소에도 보기 집을 안 적는다.
   * 방문 기록에는 보기 집이었다고 x=1 을 적어, 집을 고른 뒤 뒤로 가면 보기 집이 아니라 고른 집으로 보여 준다. */
  var OWN = 'mincut-home', INVITE = '우리 집 이름을 써 보세요', eg = false, mine = '';
  function sample(o) { return !!o && !!o.apt && o.apt[1] === FIRST.name && o.apt[3] === FIRST.dong; }
  function demo() { return eg && sample(S.home); }
  function own() { if (mine) return mine; try { var v = localStorage.getItem(OWN) || ''; return /^(h|hs|c)=[^&]{1,60}$/.test(v) ? v : ''; } catch (e) { return ''; } }
  function keepHome(o) { eg = false; mine = o.apt ? 'h=' + o.apt[0] : o.ids ? 'hs=' + encodeURIComponent(o.ids[0]) : 'c=' + o.spot; try { localStorage.setItem(OWN, mine); } catch (e) { /* 저장을 막은 브라우저: 이번 방문만 */ } }
  function link() { return location.origin + location.pathname + '?' + url(S) + extra() + (eg && sample(S.home) ? '&h=' + S.home.apt[0] : ''); }   // 보낼 때는 보기 집도 적는다
  function aptAt(v) { var a = +v && apts.find(function (x) { return x[0] === +v; }); return a ? aptOf(a) : null; }
  function stopAt(v) { return v ? dests.find(function (d) { return d.ids.indexOf(v) >= 0; }) : null; }
  function cellAt(v) { var c = /^(-?\d+)_(-?\d+)$/.exec(v || ''), i = c ? W.at(+c[1], +c[2]) : -1; return i >= 0 ? cellOf(i) : null; }
  function houseOf(q, a, b, c) { var d = stopAt(q.get(b)); return aptAt(q.get(a)) || (d && depart(d)) || cellAt(q.get(c)); }
  function homeOf(text) { return houseOf(new URLSearchParams(text), 'h', 'hs', 'c'); }
  // 주소 → 상태 (모르는 값이면 고른 집, 그것도 없으면 첫 화면의 값)
  function read(text) {
    var q = new URLSearchParams(text), home = (q.get('x') && homeOf(own())) || homeOf(text) || homeOf(own()) || aptOf(apts.find(function (x) { return x[1] === FIRST.name && x[3] === FIRST.dong; }) || apts[0]);
    var dest = stopAt(q.get('to')) || aptAt(q.get('th')) || cellAt(q.get('tc')) || dests.find(function (d) { return d.name === FIRST.dest; }), vs = houseOf(q, 'e', 'es', 'ec');
    var kind = Object.keys(KEY).find(function (k) { return KEY[k] === q.get('v'); }) || 'time', bus = /^[12]$/.test(q.get('b')) ? +q.get('b') : 0, card = ['like', 'reach', 'info'].find(function (c) { return c.charAt(0) === q.get('k'); }) || null, s = q.get('s') || '';
    if (kind !== 'time' || (card !== 'reach' && !home.apt)) card = null; if (vs && vs.key === home.key) vs = null;
    var car = !bus && ['gate', 'zero', 'duel'].indexOf(kind) < 0 && /^[123]$/.test(q.get('r')) ? +q.get('r') : 0;
    var sub = kind === 'land' ? (/^[zcwr]$/.test(s) ? s : 'z') : kind === 'wave' ? (LIMS.indexOf(+s) >= 0 ? s : '30') : kind === 'score' ? (s === 'g' ? 'g' : 's') : kind === 'insight' ? (s === 'p' ? 'p' : 'f') : kind === 'lines' ? s.slice(0, 24) : LIMS.indexOf(+s) >= 0 || /^[zcwrgsfp]$/.test(s) ? s : '';
    return { name: '', how: bus === 1 && q.get('ab') === '1' ? 'auto' : q.get('b') === '0' ? 'only' : '', kind: kind, when: q.get('y') === '2031' ? 'then' : 'now', bus: bus, car: car, sub: sub, card: card, pick: q.get('p') === 'from' || card === 'reach' ? 'from' : 'to', home: home, dest: dest, vs: vs || (kind === 'duel' ? foe(home) : null) };
  }
  // 방문 기록 한 칸 = 카드 한 장. 카드가 바뀌면 새 칸(push), 같은 카드 안에서 바뀐 것은 그 칸을 고쳐 적는다. 칸마다 지나온 카드(trail)를 같이 담는다
  function save(push) {
    try { history[push ? 'pushState' : 'replaceState']({ trail: trail.map(function (t) { return [t.name, url(t, true)]; }) }, '', location.pathname + '?' + url(S) + extra()); } catch (e) { /* 주소를 못 바꿔도 화면은 그대로 */ }
  }
  function kept(state) {   // 방문 기록에 담아 둔 지나온 카드. 못 읽으면 null
    var L = state && state.trail; if (!Array.isArray(L) || !L.length || !L.every(function (r) { return Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string'; })) return null;
    return L.map(function (r) { return Object.assign(read(r[1]), { name: r[0] }); });
  }
  function pathOf(text) {   // 받은 주소 하나로: 첫 답이 아니면 「처음」을 앞에 놓아 되돌아갈 수 있게 한다
    var t = read(text), first = Object.assign({}, t, { name: '처음', how: t.how === 'only' ? 'only' : '', kind: 'time', when: 'now', bus: 0, car: 0, sub: '', card: null, pick: 'to' });
    t.name = t.kind !== 'time' ? NAME[t.kind] : t.card ? NAME[t.card] : t.car ? NAME[['', 'car', 'noon', 'eve'][t.car]] : t.bus ? NAME[t.bus === 2 ? 'town' : 'bus'] : t.when === 'then' ? '2031년' : t.pick === 'from' ? '몇 분' : '';
    return t.name ? [first, t] : [first];
  }
  function revisit(L, q) { return turn(L[L.length - 1], function () { trail = L; if (q != null) readPair(q, S.home); }); }

  /* ---------- 고르기 ---------- */
  var open = null, rows = [], cur = -1;
  var flat = function (s) { return String(s).toLowerCase().replace(/\s/g, ''); };
  var typed = '';   // 칸에 적은 그대로 (띄어 쓴 낱말까지 아파트 찾기에 쓴다)
  function findApt(q, max, go) {
    return all().map(function (o) { var a = o.a; if (o.k === undefined) { o.k = HomeAsks.norm(a[1]); o.t = HomeAsks.norm(a[3]); o.f = HomeAsks.norm(a[2] + a[3]) + o.k; } return [HomeAsks.match(typed || q, o.k, o.t, o.f), a]; })
      .filter(function (r) { return r[0] >= 0; }).sort(function (a, b) { return a[0] - b[0] || b[1][4] - a[1][4]; }).slice(0, max)
      .map(function (r) { var a = r[1]; return { t: a[1], s: a[2] + ' ' + a[3] + (a[4] ? ' · ' + a[4].toLocaleString() + '세대' : ''), go: function () { go(aptOf(a)); } }; });
  }
  function find(kind, q) {
    if (kind !== 'dest') {
      if (!q) return []; var goHome = function (h) { if (kind === 'vs') { setVs(h); return; } keepHome(h); setHome(h); follow(); track('우리 집 몇분', { 한일: '집 바꿈' }); }, H = findApt(q, 40, goHome), q1 = q.replace(/역$/, '') || q;
      var T = dests.filter(function (d) { return flat(d.name).indexOf(q1) >= 0; }).sort(function (a, b) { return flat(a.name).indexOf(q1) - flat(b.name).indexOf(q1) || a.name.length - b.name.length; }).slice(0, 12)
        .map(function (d) { return { t: d.label, s: d.lines.slice(0, 2).join(' · '), go: function () { goHome(depart(d)); } }; });
      if (T.length) { T[0].head = '역에서 떠나기'; if (H.length) H[0].head = '아파트'; } var N = findDong(q, 40, goHome); return /역$/.test(q) ? T.concat(H, N) : H.length ? H.concat(T, N) : N.length && !T.some(function (r) { return flat(r.t) === q1 + '역'; }) ? N.concat(T) : T.concat(N);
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
    if (A.length) A[0].head = '역'; if (B.length) B[0].head = '아파트';
    return A.concat(B, findDong(word, 40, function (d) { setDest(d); follow(); track('우리 집 몇분', { 한일: '가는 곳 바꿈' }); }));
  }
  function list(e, q) {
    open = e; typed = q; rows = find(e.id, flat(q)); cur = -1; var u = $('sug'); u.textContent = '';
    if (!rows.length) { var no = document.createElement('li'); no.className = 'no'; no.textContent = e.id !== 'dest' ? (q ? '찾는 곳이 없습니다. 동이나 역 이름으로 찾거나, ' + (e.id === 'vs' ? '「견줄 집」' : '「우리 집」') + '을 누르고 지도를 짚으세요.' : '단지·동·역 이름을 적어 주세요.') : '찾는 곳이 없습니다. 동이나 역 이름으로 찾거나 지도를 짚으세요.'; u.append(no); }
    rows.forEach(function (r, i) {
      if (r.head) { var hd = document.createElement('li'); hd.className = 'hd'; hd.setAttribute('role', 'presentation'); hd.textContent = r.head; u.append(hd); }
      var l = r.li = document.createElement('li'), s = document.createElement('span'); l.id = 'sg' + i; l.setAttribute('role', 'option'); l.setAttribute('aria-selected', 'false');
      l.append(r.t, s); s.textContent = r.s; l.addEventListener('pointerdown', function (ev) { ev.preventDefault(); }); l.addEventListener('click', function () { choose(i); }); u.append(l);
    });
    u.style.top = e.closest('.f').offsetTop + 42 + 'px'; u.hidden = false; u.scrollTop = 0; e.setAttribute('aria-expanded', 'true');
  }
  function shut() { if (!open) return; var e = open; open = null; $('sug').hidden = true; e.setAttribute('aria-expanded', 'false'); e.removeAttribute('aria-activedescendant'); e.value = e.id === 'home' ? (demo() ? '' : S.home.name) : e.id === 'vs' ? S.vs.name : S.dest.label; fitInput(e); }
  function choose(i) { var r = rows[i], e = open; if (!r) return; shut(); e.blur(); r.go(); }
  function move(d) {
    if (!rows.length) return; var u = $('sug'); if (cur >= 0) rows[cur].li.setAttribute('aria-selected', 'false');
    cur = (cur + d + rows.length) % rows.length; var l = rows[cur].li; l.setAttribute('aria-selected', 'true'); l.scrollIntoView({ block: 'nearest' }); open.setAttribute('aria-activedescendant', l.id);
  }
  function bind() {
    ['home', 'dest', 'vs'].forEach(function (id) {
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
    $('menu').addEventListener('click', function () { var on = document.querySelector('header.top').classList.toggle('open'); this.setAttribute('aria-expanded', String(on)); });
    document.querySelectorAll('#pick button').forEach(function (b) { b.addEventListener('click', function () { setPick(b.dataset.p); }); });
    var m = $('map'), drag = null, slid = false, pinch = null, told = false;
    var tell = function () { if (!told) { told = true; track('우리 집 몇분', { 한일: '지도 키움' }); } };
    var at = function (e) { var r = $('c').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    m.addEventListener('click', function (ev) {
      if (slid) { slid = false; return; }
      var p = at(ev), k = scale(), i = W.near(p[0] / k + cam.x - 0.5 + box.x, p[1] / k + cam.y - 0.5 + box.y);
      if (i < 0) return; if (S.pick === 'to' && S.kind === 'duel') { if (S.vs.cell === i || S.home.cell === i) return; setVs(cellOf(i)); return; } if (S.pick === 'to') { if (S.dest.cell === i) return; setDest(cellOf(i)); } else { if (S.home.cell === i) return; var spotted = cellOf(i); if (S.card !== 'reach') keepHome(spotted); setHome(spotted); } track('우리 집 몇분', { 한일: '지도에서 짚음' });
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
    m.addEventListener('touchstart', function (ev) { if (!ev.target.closest('.zoom,.when2')) touch(ev); }, { passive: false });
    m.addEventListener('touchmove', function (ev) {
      if (!pinch) return; var T = ev.targetTouches; if (ev.cancelable) ev.preventDefault();
      if (pinch.one) { var dx = T[0].clientX - pinch.x, dy = T[0].clientY - pinch.y, k = scale(); if (!pinch.on && Math.hypot(dx, dy) < 6) return; pinch.on = true; look(pinch.cx - dx / k, pinch.cy - dy / k, cam.z); return; }
      if (T.length < 2) return; var c = mid(T), z = pinZ(pinch.z * c.d / pinch.d), n = m.clientWidth / SV.w * z; look(pinch.gx - c.x / n, pinch.gy - c.y / n, z); tell();
    }, { passive: false });
    ['touchend', 'touchcancel'].forEach(function (n) { m.addEventListener(n, function (ev) { if (pinch && (pinch.on || !pinch.one) && ev.cancelable) ev.preventDefault(); touch(ev); }, { passive: false }); });
    ['.zoom', '.when2'].forEach(function (c) { ['click', 'pointerdown'].forEach(function (n) { m.querySelector(c).addEventListener(n, function (ev) { ev.stopPropagation(); }); }); });
    $('zin').addEventListener('click', function () { zoomBy(2); tell(); });
    $('zout').addEventListener('click', function () { zoomBy(0.5); });
    $('zall').addEventListener('click', function () { if (away()) glideTo(SV.x - box.x, SV.y - box.y, 1); else { glideTo(0, 0, least()); tell(); } });
    $('send').textContent = SEND; $('send').addEventListener('click', function () {
      save(); var r = answer(S.when), t = (S.kind === 'gate' ? S.home.name + '에서 GTX 입구까지 걷기' : S.kind === 'duel' ? S.dest.label + '까지 ' + S.home.name + ' vs ' + S.vs.name + ': ' + both(function () { var q = answer(S.when); return q ? q.min + '분' : '길 없음'; }).join(' 대 ') : S.kind === 'lines' ? S.home.name + ' 앞 버스' + (lineOn() ? ' ' + lineOn().name : ' ' + stopsAt().list.length + '개 노선') : S.kind === 'insight' ? '새 노선이 열릴 동네, 교통과 집값' : S.kind === 'score' ? S.home.name + ' 교통 종합 점수' + (spot(S.home) >= 0 ? ' ' + score.total(spot(S.home), S.when === 'then').toFixed(1) + '점' : '') : S.kind === 'gu' ? S.dest.label + '까지 구마다 몇 분?' : S.kind === 'wave' ? S.dest.label + '까지 ' + S.sub + '분 안에 가는 곳 지도' : S.kind === 'land' ? S.home.name + ' 둘레는 어떤 땅?' : S.kind === 'zero' ? S.home.name + '에서 안 갈아타고 가는 도심' : S.home.name + '에서 ' + S.dest.label + '까지 ' + (r ? r.min + '분' : S.car && (spot(S.home) < 0 || spot(S.dest) < 0) ? '가는 길' : '길 없음')) + (S.when === 'then' && ['lines', 'land', 'insight'].indexOf(S.kind) < 0 ? ' (2031년)' : '') + pastSay(), b = $('send');
      track('우리 집 몇분', { 한일: '보내기' });
      var done = function (x) { b.textContent = x; setTimeout(function () { b.textContent = SEND; }, 1800); };
      if (navigator.share) { navigator.share({ title: '몇분컷', text: t, url: link() }).catch(function () { }); return; }
      var cp = navigator.clipboard ? navigator.clipboard.writeText(t + '\n' + link()) : Promise.reject();
      cp.then(function () { done('주소를 복사했습니다'); }, function () { try { history.replaceState(history.state, '', link()); } catch (e) { /* 그대로 */ } done('주소창의 주소를 복사해 주세요'); });
    });
    $('etc').addEventListener('toggle', function () { if (this.open) track('우리 집 몇분', { 한일: '그때 이 집: 더 보기' }); openPrice(); });
    $('past2').addEventListener('click', function () { go('insight'); top2(); });
    var rs = 0; window.addEventListener('resize', function () { clearTimeout(rs); rs = setTimeout(function () { if (window.innerWidth < 900 && window.innerWidth === size.w) return; colors(); size(); show(true); look(cam.x, cam.y, cam.z); }, 80); });
    if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { colors(); paint(); });
  }
  function ruler(v) {
    var own = S.kind === 'land' || S.kind === 'insight' || S.kind === 'score' || S.kind === 'wave' || S.kind === 'duel'; $('rule').classList.toggle('chips', own); if (own) return;
    if (!timed()) {
      var P = STEP[S.kind], n = P.length, k = v == null ? -1 : P.findIndex(function (s) { return v <= s[0]; }), z = S.kind === 'zero';
      $('rule').innerHTML = '<div class="bar">' + P.map(function (s) { return '<i style="background:var(--s' + s[1] + ');width:' + 100 / n + '%"></i>'; }).join('') + '</div>' +
        P.map(function (s, i) { return '<em style="left:' + (i + (z ? 0.5 : 1)) / n * 100 + '%' + (!z && i === n - 1 ? ';transform:translateX(-100%)' : '') + '">' + s[0] + (z ? '곳' : '분') + '</em>'; }).join('') + (k < 0 ? '' : '<u style="left:' + (z ? k + 0.5 : k + (v - (k ? P[k - 1][0] : 0)) / (P[k][0] - (k ? P[k - 1][0] : 0))) / n * 100 + '%"></u>');
      return;
    }
    var h = '<div class="bar">' + LIM.map(function (l, i) { return '<i style="background:var(--s' + (i + 1) + ');width:' + (l - (i ? LIM[i - 1] : 0)) / TOP * 100 + '%"></i>'; }).join('') + '</div>';
    h += LIM.slice(0, 6).map(function (l) { return '<em style="left:' + l / TOP * 100 + '%">' + l + '분</em>'; }).join('') + '<u></u>';
    $('rule').innerHTML = h; var u = $('rule').querySelector('u'); if (v == null) u.style.display = 'none'; else u.style.left = Math.min(v, TOP) / TOP * 100 + '%';
  }
  ruler(); colors();
  load().then(function () {
    // 보내 준 주소가 경기도 칸이면 경기도까지 받고 시작한다
    var past = history.state && Array.isArray(history.state.trail) ? history.state.trail.map(function (r) { return String(r && r[1]); }) : [];
    var far = [location.search].concat(past, homeOf(location.search) ? [] : own()).some(function (x) { var q = new URLSearchParams(x); return ['c', 'tc', 'ec'].some(function (k) { var c = /^(-?\d+)_(-?\d+)$/.exec(q.get(k) || ''); return c && W.at(+c[1], +c[2]) < 0; }) || ['h', 'th', 'e'].some(function (k) { var v = +q.get(k); return v && !apts.some(function (a) { return a[0] === v; }); }) || ['hs', 'to', 'es'].some(function (k) { var v = q.get(k), d = v && dests.find(function (o) { return o.ids.indexOf(v) >= 0; }); return d && W.near(d.x, d.y, 5) < 0; }); });
    return far ? loadMore().catch(function (e) { raw.lost = true; if (window.console) console.warn(e); }) : null;
  }).then(function () {
    eg = !homeOf(own()) && !homeOf(location.search);
    // 새로고침·되돌아옴이면 방문 기록에 담아 둔 길 그대로, 아니면 주소로
    var L = kept(history.state); if (!L || '?' + url(L[L.length - 1]) !== location.search.replace(/[?&][an]=[^&]*/g, '').replace(/^&/, '?')) L = pathOf(location.search);
    readPair(location.search, L[L.length - 1].home);
    var last = L[L.length - 1], base = Object.assign({}, last, { name: '처음', how: last.how === 'only' ? 'only' : '', kind: 'time', when: 'now', bus: 0, car: 0, sub: '', card: null, pick: 'to' });
    ONE.forEach(function (k) { S[k] = base[k]; }); size(); bind(); colors(); trail = [base];
    recolor(); follow(); moved(); document.body.dataset.ready = '1'; if (alike(last, base)) { trail = L; crumbs(); if (/[?&][an]=/.test(location.search)) save(); } else revisit(L);
    try { history.scrollRestoration = 'manual'; } catch (e) { /* 옛 브라우저 */ }   // 안 그러면 뒤로 갔을 때 옛 스크롤 자리(질문 목록)로 끌려 내려가 지도가 안 보인다
    window.addEventListener('popstate', function (e) { revisit(kept(e.state) || pathOf(location.search), location.search).then(function () { setTimeout(function () { top2(true); }, 60); }); });
    var noGg = function () { $('gg').textContent = '경기도 자료를 받지 못해 서울만 보입니다. '; };
    if (raw.more) document.body.dataset.gg = '1'; else if (raw.lost) noGg(); else loadMore().then(function () {
      if (!turning) still(); $('gg').textContent = '동두천·가평·포천·안성은 아직 없습니다.'; document.body.dataset.gg = '1';
    }).catch(function (e) { raw.lost = true; if (S.kind !== 'time') show(); noGg(); if (window.console) console.warn(e); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fitInput($('home')); fitInput($('dest')); });
  }).catch(function (e) {
    $('num').classList.add('none'); $('big').textContent = '자료를 받지 못했습니다'; $('how').textContent = '인터넷 연결을 확인하고 새로고침해 주세요.'; if (window.console) console.warn(e);
  });
})();
