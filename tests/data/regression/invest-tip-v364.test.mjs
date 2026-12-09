// 회귀(v364): 투자 모드 첫 안내(#invest-tip) 동적 배치 문자열 검사 + 3 화면 폭 기하 계산 검증
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');

function rect(left, top, right, bottom) {
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function overlapArea(a, b) {
  const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return Math.round(x * y);
}

// js/mode.js 의 positionTip 을 실제 측정 좌표(로컬 검사 v361 값)로 실행해 겹침 0 을 검증한다
function runTipScenario({ vw, vh, els, sdOpen = false, tipHeight = 120 }) {
  const map = new Map();
  for (const [id, r] of Object.entries(els)) {
    const classes = new Set();
    if (id === 'sd-panel' && sdOpen) classes.add('sd-open');
    map.set(id, {
      id,
      hidden: false,
      offsetWidth: r.width,
      offsetHeight: r.height,
      classList: { contains: c => classes.has(c), toggle: () => {} },
      getBoundingClientRect: () => r,
      children: [],
    });
  }
  const brChildren = (els['zoom-ctrl'] ? [{
    id: '',
    hidden: false,
    getBoundingClientRect: () => els['zoom-ctrl'],
  }] : []);

  let createdTip = null;
  const body = {
    classList: { contains: () => false },
    setAttribute: () => {},
    appendChild(node) {
      node.parentNode = body;
      createdTip = node;
    },
    removeChild(node) { node.parentNode = null; },
  };
  const doc = {
    readyState: 'complete',
    body,
    documentElement: { clientWidth: vw, clientHeight: vh },
    getElementById(id) {
      if (id === 'invest-tip') return createdTip && createdTip.parentNode ? createdTip : null;
      return map.get(id) || null;
    },
    querySelector(sel) {
      if (sel === '.pr-map-legend') return map.get('pr-map-legend') || null;
      if (sel === '.maplibregl-ctrl-bottom-right') return { children: brChildren };
      return null;
    },
    createElement() {
      const style = {};
      const node = {
        id: '',
        style,
        parentNode: null,
        setAttribute() {},
        querySelector() { return { addEventListener() {} }; },
        getBoundingClientRect() {
          const mobile = vw <= 980;
          const w = style.width ? parseFloat(style.width) : (mobile ? Math.min(520, vw - 24) : Math.min(440, vw - 32));
          let left, right;
          if (mobile && !style.right) {
            left = Math.round((vw - w) / 2);
            right = left + w;
          } else {
            const rOff = style.right ? parseFloat(style.right) : (sdOpen ? 356 : 12);
            right = vw - rOff;
            left = right - w;
          }
          const top = style.top ? parseFloat(style.top) : (mobile ? 62 : 60);
          const h = style.maxHeight ? Math.min(tipHeight, parseFloat(style.maxHeight)) : tipHeight;
          return rect(left, top, right, top + h);
        },
      };
      return node;
    },
  };

  const store = {};
  const win = {
    innerWidth: vw,
    innerHeight: vh,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
    },
    location: { search: '' },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    addEventListener() {},
    removeEventListener() {},
  };
  vm.runInNewContext(read('js/mode.js'), {
    window: win,
    document: doc,
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  win.KR_MODE.set('invest');
  assert.ok(createdTip, '#invest-tip 이 생성되어야 함');
  return createdTip.getBoundingClientRect();
}

test('[R-364-1] js/mode.js 가 실제 요소 크기를 재서 #invest-tip 을 배치하고 닫힐 때 감시자를 해제한다', () => {
  const src = read('js/mode.js');
  assert.match(src, /function positionTip\(/, 'positionTip 함수 없음');
  assert.match(src, /getBoundingClientRect/, 'getBoundingClientRect 실측 없음');
  assert.match(src, /getElementById\('al-chip'\)/, '#al-chip 실측 없음');
  assert.match(src, /getElementById\('plan5-legend'\)/, '#plan5-legend 실측 없음');
  assert.match(src, /pr-map-legend/, '시세 범례 실측 없음');
  assert.match(src, /m-search/, '모바일 검색줄 실측 없음');
  assert.match(src, /maplibregl-ctrl-bottom-right/, '확대 단추 영역 실측 없음');
  assert.match(src, /getElementById\('sd-panel'\)/, '#sd-panel 실측 없음');
  assert.match(src, /MutationObserver/, '동적 변화 감시 없음');
  assert.match(src, /disconnect\(\)/, '닫기 시 감시자 해제 없음');
});

test('[R-364-2] 390·1024·1440(역 상세 포함) 5차+시세 켜짐 상태에서 겹침 0, 꺼짐 시 빈 자리 없음', () => {
  // 1) 390×844 (5차+시세 켜짐)
  const els390 = {
    'm-search': rect(62, 10, 274, 54),
    'm-gtx': rect(282, 10, 380, 54),
    'sidebar-toggle': rect(10, 10, 44, 44),
    'plan5-legend': rect(10, 62, 248, 96),
    'al-chip': rect(8, 668, 328, 720),
    'pr-map-legend': rect(8, 730, 336, 782),
    'tabbar': rect(0, 788, 390, 844),
    'zoom-ctrl': rect(344, 610, 380, 720),
  };
  const t390 = runTipScenario({ vw: 390, vh: 844, els: els390, tipHeight: 124 });
  assert.ok(t390.top >= 104, `390px: #plan5-legend(bottom 96) 아래여야 함 (got ${t390.top})`);
  for (const [k, r] of Object.entries(els390)) {
    assert.equal(overlapArea(t390, r), 0, `390px: ${k} 와 겹침 (${JSON.stringify(t390)} vs ${JSON.stringify(r)})`);
  }

  // 1b) 390×844 (5차·시세 꺼짐 -> 위 자리 비우지 않음)
  const t390Off = runTipScenario({
    vw: 390, vh: 844,
    els: { 'm-search': rect(62, 10, 274, 54), 'm-gtx': rect(282, 10, 380, 54), 'tabbar': rect(0, 788, 390, 844) },
    tipHeight: 124,
  });
  assert.equal(t390Off.top, 62, '390px 5차 꺼짐 시 검색줄 바로 아래(62px)');

  // 2) 1024×768 (5차+시세 켜짐)
  const els1024 = {
    'map-wrap': rect(68, 0, 1024, 768),
    'sidebar': rect(80, 12, 400, 756),
    'toolbar': rect(450, 12, 1012, 48),
    'al-chip': rect(424, 64, 844, 93),
    'plan5-legend': rect(424, 101, 676, 267),
    'pr-map-legend': rect(424, 700, 832, 752),
    'zoom-ctrl': rect(984, 620, 1014, 720),
  };
  const t1024 = runTipScenario({ vw: 1024, vh: 768, els: els1024, tipHeight: 130 });
  for (const k of ['toolbar', 'al-chip', 'plan5-legend', 'pr-map-legend', 'zoom-ctrl', 'sidebar']) {
    assert.equal(overlapArea(t1024, els1024[k]), 0, `1024px: ${k} 와 겹침 (${JSON.stringify(t1024)} vs ${JSON.stringify(els1024[k])})`);
  }

  // 3) 1440×900 (역 상세 열린 채 + 5차+시세 켜짐)
  const els1440Sd = {
    'map-wrap': rect(68, 0, 1440, 900),
    'sidebar': rect(80, 12, 400, 888),
    'toolbar': rect(650, 12, 1428, 50),
    'al-chip': rect(424, 64, 844, 93),
    'plan5-legend': rect(424, 101, 676, 267),
    'pr-map-legend': rect(424, 832, 864, 884),
    'sd-panel': rect(1100, 58, 1440, 900),
  };
  const t1440Sd = runTipScenario({ vw: 1440, vh: 900, els: els1440Sd, sdOpen: true, tipHeight: 120 });
  for (const k of ['toolbar', 'al-chip', 'plan5-legend', 'pr-map-legend', 'sd-panel', 'sidebar']) {
    assert.equal(overlapArea(t1440Sd, els1440Sd[k]), 0, `1440px(역상세): ${k} 와 겹침 (${JSON.stringify(t1440Sd)} vs ${JSON.stringify(els1440Sd[k])})`);
  }

  // 3b) 1024×768 (역 상세 열린 채 + 5차+시세 켜짐)
  const els1024Sd = {
    'map-wrap': rect(68, 0, 1024, 768),
    'sidebar': rect(80, 12, 400, 756),
    'toolbar': rect(492, 12, 1012, 50),
    'al-chip': rect(424, 64, 844, 93),
    'plan5-legend': rect(424, 101, 676, 267),
    'pr-map-legend': rect(424, 700, 832, 752),
    'sd-panel': rect(684, 58, 1024, 768),
  };
  const t1024Sd = runTipScenario({ vw: 1024, vh: 768, els: els1024Sd, sdOpen: true, tipHeight: 160 });
  for (const k of ['toolbar', 'al-chip', 'plan5-legend', 'pr-map-legend', 'sd-panel', 'sidebar']) {
    assert.equal(overlapArea(t1024Sd, els1024Sd[k]), 0, `1024px(역상세): ${k} 와 겹침 (${JSON.stringify(t1024Sd)} vs ${JSON.stringify(els1024Sd[k])})`);
  }

  // 4) 1440×900 (역 상세 닫힘 + 5차+시세 켜짐 -> 우상단 겹침 없이 기본 자리 유지)
  const els1440 = {
    'map-wrap': rect(68, 0, 1440, 900),
    'sidebar': rect(80, 12, 400, 888),
    'toolbar': rect(650, 12, 1428, 50),
    'al-chip': rect(424, 64, 844, 93),
    'plan5-legend': rect(424, 101, 676, 267),
    'pr-map-legend': rect(424, 832, 864, 884),
    'zoom-ctrl': rect(1400, 750, 1430, 850),
  };
  const t1440 = runTipScenario({ vw: 1440, vh: 900, els: els1440, tipHeight: 104 });
  assert.equal(t1440.top, 60, '1440px 기본은 우상단 top 60px 유지');
  for (const k of ['toolbar', 'al-chip', 'plan5-legend', 'pr-map-legend', 'zoom-ctrl', 'sidebar']) {
    assert.equal(overlapArea(t1440, els1440[k]), 0, `1440px: ${k} 와 겹침`);
  }
});

test('[R-364-3] js/plan5-layer.js 의 resize 시트 닫힘 처리는 건드리지 않는다', () => {
  const p5 = read('js/plan5-layer.js');
  assert.match(p5, /if \(!isPhone\(\)\) closePopup\(\);/, 'plan5-layer.js resize 시트 닫힘 처리 유지');
});

test('[R-364-4] PC(≥981px) 역 상세(#sd-panel)가 툴바 아래(top:58px)에서 시작해 #mode-btn 을 가리지 않는다', () => {
  const sd = read('js/station-detail.js');
  const m = sd.match(/@media \(min-width:981px\)\{[\s\S]{0,40}#sd-panel\{([^}]+)\}/);
  assert.ok(m, 'station-detail.js 에 min-width:981px #sd-panel 규칙 없음');
  assert.match(m[1], /top:58px/, 'PC #sd-panel top:58px 없음');
  assert.match(m[1], /height:calc\(100% - 58px\)/, 'PC #sd-panel height:calc(100% - 58px) 없음');
  const z = m[1].match(/z-index:(\d+)/);
  assert.ok(z, 'PC #sd-panel z-index 없음');
  const css = read('css/style.css');
  const tb = css.match(/#toolbar\s*\{[^}]*z-index:\s*(\d+)/);
  assert.ok(tb && Number(z[1]) < Number(tb[1]), `PC #sd-panel z-index(${z[1]}) 가 #toolbar z-index(${tb && tb[1]}) 보다 낮아야 드롭다운·버튼을 가리지 않음`);
});
