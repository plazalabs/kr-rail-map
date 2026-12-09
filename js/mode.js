/* 투자 모드 스위치 (2026-11-09 회장님 결정)
 *
 * 꺼짐(rail, 기본) = 그냥 철도 지도. 역 상세에 시세·단지·공급이 없고, 그 자료도 받지 않는다.
 * 켜짐(invest)     = 역 상세에 시세·단지·공급, '분석 › 역세권 투자분석' 메뉴가 보인다.
 *
 * 판단은 이 파일의 KR_MODE.isInvest() 한 곳에서만 한다. 부동산 절을 그리는 곳과
 * 자료를 받는 곳이 모두 이걸 본다 → 새 부동산 자료(실거래 7종 등)도 같은 문을 지나게 한다.
 *
 * 저장: localStorage 'krrail-mode' ('rail' | 'invest'). 테마 저장(krrail-theme)과 같은 방식.
 * 공유 링크: 주소에 ?mode=invest (또는 ?mode=rail) 가 있으면 그 방문에서만 그 모드로 연다.
 *            받은 사람이 저장해 둔 설정은 바꾸지 않는다 (사용자가 스위치를 직접 누를 때만 저장).
 */
(function (global) {
  'use strict';
  var KEY = 'krrail-mode';
  var VALID = { rail: 1, invest: 1 };

  // 순수 함수 — 단위 시험용. 저장값·주소 쿼리로 시작 모드를 정한다.
  function resolve(stored, search) {
    var m = /[?&]mode=([a-z]+)/.exec(search || '');
    if (m && VALID[m[1]]) return { mode: m[1], fromUrl: true };
    return { mode: VALID[stored] ? stored : 'rail', fromUrl: false };
  }

  var stored = null;
  try { stored = global.localStorage ? global.localStorage.getItem(KEY) : null; } catch (e) { /* 사생활 보호 모드 등 */ }
  var start = resolve(stored, global.location ? global.location.search : '');
  var mode = start.mode;
  var listeners = [];

  function isInvest() { return mode === 'invest'; }

  // persist=false 는 주소 쿼리처럼 '이번 방문만' 바꿀 때
  function set(next, persist) {
    if (!VALID[next]) return;
    var changed = next !== mode;
    mode = next;
    if (persist !== false) {
      try { global.localStorage.setItem(KEY, next); } catch (e) { /* 저장 실패해도 이번 방문은 그 모드 */ }
    }
    applyDom();
    if (changed) listeners.slice().forEach(function (fn) { try { fn(mode); } catch (e) { /* 다른 구독자 보호 */ } });
    // 사용자가 직접 켰을 때만(공유 링크 ?mode=invest 는 제외) — 무엇이 보이는지 한 번 안내
    if (changed && next === 'invest' && persist !== false) showTip();
  }

  // 투자 모드 첫 안내 (2026-11-11 사용성 점검 B) — 평생 한 번. 닫기·20초 뒤 자동으로 사라짐
  var TIP_KEY = 'krrail-invest-tip-seen';
  var TIP_GAP = 8;
  var TIP_EDGE = 12;
  var TIP_MIN_BESIDE = 300;

  function visibleRect(el) {
    if (!el || el.hidden) return null;
    if (typeof global.getComputedStyle === 'function') {
      var cs = global.getComputedStyle(el);
      if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return null;
    }
    var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (!r || r.width <= 0 || r.height <= 0) return null;
    return r;
  }

  function hOverlap(aL, aR, bL, bR) {
    return aL < bR && aR > bL;
  }

  function bottomLimit(vw, vh, tipLeft, tipRight, mobile) {
    var limit = vh - TIP_EDGE;
    var nodes = [];
    var pr = document.getElementById('pr-map-legend') || document.querySelector('.pr-map-legend');
    if (pr) nodes.push(pr);
    var al = document.getElementById('al-chip');
    if (al) nodes.push(al);
    if (mobile) {
      var tb = document.getElementById('tabbar');
      if (tb) nodes.push(tb);
    }
    var br = document.querySelector('.maplibregl-ctrl-bottom-right');
    if (br && br.children) {
      for (var j = 0; j < br.children.length; j++) nodes.push(br.children[j]);
    }
    for (var i = 0; i < nodes.length; i++) {
      var r = visibleRect(nodes[i]);
      if (!r) continue;
      if (nodes[i].id === 'al-chip' && r.top < vh * 0.5) continue;
      if (!hOverlap(tipLeft, tipRight, r.left, r.right)) continue;
      limit = Math.min(limit, Math.floor(r.top - TIP_GAP));
    }
    if (mobile) {
      var sd = document.getElementById('sd-panel');
      if (sd && sd.classList.contains('sd-open')) {
        var sr = visibleRect(sd);
        var tabEl = document.getElementById('tabbar');
        var tabR = visibleRect(tabEl);
        var tabH = tabR ? tabR.height : 56;
        var sdTop = sr ? Math.min(sr.top, vh - tabH - (sd.offsetHeight || 0)) : (vh - tabH - (sd.offsetHeight || 0));
        if (sdTop > 0) limit = Math.min(limit, Math.floor(sdTop - TIP_GAP));
      }
    }
    return limit;
  }

  function positionTip(box) {
    if (!box || !box.parentNode || typeof document === 'undefined') return;
    var vw = (global.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0);
    var vh = (global.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 0);
    if (!vw || !vh) return;
    var mobile = vw <= 980;

    box.style.top = '';
    box.style.right = '';
    box.style.left = '';
    box.style.bottom = '';
    box.style.width = '';
    box.style.transform = '';
    box.style.maxHeight = '';
    box.style.overflowY = '';

    var defRect = box.getBoundingClientRect ? box.getBoundingClientRect() : null;
    if (!defRect || defRect.width <= 0) return;

    var alRect = visibleRect(document.getElementById('al-chip'));
    var p5Rect = visibleRect(document.getElementById('plan5-legend'));
    var tipLeft, tipRight, top;

    if (mobile) {
      tipLeft = defRect.left;
      tipRight = defRect.right;
      top = Math.max(62, Math.ceil(defRect.top));
      var topIds = ['m-search', 'm-gtx', 'sidebar-toggle'];
      for (var k = 0; k < topIds.length; k++) {
        var tr = visibleRect(document.getElementById(topIds[k]));
        if (tr && tr.top < vh * 0.5) top = Math.max(top, Math.ceil(tr.bottom + TIP_GAP));
      }
      if (alRect && alRect.top < vh * 0.5 && hOverlap(tipLeft, tipRight, alRect.left, alRect.right)) {
        top = Math.max(top, Math.ceil(alRect.bottom + TIP_GAP));
      }
      if (p5Rect && p5Rect.top < vh * 0.5 && hOverlap(tipLeft, tipRight, p5Rect.left, p5Rect.right)) {
        top = Math.max(top, Math.ceil(p5Rect.bottom + TIP_GAP));
      }
      if (top > Math.ceil(defRect.top)) box.style.top = top + 'px';
    } else {
      var wrap = document.getElementById('map-wrap');
      var wrapR = wrap && wrap.getBoundingClientRect ? wrap.getBoundingClientRect() : { left: 0, right: vw };
      var areaLeft = Math.ceil(wrapR.left + TIP_EDGE);
      if (!document.body.classList.contains('sidebar-hidden')) {
        var sbR = visibleRect(document.getElementById('sidebar'));
        if (sbR) areaLeft = Math.max(areaLeft, Math.ceil(sbR.right + 24));
      }
      var areaRight = Math.floor(vw - TIP_EDGE);
      var sd = document.getElementById('sd-panel');
      if (sd && sd.classList.contains('sd-open')) {
        var sdW = sd.offsetWidth || 340;
        var sdR = visibleRect(sd);
        var sdLeft = sdR ? Math.min(sdR.left, vw - sdW) : (vw - sdW);
        areaRight = Math.min(areaRight, Math.floor(sdLeft - 16));
      }
      var rkp = document.querySelector('.rkp');
      var rkpR = visibleRect(rkp);
      if (rkpR) areaRight = Math.min(areaRight, Math.floor(rkpR.left - TIP_EDGE));

      var tbR = visibleRect(document.getElementById('toolbar'));
      var baseTop = Math.max(60, tbR ? Math.ceil(tbR.bottom + TIP_GAP) : 60);
      var availW = Math.max(200, areaRight - areaLeft);
      var tipW = Math.min(440, availW);
      tipRight = areaRight;
      tipLeft = tipRight - tipW;
      top = baseTop;

      if (alRect && alRect.top < vh * 0.5 && hOverlap(tipLeft, tipRight, alRect.left, alRect.right)) {
        top = Math.max(top, Math.ceil(alRect.bottom + TIP_GAP));
      }
      if (p5Rect && p5Rect.top < vh * 0.5 && hOverlap(tipLeft, tipRight, p5Rect.left, p5Rect.right)) {
        var besideLeft = Math.ceil(p5Rect.right + TIP_GAP);
        var besideW = areaRight - besideLeft;
        if (besideW >= TIP_MIN_BESIDE) {
          tipW = Math.min(440, besideW);
          tipLeft = tipRight - tipW;
          top = baseTop;
          if (alRect && alRect.top < vh * 0.5 && hOverlap(tipLeft, tipRight, alRect.left, alRect.right)) {
            top = Math.max(top, Math.ceil(alRect.bottom + TIP_GAP));
          }
        } else {
          top = Math.max(top, Math.ceil(p5Rect.bottom + TIP_GAP));
        }
      }

      box.style.top = top + 'px';
      box.style.right = Math.max(TIP_EDGE, Math.round(vw - tipRight)) + 'px';
      box.style.left = 'auto';
      box.style.width = Math.round(tipW) + 'px';
    }

    var curRect = box.getBoundingClientRect ? box.getBoundingClientRect() : null;
    if (curRect) {
      var maxBottom = bottomLimit(vw, vh, curRect.left, curRect.right, mobile);
      if (curRect.bottom > maxBottom && maxBottom - top >= 60) {
        box.style.maxHeight = Math.floor(maxBottom - top) + 'px';
        box.style.overflowY = 'auto';
      }
    }
  }

  function showTip() {
    if (typeof document === 'undefined' || !document.body || document.getElementById('invest-tip')) return;
    try { if (global.localStorage.getItem(TIP_KEY) === '1') return; global.localStorage.setItem(TIP_KEY, '1'); } catch (e) { /* 저장 못 해도 한 번은 보여 준다 */ }
    var box = document.createElement('div');
    box.id = 'invest-tip';
    box.setAttribute('role', 'status');
    box.innerHTML = '<p><b><i data-ic="home"></i> 투자 모드를 켰어요.</b> 역을 누르면 맨 위에 <b>평당 시세 · 전세가율 · 강남권까지 시간</b>이 보여요. ' +
      '지도 전체를 전세가율로 색칠하려면 왼쪽 목록(휴대폰은 메뉴 버튼)의 <b>‘전세가율 색칠’</b>을 켜세요. ' +
      '통근권 목록은 시세·전세가율 순으로 정렬돼요.</p><button type="button">알겠어요</button>';
    var timer = null, settleTimer = null, rafId = 0;
    var observers = [];
    var sdWatched = null;

    function runPos() {
      rafId = 0;
      if (box.parentNode) positionTip(box);
    }
    function schedulePos() {
      if (!box.parentNode || rafId) return;
      if (typeof global.requestAnimationFrame === 'function') rafId = global.requestAnimationFrame(runPos);
      else rafId = setTimeout(runPos, 0);
    }
    function watchSd() {
      if (typeof global.MutationObserver === 'undefined') return;
      var sd = document.getElementById('sd-panel');
      if (!sd || sd === sdWatched) return;
      sdWatched = sd;
      var so = new global.MutationObserver(schedulePos);
      so.observe(sd, { attributes: true, attributeFilter: ['class', 'hidden'] });
      observers.push(so);
    }
    function relevantWrapMut(list) {
      for (var i = 0; i < list.length; i++) {
        var t = list[i].target;
        if (!t || !t.closest) return true;
        if (!t.closest('#map') || t.closest('.maplibregl-ctrl-bottom-right')) return true;
      }
      return false;
    }

    function close() {
      if (timer) clearTimeout(timer);
      if (settleTimer) clearTimeout(settleTimer);
      if (rafId) {
        if (typeof global.cancelAnimationFrame === 'function') global.cancelAnimationFrame(rafId);
        else clearTimeout(rafId);
        rafId = 0;
      }
      if (global.removeEventListener) global.removeEventListener('resize', schedulePos);
      for (var i = 0; i < observers.length; i++) {
        try { observers[i].disconnect(); } catch (e) { /* 무시 */ }
      }
      observers = [];
      if (box.parentNode) box.parentNode.removeChild(box);
    }

    box.querySelector('button').addEventListener('click', close);
    timer = setTimeout(close, 20000);
    document.body.appendChild(box);
    positionTip(box);
    schedulePos();
    settleTimer = setTimeout(function () { if (box.parentNode) positionTip(box); }, 120);

    if (global.addEventListener) global.addEventListener('resize', schedulePos);
    if (typeof global.MutationObserver !== 'undefined') {
      var bo = new global.MutationObserver(function () { watchSd(); schedulePos(); });
      bo.observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true });
      observers.push(bo);
      var wrap = document.getElementById('map-wrap');
      if (wrap) {
        var wo = new global.MutationObserver(function (list) { if (relevantWrapMut(list)) schedulePos(); });
        wo.observe(wrap, { attributes: true, attributeFilter: ['hidden', 'class', 'style', 'open'], subtree: true, childList: true });
        observers.push(wo);
      }
      watchSd();
    }
    if (typeof global.ResizeObserver !== 'undefined') {
      var ro = new global.ResizeObserver(schedulePos);
      ['al-chip', 'plan5-legend', 'pr-map-legend', 'toolbar', 'm-search'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) ro.observe(el);
      });
      observers.push(ro);
    }
  }

  function toggle() { set(isInvest() ? 'rail' : 'invest'); }
  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }

  // 화면 쪽: body[data-mode], 스위치 버튼 눌림 표시, 투자분석 메뉴 숨김
  function applyDom() {
    if (typeof document === 'undefined' || !document.body) return;
    document.body.setAttribute('data-mode', mode);
    var btn = document.getElementById('mode-btn');
    if (btn) {
      btn.setAttribute('aria-pressed', isInvest() ? 'true' : 'false');
      btn.classList.toggle('active', isInvest());
      btn.title = isInvest() ? '투자 모드 끄기 (철도만 보기)' : '투자 모드 켜기 (시세·단지·공급 보기)';
    }
    var inv = document.getElementById('invest-btn');
    if (inv) inv.hidden = !isInvest();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyDom);
    else applyDom();
  }

  global.KR_MODE = {
    isInvest: isInvest,
    get: function () { return mode; },
    set: set,
    toggle: toggle,
    onChange: onChange,
    fromUrl: start.fromUrl,
    KEY: KEY,
    TIP_KEY: TIP_KEY,
    _resolve: resolve
  };
})(typeof window !== 'undefined' ? window : this);
