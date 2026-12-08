/* 제5차 국가철도망 구축계획(안) 수도권 지도 레이어 (v357)
 *
 * - 체크박스(#layer-plan5)를 켤 때 data/plan5.geojson 을 처음 한 번만 받는다.
 * - 계획 반영(신규·이월) = 진보라(#6A1B9A, 다크·위성 #CE93D8) 실선 / 추가 검토 = 연한 점선 [2,2].
 * - 켜져 있는 동안 기존 노선 선들은 0.35 로 흐리게 하고, 끄면 app.js 기준 투명도(0.9 / CASING / UNOPENED)로 복원한다.
 *   (길찾기 highlightRoute 표시 중에는 경로 투명도를 덮지 않으며, clearRouteHighlight·restoreCustomLayers 끝에서 다시 흐리게.)
 * - 선을 누르면 짧은 설명 팝업(closeButton:true, Esc 닫기, 출처 도메인 이름, line_page 링크).
 * - PC = 좌상단 #al-chip 아래, 폰(≤980px) = 기본 접힌 한 줄 칩(패널·서랍 열림 시 숨김).
 */
(function (global) {
  'use strict';

  var SRC = 'plan5-lines';
  var L_CASING = 'plan5-casing';
  var L_REVIEW_CASING = 'plan5-review-casing';
  var L_REVIEW = 'plan5-review';
  var L_PLAN = 'plan5-plan';
  var L_LABEL = 'plan5-label';
  var LAYERS = [L_LABEL, L_PLAN, L_REVIEW, L_REVIEW_CASING, L_CASING];

  var COLOR_LIGHT = '#6A1B9A';
  var COLOR_DARK = '#CE93D8';
  var DIM_OPACITY = 0.35;
  var DEFAULT_BASE_OPACITIES = {
    'rail-lines': 0.9,
    'rail-lines-casing': 0.9,
    'rail-lines-unopened': 0.75,
    'rail-lines-planned': 0.75,
    'rail-lines-proposed': 0.75,
  };

  var BADGE_TEXT = {
    '신규': '5차 신규',
    '이월': '5차 이월(4차에서 넘어옴)',
    '추가 검토': '5차 추가 검토(반영 아님)',
  };

  var DOMAIN_NAMES = {
    'redaily.co.kr': '철도경제신문',
    'molit.go.kr': '국토교통부',
    'korea.kr': '대한민국 정책브리핑',
    'koti.re.kr': '한국교통연구원',
  };

  var map = null;
  var baseOpacities = Object.assign({}, DEFAULT_BASE_OPACITIES);
  var on = false;
  var dataCache = null;
  var loadingP = null;
  var legendEl = null;
  var popup = null;
  var sheetEl = null;
  var listenersBound = false;
  var routeCollapsed = false;
  var openBeforeRoute = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function isDarkBg() {
    if (typeof document === 'undefined') return false;
    var h = (typeof location !== 'undefined' && location.hash) ? location.hash.replace('#', '') : '';
    if (h === 'satellite') return true;
    var th = document.body && document.body.dataset ? document.body.dataset.theme : '';
    return th === 'dark' || th === 'eclipse' || th === 'neon';
  }

  function isMobile() {
    return !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 980px)').matches);
  }

  function isPhone() {
    return !!(typeof window !== 'undefined' && ((window.matchMedia && window.matchMedia('(max-width: 768px)').matches) || window.innerWidth <= 768));
  }

  function isRouteActive() {
    return !!(map && map.getLayer && (map.getLayer('route-highlight-line') || map.getLayer('route-casing')));
  }

  function sourceLabel(url, explicitLabel) {
    if (explicitLabel) return String(explicitLabel);
    try {
      var host = new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
      return DOMAIN_NAMES[host] || host;
    } catch (e) {
      return '출처';
    }
  }

  function notify(msg) {
    if (global.UI && typeof global.UI.setStatus === 'function') {
      global.UI.setStatus(msg);
      return;
    }
    var st = typeof document !== 'undefined' ? document.getElementById('status') : null;
    if (st) st.textContent = msg;
  }

  function injectCss() {
    if (typeof document === 'undefined' || document.getElementById('p5-style')) return;
    var s = document.createElement('style');
    s.id = 'p5-style';
    s.textContent =
      '#plan5-legend{position:absolute;top:104px;left:12px;z-index:26;width:252px;max-width:calc(100vw - 24px);' +
      'padding:8px 10px;background:var(--panel);color:var(--text);border:1px solid var(--border);' +
      'border-radius:12px;box-shadow:var(--shadow,0 4px 16px rgba(0,0,0,.14));font-size:var(--fs-xs);line-height:1.45;box-sizing:border-box}' +
      '#plan5-legend[hidden]{display:none}' +
      '#plan5-legend .p5-bar{display:flex;align-items:center;gap:6px}' +
      '#plan5-legend .p5-toggle{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:6px;padding:2px 0;' +
      'border:0;background:none;color:var(--text);font:inherit;font-size:var(--fs-xs);font-weight:700;text-align:left;cursor:pointer}' +
      '#plan5-legend .p5-toggle:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:4px}' +
      '#plan5-legend .p5-caret{margin-left:auto;color:var(--muted);font-size:var(--fs-xs);flex:none}' +
      '#plan5-legend.open .p5-caret{transform:rotate(90deg)}' +
      '#plan5-legend .p5-chip-hint{font-weight:500;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '#plan5-legend.open .p5-chip-hint{display:none}' +
      '#plan5-legend .p5-close{flex:none;border:none;background:none;color:var(--muted);' +
      'font-size:var(--fs-md);line-height:1;padding:4px 6px;border-radius:6px;cursor:pointer}' +
      '#plan5-legend .p5-close:hover{background:var(--hover);color:var(--text)}' +
      '#plan5-legend .p5-close:focus-visible{outline:2px solid var(--accent);outline-offset:1px}' +
      '#plan5-legend .p5-body{margin-top:6px;padding-top:6px;border-top:1px solid var(--border)}' +
      '#plan5-legend:not(.open) .p5-body{display:none}' +
      '#plan5-legend .p5-row{display:flex;align-items:center;gap:8px;margin:3px 0;color:var(--text-2)}' +
      '#plan5-legend .p5-sw{width:26px;height:0;display:inline-block;flex:none}' +
      '#plan5-legend .p5-sw-plan{border-top:4px solid #6A1B9A;border-radius:2px}' +
      '#plan5-legend .p5-sw-review{border-top:3px dashed rgba(106,27,154,.65)}' +
      'body[data-theme="dark"] #plan5-legend .p5-sw-plan,body[data-theme="eclipse"] #plan5-legend .p5-sw-plan,body[data-theme="neon"] #plan5-legend .p5-sw-plan{border-top-color:#CE93D8}' +
      'body[data-theme="dark"] #plan5-legend .p5-sw-review,body[data-theme="eclipse"] #plan5-legend .p5-sw-review,body[data-theme="neon"] #plan5-legend .p5-sw-review{border-top-color:rgba(206,147,216,.8)}' +
      '#plan5-legend .p5-note{margin:6px 0 0;color:var(--muted);font-size:var(--fs-xs)}' +
      '#plan5-legend .p5-unmapped{margin-top:7px;padding-top:6px;border-top:1px solid var(--border)}' +
      '#plan5-legend .p5-unmapped summary{cursor:pointer;color:var(--text-2);font-weight:600;list-style:none;display:flex;align-items:center;gap:4px}' +
      '#plan5-legend .p5-unmapped summary::-webkit-details-marker{display:none}' +
      '#plan5-legend .p5-unmapped summary::before{content:"\\25B8";font-size:var(--fs-xs);color:var(--muted)}' +
      '#plan5-legend .p5-unmapped[open] summary::before{content:"\\25BE"}' +
      '#plan5-legend .p5-unmapped ul{margin:5px 0 0;padding:0;list-style:none;max-height:170px;overflow-y:auto}' +
      '#plan5-legend .p5-unmapped li{padding:4px 0;border-top:1px dashed var(--border);font-size:var(--fs-xs);color:var(--text-2)}' +
      '#plan5-legend .p5-unmapped li:first-child{border-top:none}' +
      '#plan5-legend .p5-unmapped li b{color:var(--text);font-weight:600}' +
      '#plan5-legend .p5-unmapped li span{display:block;color:var(--muted);margin-top:1px}' +
      '.p5-popup{min-width:200px;max-width:292px;font-size:var(--fs-sm);line-height:1.5}' +
      '.p5-pop-title{font-weight:700;font-size:var(--fs-md);letter-spacing:-.02em;color:var(--text);padding-right:24px;margin-bottom:5px;word-break:keep-all}' +
      '.p5-badge-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:5px}' +
      '.p5-badge{display:inline-block;font-size:var(--fs-xs);font-weight:700;padding:2px 7px;border-radius:999px;white-space:nowrap}' +
      '.p5-badge-plan{background:rgba(106,27,154,.14);color:#6A1B9A;border:1px solid rgba(106,27,154,.35)}' +
      '.p5-badge-review{background:var(--surface);color:var(--text-2);border:1px solid var(--border)}' +
      'body[data-theme="dark"] .p5-badge-plan,body[data-theme="eclipse"] .p5-badge-plan,body[data-theme="neon"] .p5-badge-plan{background:rgba(206,147,216,.2);color:#e1bee7;border-color:rgba(206,147,216,.45)}' +
      '.p5-upgrade{font-size:var(--fs-xs);color:var(--muted);font-weight:600}' +
      '.p5-span{color:var(--text);font-weight:500;margin-bottom:4px;word-break:keep-all}' +
      '.p5-meta{font-size:var(--fs-xs);color:var(--muted);margin-bottom:4px}' +
      '.p5-approx-warn{font-size:var(--fs-xs);color:var(--warn-text,#8a5300);background:rgba(234,179,8,.12);' +
      'border:1px solid rgba(234,179,8,.4);border-radius:6px;padding:4px 7px;margin:5px 0;line-height:1.4}' +
      '.p5-note-line{font-size:var(--fs-xs);color:var(--text-2);margin:4px 0}' +
      '.p5-links{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-top:6px;padding-top:6px;border-top:1px solid var(--border);font-size:var(--fs-xs);color:var(--muted)}' +
      '.p5-links a{color:var(--accent);text-decoration:none;font-weight:600}' +
      '.p5-links a:hover{text-decoration:underline}' +
      '.p5-pop .maplibregl-popup-content{max-width:min(320px,calc(100vw - 24px));box-sizing:border-box}' +
      '#p5-sheet{position:fixed;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom,0px));z-index:43;' +
      'max-height:50vh;overflow:auto;overscroll-behavior:contain;box-sizing:border-box;' +
      'padding:14px 14px 12px;background:var(--panel);color:var(--text);border:1px solid var(--border);' +
      'border-radius:12px;box-shadow:var(--shadow-lg,0 12px 32px rgba(16,24,40,.14))}' +
      '#p5-sheet.p5-above-tabbar{bottom:calc(var(--p5-tabbar-h,56px) + 8px + env(safe-area-inset-bottom))}' +
      '#p5-sheet[hidden]{display:none}' +
      '#p5-sheet .p5-popup{min-width:0;max-width:none}' +
      '#p5-sheet .p5-pop-title{padding-right:44px}' +
      '#p5-sheet .p5-sheet-close{position:absolute;top:4px;right:4px;width:44px;height:44px;min-width:44px;min-height:44px;' +
      'display:inline-flex;align-items:center;justify-content:center;border:none;background:none;color:var(--muted);' +
      'font-size:var(--fs-xl);line-height:1;padding:0;border-radius:8px;cursor:pointer}' +
      '#p5-sheet .p5-sheet-close:hover{background:var(--hover);color:var(--text)}' +
      '#p5-sheet .p5-sheet-close:focus-visible{outline:2px solid var(--accent);outline-offset:1px}' +
      '@media (min-width:981px){body:not(.sidebar-hidden) #plan5-legend{left:356px}body.sidebar-hidden #plan5-legend{left:12px}}' +
      '@media (max-width:980px){' +
      '#plan5-legend{top:62px;left:10px;right:auto;width:auto;max-width:calc(100vw - 20px);padding:5px 9px}' +
      '#plan5-legend.open{width:min(264px,calc(100vw - 20px));padding:8px 10px}' +
      '#plan5-legend .p5-unmapped ul{max-height:140px}' +
      'body:has(#sd-panel.sd-open) #plan5-legend,' +
      'body:has(#route-panel:not([hidden])) #plan5-legend,' +
      'body:has(#draw-panel:not([hidden])) #plan5-legend,' +
      'body:has(.rkp:not([hidden])) #plan5-legend,' +
      'body:has(#p5-sheet:not([hidden])) #plan5-legend,' +
      'body.tb-more-open #plan5-legend,' +
      'body.drawer-open #plan5-legend{display:none}}';
    document.head.appendChild(s);
  }

  function ensureLegend() {
    if (typeof document === 'undefined') return null;
    injectCss();
    if (!legendEl) {
      legendEl = document.createElement('div');
      legendEl.id = 'plan5-legend';
      legendEl.setAttribute('role', 'region');
      legendEl.setAttribute('aria-label', '5차 철도망 계획 범례');
      legendEl.hidden = true;
      var host = document.getElementById('map-wrap') || document.body;
      host.appendChild(legendEl);
    }
    return legendEl;
  }

  function positionBelowChip() {
    if (!legendEl || isMobile()) {
      if (legendEl && isMobile()) legendEl.style.top = '';
      return;
    }
    var chip = document.getElementById('al-chip');
    if (chip && !chip.hidden) {
      var r = chip.getBoundingClientRect();
      var wrap = document.getElementById('map-wrap');
      var wt = wrap ? wrap.getBoundingClientRect().top : 0;
      if (r.height > 0) {
        legendEl.style.top = Math.round(r.bottom - wt + 8) + 'px';
        return;
      }
    }
    legendEl.style.top = '';
  }

  function setLegendOpen(open) {
    if (!legendEl) return;
    legendEl.classList.toggle('open', !!open);
    var toggleBtn = legendEl.querySelector('.p5-toggle');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function syncRoute(active) {
    var routeOn = active === undefined ? isRouteActive() : !!active;
    if (isMobile()) return;
    if (routeOn) {
      if (legendEl && !legendEl.hidden) {
        if (!routeCollapsed) {
          openBeforeRoute = legendEl.classList.contains('open');
          routeCollapsed = true;
        }
        setLegendOpen(false);
        positionBelowChip();
      }
      return;
    }
    if (routeCollapsed) {
      var restoreOpen = openBeforeRoute !== null ? openBeforeRoute : true;
      routeCollapsed = false;
      openBeforeRoute = null;
      if (legendEl && !legendEl.hidden) {
        setLegendOpen(restoreOpen);
        positionBelowChip();
      }
    }
  }

  function renderLegend() {
    var el = ensureLegend();
    if (!el) return;
    var unmapped = (dataCache && Array.isArray(dataCache.unmapped)) ? dataCache.unmapped : [];
    var counts = (dataCache && dataCache.meta && dataCache.meta.counts) ? dataCache.meta.counts : null;
    var planCnt = counts ? ' (' + counts.plan + ')' : '';
    var revCnt = counts ? ' (' + counts.review + ')' : '';

    var unmappedHtml = '';
    if (unmapped.length) {
      unmappedHtml =
        '<details class="p5-unmapped">' +
          '<summary>지도에 못 그린 사업 ' + unmapped.length + '개</summary>' +
          '<ul>' +
            unmapped.map(function (u) {
              return '<li><b>' + esc(u.name) + '</b> (' + esc(u.kind) + ')' +
                '<span>' + esc(u.reason || u.span || '구간 미확인') + '</span></li>';
            }).join('') +
          '</ul>' +
        '</details>';
    }

    var routeOn = isRouteActive();
    var startOpen = !isMobile() && !routeOn;
    if (routeOn && !isMobile()) {
      if (!routeCollapsed) openBeforeRoute = true;
      routeCollapsed = true;
    }
    el.classList.toggle('open', startOpen);

    el.innerHTML =
      '<div class="p5-bar">' +
        '<button type="button" class="p5-toggle" aria-expanded="' + (startOpen ? 'true' : 'false') + '" aria-controls="p5-body">' +
          '<span>5차 철도망(안)</span>' +
          '<span class="p5-chip-hint">실선 반영 · 점선 검토</span>' +
          '<span class="p5-caret" aria-hidden="true">&#9656;</span>' +
        '</button>' +
        '<button type="button" class="p5-close" aria-label="5차 철도망 계획 끄기" title="끄기">&times;</button>' +
      '</div>' +
      '<div id="p5-body" class="p5-body">' +
        '<div class="p5-row"><span class="p5-sw p5-sw-plan" aria-hidden="true"></span>계획 반영(신규·이월)' + esc(planCnt) + '</div>' +
        '<div class="p5-row"><span class="p5-sw p5-sw-review" aria-hidden="true"></span>추가 검토' + esc(revCnt) + '</div>' +
        '<p class="p5-note">안 — 확정 고시 전 (2026-12-04 공청회 · 수도권) · 선을 눌러 설명 보기</p>' +
        unmappedHtml +
      '</div>';

    var toggleBtn = el.querySelector('.p5-toggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        var next = !el.classList.contains('open');
        setLegendOpen(next);
        if (routeCollapsed) openBeforeRoute = next;
      });
    }
    var closeBtn = el.querySelector('.p5-close');
    if (closeBtn) closeBtn.addEventListener('click', function () { setOn(false); });
    setTimeout(positionBelowChip, 80);
  }

  /* ---------- 기존 노선 투명도 흐리게 / 기준값 복원 ---------- */
  function applyDim() {
    if (!on || !map || isRouteActive()) return;
    Object.keys(baseOpacities).forEach(function (id) {
      if (!map.getLayer(id)) return;
      try {
        map.setPaintProperty(id, 'line-opacity', id === 'rail-lines-casing' ? 0.25 : DIM_OPACITY);
      } catch (e) { /* 무시 */ }
    });
  }

  function restoreDim() {
    if (!map || isRouteActive()) return;
    Object.keys(baseOpacities).forEach(function (id) {
      if (!map.getLayer(id)) return;
      try {
        map.setPaintProperty(id, 'line-opacity', baseOpacities[id]);
      } catch (e) { /* 무시 */ }
    });
  }

  function syncDim() {
    if (!on || isRouteActive()) return;
    applyDim();
  }

  /* ---------- MapLibre 레이어 ---------- */
  function addLayers() {
    if (!map || !on || !dataCache || !map.getStyle()) return;
    if (map.getSource(SRC)) {
      applyDim();
      return;
    }
    var dark = isDarkBg();
    var lineColor = dark ? COLOR_DARK : COLOR_LIGHT;
    var casingColor = dark ? 'rgba(18, 8, 28, 0.85)' : '#ffffff';
    var before = map.getLayer('rail-stations') ? 'rail-stations' : undefined;
    try {
      map.addSource(SRC, { type: 'geojson', data: dataCache });
      map.addLayer({
        id: L_CASING,
        type: 'line',
        source: SRC,
        filter: ['==', ['get', 'style'], 'plan'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': casingColor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 5, 11, 6.2, 15, 8.5],
          'line-opacity': dark ? 0.85 : 0.65,
        },
      }, before);
      if (dark) {
        map.addLayer({
          id: L_REVIEW_CASING,
          type: 'line',
          source: SRC,
          filter: ['==', ['get', 'style'], 'review'],
          layout: { 'line-join': 'round', 'line-cap': 'butt' },
          paint: {
            'line-color': casingColor,
            'line-width': 4.8,
            'line-opacity': 0.55,
            'line-dasharray': [2, 2],
          },
        }, before);
      }
      map.addLayer({
        id: L_REVIEW,
        type: 'line',
        source: SRC,
        filter: ['==', ['get', 'style'], 'review'],
        layout: { 'line-join': 'round', 'line-cap': 'butt' },
        paint: {
          'line-color': lineColor,
          'line-width': 3,
          'line-opacity': dark ? 0.75 : 0.55,
          'line-dasharray': [2, 2],
        },
      }, before);
      map.addLayer({
        id: L_PLAN,
        type: 'line',
        source: SRC,
        filter: ['==', ['get', 'style'], 'plan'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': lineColor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 11, 4, 15, 6],
          'line-opacity': 0.95,
        },
      }, before);
      map.addLayer({
        id: L_LABEL,
        type: 'symbol',
        source: SRC,
        minzoom: 10,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 320,
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 11.5,
          'text-keep-upright': true,
        },
        paint: dark
          ? { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.85)', 'text-halo-width': 1.6 }
          : { 'text-color': '#4A148C', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 },
      }, before);
      applyDim();
    } catch (e) { /* 스타일 교체 중이면 restore() 에서 다시 */ }
  }

  function removeLayers() {
    if (!map) return;
    LAYERS.forEach(function (id) {
      try { if (map.getLayer(id)) map.removeLayer(id); } catch (e) { /* 무시 */ }
    });
    try { if (map.getSource(SRC)) map.removeSource(SRC); } catch (e) { /* 무시 */ }
  }

  /* ---------- 팝업 / 폰 아래 시트 ---------- */
  function isPopupOpen() {
    return !!(popup || (sheetEl && !sheetEl.hidden));
  }

  function ensureSheet() {
    if (typeof document === 'undefined') return null;
    injectCss();
    if (!sheetEl) {
      sheetEl = document.createElement('div');
      sheetEl.id = 'p5-sheet';
      sheetEl.className = 'p5-sheet';
      sheetEl.setAttribute('role', 'dialog');
      sheetEl.hidden = true;
      ['touchstart', 'touchmove', 'touchend', 'mousedown', 'pointerdown', 'pointermove', 'wheel', 'dblclick'].forEach(function (ev) {
        sheetEl.addEventListener(ev, function (e) { e.stopPropagation(); });
      });
      document.body.appendChild(sheetEl);
    }
    return sheetEl;
  }

  function positionSheet() {
    if (!sheetEl || typeof document === 'undefined') return;
    var tab = document.getElementById('tabbar');
    var show = false;
    var h = 0;
    if (tab && !tab.hidden) {
      var cs = typeof getComputedStyle === 'function' ? getComputedStyle(tab) : null;
      if (!cs || (cs.display !== 'none' && cs.visibility !== 'hidden')) {
        var r = tab.getBoundingClientRect ? tab.getBoundingClientRect() : null;
        var vh = typeof window !== 'undefined' ? (window.innerHeight || 0) : 0;
        if (r && r.height > 0 && r.top > 0 && (!vh || r.bottom >= vh - 2)) {
          show = true;
          var padB = cs ? (parseFloat(cs.paddingBottom) || 0) : 0;
          h = Math.ceil(r.height - padB);
        }
      }
    }
    sheetEl.classList.toggle('p5-above-tabbar', show);
    if (show && h > 0) sheetEl.style.setProperty('--p5-tabbar-h', h + 'px');
    else sheetEl.style.removeProperty('--p5-tabbar-h');
  }

  function closePopup() {
    if (popup) {
      try { popup.remove(); } catch (e) { /* 무시 */ }
      popup = null;
    }
    if (sheetEl && !sheetEl.hidden) {
      sheetEl.hidden = true;
    }
  }

  function openPopup(props, lngLat) {
    closePopup();
    if (!map) return;
    injectCss();

    var badgeText = BADGE_TEXT[props.kind] || ('5차 ' + (props.kind || ''));
    var badgeCls = props.style === 'plan' ? 'p5-badge p5-badge-plan' : 'p5-badge p5-badge-review';
    var isApprox = props.approx === true || props.approx === 'true';
    var isUpgrade = props.upgrade === true || props.upgrade === 'true';
    var ariaLabel = (props.name || '5차 철도망 사업') + ' 설명';

    var links = [];
    if (props.src) {
      var lbl = sourceLabel(props.src, props.src_label);
      links.push('<span>출처: <a href="' + esc(props.src) + '" target="_blank" rel="noopener noreferrer">' + esc(lbl) + ' &#8599;</a> · 공청회 발표 화면 보도 기준</span>');
    }
    if (props.src2) {
      var lbl2 = sourceLabel(props.src2, '');
      links.push('<a href="' + esc(props.src2) + '" target="_blank" rel="noopener noreferrer">구간 근거(' + esc(lbl2) + ') &#8599;</a>');
    }
    if (props.line_page && props.line_page !== 'null') {
      links.push('<a href="' + esc(props.line_page) + '">노선 페이지 보기 &rarr;</a>');
    }

    var bodyHtml =
      '<div class="p5-pop-title">' + esc(props.name) + '</div>' +
      '<div class="p5-badge-row">' +
        '<span class="' + badgeCls + '">' + esc(badgeText) + '</span>' +
        (isUpgrade ? '<span class="p5-upgrade">기존 선 개량</span>' : '') +
      '</div>' +
      (props.span ? '<div class="p5-span">' + esc(props.span) + '</div>' : '') +
      '<div class="p5-meta">제5차 국가철도망 계획 안(2026-12-04 공청회) · 확정 고시 전</div>' +
      (isApprox ? '<div class="p5-approx-warn">개략선 — 시·종점만 이은 그림, 실제 노선·역 아님</div>' : '') +
      (props.note ? '<div class="p5-note-line">' + esc(props.note) + '</div>' : '') +
      (links.length ? '<div class="p5-links">' + links.join('') + '</div>' : '');

    if (isPhone()) {
      var sh = ensureSheet();
      if (!sh) return;
      sh.setAttribute('aria-label', ariaLabel);
      sh.innerHTML =
        '<button type="button" class="p5-sheet-close" aria-label="설명 닫기">&times;</button>' +
        '<div class="p5-popup">' + bodyHtml + '</div>';
      var shClose = sh.querySelector('.p5-sheet-close');
      if (shClose) {
        shClose.addEventListener('click', function (e) {
          e.stopPropagation();
          closePopup();
        });
      }
      sh.scrollTop = 0;
      positionSheet();
      sh.hidden = false;
      return;
    }

    if (typeof maplibregl === 'undefined') return;
    var el = document.createElement('div');
    el.className = 'p5-popup';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', ariaLabel);
    el.innerHTML = bodyHtml;

    ['touchstart', 'touchend', 'mousedown', 'pointerdown', 'dblclick'].forEach(function (ev) {
      el.addEventListener(ev, function (e) { e.stopPropagation(); });
    });

    var pop = new maplibregl.Popup({
      closeButton: true,
      closeOnClick: true,
      maxWidth: '320px',
      offset: 10,
      className: 'st-pop p5-pop',
    }).setLngLat(lngLat).setDOMContent(el).addTo(map);

    var pe = pop.getElement && pop.getElement();
    var closeBtn = pe && pe.querySelector('.maplibregl-popup-close-button');
    if (closeBtn) closeBtn.setAttribute('aria-label', '설명 닫기');

    popup = pop;
    pop.on('close', function () { if (popup === pop) popup = null; });
  }

  function handleMapClick(e) {
    if (!on || !map || !e || !e.point) return false;
    var queryLayers = [L_PLAN, L_REVIEW].filter(function (id) { return map.getLayer && map.getLayer(id); });
    if (!queryLayers.length) {
      if (isPopupOpen()) closePopup();
      return false;
    }
    var feats = [];
    try {
      var p = e.point;
      var r = 10;
      feats = map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: queryLayers });
    } catch (err) { return false; }
    if (!feats.length) {
      if (isPopupOpen()) closePopup();
      return false;
    }
    var chosen = feats.find(function (f) { return f.properties && f.properties.style === 'plan'; }) || feats[0];
    openPopup(chosen.properties || {}, e.lngLat);
    return true;
  }

  /* ---------- 데이터 받기 + 켜기/끄기 ---------- */
  function fetchData() {
    if (dataCache) return Promise.resolve(dataCache);
    if (!loadingP) {
      loadingP = fetch('data/plan5.geojson')
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (doc) {
          if (!doc || !Array.isArray(doc.features)) throw new Error('invalid geojson');
          dataCache = doc;
          return doc;
        })
        .catch(function (err) {
          loadingP = null;
          throw err;
        });
    }
    return loadingP;
  }

  function setCheckbox(checked) {
    var cb = typeof document !== 'undefined' ? document.getElementById('layer-plan5') : null;
    if (cb && cb.checked !== checked) cb.checked = checked;
  }

  function setOn(v) {
    on = !!v;
    setCheckbox(on);
    if (!on) {
      routeCollapsed = false;
      openBeforeRoute = null;
      closePopup();
      removeLayers();
      restoreDim();
      if (legendEl) legendEl.hidden = true;
      if (global.ActiveLayers && global.ActiveLayers.update) global.ActiveLayers.update();
      return;
    }

    var lg = ensureLegend();
    if (lg) {
      if (!dataCache) {
        lg.classList.add('open');
        lg.innerHTML = '<div class="p5-bar"><b>5차 철도망(안)</b></div><p class="p5-note">자료 불러오는 중…</p>';
      }
      lg.hidden = false;
      positionBelowChip();
    }

    fetchData().then(function () {
      if (!on) return;
      renderLegend();
      if (legendEl) legendEl.hidden = false;
      addLayers();
      if (global.ActiveLayers && global.ActiveLayers.update) global.ActiveLayers.update();
      setTimeout(positionBelowChip, 80);
    }).catch(function () {
      on = false;
      setCheckbox(false);
      removeLayers();
      restoreDim();
      if (legendEl) legendEl.hidden = true;
      notify('5차 철도망 계획 자료를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
      if (global.ActiveLayers && global.ActiveLayers.update) global.ActiveLayers.update();
    });
  }

  function restore() {
    if (!on || !dataCache) return;
    addLayers();
    setTimeout(positionBelowChip, 80);
  }

  function init(m, opts) {
    map = m;
    if (opts && opts.baseOpacities) {
      baseOpacities = Object.assign({}, DEFAULT_BASE_OPACITIES, opts.baseOpacities);
    }
    if (map && map.on && !map.__p5Hover) {
      map.__p5Hover = true;
      [L_PLAN, L_REVIEW].forEach(function (id) {
        map.on('mouseenter', id, function () { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', id, function () { map.getCanvas().style.cursor = ''; });
      });
    }
    if (!listenersBound && typeof document !== 'undefined') {
      listenersBound = true;
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || !isPopupOpen() || e.isComposing) return;
        e.preventDefault();
        e.krEscHandled = true;
        closePopup();
      }, true);
      document.addEventListener('pointerdown', function (e) {
        if (!isPopupOpen()) return;
        var pe = popup && popup.getElement && popup.getElement();
        if (pe && pe.contains(e.target)) return;
        if (sheetEl && !sheetEl.hidden && sheetEl.contains(e.target)) return;
        if (map && map.getCanvas && e.target === map.getCanvas()) return;
        closePopup();
      }, true);
      window.addEventListener('resize', function () {
        positionBelowChip();
        if (sheetEl && !sheetEl.hidden) {
          if (!isPhone()) closePopup();
          else positionSheet();
        }
      });
      if (typeof MutationObserver !== 'undefined') {
        var rp = document.getElementById('route-panel');
        if (rp) {
          new MutationObserver(function () {
            if (!rp.hidden && isPopupOpen()) closePopup();
          }).observe(rp, { attributes: true, attributeFilter: ['hidden'] });
        }
        var sdWatched = false;
        var attachSd = function () {
          var sd = document.getElementById('sd-panel');
          if (!sd || sdWatched) return false;
          sdWatched = true;
          new MutationObserver(function () {
            if (sd.classList.contains('sd-open') && isPopupOpen()) closePopup();
          }).observe(sd, { attributes: true, attributeFilter: ['class'] });
          if (sd.classList.contains('sd-open') && isPopupOpen()) closePopup();
          return true;
        };
        if (!attachSd() && document.body) {
          var bo = new MutationObserver(function () {
            if (attachSd()) bo.disconnect();
          });
          bo.observe(document.body, { childList: true });
        }
      }
    }
    var cb = typeof document !== 'undefined' ? document.getElementById('layer-plan5') : null;
    if (cb && !cb.__p5) {
      cb.__p5 = true;
      cb.addEventListener('change', function () { setOn(cb.checked); });
      if (cb.checked) setOn(true);
    }
  }

  global.Plan5Layer = {
    init: init,
    setOn: setOn,
    isOn: function () { return on; },
    restore: restore,
    syncDim: syncDim,
    syncRoute: syncRoute,
    handleMapClick: handleMapClick,
    closePopup: closePopup,
    BADGE_TEXT: BADGE_TEXT,
    _sourceLabel: sourceLabel,
  };
})(typeof window !== 'undefined' ? window : globalThis);
