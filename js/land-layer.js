/* LandLayer — 첫 지도(index.html)에 큰길·용도지역·중심지·정비구역 깔기 (v399). 켤 때만 자료를 받는다
 *
 * 자료는 home.html 「집 둘레는 어떤 땅?」 과 같다: data/land-road.json · land-zone.json · land-redev.json (만드는 법 data/build_land.js).
 * 자료의 자리는 칸 자리 × 20 정수라, 칸 → 경위도로 되돌려 지도에 올린다 (아래 FIT = data/walk-cells.json 의 fit 과 같은 값, 시험이 견준다).
 * 한 번에 하나만 켠다. 켜면 전철 선과 역 점을 옅게 한다. 길찾기 중에는 옅게 하지 않는다.
 */
(function (global) {
  'use strict';
  var FIT = { x: [206.4999989, 883.6644795, 9.781194079e-06, -11.80587144, 2.514545446e-05, 5.590169307e-05, -0.0004559975885, -0.1348979866, 7.68868735e-05, 0.01165762577], y: [164.9650072, 3.950671284e-06, -1109.87979, 5.727385148e-05, -0.09417718894, -4.699612425, -0.04459533637, -5.257909915e-05, -0.0002825345022, -0.000410564178] };
  var KINDS = {
    w: { name: '큰길 (광로·대로)', file: 'land-road', head: '큰길 (광로·대로)', note: '선 = 폭 25m가 넘는 길. 서울과 경기도', key: [['w4', '폭 50m부터'], ['w3', '35~50m'], ['w2', '25~35m'], ['w1', '폭이 고르지 않아 모름']] },
    z: { name: '용도지역', file: 'land-zone', head: '용도지역 (도시계획)', note: '색 = 도시계획으로 정한 땅의 쓰임. 서울과 경기도', key: [['z1', '상업지역'], ['z2', '준주거지역'], ['z3', '준공업지역']] },
    c: { name: '중심지', file: 'land-zone', head: '서울 중심지 75곳', note: '서울 도시기본계획이 정한 곳, 2021년 기준', key: [['c1', '도심 3'], ['c2', '광역중심 7'], ['c3', '지역중심 12'], ['c4', '지구중심 53']] },
    r: { name: '정비구역', file: 'land-redev', head: '정비구역 (서울)', note: '색 = 재개발·재건축 따위가 나아간 단계. 자료는 늦을 수 있습니다', key: [['r1', '준비·큰 묶음(테두리만)'], ['r2', '구역 정함'], ['r3', '조합'], ['r4', '허가'], ['r5', '공사 중'], ['r6', '끝남']] }
  };
  var LIGHT = { z1: '#d63d3d', z2: '#e8962e', z3: '#7a5bc7', c1: '#7a1f5c', c2: '#b0447f', c3: '#cf7fa8', c4: '#e0b0c8', w1: '#8e979f', w2: '#5f86c9', w3: '#1b64da', w4: '#0a1f4d', r1: '#7d868e', r2: '#9ccfb0', r3: '#4fae7a', r4: '#1f8453', r5: '#0b4f30', r6: '#a9a49a' };
  var DARK = { z1: '#f0605c', z2: '#f2ae4e', z3: '#a48bea', c1: '#ffc4e2', c2: '#ea86b9', c3: '#b05c88', c4: '#76435f', w1: '#8b949c', w2: '#5f86c9', w3: '#82adfa', w4: '#f1f6ff', r1: '#a0a8b0', r2: '#2f6b4a', r3: '#3f9a68', r4: '#6fcf99', r5: '#c8f7dc', r6: '#6d6961' };
  var SRC = 'land-kind', IDS = ['land-fill', 'land-edge', 'land-line'], GROUP = [0, 0, 0, 0, 1, 2];
  var map = null, on = null, ask = 0, docs = {}, made = {}, base = {}, box = null;

  function f(k, g, l) { var a = FIT[k]; return a[0] + a[1] * g + a[2] * l + a[3] * g * l + a[4] * l * l + a[5] * g * g + a[6] * g * g * l + a[7] * g * l * l + a[8] * l * l * l + a[9] * g * g * g; }
  // 칸 자리 → [경도, 위도]. 거의 곧은 식이라 어림을 두세 번 고치면 1cm 안으로 든다
  function geo(x, y) {
    var g = (x - FIT.x[0]) / FIT.x[1], l = (y - FIT.y[0]) / FIT.y[2];
    for (var i = 0; i < 4; i++) { var a = FIT.x[1] + FIT.x[3] * l, b = FIT.x[3] * g, c = FIT.y[3] * l, d = FIT.y[2] + FIT.y[3] * g, u = x - f('x', g, l), v = y - f('y', g, l), D = a * d - b * c; g += (u * d - v * b) / D; l += (a * v - c * u) / D; }
    return [Math.round((127 + g) * 1e6) / 1e6, Math.round((37.55 + l) * 1e6) / 1e6];
  }
  function open(d, q, ring) { var o = [], x = 0, y = 0; for (var i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; o.push(geo(x / q, y / q)); } if (ring) o.push(o[0]); return o; }
  function area(polys, q, p) { return { type: 'Feature', properties: p, geometry: { type: 'MultiPolygon', coordinates: polys.map(function (P) { return P.map(function (r) { return open(r, q, true); }); }) } }; }
  function build(k, doc) {
    var q = doc.scale, F;
    if (k === 'w') F = doc.road.map(function (r) { return { type: 'Feature', properties: { k: r[1] >= 50 ? 'w4' : r[1] >= 35 ? 'w3' : r[1] >= 25 ? 'w2' : 'w1' }, geometry: { type: 'LineString', coordinates: open(r[2], q) } }; });
    else if (k === 'z') F = doc.zone.map(function (z) { return area([z[1]], q, { k: 'z' + (GROUP[z[0]] + 1) }); });
    else if (k === 'c') F = doc.center.map(function (c) { return area(c[4], q, { k: 'c' + (c[0] + 1), n: c[1] }); });
    else F = doc.redev.map(function (r) { return area(r[6], q, { k: 'r' + (r[0] + 1), wide: r[1] ? 1 : 0 }); });
    return { type: 'FeatureCollection', features: F };
  }

  function dark() { var t = document.body.dataset.theme; return (location.hash || '') === '#satellite' || t === 'dark' || t === 'eclipse' || t === 'neon'; }
  function paint() { var C = dark() ? DARK : LIGHT, e = ['match', ['get', 'k']]; KINDS[on].key.forEach(function (q) { e.push(q[0], C[q[0]]); }); e.push(C.w1); return e; }
  function clear() { IDS.forEach(function (id) { if (map.getLayer(id)) map.removeLayer(id); }); if (map.getSource(SRC)) map.removeSource(SRC); }
  function add() {
    if (!on || !made[on] || !map.getLayer('rail-lines-casing')) return;
    clear(); map.addSource(SRC, { type: 'geojson', data: made[on], tolerance: 0.3 }); var under = 'rail-lines-casing', col = paint();
    if (on === 'w') map.addLayer({ id: 'land-line', type: 'line', source: SRC, layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['match', ['get', 'k'], 'w4', 3, 'w3', 2, 'w2', 1, 0] }, paint: { 'line-color': col, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, ['match', ['get', 'k'], 'w4', 2, 'w3', 1.2, 'w2', 0.7, 0.5], 12, ['match', ['get', 'k'], 'w4', 5, 'w3', 3.4, 'w2', 2.2, 1.6], 16, ['match', ['get', 'k'], 'w4', 14, 'w3', 10, 'w2', 7, 5]] } }, under);
    else {
      map.addLayer({ id: 'land-fill', type: 'fill', source: SRC, filter: ['all', ['!=', ['get', 'k'], 'r1'], ['!=', ['get', 'wide'], 1]], paint: { 'fill-color': col, 'fill-opacity': on === 'c' ? 0.6 : 0.8 } }, under);
      map.addLayer({ id: 'land-edge', type: 'line', source: SRC, paint: { 'line-color': ['case', ['==', ['get', 'wide'], 1], (dark() ? DARK : LIGHT).r1, col], 'line-width': 1.2 } }, under);
    }
    dim();
  }
  function routing() { return !!global.KR_routeOn && global.KR_routeOn(); }
  // 옅게: 원래 값은 처음 켤 때 한 번 적어 둔다
  var FAINT = [['rail-lines', 'line-opacity', 0.2], ['rail-lines-casing', 'line-opacity', 0.15], ['rail-lines-unopened-label', 'text-opacity', 0.45], ['rail-stations', 'circle-opacity', 0.25], ['rail-stations', 'circle-stroke-opacity', 0.25]];
  function faint() { return FAINT.concat(Object.keys(base).filter(function (id) { return id !== 'rail-lines' && id !== 'rail-lines-casing'; }).map(function (id) { return [id, 'line-opacity', 0.2]; })); }
  function put(q, v) { if (map.getLayer(q[0])) try { map.setPaintProperty(q[0], q[1], v); } catch (e) { /* 스타일을 바꾸는 사이 */ } }
  function dim() { if (on && !routing()) faint().forEach(function (q) { put(q, q[2]); }); }
  function bright() { if (routing()) return; faint().forEach(function (q) { put(q, base[q[0]] == null ? 1 : base[q[0]]); }); if (global.Plan5Layer && Plan5Layer.syncDim) Plan5Layer.syncDim(); }

  function legend(text) {
    if (!box) { box = document.createElement('div'); box.id = 'land-map-legend'; box.className = 'pr-map-legend'; box.setAttribute('role', 'region'); (document.getElementById('map-wrap') || document.body).appendChild(box); }
    box.textContent = ''; box.hidden = !on; if (!on) return; var K = KINDS[on], C = dark() ? DARK : LIGHT, b = document.createElement('b'), u = document.createElement('div'), s = document.createElement('div'); box.setAttribute('aria-label', K.name + ' 범례');
    b.textContent = K.head; u.className = 'pr-lg-items'; K.key.forEach(function (q) { var a = document.createElement('span'), i = document.createElement('i'); i.style.borderRadius = '2px'; if (q[0] === 'r1') i.style.boxShadow = 'inset 0 0 0 2px ' + C.r1; else i.style.background = C[q[0]]; a.append(i, q[1]); u.append(a); });
    s.className = 'pr-lg-sub'; s.textContent = text || K.note; box.append(b, u, s);
  }
  function marks() { Object.keys(KINDS).forEach(function (k) { var c = document.getElementById('layer-land-' + k); if (c) c.checked = on === k; var b = document.querySelector('[data-land="' + k + '"]'); if (b) { b.setAttribute('aria-pressed', String(on === k)); b.classList.toggle('active', on === k); } }); if (global.ActiveLayers) ActiveLayers.update(); }
  function get(k) { var u = KINDS[k].file; return docs[u] || (docs[u] = fetch('data/' + u + '.json').then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }).catch(function (e) { docs[u] = null; throw e; })); }
  function set(k) {
    var my = ++ask, was = on; on = k && KINDS[k] ? k : null; marks();
    if (!on) { clear(); if (was) bright(); legend(); return Promise.resolve(); }
    if (global.Guide) global.Guide.close();   // 첫 방문 안내 창이 범례를 덮는다. 지도를 쓰기 시작했으니 닫는다
    var price = document.getElementById('layer-price'); if (price && price.checked) price.click();   // 범례 자리가 같다
    clear(); legend(made[on] ? '' : '자료를 받는 중입니다.');
    return get(on).then(function (d) { if (my !== ask) return; made[on] = made[on] || build(on, d); add(); legend(); })
      .catch(function (e) { if (my !== ask) return; on = null; marks(); clear(); bright(); legend(); if (global.setStatus) setStatus('땅 자료를 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); console.warn(e); });
  }
  function init(m, o) {
    map = m; base = o.base;
    Object.keys(KINDS).forEach(function (k) {
      var c = document.getElementById('layer-land-' + k), b = document.querySelector('[data-land="' + k + '"]');
      if (c) { c.addEventListener('change', function () { set(c.checked ? k : null); }); if (c.checked) set(k); }
      if (b) b.addEventListener('click', function () { set(on === k ? null : k); });
    });
    var price = document.getElementById('layer-price'), plan = document.getElementById('layer-plan5');
    if (price) price.addEventListener('change', function () { if (price.checked && on) set(null); });
    if (plan) plan.addEventListener('change', function () { setTimeout(dim, 0); });
  }
  var api = { init: init, set: set, restore: function () { if (on) { add(); legend(made[on] ? '' : '자료를 받는 중입니다.'); } }, sync: dim, isOn: function () { return on; }, name: function () { return on ? KINDS[on].name : ''; }, geo: geo, build: build, FIT: FIT, KINDS: KINDS, LIGHT: LIGHT, DARK: DARK };
  global.LandLayer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
