/* StationPriceLayer — 역별 법정동 평당 시세 색칠 레이어
 *
 * 자료: data/station-price.json (StationPrice). 첫 화면에서는 받지 않고, 레이어를 켤 때 KR_loadPriceData() 로 받는다.
 * 색: 5단계 단일 파랑 계열(옅음→짙음). 경계는 값 있는 역의 20·40·60·80% 분위수를 100만원 단위로 반올림해 정한다.
 * 값 없는 역(거래 5건 미만 medianPerPyeong === null 또는 missing)은 회색 원(글자 없음).
 * 원을 누르면 그 역 상세를 '시세' 탭으로 연다. 배경 지도·테마를 바꾸면 restore() 로 다시 단다.
 */
(function (global) {
  'use strict';

  var LAYER = 'price-map';
  var LABEL_LAYER = LAYER + '-label';
  var COLORS = ['#93c5fd', '#569cf5', '#2570e0', '#1646a8', '#112d78'];
  var GRAY = '#9aa1a8';

  var layerOn = false;
  var mapRef = null;
  var stationsRef = null;
  var breaks = [];
  var loadingP = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmt(n) {
    return Math.round(n).toLocaleString('ko-KR');
  }

  function quantile(sorted, p) {
    var pos = (sorted.length - 1) * p;
    var lo = Math.floor(pos);
    var hi = Math.ceil(pos);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  function computeBreaks(values) {
    var s = values.filter(function (v) { return typeof v === 'number' && isFinite(v); })
      .sort(function (a, b) { return a - b; });
    if (!s.length) return [];
    var br = [0.2, 0.4, 0.6, 0.8].map(function (p) {
      return Math.round(quantile(s, p) / 100) * 100;
    });
    for (var i = 1; i < br.length; i++) {
      if (br[i] <= br[i - 1]) br[i] = br[i - 1] + 100;
    }
    return br;
  }

  function buildGeojson() {
    var priced = [];
    var empty = [];
    var vals = [];
    var SP = global.StationPrice;
    if (!SP || !SP.isReady()) return { fc: { type: 'FeatureCollection', features: [] }, breaks: [] };

    (stationsRef || []).forEach(function (f) {
      if (!f || !f.properties || !f.geometry) return;
      var sid = f.properties.id;
      var p = SP.of(sid);
      var ms = SP.missingOf ? SP.missingOf(sid) : null;
      if (!p && !ms) return;
      if (p && p.medianPerPyeong != null) {
        var v = p.medianPerPyeong;
        vals.push(v);
        priced.push({
          type: 'Feature',
          geometry: f.geometry,
          properties: {
            id: sid,
            has: 1,
            pp: v,
            label: SP.pp(v).replace(/원$/, ''),
            name: f.properties.name_ko || ''
          }
        });
      } else {
        empty.push({
          type: 'Feature',
          geometry: f.geometry,
          properties: {
            id: sid,
            has: 0,
            pp: -1,
            label: '',
            name: f.properties.name_ko || ''
          }
        });
      }
    });

    priced.sort(function (a, b) { return a.properties.pp - b.properties.pp; });
    return {
      fc: { type: 'FeatureCollection', features: empty.concat(priced) },
      breaks: computeBreaks(vals)
    };
  }

  function legendTargets() {
    if (typeof document === 'undefined') return [];
    var out = [];
    var mapLg = document.getElementById('pr-map-legend') || document.querySelector('[data-price-legend]');
    if (mapLg) out.push(mapLg);
    var sideLg = document.getElementById('pr-legend');
    if (sideLg && out.indexOf(sideLg) < 0) out.push(sideLg);
    return out;
  }

  function renderLegend(state) {
    var targets = legendTargets();
    if (!targets.length) return;
    var h = '';
    if (state === 'loading') {
      h = '<span class="pr-more">시세 자료를 불러오는 중…</span>';
    } else if (state === 'error' || !breaks.length) {
      h = '<span class="pr-more">시세 자료를 불러오지 못했습니다</span>';
    } else {
      var ranges = [
        '~' + fmt(breaks[0]) + '만',
        fmt(breaks[0]) + '~' + fmt(breaks[1]) + '만',
        fmt(breaks[1]) + '~' + fmt(breaks[2]) + '만',
        fmt(breaks[2]) + '~' + fmt(breaks[3]) + '만',
        fmt(breaks[3]) + '만~'
      ];
      var swatches = ranges.map(function (txt, i) {
        return '<span><i style="background:' + COLORS[i] + '"></i>' + esc(txt) + '</span>';
      }).join('') + '<span><i style="background:' + GRAY + '"></i>거래 적음·자료 없음</span>';
      var meta = global.StationPrice && global.StationPrice.meta ? global.StationPrice.meta() : null;
      var updated = meta && meta.updated ? ' (' + esc(meta.updated) + ')' : '';
      h = '<div class="pr-lg-items">' + swatches + '</div>' +
        '<div class="pr-lg-sub">평당 매매 중위 · 최근 6개월' + updated + '</div>';
    }
    targets.forEach(function (lg) { lg.innerHTML = h; });
  }

  function addLayer() {
    var SP = global.StationPrice;
    if (!mapRef || !SP || !SP.isReady() || !layerOn || mapRef.getSource(LAYER)) return;
    var built = buildGeojson();
    breaks = built.breaks;
    if (breaks.length !== 4) {
      renderLegend('error');
      return;
    }
    var colorExpr = [
      'case',
      ['==', ['get', 'has'], 0], GRAY,
      ['step', ['get', 'pp'],
        COLORS[0],
        breaks[0], COLORS[1],
        breaks[1], COLORS[2],
        breaks[2], COLORS[3],
        breaks[3], COLORS[4]
      ]
    ];
    try {
      mapRef.addSource(LAYER, { type: 'geojson', data: built.fc });
      mapRef.addLayer({
        id: LAYER,
        type: 'circle',
        source: LAYER,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 5, 13, 10],
          'circle-color': colorExpr,
          'circle-opacity': ['case', ['==', ['get', 'has'], 0], 0.78, 0.88],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.5
        }
      });
      mapRef.addLayer({
        id: LABEL_LAYER,
        type: 'symbol',
        source: LAYER,
        minzoom: 11.5,
        filter: ['!=', ['get', 'label'], ''],
        layout: {
          'text-field': ['get', 'label'],
          'text-size': 10.5,
          'text-offset': [0, -1.4],
          'text-font': ['Noto Sans Regular']
        },
        paint: {
          'text-color': '#1f2328',
          'text-halo-color': '#ffffff',
          'text-halo-width': 1.5
        }
      });
      renderLegend();
    } catch (e) { /* 스타일 교체 중이면 restore() 에서 다시 */ }
  }

  function removeLayer() {
    if (!mapRef) return;
    [LABEL_LAYER, LAYER].forEach(function (id) {
      try { if (mapRef.getLayer(id)) mapRef.removeLayer(id); } catch (e) { /* 무시 */ }
    });
    try { if (mapRef.getSource(LAYER)) mapRef.removeSource(LAYER); } catch (e) { /* 무시 */ }
  }

  function turnOffJeonse() {
    if (typeof document !== 'undefined') {
      var jcb = document.getElementById('layer-jeonse');
      if (jcb && jcb.checked) {
        jcb.checked = false;
        jcb.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
    }
    if (global.StationJeonse && global.StationJeonse.isLayerOn && global.StationJeonse.isLayerOn()) {
      global.StationJeonse.setLayer(false);
    }
  }

  function ensureData() {
    var SP = global.StationPrice;
    if (!SP) return Promise.resolve(false);
    if (SP.isReady()) return Promise.resolve(true);
    if (typeof global.KR_loadPriceData === 'function') return global.KR_loadPriceData();
    if (!loadingP) loadingP = SP.load('data/station-price.json');
    return loadingP;
  }

  function setLayer(on) {
    layerOn = !!on;
    var cb = typeof document !== 'undefined' ? document.getElementById('layer-price') : null;
    if (cb && cb.checked !== layerOn) cb.checked = layerOn;
    legendTargets().forEach(function (lg) { lg.hidden = !layerOn; });
    if (!layerOn) {
      removeLayer();
      return;
    }
    if (global.Guide && typeof document !== 'undefined' && document.getElementById('guide-card')) global.Guide.close();
    if (global.leaveRouteMode) global.leaveRouteMode();
    turnOffJeonse();
    if (!global.StationPrice || !global.StationPrice.isReady()) renderLegend('loading');
    ensureData().then(function (ok) {
      if (!layerOn) return;
      if (ok && global.StationPrice && global.StationPrice.isReady()) {
        addLayer();
      } else {
        renderLegend('error');
      }
    });
  }

  function handleMapClick(e) {
    if (!layerOn || !mapRef || !e || !e.point) return false;
    if (!mapRef.getLayer || !mapRef.getLayer(LAYER)) return false;
    var feats = [];
    try {
      var p = e.point;
      var r = 18;
      feats = mapRef.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: [LAYER] });
    } catch (err) { return false; }
    if (!feats.length) return false;
    feats.sort(function (a, b) {
      var qa = mapRef.project(a.geometry.coordinates);
      var qb = mapRef.project(b.geometry.coordinates);
      return Math.hypot(qa.x - e.point.x, qa.y - e.point.y) - Math.hypot(qb.x - e.point.x, qb.y - e.point.y);
    });
    var sid = feats[0].properties && feats[0].properties.id;
    var st = (stationsRef || []).find(function (f) { return f.properties && f.properties.id === sid; });
    if (!st) return false;
    if (typeof global.showStation === 'function') global.showStation(st);
    else if (global.StationDetail && global.StationDetail.show) global.StationDetail.show(st);
    if (global.StationDetail && global.StationDetail.selectTab) global.StationDetail.selectTab('p');
    return true;
  }

  function initLayer(map, stations) {
    mapRef = map;
    stationsRef = stations;
    if (mapRef && mapRef.on && !mapRef.__prHover) {
      mapRef.__prHover = true;
      mapRef.on('mouseenter', LAYER, function () { mapRef.getCanvas().style.cursor = 'pointer'; });
      mapRef.on('mouseleave', LAYER, function () { mapRef.getCanvas().style.cursor = ''; });
    }
    var cb = typeof document !== 'undefined' ? document.getElementById('layer-price') : null;
    if (cb && !cb.__pr) {
      cb.__pr = true;
      cb.addEventListener('change', function () { setLayer(cb.checked); });
      if (cb.checked) setLayer(true);
    }
  }

  function restore() {
    if (layerOn) addLayer();
  }

  global.StationPriceLayer = {
    initLayer: initLayer,
    setLayer: setLayer,
    restore: restore,
    handleMapClick: handleMapClick,
    isLayerOn: function () { return layerOn; },
    breaks: function () { return breaks.slice(); },
    COLORS: COLORS.slice(),
    GRAY: GRAY,
    _computeBreaks: computeBreaks
  };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module !== 'undefined' && module.exports) {
  module.exports = (typeof window !== 'undefined' ? window : globalThis).StationPriceLayer;
}
