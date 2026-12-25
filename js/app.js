/* 몇분컷 v1 — 앱 셸: 베이스맵 3종 + 해시 상태 + 노선 토글 + 한/영 검색 */
'use strict';

const STYLES = {
  // K8 (6차 ①A1·②6, 2026-11-14): 밝은 배경은 positron — 회색조라 철도·경로·통근권 색이 앞에 선다.
  // bright 는 도로·건물·공원 색이 진해 노선 색과 다투었다. (같은 OpenFreeMap, 같은 폰트·출처 표기)
  normal: 'https://tiles.openfreemap.org/styles/positron',
  // 다크는 OpenFreeMap 자체 스타일을 쓴다.
  //
  // 예전엔 CARTO dark_all 래스터를 썼는데, 지금은 키 없이 요청하면
  // HTTP 200 으로 'API KEY REQUIRED' 워터마크 타일을 돌려준다. 상태코드가
  // 200 이라 오류도 안 뜨고, 다크·이클립스·네온 테마 사용자는 지도 전체가
  // 워터마크로 덮인 화면을 봤다. 조용히 깨지는 유형이라 눈으로 봐야 알았다.
  dark: 'https://tiles.openfreemap.org/styles/dark',
  satellite: {
    version: 8,
    // 글자(symbol) 레이어용 폰트. 인라인 스타일이라 bright·dark 스타일 URL 과 달리
    // 이 항목이 저절로 들어오지 않는다. 없으면 역 이름·출구 번호 레이어 추가가
    // "requires a style glyphs property" 로 실패한다. 값은 bright·dark 스타일의
    // glyphs 와 같은 주소다 (2026-11-07 실측).
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      esri: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        maxzoom: 19,
        // Esri 표시 규칙(developers.arcgis.com basemap-attribution): 'Powered by Esri' + 자료 제공처 (라이선스 점검 11-15)
        attribution: 'Powered by Esri · Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
      }
    },
    layers: [{ id: 'esri', type: 'raster', source: 'esri' }]
  },
  gray: 'https://tiles.openfreemap.org/styles/positron' // 흑백 = positron 의 배경 레이어 색만 회색으로 (grayBasemap) — 철도색은 그대로
};
const MODES = ['normal', 'satellite', 'gray'];

const THEMES = [
  { id: 'light', label: '라이트' }, { id: 'dark', label: '다크' },
  { id: 'eclipse', label: '이클립스' }, { id: 'pink', label: '핑크' },
  { id: 'neon', label: '네온' }, { id: 'hospital', label: '병원' },
  { id: 'win95', label: 'Win95' },
];
const DARK_THEMES = new Set(['dark', 'eclipse', 'neon']);

// 처음 온 사람(직접 고른 테마 없음)은 기기의 밝게/어둡게 설정을 따른다. 직접 고르면 그게 우선 (작업 7)
const prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
let theme = localStorage.getItem('krrail-theme') || (prefersDark ? 'dark' : 'light');
if (!THEMES.some(t => t.id === theme)) theme = 'light';

function baseStyle() {
  const mode = modeFromHash();
  if (mode === 'satellite') return STYLES.satellite;
  if (DARK_THEMES.has(theme)) return STYLES.dark;
  return STYLES.normal;
}

// 처음부터 지금 테마·배경에 맞는 스타일로 만든다. 예전에는 bright 로 만든 직후 applyView() 가
// setStyle 을 한 번 더 불러 스타일·스프라이트를 두 번 받았다(다크면 bright 를 받다가 버림) — 2026-11-11.
const map = new maplibregl.Map({
  container: 'map',
  style: baseStyle(),
  center: [126.98, 37.52],
  zoom: 9.4,
  attributionControl: { compact: true },
  preserveDrawingBuffer: true // 이미지 저장용
});
// F5: PC 떠 있는 사이드바 카드만큼 지도 왼쪽 여백 (ui.js 가 지도보다 먼저 실행되므로 여기서 연결)
if (window.KR_syncSidePad) { window.KR_syncSidePad(); map.on('resize', window.KR_syncSidePad); }
map.addControl(new maplibregl.NavigationControl(), 'bottom-right');
// 배경 지도(특히 위성 Esri) 초기 로드·전환 시 compact 출처 상자를 접힌(ⓘ) 상태로 둔다.
// 사용자가 ⓘ(.maplibregl-ctrl-attrib-button)를 누르면 기본 토글로 펼쳐진다.
let pendingAttribCollapse = true;
function collapseAttribution() {
  const attr = map && map.getContainer ? map.getContainer().querySelector('.maplibregl-ctrl-attrib') : null;
  if (!attr) return;
  attr.classList.add('maplibregl-compact');
  attr.classList.remove('maplibregl-compact-show');
  attr.removeAttribute('open');
}
function scheduleCollapseAttribution() {
  if (!pendingAttribCollapse) return;
  collapseAttribution();
  requestAnimationFrame(() => { if (pendingAttribCollapse) collapseAttribution(); });
}
map.getContainer().addEventListener('click', e => {
  if (e.target && e.target.closest && e.target.closest('.maplibregl-ctrl-attrib-button')) {
    pendingAttribCollapse = false;
  }
}, true);
collapseAttribution();
map.on('style.load', scheduleCollapseAttribution);
map.on('styledata', () => { if (pendingAttribCollapse) collapseAttribution(); });
map.on('sourcedata', () => { if (pendingAttribCollapse) collapseAttribution(); });
map.on('resize', () => { if (pendingAttribCollapse) collapseAttribution(); });
// 배경 지도 '설계도(스타일 JSON)'가 적용되는 순간 — 철도 노선은 이때부터 그릴 수 있다.
// map 'load' 는 배경 지도의 글꼴·그림·첫 타일까지 다 받아야 오는데, 무료 지도 서버가 느리면 6~9초 걸렸다
// (2026-11-12 실측: 첫 글자 1.9초, 노선 8.7초). 노선을 배경 지도에 묶어 두지 않는다.
const styleReadyP = new Promise(res => {
  if (map.isStyleLoaded()) { res(); return; }
  map.once('style.load', res);
  map.once('load', res);   // 안전망 — 둘 중 먼저 오는 것
});
// 첫 로딩 자리 표시 걷기 (작업 7) — 배경 지도 설계도가 오면, 늦어도 10초 뒤엔 무조건
styleReadyP.then(() => document.body.classList.add('map-ready'));
setTimeout(() => document.body.classList.add('map-ready'), 10000);

/* 배경 지도 서버가 죽었을 때 (2026-11-12) — 노선은 배경 지도 '설계도'(스타일 JSON)가 와야 그릴 수 있다.
 * 무료 서버(OpenFreeMap)가 응답하지 않으면 노선까지 영영 안 뜬다. 8초 안에 설계도가 안 오거나 설계도 오류가 나면
 * 바탕색만 있는 비상 스타일로 바꾼다 — 노선·역 점은 보이고, 글자는 글꼴 서버가 살아 있을 때만 보인다. */
const FALLBACK_STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'fallback-bg', type: 'background', paint: { 'background-color': '#f2f1ec' } }],
};
let styleOk = false, usedFallback = false;
map.once('style.load', () => { styleOk = true; });
function useFallbackStyle(why) {
  if (styleOk || usedFallback) return;
  usedFallback = true;
  console.warn('배경 지도 서버 응답 없음 → 비상 배경으로 (' + why + ')');
  try { map.setStyle(FALLBACK_STYLE); } catch (e) { /* 무시 */ }
  setTimeout(() => { setStatus('배경 지도 서버가 응답하지 않아 바탕 없이 노선만 보여 줍니다. 잠시 뒤 새로고침해 보세요.'); if (window.KR_dataFail) KR_dataFail('배경 지도', '노선·역은 보임'); }, 0);
}
const fallbackTimer = setTimeout(() => useFallbackStyle('8초'), 8000);
map.once('style.load', () => clearTimeout(fallbackTimer));
map.on('error', e => {
  // 설계도(스타일 JSON) 자체를 못 받은 오류만 — 타일 하나 실패는 무시한다
  const msg = String((e && e.error && (e.error.message || e.error.status)) || '');
  if (!styleOk && !(e && e.sourceId) && /style|Failed to fetch|NetworkError|AJAXError|404|50\d/i.test(msg)) useFallbackStyle(msg.slice(0, 60));
});
window.KR_usedFallbackStyle = () => usedFallback;
// K11 (6차 ①A9): 배경 스타일이 스프라이트에 없는 아이콘 이름을 부르면 MapLibre 가 경고를 쏟고 그 자리만 비운다.
// 빈 1×1 투명 그림을 채워 경고를 막는다 (어떤 이름이 빠졌는지는 __missingImages 에 남겨 둔다).
window.__missingImages = [];
map.on('styleimagemissing', e => {
  const id = e && e.id;
  if (!id || map.hasImage(id)) return;
  if (window.__missingImages.length < 50) window.__missingImages.push(id);
  try { map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) }); } catch (err) { /* 이미 추가됨 */ }
});

let LINES = [], STATIONS = [];
// 내 위치 버튼으로 마지막에 찍힌 위치 [lng, lat] — 찍은 적이 없으면 null (스타일 교체 후 복원용)
let lastLocation = null;
let dataReady = false;
// 동명역 지역 표시 (IMPL9 건 3) — 역 ID → '서울 중구'. 이름이 겹치는 역 가운데 이름+노선으로 지역을
// 확정할 수 있었던 역만 들어 있다(data/build_station_region.py). 없으면 아무것도 붙이지 않는다.
const regionOf = new Map();
fetch('data/station-region.json')
  .then(r => (r.ok ? r.json() : null))
  .then(d => { if (d && d.stations) for (const id in d.stations) regionOf.set(id, d.stations[id].label); else throw new Error('x'); })
  .catch(() => setTimeout(() => window.KR_dataFail && KR_dataFail('같은 이름 역의 지역 표시'), 0));
const visibleLines = new Set();

/* ---------- 지도 모드 + 테마 + 해시 ---------- */
function modeFromHash() {
  const h = location.hash.replace('#', '');
  return MODES.includes(h) ? h : 'normal';
}
let appliedStyleKey = styleKeyFor(modeFromHash(), theme);   // 지도를 baseStyle() 로 만들었으므로 그 키에서 시작
function styleKeyFor(mode, theme) {
  if (mode === 'satellite') return 'satellite';
  return (DARK_THEMES.has(theme) ? 'dark' : 'positron') + (mode === 'gray' ? '-gray' : '');   // 흑백↔일반 전환 때 배경 색을 되돌리려고 스타일을 다시 받는다
}
const STYLE_LABELS = { normal: '일반', satellite: '위성', gray: '흑백' };
function applyView() {
  const mode = modeFromHash();
  document.querySelectorAll('#toolbar [data-style]').forEach(b => {
    const on = b.dataset.style === mode;
    b.classList.toggle('active', on);
    // 선택 상태를 스크린리더에도 알린다 (색으로만 구분되면 안 됨)
    if (b.getAttribute('role') === 'menuitemradio') b.setAttribute('aria-checked', on ? 'true' : 'false');
    else b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const mapMenuBtn = document.getElementById('map-menu-btn');
  if (mapMenuBtn) {
    mapMenuBtn.textContent = mode === 'normal' ? '지도' : '지도: ' + (STYLE_LABELS[mode] || mode);
  }
  document.body.dataset.theme = theme;
  document.querySelectorAll('#theme-row .theme-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.theme === theme));
  // 동일 스타일 재적용은 스킵 (setStyle이 커스텀 레이어를 날리지만 style.load를 안 쏨)
  const key = styleKeyFor(mode, theme);
  if (key !== appliedStyleKey) {
    appliedStyleKey = key;
    // diff:false — 기본 diff 모드는 커스텀 레이어를 지우면서 style.load 를
    // 쏘지 않아 restoreCustomLayers 가 영영 못 돈다 (테마·배경 전환 시 노선 소실).
    // 전체 교체로 style.load 를 보장해 기존 복원 경로를 탄다.
    pendingAttribCollapse = true;
    map.setStyle(baseStyle(), { diff: false });
    scheduleCollapseAttribution();
  }
  // 예전: 캔버스 전체 grayscale 필터 → 노선·경로 색까지 회색이 됐다 (K8). 이제 배경 레이어만 grayBasemap 이 바꾼다.
  if (location.hash !== '#' + mode) history.replaceState(null, '', '#' + mode);
}
document.querySelectorAll('#toolbar [data-style]').forEach(b =>
  b.addEventListener('click', () => {
    // P15: 개략 노선도가 떠 있으면 배경 단추가 아무 일도 안 하는 것처럼 보였다 → 노선도를 닫고 그 배경 지도로
    if (window.DiagramMode && DiagramMode.isActive()) { try { DiagramMode.exit(); } catch (e) { /* 무시 */ } }
    history.replaceState(null, '', '#' + b.dataset.style); applyView();
  }));
window.addEventListener('hashchange', applyView);

// 첫 화면 단순화 (68점 감사 12번 · 회장님 결정 2026-11-13): 라이트·다크만 보이고 나머지 5개는 '더보기' 안에.
// 지금 쓰는 테마가 그 5개 중 하나면 처음부터 펼친다(고른 게 안 보이면 헷갈림).
const MAIN_THEMES = ['light', 'dark'];
function renderThemes() {
  const row = document.getElementById('theme-row');
  row.innerHTML = '';
  const extra = document.createElement('span');
  extra.id = 'theme-extra';
  extra.className = 'theme-extra';
  const open = !MAIN_THEMES.includes(theme);
  extra.hidden = !open;
  const more = document.createElement('button');
  more.type = 'button'; more.className = 'theme-more';
  more.setAttribute('aria-expanded', open ? 'true' : 'false'); more.setAttribute('aria-controls', 'theme-extra');
  more.textContent = open ? '접기' : '더보기 (' + (THEMES.length - MAIN_THEMES.length) + ')';
  more.addEventListener('click', () => { const o = extra.hidden; extra.hidden = !o; more.setAttribute('aria-expanded', o ? 'true' : 'false'); more.textContent = o ? '접기' : '더보기 (' + (THEMES.length - MAIN_THEMES.length) + ')'; });
  THEMES.forEach(t => {
    const b = document.createElement('button');
    b.className = 'theme-btn' + (t.id === theme ? ' active' : '');
    b.dataset.theme = t.id;
    b.textContent = t.label;
    b.addEventListener('click', () => {
      theme = t.id;
      localStorage.setItem('krrail-theme', theme);
      applyView();
    });
    (MAIN_THEMES.includes(t.id) ? row : extra).appendChild(b);
  });
  row.appendChild(more);
  row.appendChild(extra);
}

/* ---------- 스모크 테스트용 임시 데이터 (실제 데이터 도착 전) ---------- */
const SMOKE_LINES = { type: 'FeatureCollection', features: [{
  type: 'Feature',
  properties: { id: 'smoke-1', name_ko: '스모크선(임시)', name_en: 'SMOKE (temp)', color: '#999999', category: 'etc' },
  geometry: { type: 'LineString', coordinates: [[127.0, 37.5], [127.03, 37.53], [127.06, 37.5]] }
}]};
const SMOKE_STATIONS = { type: 'FeatureCollection', features:
  [['가역1', 'GA-1', [127.0, 37.5]], ['가역2', 'GA-2', [127.03, 37.53]], ['가역3', 'GA-3', [127.06, 37.5]]]
    .map(([ko, en, c]) => ({
      type: 'Feature',
      properties: { id: 'smoke-' + en, name_ko: ko + ' (임시)', name_en: en, line_id: 'smoke-1', lines: ['smoke-1'] },
      geometry: { type: 'Point', coordinates: c }
    }))
};

/* ---------- 데이터 로드 ---------- */
const statusEl = document.getElementById('status');
function setStatus(msg) { statusEl.textContent = msg; }

/* 자료 일부 실패 알림 (H4, 2026-11-14 · 68점 평가 16번) — 자료 하나라도 못 받으면 무엇이 안 됐는지와 '다시 시도'를 화면 위에 띄운다.
 * 예전엔 대부분 조용히 건너뛰어, 일부만 실패해도 전부 성공한 것처럼 보였다. 닫으면(✕) 이번 방문 동안 다시 안 띄운다. */
const dataFails = [];
let dataAlertClosed = false;
function dataFail(name, detail) {
  if (dataFails.some(x => x.name === name)) return;
  dataFails.push({ name, detail: detail || '' });
  console.warn('자료 받기 실패:', name, detail || '');
  renderDataAlert();
}
function renderDataAlert() {
  if (dataAlertClosed || !dataFails.length) return;
  let box = document.getElementById('data-alert');
  if (!box) {
    box = document.createElement('div');
    box.id = 'data-alert';
    box.setAttribute('role', 'alert');
    document.body.appendChild(box);
    box.addEventListener('click', e => {
      if (e.target.closest('.da-retry')) { location.reload(); return; }
      if (e.target.closest('.da-close')) { dataAlertClosed = true; box.remove(); }
    });
  }
  box.innerHTML = '<div class="da-msg"><b>일부 자료를 받지 못했습니다</b> — ' +
    dataFails.map(x => x.name + (x.detail ? ' (' + x.detail + ')' : '')).join(' · ') +
    '<br><span>나머지 기능은 그대로 씁니다. 네트워크를 확인하고 다시 시도해 보세요.</span></div>' +
    '<button type="button" class="da-retry">다시 시도</button><button type="button" class="da-close" aria-label="알림 닫기">' + (window.Icons && Icons.svg ? Icons.svg('close') : '닫기') + '</button>';
}
// 자료 받기 약속(promise)을 지켜본다 — 실패(거절 또는 false)면 알림에 이름을 올린다. 결과는 그대로 넘긴다.
function watchData(name, p) {
  return Promise.resolve(p).then(ok => { if (ok === false) dataFail(name); return ok; }, () => { dataFail(name); return false; });
}
window.KR_dataFail = dataFail;
window.KR_dataFails = () => dataFails.slice();
// 출퇴근 배차 자료 (data/headways.json, 26KB) — '출퇴근 배차 넣기'를 켠 계산이 처음 필요할 때 한 번 받는다 (감사5, 2026-11-14).
// 예전엔 어디서도 받지 않아 통근권의 '배차 넣기'가 숫자를 하나도 바꾸지 못했다. 못 받으면 알림(H4)에 올린다.
let headwaysP = null;
window.KR_ensureHeadways = function () {
  if (typeof RouteFinder === 'undefined' || !RouteFinder.loadHeadways) return Promise.resolve(false);
  if (RouteFinder.hasHeadways && RouteFinder.hasHeadways()) return Promise.resolve(true);
  if (!headwaysP) headwaysP = watchData('출퇴근 배차', fetch('data/headways.json').then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
    .then(doc => RouteFinder.loadHeadways(doc)));
  return headwaysP;
};

async function loadData() {
  // 단일파일 빌드용 인라인 데이터 우선
  if (window.KRRAIL_INLINE) {
    LINES = window.KRRAIL_INLINE.lines.features;
    STATIONS = window.KRRAIL_INLINE.stations.features;
    LineStatus.register(LINES);
    setStatus(`노선 ${LINES.length}개 · 역 ${STATIONS.length}개 로드됨`);
    LINES.forEach(f => visibleLines.add(f.properties.id));
    annotateStations();
    return;
  }
  try {
    // ui.js 가 이미 띄워둔 요청을 그대로 기다린다 (중복 다운로드 방지)
    const [l, s] = await Promise.all([
      UI.loadGeoJSON('data/lines.geojson'),
      UI.loadGeoJSON('data/stations.geojson')
    ]);
    LINES = l.features; STATIONS = s.features;
    setStatus(`노선 ${LINES.length}개 · 역 ${STATIONS.length}개 로드됨`);
  } catch (e) {
    LINES = SMOKE_LINES.features; STATIONS = SMOKE_STATIONS.features;
    setStatus('노선·역 자료를 받지 못해 예시 자료(일부 노선)만 보여 줍니다');
    dataFail('노선·역', '예시 자료만 표시 중 — 길찾기·순위가 맞지 않음');
  }
  LineStatus.register(LINES);
  LINES.forEach(f => visibleLines.add(f.properties.id));
  annotateStations();
}

// 노선 필터 + 개통 상태. open=true 면 운행 중만, false 면 미개통(공사중·계획중·구상중)만.
// status 가 비어 있으면 운행 중으로 본다 (route.js 와 같은 기준).
const UNOPENED_OPACITY = 0.75;
function lineFilterWithStatus(ids, open, only) {
  const isOpen = ['==', ['coalesce', ['get', 'status'], 'open'], 'open'];
  const f = ['all', ['in', ['get', 'id'], ['literal', ids]], open ? isOpen : ['!', isOpen]];
  if (only) f.push(['==', ['get', 'status'], only]);
  return f;
}
// 미개통 상태별 선 모양 (J4, 2026-11-14) — 색만으로 상태를 나누지 않는다(색각 차이). 범례·노선 목록과 같은 모양.
const STATUS_LINE = {
  construction: { layer: 'rail-lines-unopened', label: LineStatus.word('construction'), dash: [3, 1.5], width: [7, 2, 12, 4, 16, 6] },
  planned: { layer: 'rail-lines-planned', label: LineStatus.word('planned'), dash: [1.2, 1.4], width: [7, 1.8, 12, 3.5, 16, 5] },
  proposed: { layer: 'rail-lines-proposed', label: LineStatus.word('proposed'), dash: [0.2, 1.6], width: [7, 2, 12, 3.5, 16, 5], round: true },
};
// 지도 노선 글자 — 카드·공유 그림·길찾기와 같은 LineStatus.label. 연도는 lines.geojson open_year 하나 (source 'lines' 속성 label 로 싣는다)
function mapLineLabel(p) { return LineStatus.label({ id: p.id, n: p.name_ko, s: p.status, y: p.open_year }); }
const UNOPENED_LINE_LAYERS = Object.values(STATUS_LINE).map(s => s.layer);
const UNOPENED_LAYERS = [...UNOPENED_LINE_LAYERS, 'rail-lines-unopened-label'];
function lineStatusOf(p) { return (p && p.status) || 'open'; }

/* ---------- 노선 상태 범례 (J4, 2026-11-14 UX 종합 리뷰) ----------
 * 지도 위에 늘 보이는 범례: 운행 중(실선)·공사 중(긴 점선)·계획(짧은 점선)·구상(점).
 * 글자 + 선 모양을 같이 써서 색만으로 상태를 나누지 않는다. 줄을 누르면 그 상태의 노선을 모두 켜거나 끈다
 * (노선 목록 체크와 같은 visibleLines 를 바꾼다 — 역 점·라벨·역세권도 같이 따라간다).
 * 휴대폰(좁은 화면)에서는 '범례' 버튼 하나로 접혀 있다가 누르면 펼친다. */
const STATUS_ORDER = [
  ['open', LineStatus.word('open'), null],
  ['construction', STATUS_LINE.construction.label, STATUS_LINE.construction.dash],
  ['planned', STATUS_LINE.planned.label, STATUS_LINE.planned.dash],
  ['proposed', STATUS_LINE.proposed.label, STATUS_LINE.proposed.dash],
];
function statusSwatch(dash, round) {
  // 선 굵기 3 기준 점선 비율을 SVG 로 — 지도 선 모양과 같은 비율
  const w = 3, da = dash ? dash.map(v => Math.max(v * w, 0.01)).join(' ') : '';
  return `<svg class="sl-sw" viewBox="0 0 28 8" width="28" height="8" aria-hidden="true"><line x1="2" y1="4" x2="26" y2="4" stroke="currentColor" stroke-width="${w}"${da ? ` stroke-dasharray="${da}"` : ''}${round ? ' stroke-linecap="round"' : ''}/></svg>`;
}
class StatusLegend {
  onAdd() {
    const el = document.createElement('div');
    el.className = 'maplibregl-ctrl status-legend';
    el.id = 'status-legend';
    el.innerHTML = `<button type="button" class="sl-toggle" aria-expanded="false" aria-controls="sl-rows">범례</button>` +
      // Q1 (11-15): 지금 지도 조건 한 줄 — '수도권 · 전체 노선(계획 포함)'. 공유 링크(?scope=·?view=)에 같은 조건이 담긴다
      `<div class="sl-cond" id="sl-cond" title="지금 지도에 보이는 범위·노선 — 링크 복사에도 같은 조건이 담겨요"></div>` +
      `<div class="sl-rows" id="sl-rows" role="group" aria-label="노선 상태 — 눌러서 켜고 끄기">` +
      STATUS_ORDER.map(([st, label, dash]) =>
        `<button type="button" class="sl-row" data-status="${st}" aria-pressed="true">${statusSwatch(dash, st === 'proposed')}<span class="sl-label">${label}</span><span class="sl-n"></span></button>`).join('') +
      `</div>`;
    // 범례 접기 (11-15 회장님: 'PC 에서도 범례를 누르면 접혀야') — 휴대폰은 처음에 접힘, PC 는 처음에 펼침.
    // 사람이 접거나 펼친 것은 이 기기에 기억한다(PC 만 — 휴대폰은 늘 접힌 채 시작해 지도를 덜 가린다)
    const isPc = () => window.matchMedia('(min-width: 981px)').matches;
    const setOpen = open => {
      el.classList.toggle('open', open);
      el.querySelector('.sl-toggle').setAttribute('aria-expanded', String(open));
    };
    let saved = null;
    try { saved = localStorage.getItem('krSlOpen'); } catch (e) { /* 저장소 막힘 — 기본값 */ }
    setOpen(isPc() && saved !== '0');
    el.querySelector('.sl-toggle').addEventListener('click', () => {
      const open = !el.classList.contains('open');
      setOpen(open);
      if (isPc()) { try { localStorage.setItem('krSlOpen', open ? '1' : '0'); } catch (e) { /* 무시 */ } }
    });
    el.querySelectorAll('.sl-row').forEach(b => b.addEventListener('click', () => toggleStatusLines(b.dataset.status)));
    el.querySelector('.sl-cond').addEventListener('click', () => el.querySelector('.sl-toggle').click());   // 휴대폰: 조건 글자를 눌러도 펼침
    this._el = el;
    return el;
  }
  onRemove() { this._el.remove(); }
}
function toggleStatusLines(st) {
  const ids = scopeLines().filter(f => lineStatusOf(f.properties) === st).map(f => f.properties.id);
  if (!ids.length) return;
  const anyOn = ids.some(id => visibleLines.has(id));
  ids.forEach(id => anyOn ? visibleLines.delete(id) : visibleLines.add(id));
  document.querySelectorAll('#line-list .line-item').forEach(l => {
    const cb = l.querySelector('input');
    if (cb) cb.checked = visibleLines.has(l.dataset.lineId);
  });
  updateFilters();
  setStatus(`${STATUS_ORDER.find(s => s[0] === st)[1]} 노선 ${ids.length}개 ${anyOn ? '숨김' : '표시'}`);
}
function refreshStatusLegend() {
  const el = document.getElementById('status-legend');
  if (!el || typeof scopeLines !== 'function') return;
  const all = scopeLines();
  el.querySelectorAll('.sl-row').forEach(b => {
    const ids = all.filter(f => lineStatusOf(f.properties) === b.dataset.status).map(f => f.properties.id);
    const on = ids.filter(id => visibleLines.has(id)).length;
    b.hidden = ids.length === 0;
    b.setAttribute('aria-pressed', String(on > 0));
    b.querySelector('.sl-n').textContent = on === ids.length ? `${ids.length}` : `${on}/${ids.length}`;
    b.title = `${b.querySelector('.sl-label').textContent} 노선 ${ids.length}개 — 눌러서 ${on > 0 ? '숨기기' : '보이기'}`;
  });
  refreshMapCondition();
}
// Q1 (11-15): 지도 조건 한 줄. 노선 보기 버튼과 똑같으면 그 이름, 아니면 '노선 N개 골라 봄'
function mapConditionParts() {
  const where = scope === 'all' ? '전국' : '수도권';
  const n = visibleLines.size;
  if (!n) return { where, view: '노선 모두 끔', extra: '' };
  const same = key => { const ids = presetIds(key); return ids.length > 0 && ids.length === n && ids.every(id => visibleLines.has(id)); };
  if (same('all')) {
    const unopened = scopeLines().some(f => lineStatusOf(f.properties) !== 'open');
    return { where, view: '전체 노선', extra: unopened ? '(계획 포함)' : '' };
  }
  const names = { open: '운행 중 노선만', construction: '공사 중 노선만', plan: '계획·구상 노선만', hsr: '고속철도만' };
  for (const k of Object.keys(names)) if (same(k)) return { where, view: names[k], extra: '' };
  return { where, view: `노선 ${n}개 골라 봄`, extra: '' };
}
function refreshMapCondition() {
  const el = document.getElementById('sl-cond');
  if (!el) return;
  let c;
  try { c = mapConditionParts(); } catch (e) { return; }   // 첫 그리기 때 노선 보기 표가 아직 없을 수 있다
  el.innerHTML = `<span class="slc-where">${c.where}</span> · <span class="slc-view">${c.view}</span>` + (c.extra ? `<span class="slc-x">${c.extra}</span>` : '');
}
map.addControl(new StatusLegend(), 'bottom-right');

function addDataLayers() {
  if (map.getSource('lines')) return; // 스타일 교체 후 중복 방지
  map.addSource('lines', { type: 'geojson', data: { type: 'FeatureCollection', features: LINES.map(f => ({ ...f, properties: { ...f.properties, label: mapLineLabel(f.properties) } })) } });
  // K9 (6차 ①A5): 노선 casing — 운행 중 노선 아래에 배경색 띠를 2px 더 넓게 깔아, 겹치는 노선·배경 도로와 갈라 보이게 한다.
  map.addLayer({
    id: 'rail-lines-casing', type: 'line', source: 'lines',
    filter: lineFilterWithStatus([...visibleLines], true),
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': DARK_THEMES.has(theme) ? '#0b0d10' : '#ffffff',
      'line-width': ['interpolate', ['linear'], ['zoom'], 7, 4.2, 12, 7.5, 16, 11],
      'line-opacity': CASING_OPACITY
    }
  });
  map.addLayer({
    id: 'rail-lines', type: 'line', source: 'lines',
    filter: lineFilterWithStatus([...visibleLines], true),
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': lineColorExpr(),
      'line-width': ['interpolate', ['linear'], ['zoom'], 7, 2.2, 12, 5, 16, 8],
      'line-opacity': 0.9
    }
  });
  // 미개통 노선(공사중·계획중·구상중) — 점선 + '개통 예정' 글자 (2026-11-09 결정 1).
  // 예전에는 운행 중인 노선과 똑같은 실선이라 지금 탈 수 있는 노선처럼 보였다.
  // rail-lines 는 운행 중만, 이 두 레이어는 미개통만 그린다 (노선 필터는 updateFilters() 가 같이 건다).
  Object.entries(STATUS_LINE).forEach(([st, s]) => {
    map.addLayer({
      id: s.layer, type: 'line', source: 'lines',
      filter: lineFilterWithStatus([...visibleLines], false, st),
      layout: s.round ? { 'line-cap': 'round' } : {},
      paint: {
        'line-color': lineColorExpr(),
        'line-width': ['interpolate', ['linear'], ['zoom'], ...s.width],
        'line-opacity': UNOPENED_OPACITY,
        'line-dasharray': s.dash
      }
    });
  });
  map.addLayer({
    id: 'rail-lines-unopened-label', type: 'symbol', source: 'lines', minzoom: 9,
    filter: lineFilterWithStatus([...visibleLines], false),
    layout: {
      'symbol-placement': 'line', 'symbol-spacing': 400,
      // P14: GTX-D 는 한 노선의 갈래 여럿이라 강남 부근에 같은 글자 점선 2개가 엇갈려 서로 다른 노선처럼 보였다
      //      → 'GTX-D (계획 · 2035) 갈래 여러 안' 으로 같은 노선의 갈래임을 밝힌다. 노선 글자는 다른 노선과 같이 속성 label(mapLineLabel)
      'text-field': ['match', ['get', 'id'],
        'gtx-d', ['concat', ['get', 'label'], ' 갈래 여러 안'],
        ['get', 'label']],
      'text-size': 11, 'text-font': ['Noto Sans Regular']
    },
    paint: labelPaint('#333333', 1.4)
  });
  // 노선 하이라이트 레이어 (사이드바 호버용)
  map.addSource('line-highlight', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'rail-lines-highlight', type: 'line', source: 'line-highlight',
    paint: {
      'line-color': lineColorExpr('#ff0000'),
      'line-width': ['interpolate', ['linear'], ['zoom'], 7, 4, 12, 8, 16, 12],
      'line-opacity': 0.6
    }
  });
  // 내 위치 레이어 — 테마·배경 전환으로 다시 만들 때 마지막으로 찍은 위치를 다시 싣는다
  map.addSource('my-location', { type: 'geojson', data: myLocationData() });
  map.addLayer({
    id: 'my-location-dot', type: 'circle', source: 'my-location',
    paint: { 'circle-radius': 8, 'circle-color': '#4285f4', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 }
  });
  map.addSource('stations', { type: 'geojson', data: { type: 'FeatureCollection', features: stationRenderFeatures() } });
  // K9 (6차 ①A3·A4, 2026-11-14): 역 점 테두리 = 그 역 노선 색, 환승역(운행 중 노선 2개 이상)은 더 크고 진한 테두리.
  // 예전엔 모든 역이 흰 점 + #333 이라 어느 노선 역인지, 어디서 갈아타는지 점만 보고는 몰랐다.
  map.addLayer({
    id: 'rail-stations', type: 'circle', source: 'stations',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['>=', ['get', '_n'], 2], 3, 2], 13, ['case', ['>=', ['get', '_n'], 2], 7, 5]],
      'circle-color': '#ffffff',
      'circle-stroke-color': ['case', ['>=', ['get', '_n'], 2], DARK_THEMES.has(theme) ? '#e6e8eb' : '#1f2328', ['coalesce', ['get', '_c'], '#333333']],
      'circle-stroke-width': ['case', ['>=', ['get', '_n'], 2], 2, 1.6]
    }
  });
  map.addLayer({
    id: 'station-labels', type: 'symbol', source: 'stations', minzoom: 11,
    // 글꼴을 지정하지 않으면 MapLibre 기본값(Open Sans)을 요청하는데,
    // 배경지도 글꼴 서버(OpenFreeMap)에는 Noto Sans 만 있다. 404 가 나고
    // 라벨이 통째로 사라진다 — 실제로 역 이름이 안 보이고 있었다.
    layout: {
      // 라벨 위계 (K9): 환승역은 굵고 크게, 겹치면 환승역 이름을 먼저 남긴다(symbol-sort-key 작을수록 먼저)
      // P13 (11-15): 크기 3단계 — 보통 11 / 환승 13 / 큰 허브(운행 노선 3개 이상) 14.5 (전엔 12.5 vs 11, 1.5px 차이라 위계가 안 보였다)
      'text-field': ['get', 'name_ko'], 'text-size': ['case', ['>=', ['get', '_n'], 3], 14.5, ['>=', ['get', '_n'], 2], 13, 11], 'text-offset': [0, 1.2],
      'text-font': ['case', ['>=', ['get', '_n'], 2], ['literal', ['Noto Sans Bold']], ['literal', ['Noto Sans Regular']]],
      'symbol-sort-key': ['-', 10, ['get', '_n']]
    },
    // 위성 사진 위에서는 검은 글자 + 얇은 흰 테두리가 어두운 지붕·숲에 묻힌다.
    // 위성일 때만 흰 글자 + 어두운 테두리로 바꾼다. 일반·다크·흑백은 그대로.
    // (배경을 바꾸면 스타일 전체 교체 → restoreCustomLayers → 여기를 다시 지나므로 분기가 따라간다)
    paint: labelPaint('#1f2328', 1.2)
  });
}

// 지도 글자 색 (접근성: 글자 ↔ 테두리 대비 4.5:1 이상).
// 위성 사진·어두운 배경(다크·이클립스·네온 테마)에서는 흰 글자 + 어두운 테두리,
// 밝은 배경에서는 어두운 글자 + 흰 테두리. 예전에는 다크 테마에서도 검은 글자 + 1px 흰 테두리라
// 어두운 지도 위에서 글자가 테두리에만 기대어 읽혔다 (2026-11-11 측정).
// K9 (6차 ①A6) 다크 색: 노선 공식 색 중 어두운 것(1호선 #0052A4 등)은 다크 배경에서 거의 안 보인다.
// 다크 배경(#121212 가정)과의 대비가 3:1(WCAG 그래픽 요소 기준) 미만이면 흰색 쪽으로 조금씩 섞어 3:1 을 맞춘다.
// 밝은 테마에서는 공식 색 그대로. 색상(hue)은 유지되므로 노선 구분은 그대로다.
const CASING_OPACITY = 0.9;
function relLum(r, g, b) {
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function darkLineColor(hex, bgLum = relLum(18, 18, 18), min = 3) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return hex;
  let h = m[1]; if (h.length === 3) h = h.split('').map(x => x + x).join('');
  const rgb = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  const ratio = c => (relLum(...c) + 0.05) / (bgLum + 0.05);
  if (ratio(rgb) >= min) return '#' + h.toLowerCase();
  for (let t = 0.05; t <= 1.0001; t += 0.05) {
    const c = rgb.map(v => Math.round(v + (255 - v) * t));
    if (ratio(c) >= min) return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  }
  return '#ffffff';
}
// 노선 색 식: 밝은 테마 = 공식 색, 다크 = 어두운 색만 밝힌 색 (색 문자열로 match)
function lineColorExpr(fallback = '#888888') {
  const base = ['coalesce', ['get', 'color'], fallback];
  if (!DARK_THEMES.has(theme)) return base;
  const pairs = [];
  new Set(LINES.map(f => f.properties.color).filter(Boolean)).forEach(c => { const d = darkLineColor(c); if (d.toLowerCase() !== String(c).toLowerCase()) pairs.push(c, d); });
  return pairs.length ? ['match', ['coalesce', ['get', 'color'], ''], ...pairs, base] : base;
}

// P12 (11-15): 밝은 지도에서 역 점 테두리(노선색)가 바탕과 3:1 이 안 되면(59색 중 22색 — 9호선 금색·우이신설 연두 등)
// 같은 색을 검정 쪽으로 조금씩 섞어 3:1 이 되는 첫 값. 노선 선 색은 그대로, 역 점 테두리만 (노선도 관례 '흰 점 + 노선색 테')
function lightRingColor(hex, bgLum = relLum(242, 242, 240), min = 3) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return hex;
  let h = m[1]; if (h.length === 3) h = h.split('').map(x => x + x).join('');
  const rgb = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  const ratio = c => (bgLum + 0.05) / (relLum(...c) + 0.05);
  if (ratio(rgb) >= min) return '#' + h.toLowerCase();
  for (let t = 0.05; t <= 1.0001; t += 0.05) {
    const c = rgb.map(v => Math.round(v * (1 - t)));
    if (ratio(c) >= min) return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  }
  return '#000000';
}

// 지도에 그릴 역 — 원본 STATIONS 는 그대로 두고 그리기용 값만 붙인 복사본 (K9)
//   _c: 대표 노선 색 (line_id → 그 노선 색, 없으면 lines 중 색 있는 첫 노선) · _n: 운행 중 노선 수 (환승역 판단)
function stationRenderFeatures() {
  const byId = new Map(LINES.map(f => [f.properties.id, f.properties]));
  const open = id => { const p = byId.get(id); return !!p && String(p.status || 'open').toLowerCase() === 'open'; };
  return STATIONS.map(f => {
    const p = f.properties || {};
    const ls = Array.isArray(p.lines) ? p.lines : [];
    const main = byId.get(p.line_id) && byId.get(p.line_id).color ? p.line_id : ls.find(l => byId.get(l) && byId.get(l).color);
    const n = new Set(ls.filter(open).map(l => (byId.get(l) || {}).name_ko || l)).size;   // 같은 노선의 갈래(GTX-A 연장 등)는 이름으로 묶어 한 번
    const c = main ? byId.get(main).color : null;
    return { type: 'Feature', geometry: f.geometry, properties: Object.assign({}, p, { _c: c && DARK_THEMES.has(theme) ? darkLineColor(c) : lightRingColor(c), _n: n }) };
  });
}

function labelPaint(darkText, haloW) {
  const darkBg = modeFromHash() === 'satellite' || DARK_THEMES.has(theme);
  return darkBg
    ? { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.85)', 'text-halo-width': 1.6 }
    : { 'text-color': darkText, 'text-halo-color': '#ffffff', 'text-halo-width': haloW };
}

// 출구 레이어 — 확대했을 때만 보인다. 전국 단위에서 4,300개를 그리면
// 노선을 가려서 지도가 안 읽힌다. 16레벨부터 역 단위로 내려다볼 때 켠다.
function addExitLayers() {
  if (!map || map.getSource('station-exits')) return;
  if (typeof StationExits === 'undefined' || !StationExits.isReady()) return;
  try {
    map.addSource('station-exits', { type: 'geojson', data: StationExits.geojson() });
    map.addLayer({
      id: 'station-exits', type: 'circle', source: 'station-exits', minzoom: 16,
      paint: {
        // 17레벨부터 번호가 안에 들어가므로 원을 키운다 (배지처럼 읽히게).
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 16, 5, 17, 10, 18, 12],
        'circle-color': '#1a73e8', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2,
        'circle-opacity': 0.95
      }
    });
    map.addLayer({
      id: 'station-exit-labels', type: 'symbol', source: 'station-exits', minzoom: 17,
      layout: {
        'text-field': ['get', 'no'], 'text-size': 10, 'text-offset': [0, 0],
        'text-font': ['Noto Sans Regular'],
        // 출구는 20~40m 간격으로 붙어 있다. 충돌 회피를 켜면 대부분 사라져서
        // '몇 번 출구' 를 지도에서 못 읽는다. 겹쳐도 보이게 둔다.
        'text-allow-overlap': true, 'text-ignore-placement': true
      },
      paint: { 'text-color': '#ffffff', 'text-halo-width': 0 }
    });
  } catch (e) { /* 스타일 교체 중이면 다음 기회에 */ }
}

// 역 점·라벨 필터용 노선 키 (UI.lineFilterExpr 가 읽는다). 데이터 파일은 바꾸지 않고 불러온 뒤 붙인다.
function annotateStations() {
  for (const s of STATIONS) s.properties.lines_key = UI.linesKey(s.properties);
}

let focusedLineId = null;
// v352: 노선 하나 고르기 전 상태 — 카드 ✕ 로 닫으면 되돌린다(폰에서 '노선 1개 골라 봄'이 남고 되돌리는 '전체'가 서랍 깊숙이 있었다, v351 로컬 검사)
let soloRestore = null;

function updateFilters() {
  const ids = [...visibleLines];
  // 역은 지나는 노선(lines) 중 하나라도 켜져 있으면 보인다 (환승역이 대표 노선만으로 걸러지던 결함 수정)
  const sf = UI.lineFilterExpr(ids);
  if (map.getLayer('rail-lines')) map.setFilter('rail-lines', lineFilterWithStatus(ids, true));
  if (map.getLayer('rail-lines-casing')) map.setFilter('rail-lines-casing', lineFilterWithStatus(ids, true));
  Object.entries(STATUS_LINE).forEach(([st, s]) => { if (map.getLayer(s.layer)) map.setFilter(s.layer, lineFilterWithStatus(ids, false, st)); });
  if (map.getLayer('rail-lines-unopened-label')) map.setFilter('rail-lines-unopened-label', lineFilterWithStatus(ids, false));
  if (typeof refreshStatusLegend === 'function') refreshStatusLegend();
  if (typeof refreshLinePresets === 'function') refreshLinePresets();
  if (map.getLayer('rail-stations')) map.setFilter('rail-stations', sf);
  if (map.getLayer('station-labels')) map.setFilter('station-labels', sf);
  if (focusedLineId && (visibleLines.size !== 1 || !visibleLines.has(focusedLineId))) {
    hideLineFocusCard();
  }
  // 역세권 범위도 역 점과 같은 기준(lines)으로 거른다
  if (typeof StationArea !== 'undefined') StationArea.setLines(ids);
}

/* ---------- 노선 토글 UI ---------- */
const CAT_NAMES = { metro: '도시철도', urban: '광역·도시', ktx: 'KTX·고속', conventional: '일반철도', etc: '기타' };
function lineStats(lid) {
  const f = LINES.find(l => l.properties.id === lid);
  if (!f) return { km: 0, stations: 0 };
  // 길이: MultiLineString 은 조각별로 따로 더한다.
  // (조각을 이어붙여 계산하면 끊긴 구간 사이 거리까지 더해져 2배가 된다)
  let km = 0;
  const R = Math.PI / 180;
  const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const flat of parts) {
    for (let i = 0; i < flat.length - 1; i++) {
      const [x1, y1] = flat[i], [x2, y2] = flat[i + 1];
      const dLat = (y2 - y1) * R, dLon = (x2 - x1) * R;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(y1 * R) * Math.cos(y2 * R) * Math.sin(dLon / 2) ** 2;
      km += 6371 * 2 * Math.asin(Math.sqrt(h));
    }
  }
  // 역 수 (중복 제거)
  const seen = new Set();
  STATIONS.forEach(s => {
    if ((s.properties.lines || []).includes(lid)) seen.add(s.properties.name_ko);
  });
  return { km: LineStatus.lengthKm(f.properties, km), stations: seen.size };
}

/* ---------- 표시 범위: 수도권 / 전국 ---------- */
const CAT_ORDER = ['metro', 'urban', 'ktx', 'conventional', 'etc'];
const METRO_BBOX = { minLng: 126.28, maxLng: 128.02, minLat: 36.88, maxLat: 38.36 };
let scope = 'metro';
let metroIds = new Set();

function inMetro(c) {
  return c[0] >= METRO_BBOX.minLng && c[0] <= METRO_BBOX.maxLng &&
         c[1] >= METRO_BBOX.minLat && c[1] <= METRO_BBOX.maxLat;
}
function computeMetroIds() {
  const ids = new Set();
  const hasStation = new Set();
  STATIONS.forEach(s => {
    const ls = s.properties.lines || [];
    ls.forEach(l => hasStation.add(l));
    if (!inMetro(s.geometry.coordinates)) return;
    ls.forEach(l => ids.add(l));
  });
  // 역이 0개인 노선(예: 옥정~포천 연장)은 선 좌표 중 하나라도 수도권 상자 안이면 수도권 노선에 넣는다
  if (Array.isArray(LINES)) {
    LINES.forEach(f => {
      const id = f && f.properties && f.properties.id;
      // 운행 중인 역 0개 선(노원창동선·창동기지선 등 연결·기지 선로)은 전처럼 빼고, 공사 중·계획 노선만 (회장 결정 12-05)
      if (!id || hasStation.has(id) || (f.properties.status || 'open') === 'open') return;
      const g = f.geometry;
      if (!g || !Array.isArray(g.coordinates)) return;
      const parts = g.type === 'LineString' ? [g.coordinates]
        : g.type === 'MultiLineString' ? g.coordinates : [];
      if (parts.some(part => Array.isArray(part) && part.some(c => Array.isArray(c) && inMetro(c)))) {
        ids.add(id);
      }
    });
  }
  return ids;
}
function scopeLines() {
  if (scope === 'all') return LINES;
  return LINES.filter(f => metroIds.has(f.properties.id));
}

function setScope(mode, opts) {
  hideLineFocusCard();
  scope = mode;
  metroIds = computeMetroIds();
  document.querySelectorAll('.scope-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.scope === scope));
  visibleLines.clear();
  scopeLines().forEach(f => visibleLines.add(f.properties.id));
  renderLineList();
  updateFilters();
  const n = scopeLines().length;
  const sc = document.getElementById('scope-count');
  if (sc) sc.textContent = `${n}개 노선`;
  if (!opts || opts.fly !== false) {
    if (scope === 'metro') map.fitBounds([[126.28, 36.88], [128.02, 38.36]], { padding: 40, duration: 700 });
    else map.fitBounds([[125.9, 33.0], [129.6, 38.6]], { padding: 40, duration: 700 });
  }
}
document.querySelectorAll('.scope-btn').forEach(b =>
  b.addEventListener('click', () => setScope(b.dataset.scope)));
window.setScope = setScope;

const KO_NUM_COLLATOR = new Intl.Collator('ko', { numeric: true });   // localeCompare(…, 'ko', { numeric: true }) 와 같은 순서
function renderLineList() {
  const box = document.getElementById('line-list');
  box.innerHTML = '';
  const lines = scopeLines();
  const groups = {};
  lines.forEach(f => {
    const c = f.properties.category || 'etc';
    (groups[c] = groups[c] || []).push(f);
  });
  Object.keys(groups).sort((a, b) => {
    const ia = CAT_ORDER.indexOf(a), ib = CAT_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  }).forEach(cat => {
    const det = document.createElement('details'); det.open = true;
    const sum = document.createElement('summary');
    sum.textContent = `${CAT_NAMES[cat] || cat} (${groups[cat].length})`;
    det.appendChild(sum);
    groups[cat]
      .sort((a, b) => KO_NUM_COLLATOR.compare(a.properties.name_ko || '', b.properties.name_ko || ''))   // I9: 비교기 한 번만 (localeCompare 는 부를 때마다 만듦)
      .forEach(f => {
        const p = f.properties;
        const label = document.createElement('label');
        label.className = 'line-item';
        label.dataset.lineId = p.id;
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = visibleLines.has(p.id);
        cb.addEventListener('change', () => {
          cb.checked ? visibleLines.add(p.id) : visibleLines.delete(p.id);
          updateFilters();
        });
        const sw = document.createElement('span');
        sw.className = 'swatch'; sw.style.background = p.color || '#888888';
        const st = lineStats(p.id);
        const info = document.createElement('span');
        info.className = 'line-meta';
        info.textContent = [`${st.km.toFixed(1)}km`, LineStatus.stationLabel(p, st.stations, { short: true })].filter(Boolean).join(' · ');
        // B5 (11-15): km 는 지도 선로를 잰 길이 — 공식 영업거리와 다를 수 있다(예: 대전1 지도 20.7 · 자료마다 22.6~22.74, 끝 역 너머 선로·재는 방식 차이)
        info.title = '지도에 그린 선로 길이(끝 역에서 끝 역까지) — 운영사 공식 영업거리와 조금 다를 수 있어요';
        // v355: 이름을 칸(span)으로 — 낱말 단위로만 접히고, 설명이 길면 설명이 둘째 줄로 내려간다 (v354 로컬: 대전2 이름 세로 깨짐)
        const nm = document.createElement('span');
        nm.className = 'line-name';
        nm.textContent = LineStatus.name(p.id, p.name_ko);
        label.append(cb, sw, nm, info);
        if (p.note) label.title = p.note;
        if (p.status !== 'open') label.title = (label.title ? label.title + ' / ' : '') +
          LineStatus.word(p.status);
        label.addEventListener('mouseenter', () => highlightLine(p.id));
        label.addEventListener('mouseleave', () => highlightLine(null));
        det.appendChild(label);
      });
    box.appendChild(det);
  });
  document.getElementById('line-count').textContent = `(${scope === 'metro' ? '수도권' : '전국'} ${lines.length})`;   // 기준을 밝힌다 (감사 N13)
  renderLinePresets();
}

/* ---------- 노선 보기 버튼 (J5, 2026-11-14 UX 종합 리뷰) ----------
 * 체크박스를 하나씩 누르지 않고 상태·종류별로 한 번에 고른다. 기본 = 전체.
 * 지금 켜진 노선이 어느 버튼과 똑같으면 그 버튼이 눌린 모양(aria-pressed) — 노선을 하나 직접 바꾸면 풀린다. */
const LINE_PRESETS = [
  ['all', '전체', () => true],
  ['open', LineStatus.word('open'), p => (p.status || 'open') === 'open'],
  ['construction', LineStatus.word('construction'), p => p.status === 'construction'],
  ['plan', LineStatus.word('planned') + '·' + LineStatus.word('proposed'), p => p.status === 'planned' || p.status === 'proposed'],
  ['hsr', '고속철도', p => p.category === 'ktx'],
];
function syncLineChecks() {
  document.querySelectorAll('#line-list .line-item').forEach(l => {
    const cb = l.querySelector('input');
    if (cb) cb.checked = visibleLines.has(l.dataset.lineId);
  });
}
function presetIds(key) {
  const pr = LINE_PRESETS.find(x => x[0] === key);
  return pr ? scopeLines().filter(f => pr[2](f.properties)).map(f => f.properties.id) : [];
}
function applyLinePreset(key) {
  const ids = presetIds(key);
  const name = LINE_PRESETS.find(x => x[0] === key)[1];
  if (!ids.length) { setStatus(`${name} 노선이 이 범위에 없어요`); return; }
  visibleLines.clear();
  ids.forEach(id => visibleLines.add(id));
  syncLineChecks();
  updateFilters();
  setStatus(`${name} 노선 ${ids.length}개 표시`);
}
function renderLinePresets() {
  const box = document.getElementById('line-presets');
  if (!box) return;
  box.innerHTML = LINE_PRESETS.map(([k, label]) =>
    `<button type="button" class="lp-btn" data-preset="${k}" aria-pressed="false">${label}</button>`).join('');
  box.querySelectorAll('.lp-btn').forEach(b => b.addEventListener('click', () => applyLinePreset(b.dataset.preset)));
  refreshLinePresets();
}
function refreshLinePresets() {
  const box = document.getElementById('line-presets');
  if (!box || !box.firstChild) return;
  box.querySelectorAll('.lp-btn').forEach(b => {
    const ids = presetIds(b.dataset.preset);
    const same = ids.length > 0 && ids.length === visibleLines.size && ids.every(id => visibleLines.has(id));
    b.setAttribute('aria-pressed', String(same));
    b.hidden = ids.length === 0;
    b.title = `${b.textContent} 노선 ${ids.length}개만 보기`;
  });
}

/* ?scope=all&view=open 등 — 공유 링크의 노선 보기 되살리기 (J13). 지도 위치(?c=)가 있으면 범위를 바꿔도 날아가지 않는다 */
function restoreViewFromUrl() {
  const q = new URLSearchParams(location.search);
  if (q.get('scope') === 'all' && scope !== 'all') setScope('all', { fly: !q.get('c') });
  const v = q.get('view');
  if (v && v !== 'all' && LINE_PRESETS.some(p => p[0] === v)) applyLinePreset(v);
}

/* ---------- 노선 설명 카드 (focusLine) ---------- */
function hideLineFocusCard() {
  focusedLineId = null;
  const card = document.getElementById('line-focus-card');
  if (card) card.hidden = true;
}
/* ✕ 로 닫기: 그 노선 하나만 보는 상태가 그대로면 고르기 전 범위·노선으로 되돌린다. 사용자가 그새 노선을 바꿨으면 그대로 둔다 */
function closeLineFocusCard() {
  const lid = focusedLineId;
  hideLineFocusCard();
  const r = soloRestore; soloRestore = null;
  if (!r || !lid || visibleLines.size !== 1 || !visibleLines.has(lid)) return;
  if (r.scope !== scope) setScope(r.scope, { fly: false });
  visibleLines.clear();
  r.lines.forEach(id => visibleLines.add(id));
  syncLineChecks();
  updateFilters();
  setStatus('');
}
function showLineFocusCard(f) {
  const card = document.getElementById('line-focus-card');
  if (!card || !f || !f.properties) return;
  const p = f.properties;
  focusedLineId = p.id;
  // v350: 첫 방문 안내 창이 떠 있으면 닫는다 — 노선을 고르면 안내 창이 노선 카드를 가렸다(v349 로컬 검사)
  if (window.Guide && document.getElementById('guide-card')) { try { Guide.close(); } catch (e) { /* 무시 */ } }
  if (!card.__built) {
    card.__built = true;
    const head = document.createElement('div');
    head.className = 'lfc-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'lfc-title-wrap';
    const sw = document.createElement('span');
    sw.className = 'lfc-swatch';
    sw.setAttribute('aria-hidden', 'true');
    const title = document.createElement('strong');
    title.className = 'lfc-title';
    const badge = document.createElement('span');
    badge.className = 'lfc-status';
    const plan5 = document.createElement('span');   // v351: 5차 배지
    plan5.className = 'lfc-status lfc-plan5';
    titleWrap.append(sw, title, badge, plan5);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'lfc-close';
    closeBtn.setAttribute('aria-label', '설명 닫기');
    const ic = document.createElement('i');
    ic.setAttribute('data-ic', 'close');
    closeBtn.appendChild(ic);
    if (window.Icons && Icons.hydrate) Icons.hydrate(closeBtn);
    closeBtn.addEventListener('click', closeLineFocusCard);
    head.append(titleWrap, closeBtn);

    const body = document.createElement('div');
    body.className = 'lfc-body';
    const metaEl = document.createElement('div');
    metaEl.className = 'lfc-meta';
    const openedEl = document.createElement('div');
    openedEl.className = 'lfc-opened';
    const noteEl = document.createElement('p');
    noteEl.className = 'lfc-note';
    body.append(metaEl, openedEl, noteEl);

    card.append(head, body);
    card.__els = { sw, title, badge, plan5, metaEl, openedEl, noteEl, body };
  }
  const { sw, title, badge, plan5, metaEl, openedEl, noteEl, body } = card.__els;
  sw.style.background = p.color || '#888888';
  title.textContent = LineStatus.name(p.id, p.name_ko);
  const st = p.status || 'open';
  if (st !== 'open') {
    badge.textContent = LineStatus.word(st);
    badge.hidden = false;
  } else {
    badge.textContent = '';
    badge.hidden = true;
  }
  // v351: 제5차 국가철도망 계획 안(2026-12-04 공청회, 확정 고시 전)에서의 자리 — data/plan_status.js plan5
  plan5.textContent = p.plan5 || '';
  plan5.hidden = !p.plan5;
  plan5.title = p.plan5 ? '제5차 국가철도망 구축계획 안(2026-12-04 공청회) 기준 — 확정 고시 전' : '';
  const lStats = lineStats(p.id);
  const showMeta = !!(p.stations_label || (typeof p.stations_total === 'number' && p.stations_total > lStats.stations));
  const metaTxt = showMeta ? [`${lStats.km.toFixed(1)}km`, LineStatus.stationLabel(p, lStats.stations)].filter(Boolean).join(' · ') : '';
  if (metaTxt) {
    metaEl.textContent = metaTxt;
    metaEl.hidden = false;
  } else {
    metaEl.textContent = '';
    metaEl.hidden = true;
  }
  const openedTxt = p.opened ? String(p.opened).trim() : '';
  if (openedTxt) {
    openedEl.textContent = `개통: ${openedTxt}`;
    openedEl.hidden = false;
  } else {
    openedEl.textContent = '';
    openedEl.hidden = true;
  }
  // v355: card_note = 카드에만 붙이는 말(우이신설 방학 '지도에는 2역 표시') — 타임라인은 note 만 쓴다
  const noteTxt = [p.note, p.card_note].map(x => (x ? String(x).trim() : '')).filter(Boolean).join(' · ');
  if (noteTxt) {
    noteEl.textContent = noteTxt;
    noteEl.hidden = false;
  } else {
    noteEl.textContent = '';
    noteEl.hidden = true;
  }
  body.hidden = !metaTxt && !openedTxt && !noteTxt;
  body.scrollTop = 0;
  card.hidden = false;
}

/* 특정 노선만 지도에 표시하고 화면을 맞춘다 (?line= · 검색 노선 선택 공용) */
function focusLine(lid, opts) {
  const f = LINES.find(l => l.properties.id === lid);
  if (!f) return false;
  const scopeBefore = scope, linesBefore = [...visibleLines];   // 아래 setScope 가 바꾸기 전에 잡아 둔다
  const keepRestore = !!(soloRestore && focusedLineId && visibleLines.size === 1);   // 카드에서 다른 노선으로 옮김 — 처음 상태를 지킨다
  if ((opts && opts.forceAll) || (scope !== 'all' && !metroIds.has(lid))) {
    setScope('all', { fly: false });
  }
  if (!keepRestore) soloRestore = { scope: scopeBefore, lines: linesBefore };
  visibleLines.clear();
  visibleLines.add(lid);
  syncLineChecks();
  updateFilters();
  const b = new maplibregl.LngLatBounds();
  const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
  parts.forEach(part => part.forEach(c => b.extend(c)));
  const linePad = (window.UI && UI.isMobile && UI.isMobile())
    ? { top: mobileTopBarHeight() + 24, bottom: mobileTabBarHeight() + 24, left: 36, right: 56 }
    : { top: 60, bottom: 60, left: 60, right: 60 };
  // 설명 카드를 먼저 띄우고, 카드가 덮는 아래쪽 높이만큼 맞춤 여백을 늘린다 (v348 — 카드가 선을 덮던 것)
  showLineFocusCard(f);
  const card = document.getElementById('line-focus-card');
  const mr = map.getContainer().getBoundingClientRect();
  if (card && !card.hidden) {
    const cr = card.getBoundingClientRect();
    if (cr.height > 0) linePad.bottom = Math.max(linePad.bottom, Math.round(mr.bottom - cr.top + 16));
  }
  // v350: PC 오른쪽 아래 범례 자리만큼 오른쪽 여백 — 인천발 KTX 어천 끝·연결선이 범례 밑에 숨었다(v349 로컬 검사)
  const lg = document.getElementById('status-legend');
  const padRight0 = linePad.right;
  if (lg && !(window.UI && UI.isMobile && UI.isMobile())) {
    const lr = lg.getBoundingClientRect();
    if (lr.width > 0 && lr.height > 0 && lr.left > mr.left + mr.width / 2) linePad.right = Math.max(linePad.right, Math.round(mr.right - lr.left + 16));
  }
  const dur = opts && opts.duration != null ? opts.duration : 600;
  // 화면이 너무 작아 여백이 안 들어가면(maplibre 는 이때 조용히 안 움직인다) 원래 여백으로
  let fits = true;
  try { fits = !!map.cameraForBounds(b, { padding: linePad }); } catch (e) { fits = false; }
  if (!fits) { linePad.bottom = (window.UI && UI.isMobile && UI.isMobile()) ? mobileTabBarHeight() + 24 : 60; linePad.right = padRight0; }
  map.fitBounds(b, { padding: linePad, duration: dur });
  setStatus(`${LineStatus.name(lid, f.properties.name_ko)} 노선만 표시 중 · 범위 버튼으로 전체 보기`);
  return true;
}

/* ?line=<id> 로 특정 노선만 보기 */
function focusLineFromUrl() {
  const lid = new URLSearchParams(location.search).get('line');
  if (!lid) return false;
  return focusLine(lid, { forceAll: true, duration: 0 });
}

/* ---------- 검색 (한/영/초성/오타) ----------
 * 순위 매기기는 js/search.js 가 한다. 여기서는 결과를 그리고 키보드를 붙인다.
 *   ↑ ↓   결과 이동
 *   Enter 선택
 *   Esc   닫기
 */
const searchInput = document.getElementById('search');
const searchBox = document.getElementById('search-results');
let searchHits = [];      // 현재 그려진 결과 (feature 배열)
let searchCursor = -1;    // 키보드로 고른 위치

function lineMetaOf(id) {
  const l = LINES.find(x => x.properties.id === id);
  return {
    name: LineStatus.name(id, l && l.properties.name_ko),
    color: (l && l.properties.color) || '#888888'
  };
}

function lineNorm(s) {
  return window.StationSearch && StationSearch.norm
    ? StationSearch.norm(s)
    : String(s || '').toLowerCase().replace(/[\s·.,()\-_/]/g, '');
}
function lineAliases(p) {
  const full = LineStatus.name(p.id, p.name_ko);
  const n = lineNorm(full);
  const out = new Set();
  if (n.length >= 3 && n.endsWith('선') && !n.endsWith('호선')) out.add(n.slice(0, -1));
  const stripped = n.replace(/^(서울지하철|수도권전철|부산도시철도|인천도시철도|대구도시철도|대전도시철도|광주도시철도)/, '');
  if (stripped && stripped !== n) out.add(stripped);
  const cityNum = /^(서울|부산|인천|대구|대전|광주)(?:지하철|도시철도)(\d+호선)$/.exec(n);
  if (cityNum) out.add(cityNum[1] + cityNum[2]);
  if (n === '수인분당선') { out.add('분당선'); out.add('수인선'); }
  if (n === '경의중앙선') { out.add('경의선'); out.add('중앙선'); }
  if (n.includes('공항철도')) out.add('공항철도');
  if (p.name_en) {
    const en = lineNorm(p.name_en);
    if (en) out.add(en);
  }
  return [...out];
}
function searchLines(raw) {
  const q = lineNorm(raw);
  if (q.length < 2 || !LINES || !LINES.length) return [];
  const hits = [];
  for (const f of LINES) {
    const p = f.properties;
    const name = lineNorm(LineStatus.name(p.id, p.name_ko));
    let score = 0;
    if (name === q) score = 1000;
    else {
      const aliases = lineAliases(p);
      if (aliases.includes(q)) score = 950;
      else if (name.startsWith(q)) score = 900 - Math.min(40, name.length - q.length);
      else if (aliases.some(a => a.startsWith(q))) score = 850;
      else if (name.includes(q)) score = 800 - Math.min(40, name.indexOf(q) * 5);
    }
    if (score > 0) hits.push({ feature: f, score });
  }
  if (!hits.length) return [];
  const exactOrPrefix = hits.filter(h => h.score >= 850);
  const pool = exactOrPrefix.length ? exactOrPrefix : hits;
  pool.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ma = metroIds.has(a.feature.properties.id) ? 1 : 0;
    const mb = metroIds.has(b.feature.properties.id) ? 1 : 0;
    if (mb !== ma) return mb - ma;
    const oa = (a.feature.properties.status || 'open') === 'open' ? 1 : 0;
    const ob = (b.feature.properties.status || 'open') === 'open' ? 1 : 0;
    if (ob !== oa) return ob - oa;
    return KO_NUM_COLLATOR.compare(a.feature.properties.name_ko || '', b.feature.properties.name_ko || '');
  });
  return pool.slice(0, 5).map(h => ({ __line: true, feature: h.feature }));
}

/* 검색 팔레트 — 역뿐 아니라 기능도 찾는다 (뮤즈 TASK 1, 2026-11-13)
 *   '떡상' '통근' '타일' '시세' … → 그 기능을 맨 위에. '강남에서 서울역' '강남→판교' → 바로 길찾기.
 *   빈 칸을 누르면 '빠른 실행' 4개 + 최근 본 역. 기능 줄은 역 줄과 같은 목록·같은 키보드(↑↓ Enter)를 쓴다. */
const clickId = id => () => { const b = document.getElementById(id); if (b) b.click(); };
const PALETTE = [
  { id: 'route', label: '길찾기', hint: '출발·도착 역으로 경로·요금', keys: ['길찾기', '경로', '가는 길', '환승', '요금'], ic: 'route',
    run: () => { const p = document.getElementById('route-panel'); if (p) p.hidden = false; const f = document.getElementById('route-from'); if (f) f.focus(); } },
  { id: 'rocket', label: 'GTX 개통 효과 순위', hint: '개통하면 우리 역은 몇 등? (축지법 랭킹)', keys: ['축지법', '떡상', '랭킹', '순위', 'gtx', '개통 후', '개통 효과'], ic: 'trend', run: clickId('rocket-menu-btn') },
  { id: 'market', label: 'RAIL MARKET MAP (역 타일)', hint: '노선별로 얼마나 빨라지나 한눈에', keys: ['타일', '마켓', 'market', '히트맵', '한눈에'], ic: 'chart',
    run: () => { if (typeof MarketMap !== 'undefined') MarketMap.open({}); } },
  { id: 'quiz', label: '나에게 맞는 역 찾기', hint: '질문 4개로 직장·예산에 맞는 역 TOP 3', keys: ['추천', '나에게', '맞는 역', '어디 살', '이사', '유형', '테스트', '질문'], ic: 'help',
    run: () => { if (typeof StationQuiz !== 'undefined') StationQuiz.open(null); } },
  { id: 'commute', label: '통근권 찾기', hint: '직장 역까지 N분 안의 역', keys: ['통근', '출퇴근', '직장', '회사'], ic: 'clock', run: clickId('commute-btn') },
  { id: 'diagram', label: '45도 노선도', hint: '지하철 노선도 모양으로 보기', keys: ['노선도', '다이어그램', '도식'], ic: 'map', run: clickId('diagram-btn') },
  { id: 'stats', label: '철도망 통계', hint: '노선·역·연장 합계', keys: ['통계'], ic: 'chart', run: clickId('stats-btn') },
  { id: 'timeline', label: '개통 타임라인', hint: '언제 무엇이 개통하나', keys: ['타임라인', '개통 예정', '언제'], ic: 'calendar', run: clickId('timeline-btn') },
  { id: 'compare', label: '노선 비교', hint: '두 노선 길이·역 수', keys: ['비교'], ic: 'repeat', run: clickId('compare-btn') },
  { id: 'price', label: '평당 시세 색칠', hint: '역마다 법정동 평당 시세를 지도 색으로', keys: ['시세', '집값', '평당', '아파트'], ic: 'won',
    run: () => { const cb = document.getElementById('layer-price'); if (cb && !cb.checked) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); } } },
  { id: 'invest', label: '투자 모드 켜기·끄기', hint: '단지·전세가율·공급 보기', keys: ['투자', '전세'], ic: 'home', run: clickId('mode-btn') },
];
const PALETTE_QUICK = ['route', 'rocket', 'market', 'quiz', 'commute'];
function paletteMatches(raw) {
  const q = raw.replace(/\s+/g, '').toLowerCase();
  if (q.length < 2) return [];
  return PALETTE.filter(a => a.label.replace(/\s+/g, '').toLowerCase().includes(q) || a.keys.some(k => { const kk = k.replace(/\s+/g, '').toLowerCase(); return kk.includes(q) || (q.length >= 2 && q.includes(kk)); }));
}
// '강남에서 서울역(까지)' · '강남 → 판교' · '강남->판교' → { from, to } (둘 다 역으로 풀릴 때만)
function parseRouteQuery(raw) {
  const m = /^(.+?)\s*(?:→|->|에서|부터|~)\s*(.+)$/.exec(raw.trim());
  if (!m) return null;
  // 후보 목록 (동명역이면 여럿) — 감사6 (2026-11-14): 예전엔 첫 번째(데이터 순서상 부산 시청)를 바로 골랐다
  const cands = t => { t = t.trim(); if (!t) return []; const c = stationsNamed(t); if (c.length) return c; const h = window.StationSearch ? StationSearch.search(STATIONS, t, { limit: 1 }) : []; return h.length && h[0].score >= 900 ? [h[0].feature] : []; };
  // '서울역까지' '판교로' — 끝말을 뗀 것도 본다. 다만 '을지로' 처럼 원래 이름이 '로' 로 끝나면 그대로가 먼저
  const pickAll = t => { const c = cands(t); return c.length ? c : cands(t.replace(/(까지|으로|로|가는\s*길)$/, '')); };
  const A = pickAll(m[1]), B = pickAll(m[2]);
  if (!A.length || !B.length) return null;
  const d2 = (p, q) => { const dx = p[0] - q[0], dy = p[1] - q[1]; return dx * dx + dy * dy; };
  const c = map.getCenter(), ctr = [c.lng, c.lat];
  const nearest = (list, to) => list.slice().sort((x, y) => d2(x.geometry.coordinates, to) - d2(y.geometry.coordinates, to))[0];
  // 한쪽만 모호하면 다른 쪽(확정된 역)에 가까운 것, 둘 다 모호하면 지도 중심에 가까운 쌍
  let a, b;
  if (A.length === 1) { a = A[0]; b = nearest(B, a.geometry.coordinates); }
  else if (B.length === 1) { b = B[0]; a = nearest(A, b.geometry.coordinates); }
  else { a = nearest(A, ctr); b = nearest(B, a.geometry.coordinates); }
  return a && b && a !== b ? { from: a, to: b, ambiguous: A.length > 1 || B.length > 1 } : null;
}
function actionRow(a, i) {
  const row = document.createElement('div');
  row.className = 'hit hit-action';
  row.id = `search-hit-${i}`;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');
  const nm = document.createElement('span'); nm.className = 'hit-name';
  if (a.ic && window.Icons) nm.innerHTML = Icons.svg(a.ic) + ' ';   // 아이콘은 고정 SVG (사용자 글자 아님)
  nm.appendChild(document.createTextNode(a.label));   // 길찾기 문장은 역 이름이라 글자로만 넣는다
  const hn = document.createElement('span'); hn.className = 'hit-lines';
  const ht = document.createElement('span'); ht.textContent = a.hint || ''; hn.appendChild(ht);
  row.appendChild(nm); row.appendChild(hn);
  row.addEventListener('mouseenter', () => markCursor(i));
  row.addEventListener('click', () => pickSearchHit(a));
  return row;
}
function runRoute(fr, to) {
  const p = document.getElementById('route-panel'); if (p) p.hidden = false;
  setRouteStation(document.getElementById('route-from'), fr);
  setRouteStation(document.getElementById('route-to'), to);
  const go = document.getElementById('route-go'); if (go) go.click();
}

function closeSearch() {
  searchBox.innerHTML = '';
  searchHits = [];
  searchCursor = -1;
  searchInput.setAttribute('aria-expanded', 'false');
  searchInput.removeAttribute('aria-activedescendant');
}

function mobileTopBarHeight() {
  const tb = document.getElementById('m-search') || document.getElementById('m-gtx') || document.getElementById('sidebar-toggle');
  const r = tb ? tb.getBoundingClientRect() : null;
  return r && r.height > 0 ? Math.ceil(r.bottom) : 54;
}
function mobileTabBarHeight() {
  const tab = document.getElementById('tabbar');
  const r = tab ? tab.getBoundingClientRect() : null;
  return r && r.height > 0 ? Math.ceil(r.height) : 56;
}
function mobileDetailOffsetY(estimated) {
  if (!window.UI || !UI.isMobile || !UI.isMobile()) return 0;
  const vh = window.innerHeight || 0;
  if (!vh) return 0;
  const topPad = mobileTopBarHeight() + 16;
  const sd = document.getElementById('sd-panel');
  const sheetH = !estimated && sd && sd.classList.contains('sd-open') && sd.offsetHeight > 0
    ? Math.min(sd.offsetHeight, Math.round(vh * 0.62))
    : Math.round(vh * 0.55);
  const bottomPad = Math.min(Math.max(0, vh - topPad - 80), sheetH + mobileTabBarHeight() + 12);
  return Math.round((topPad - bottomPad) / 2);
}

function pickSearchHit(f) {
  if (f && f.__palette) {
    closeSearch(); searchInput.blur();
    if (window.UI && UI.isMobile && UI.isMobile() && document.body.classList.contains('drawer-open') && UI.closeDrawer) UI.closeDrawer();
    if (window.KRTrack) KRTrack('검색 팔레트', { 기능: f.id });
    try { f.run(); } catch (e) { /* 기능 모듈이 없으면 조용히 */ }
    return;
  }
  if (f && f.__line) {
    closeSearch(); searchInput.blur();
    if (document.body.classList.contains('drawer-open') && window.UI && UI.closeDrawer) UI.closeDrawer();
    focusLine(f.feature.properties.id);
    return;
  }
  // 노선만 보기(신림선) 중에 그 노선에 없는 역(의정부)을 고르면 지금 범위의 노선을 다시 다 켠다 —
  // 안 그러면 역 상세는 열리는데 주변 노선이 하나도 안 보인다 (숙제 111)
  const stLines = f.properties.lines || [];
  if (stLines.length && !stLines.some(id => visibleLines.has(id))) {
    if (!stLines.some(id => scopeLines().some(l => l.properties.id === id))) setScope('all', { fly: false });
    else {
      visibleLines.clear();
      scopeLines().forEach(l => visibleLines.add(l.properties.id));
      syncLineChecks();
      updateFilters();
    }
  }
  const c = f.geometry.coordinates;
  if (window.UI && UI.isMobile && UI.isMobile() && document.body.classList.contains('drawer-open') && UI.closeDrawer) UI.closeDrawer();
  const dy = mobileDetailOffsetY(true);
  map.flyTo(dy ? { center: c, zoom: 14, offset: [0, dy] } : { center: c, zoom: 14 });
  closeSearch();
  searchInput.blur();
  // 역 상세 패널까지 열어준다 (지도가 이동한 뒤에)
  setTimeout(() => showStation(f, { lng: c[0], lat: c[1] }), 720);
  if (window.KRTrack && KRTrack.task) KRTrack.task('search');   // 과업: 역 검색 성공 (A③)
}

function markCursor(i) {
  const rows = searchBox.querySelectorAll('.hit');
  if (!rows.length) return;
  searchCursor = (i + rows.length) % rows.length;
  rows.forEach((r, k) => {
    const on = k === searchCursor;
    r.classList.toggle('active', on);
    r.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const cur = rows[searchCursor];
  searchInput.setAttribute('aria-activedescendant', cur.id);
  // 목록이 넘칠 때 고른 항목이 보이도록
  const top = cur.offsetTop, bot = top + cur.offsetHeight;
  if (top < searchBox.scrollTop) searchBox.scrollTop = top;
  else if (bot > searchBox.scrollTop + searchBox.clientHeight) searchBox.scrollTop = bot - searchBox.clientHeight;
}

function lineHitRow(item, i) {
  const p = item.feature.properties;
  const row = document.createElement('div');
  row.className = 'hit hit-line';
  row.id = `search-hit-${i}`;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');

  const name = document.createElement('span');
  name.className = 'hit-name';
  const dot = document.createElement('i');
  dot.className = 'hit-dot';
  dot.style.background = p.color || '#888888';
  name.appendChild(dot);
  name.appendChild(document.createTextNode(LineStatus.name(p.id, p.name_ko)));
  row.appendChild(name);

  const meta = document.createElement('span');
  meta.className = 'hit-lines';
  const st = lineStats(p.id);
  const statusTxt = p.status && p.status !== 'open' ? `(${LineStatus.word(p.status)})` : '';
  const txt = document.createElement('span');
  const special = p.stations_label || (typeof p.stations_total === 'number' && p.stations_total > st.stations);
  txt.textContent = `노선${statusTxt}` + (special ? ` · ${LineStatus.stationLabel(p, st.stations)}` : (st.stations ? ` · ${st.stations}개 역` : (st.stations === 0 && p.status && p.status !== 'open' ? ` · ${LineStatus.NO_STATIONS}` : '')));
  meta.appendChild(txt);
  row.appendChild(meta);

  row.addEventListener('mouseenter', () => markCursor(i));
  row.addEventListener('click', () => pickSearchHit(item));
  return row;
}

// 검색 결과 한 줄 (검색·최근 본 역이 같이 쓴다)
function hitRow(f, i) {
  if (f && f.__palette) return actionRow(f, i);
  if (f && f.__line) return lineHitRow(f, i);
  const p = f.properties;
  const row = document.createElement('div');
  row.className = 'hit';
  row.id = `search-hit-${i}`;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');

  const name = document.createElement('span');
  name.className = 'hit-name';
  name.textContent = p.name_ko || p.name_en || '(이름 없음)';
  row.appendChild(name);
  // 동명역이면 지역 (시청 · 서울 중구)
  if (regionOf.has(p.id)) {
    const rg = document.createElement('span');
    rg.className = 'hit-region';
    rg.textContent = '· ' + regionOf.get(p.id);
    row.appendChild(rg);
  }

  // 노선 점 + 이름. 환승역은 점이 여러 개다.
  const lines = document.createElement('span');
  lines.className = 'hit-lines';
  const ids = (p.lines && p.lines.length ? p.lines : [p.line_id]).filter(Boolean).slice(0, 3);
  ids.forEach(id => {
    const m = lineMetaOf(id);
    const dot = document.createElement('i');
    dot.className = 'hit-dot';
    dot.style.background = m.color;
    lines.appendChild(dot);
  });
  const label = document.createElement('span');
  label.textContent = ids.map(id => { const nm = lineMetaOf(id).name; return (typeof lineLabelOf === 'function' && lineNameOf.has(id)) ? lineLabelOf(id) : nm; }).join(' · ');
  lines.appendChild(label);
  row.appendChild(lines);

  row.addEventListener('mouseenter', () => markCursor(i));
  row.addEventListener('click', () => pickSearchHit(f));
  return row;
}

// 최근 본 역 (작업 7) — 역 상세를 연 역 id 를 8개까지. 빈 검색창을 누르면 보여 준다. 저장 실패해도 동작엔 지장 없음
const RECENT_KEY = 'krrail-recent-stations';
function recentIds() {
  try { const a = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function rememberStation(f) {
  const id = f && f.properties && f.properties.id;
  if (!id) return;
  const a = recentIds().filter(x => x !== id); a.unshift(id);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(a.slice(0, 8))); } catch (e) { /* 무시 */ }
}
function renderRecent() {
  const ids = recentIds();
  if (!STATIONS || !STATIONS.length) return;
  const byId = new Map(STATIONS.map(f => [f.properties.id, f]));
  const recent = ids.map(id => byId.get(id)).filter(Boolean);
  // 빠른 실행 4개 (검색 팔레트) — 최근 본 역이 없어도 보인다
  const quick = PALETTE_QUICK.map(id => PALETTE.find(a => a.id === id)).filter(Boolean).map(a => Object.assign({ __palette: true }, a));
  const found = quick.concat(recent);
  searchBox.innerHTML = ''; searchCursor = -1; searchHits = found;
  const qh = document.createElement('div'); qh.className = 'hit-head'; qh.innerHTML = '<span>빠른 실행</span>'; searchBox.appendChild(qh);
  quick.forEach((a, i) => searchBox.appendChild(hitRow(a, i)));
  if (!recent.length) { searchInput.setAttribute('aria-expanded', 'true'); return; }
  const head = document.createElement('div');
  head.className = 'hit-head';
  head.innerHTML = '<span>최근 본 역</span>';
  const clr = document.createElement('button');
  clr.type = 'button'; clr.className = 'hit-clear'; clr.textContent = '지우기';
  clr.addEventListener('click', e => { e.stopPropagation(); try { localStorage.removeItem(RECENT_KEY); } catch (er) { /* 무시 */ } closeSearch(); searchInput.focus(); });
  head.appendChild(clr); searchBox.appendChild(head);
  recent.forEach((f, i) => searchBox.appendChild(hitRow(f, quick.length + i)));
  searchInput.setAttribute('aria-expanded', 'true');
}

function renderSearch(raw) {
  searchBox.innerHTML = '';
  searchCursor = -1;
  searchHits = [];
  if (!raw) { closeSearch(); return; }

  const found = (window.StationSearch
    ? window.StationSearch.search(STATIONS, raw, { limit: 12 })
    : STATIONS.filter(f => (f.properties.name_ko || '').includes(raw))
        .slice(0, 12).map(feature => ({ feature }))
  ).map(h => h.feature);
  // 동작 항목 → 노선 → 역 순
  const lineHits = searchLines(raw);
  const acts = paletteMatches(raw).slice(0, 3).map(a => Object.assign({ __palette: true }, a));
  const rq = parseRouteQuery(raw);
  // 동명역이 끼면 지역을 붙여 어느 역인지 보이게 (시청(서울 중구) → 강남)
  const rqName = s => s.properties.name_ko + (rq && rq.ambiguous && regionOf.get(s.properties.id) ? '(' + regionOf.get(s.properties.id) + ')' : '');
  if (rq) acts.unshift({ __palette: true, id: 'route-query', label: rqName(rq.from) + ' → ' + rqName(rq.to) + ' 길찾기', hint: rq.ambiguous ? '이름이 같은 역 중 가까운 역 — 다르면 길찾기 칸에서 고르세요' : '바로 경로 찾기', ic: 'route', run: () => runRoute(rq.from, rq.to) });
  // 노선 이름·별칭을 그대로 쳤을 때(신림선·2호선·GTX-A)만 노선이 역보다 위.
  // 이름 일부만 같은 노선(의정부 → 의정부경전철, 서울역 → GTX-A 서울역~수서)은 역 뒤 — 엔터가 역으로 간다.
  const qn = lineNorm(raw);
  const lineExact = h => {
    const p = h.feature.properties;
    return lineNorm(LineStatus.name(p.id, p.name_ko)) === qn || lineAliases(p).includes(qn);
  };
  if (lineHits.some(lineExact)) {
    found.unshift(...acts, ...lineHits);
  } else {
    found.push(...lineHits);
    found.unshift(...acts);
  }

  if (!found.length) {
    searchHits = [];
    const none = document.createElement('div');
    none.className = 'hit-none';
    none.textContent = `'${raw}'에 해당하는 역이 없습니다`;
    searchBox.appendChild(none);
    searchInput.setAttribute('aria-expanded', 'true');
    return;
  }

  searchHits = found;
  found.forEach((f, i) => searchBox.appendChild(hitRow(f, i)));
  searchInput.setAttribute('aria-expanded', 'true');
}

searchInput.addEventListener('input', () => renderSearch(searchInput.value.trim()));
// 게시판·자료·랭킹 페이지에서 '/'·Ctrl+K 로 왔으면(./?find=1) 검색창에 바로 (K1). 주소에서는 지운다
if (/[?&]find=1(&|$)/.test(location.search)) {
  try { const u = new URL(location.href); u.searchParams.delete('find'); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (e) { /* 무시 */ }
  setTimeout(() => { try { searchInput.focus(); } catch (e) { /* 무시 */ } }, 0);
}
// 검색창을 다시 눌렀을 때, 글자가 남아 있으면 결과를 다시 띄운다
searchInput.addEventListener('focus', () => {
  if (!searchInput.value.trim()) { renderRecent(); return; }
  if (!searchHits.length) renderSearch(searchInput.value.trim());
});

searchInput.addEventListener('keydown', e => {
  if (!searchHits.length) {
    if (e.key === 'Escape') closeSearch();
    return;
  }
  if (e.key === 'ArrowDown') { e.preventDefault(); markCursor(searchCursor + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); markCursor(searchCursor - 1); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    pickSearchHit(searchHits[searchCursor >= 0 ? searchCursor : 0]);
  } else if (e.key === 'Escape') {
    e.preventDefault(); closeSearch();
  }
});

document.addEventListener('click', e => {
  if (!e.target.closest('.search-wrap')) closeSearch();
});

document.addEventListener('keydown', e => {
  // Ctrl/⌘+K = 검색 (K1, 흔한 단축키) — 입력 중이어도 된다
  if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey) && !e.altKey) { e.preventDefault(); searchInput.focus(); searchInput.select(); return; }
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  // 다른 입력창에 커서가 있으면 '/' 는 글자다. 가로채면 안 된다.
  const el = document.activeElement;
  const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' || el.isContentEditable);
  if (typing) return;
  e.preventDefault();
  searchInput.focus();
});

/* ---------- 이미지 저장 ---------- */
document.getElementById('save-btn').addEventListener('click', () => {
  map.getCanvas().toBlob(blob => {
    if (!blob) { setStatus('이미지 저장에 실패했습니다'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '몇분컷.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setStatus('이미지 저장됨');
  }, 'image/png');
});

/* ---------- 링크 공유 ---------- */
document.getElementById('share-btn').addEventListener('click', async () => {
  if (window.KRTrack) KRTrack('링크 복사', { 곳: '지도' });
  try {
    const url = new URL(location.href);
    // 길찾기 상태 포함
    const from = document.getElementById('route-from').value.trim();
    const to = document.getElementById('route-to').value.trim();
    if (from) url.searchParams.set('from', from); else url.searchParams.delete('from');
    if (to) url.searchParams.set('to', to); else url.searchParams.delete('to');
    // 동명역(서울·부산·대전 시청 등) 구분용 역 ID. 이름(from/to)은 사람이 읽고
    // 옛 링크와 호환되도록 그대로 둔다.
    const fs = routeInputStation(document.getElementById('route-from'));
    const ts = routeInputStation(document.getElementById('route-to'));
    if (from && fs) url.searchParams.set('from_id', fs.properties.id); else url.searchParams.delete('from_id');
    if (to && ts) url.searchParams.set('to_id', ts.properties.id); else url.searchParams.delete('to_id');
    // 지도 중심/줌 포함
    const c = map.getCenter(), z = map.getZoom();
    url.searchParams.set('c', `${c.lng.toFixed(5)},${c.lat.toFixed(5)},${z.toFixed(1)}`);
    // 비교 조건 (H7, 2026-11-14): 배차 포함·개통 예정 노선 포함 — 받은 사람도 같은 조건으로 본다
    // K14 (6차 ②8): 뺌도 wait=0 으로 적는다 — 빠지면 받은 사람의 저장값(배차 넣음)으로 보여 분이 달라졌다
    if (window.KR_WAIT) url.searchParams.set('wait', KR_WAIT.isPeak() ? '1' : '0'); else url.searchParams.delete('wait');
    if (from && to && routeIncludeUnopened()) url.searchParams.set('unopened', '1'); else url.searchParams.delete('unopened');
    if (from && to) url.searchParams.set('band', routeBand()); else url.searchParams.delete('band');   // 시간대 (A5) — '지금 시각'이면 보낸 사람 시각의 값으로 적어 받은 사람도 같은 분
    // 노선 보기 (J13, 2026-11-14): 범위(전국)·보기 버튼(운행 중 등) — 받은 사람도 같은 노선을 본다
    if (scope === 'all') url.searchParams.set('scope', 'all'); else url.searchParams.delete('scope');
    const vp = document.querySelector('#line-presets .lp-btn[aria-pressed="true"]');
    if (vp && vp.dataset.preset !== 'all') url.searchParams.set('view', vp.dataset.preset); else url.searchParams.delete('view');
    url.searchParams.delete('ref');
    await navigator.clipboard.writeText(url.toString());
    setStatus('링크 복사됨' + (from && to ? ` (${from}→${to} 포함)` : ''));
    if (window.KRTrack) KRTrack('링크 복사 결과', { 곳: '지도', 결과: '성공' });
  } catch { setStatus('링크 복사에 실패했습니다'); if (window.KRTrack) KRTrack('링크 복사 결과', { 곳: '지도', 결과: '실패' }); }
});

// URL 파라미터로 길찾기 복원
function restoreFromUrl() {
  const q = new URLSearchParams(location.search);
  // 11-14 판 공유 카드 주소 ?from=card-… 는 출발역이 아니라 공유 이름표 (js/track.js 가 세고 지운다 — 남아 있어도 길찾기엔 안 넣음)
  const from0 = q.get('from'), from = /^card-/.test(from0 || '') ? null : from0, to = q.get('to');
  if (from || to) {
    document.getElementById('route-panel').hidden = false;
    // from_id/to_id 가 있으면(새 링크) 그 역으로 확정한다. 없으면(옛 링크, 이름만)
    // 이름만 넣어 두고, 길찾기 때 resolveRoutePair 가 동명역 중 반대편과 가장
    // 가까운 역으로 해석한다.
    const fs = stationById(q.get('from_id')), ts = stationById(q.get('to_id'));
    if (from) setRouteStation(document.getElementById('route-from'), fs || from);
    if (to) setRouteStation(document.getElementById('route-to'), ts || to);
    if (from && to) setTimeout(() => document.getElementById('route-go').click(), 800);
  }
  // ?st=역ID — 교통 순위표(rank.html)에서 역을 누르면 그 역으로 가서 상세를 연다
  // ?rocket=1&st= 는 떡상 패널이 그 역을 고른다 (js/rocket-panel.js) — 역 상세는 열지 않는다
  const sid = q.get('rocket') === '1' ? null : q.get('st');
  const sf = sid && stationById(sid);
  if (sf) {
    map.flyTo({ center: sf.geometry.coordinates, zoom: Math.max(map.getZoom(), 13), duration: 0 });
    setTimeout(() => showStation(sf), 300);
  }
  // ?cm=역ID&t=분 — 통근권 카드(개통 전/후 지도)를 받은 사람은 같은 목적지·분으로 통근권을 연다 (11-15)
  const cm = q.get('cm'), cmf = cm && stationById(cm);
  // cm2 = 두 번째 직장 (맞벌이 통근권, 11-15)
  if (cmf && typeof CommuteMap !== 'undefined') setTimeout(() => CommuteMap.show(cm, { limit: q.get('t'), dest2: q.get('cm2') || null }), 300);
  const c = q.get('c');
  if (c) {
    const [lng, lat, z] = c.split(',').map(Number);
    if (lng && lat) map.flyTo({ center: [lng, lat], zoom: z || 11, duration: 0 });
  }
}

/* 역 상세 패널의 '여기서 출발 / 여기로 도착' 버튼.
 *
 * 역 패널(#sd-panel)은 z-index 1000, 길찾기 패널(#route-panel)은 35 다.
 * 역 패널을 닫지 않고 길찾기 패널만 열면, 길찾기 패널이 역 패널 '뒤에'
 * 열려서 사용자 눈에는 아무 일도 일어나지 않은 것처럼 보인다.
 * (실제로 그랬다. Esc 로 역 패널을 닫아야 그제서야 입력칸이 드러났다.)
 * 그래서 역 패널을 먼저 닫고, 반대편 칸으로 초점을 옮긴다.
 */
function routeFromStation(stationName, which, stationId, opts) {
  const viaMap = !!(opts && opts.viaMap);
  if (typeof StationDetail !== 'undefined') StationDetail.hide();
  const panel = document.getElementById('route-panel');
  panel.hidden = false;
  const mine = document.getElementById(which === 'from' ? 'route-from' : 'route-to');
  const other = document.getElementById(which === 'from' ? 'route-to' : 'route-from');
  const box = document.getElementById('route-result');
  // [출발]은 출발만, [도착]은 도착만 바꾸고 반대편은 그대로 둔 채 다시 찾는다. 새로 시작은 길찾기 ✕ 로 닫고 다시 고른다.
  // 이름이 아니라 그 역(ID)을 넘긴다. 서울 시청 패널에서 눌렀는데 부산 시청이 잡히면 안 된다.
  setRouteStation(mine, stationById(stationId) || stationName);
  // 숙제 103 (회장님 지시 11-22): 고른 역이 반대편 칸과 같은 역이면 '같아요' 안내 대신 반대편을 비우고 그쪽을 고르게 한다
  // (광운대 → 삼성 뒤 삼성 [출발] = 출발 삼성·도착 빈칸 "도착역을 고르세요"). 손으로 친 같은 역은 [찾기]의 '같아요' 안내 그대로.
  const mineSt = routeInputStation(mine);
  const otherSt = other.value.trim() ? routeInputStation(other) : null;
  if (mineSt && otherSt && mineSt.properties.id === otherSt.properties.id) {
    setRouteStation(other, '');
    clearRouteHighlight();
    box.innerHTML = '';
    clearRoutePeek();
    if (!viaMap) other.focus();
    setStatus(which === 'from' ? '도착역을 고르세요' : '출발역을 고르세요');
    return;
  }
  if (other.value.trim()) {
    // 반대편이 이미 채워져 있으면 바로 찾는다. 한 번 더 누르게 하지 않는다.
    document.getElementById('route-go').click();
    return;
  }
  box.innerHTML = '';
  clearRoutePeek();
  // 지도 말풍선에서 고른 것이면 다음 역도 지도에서 누르게 둔다 — 입력칸에 초점을 주면 휴대폰 키보드가 지도를 가린다
  if (!viaMap) other.focus();
  const how = viaMap ? '지도에서 누르거나 입력하세요' : '입력하세요';
  setStatus(which === 'from'
    ? `${stationName}에서 출발 — 도착역을 ${how}.`
    : `${typeof KRJosa !== 'undefined' ? KRJosa.attach(stationName, '으로') : stationName + '으로'} 도착 — 출발역을 ${how}.`);
}

/* ---------- 길찾기 UI ---------- */
const lineNameOf = new Map();
// 후보 목록용 노선 이름 — 운행 중이 아니면 상태 말을 붙인다 ('GTX-D(계획)')
function lineLabelOf(lid) {
  const n = LineStatus.name(lid, lineNameOf.get(lid));
  const st = typeof RouteFinder !== 'undefined' && RouteFinder.statusOf ? RouteFinder.statusOf(lid) : 'open';
  return st && st !== 'open' ? n + '(' + LineStatus.word(st) + ')' : n;
}
function setupRouteFinder() {
  LINES.forEach(f => lineNameOf.set(f.properties.id, f.properties.name_ko));
  LineStatus.register(LINES);
  // I9 (2026-11-14): 그래프는 첫 화면 뒤에 만든다(lazy) — 길찾기 등 처음 쓸 때 또는 지도 준비 뒤 쉬는 시간(buildRouteGraphIdle)
  RouteFinder.buildGraph(LINES, STATIONS, { lazy: true });
  // 지도에 따로 그리지 않는 급행 계통(ITX-청춘)도 경로 결과에 이름이 나오게
  if (RouteFinder.extraLines) {
    const extras = RouteFinder.extraLines();
    extras.forEach(x => lineNameOf.set(x.id, x.name_ko));
    LineStatus.register(extras);
  }
  // K11 (6차 ①B1): 콘솔 출력 대신 — 개발 때 콘솔에서 __routeGraph 로 본다(보면 그때 만든다)
  Object.defineProperty(window, '__routeGraph', { configurable: true, get: () => RouteFinder.ensureGraph() });
  attachAutocomplete(document.getElementById('route-from'));
  attachAutocomplete(document.getElementById('route-to'));
}
/* 커스텀 자동완성: 입력 중 매칭 역 목록 표시 */
function attachAutocomplete(input) {
  const list = input.parentElement.querySelector('.ac-list');
  // 스크린리더에 '콤보박스 + 목록'이라고 알려준다.
  // 목록 항목은 option, 지금 강조된 항목은 aria-activedescendant 로 가리킨다.
  const listId = (input.id || 'ac') + '-list';
  list.id = listId;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', input.id === 'route-to' ? '도착역 후보' : input.id === 'cm-dest' ? '직장 역 후보' : input.id === 'gd-st' ? '우리 동네 역 후보' : '출발역 후보');
  input.setAttribute('aria-controls', listId);
  let items = [], activeIdx = -1;
  function setExpanded(v) { input.setAttribute('aria-expanded', v ? 'true' : 'false'); }
  function hide() {
    list.hidden = true; activeIdx = -1;
    setExpanded(false);
    input.removeAttribute('aria-activedescendant');
  }
  function render(q) {
    items = [];
    // 이름으로 중복을 지우지 않는다. 동명역(서울·부산·대전 시청 등)은 노선 표기로
    // 구분해 모두 보이고, 고른 항목의 역 ID 를 입력칸에 담는다.
    // 일반 검색과 같은 엔진(js/search.js)을 쓴다 — 68점 감사 3번(2026-11-13): 길찾기 칸만 '서울역'·초성·별칭·오타를 몰랐다.
    // 점수: 이름 같음 1000 · 시작 900 · 포함 800 · 별칭 700 · 영문 600 · 초성 500 · 오타 400 (끝의 '역'은 떼고도 본다)
    const hits = (window.StationSearch && typeof StationSearch.search === 'function')
      ? StationSearch.search(STATIONS, q, { limit: 60 })
      : STATIONS.filter(s => s.properties.name_ko.includes(q)).slice(0, 60).map(f => ({ feature: f, score: f.properties.name_ko === q ? 1000 : f.properties.name_ko.startsWith(q) ? 900 : 800 }));
    for (const h of hits) {
      const s = h.feature, n = s.properties.name_ko;
      items.push({ id: s.properties.id, name: n, lines: s.properties.lines || [],
        starts: h.score >= 900, exact: h.score >= 1000, score: h.score, coord: s.geometry.coordinates });
    }
    // 정확히 일치 → 시작 매칭 → 나머지 (동명역이 8개 밖으로 밀리지 않게).
    // 같은 이름끼리는 지금 보는 지도 중심에 가까운 역부터 (서울을 보며 '시청' → 서울 시청이 위).
    // 서로 다른 이름의 순서는 건드리지 않는다 — 이름 그룹은 처음 나온 순서를 그대로 쓴다.
    const ctr = map.getCenter(), kx = Math.cos(ctr.lat * Math.PI / 180);
    const firstAt = new Map();
    items.forEach((it, i) => {
      if (!firstAt.has(it.name)) firstAt.set(it.name, i);
      it.d = Math.hypot((it.coord[0] - ctr.lng) * kx, it.coord[1] - ctr.lat);
    });
    items.sort((a, b) => (b.exact - a.exact) || (b.starts - a.starts) || (b.score - a.score) ||
      (firstAt.get(a.name) - firstAt.get(b.name)) || (a.d - b.d));
    items = items.slice(0, 8);
    if (!items.length) { hide(); return; }
    list.innerHTML = items.map((it, i) => {
      const lnAll = [...new Set(it.lines.map(lineLabelOf))];   // P16: 3개 넘으면 '+N' (서울역 10개 중 3개만 보이던 것)
      const ln = lnAll.slice(0, 3).join('·') + (lnAll.length > 3 ? ' +' + (lnAll.length - 3) : '');
      return '<div class="ac-item" role="option" aria-selected="false" id="' + listId + '-o' + i +
        '" data-i="' + i + '">' + it.name +
        (regionOf.has(it.id) ? '<span class="ac-region">· ' + regionOf.get(it.id) + '</span>' : '') +
        (ln ? '<span class="ac-lines">' + ln + '</span>' : '') + '</div>';
    }).join('');
    list.hidden = false;
    activeIdx = -1;
    setExpanded(true);
  }
  function highlight() {
    list.querySelectorAll('.ac-item').forEach((el, i) => {
      const on = i === activeIdx;
      el.classList.toggle('active', on);
      el.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (activeIdx >= 0) input.setAttribute('aria-activedescendant', listId + '-o' + activeIdx);
    else input.removeAttribute('aria-activedescendant');
  }
  input.addEventListener('input', () => {
    delete input.dataset.sid; // 손으로 고치기 시작하면 앞서 고른 역은 무효
    const q = input.value.trim();
    if (!q) { hide(); return; }
    render(q);
  });
  input.addEventListener('focus', () => {
    const q = input.value.trim();
    if (q) render(q);
  });
  input.addEventListener('blur', () => setTimeout(hide, 180));
  // Enter 다음 동작 (2026-11-11 사용성 점검: 이름만 치고 Enter 를 누르면 아무 일도 없었다)
  //   출발 칸 → 도착 칸으로, 도착 칸 → 출발이 정해져 있으면 바로 경로 찾기
  function afterEnter() {
    if (input.id === 'route-from') { const t = document.getElementById('route-to'); if (t) t.focus(); }
    else if (input.id === 'route-to') {
      const f = document.getElementById('route-from');
      if (f && f.value.trim()) { const go = document.getElementById('route-go'); if (go) go.click(); }
    }
  }
  input.addEventListener('keydown', e => {
    if (list.hidden) {
      // 목록이 닫힌 채 Enter: 이미 고른 역이 있으면 다음 동작만
      if (e.key === 'Enter' && input.dataset.sid && (input.id === 'route-from' || input.id === 'route-to')) { e.preventDefault(); afterEnter(); }
      return;
    }
    if (e.key === 'Enter' && activeIdx < 0 && items.length) {
      // 화살표로 고르지 않고 Enter → 맨 위 후보(정확히 같은 이름 → 시작이 같은 이름 → 지도 중심에 가까운 역 순)
      e.preventDefault();
      setRouteStation(input, stationById(items[0].id) || items[0].name);
      hide();
      input.dispatchEvent(new CustomEvent('ac:pick'));
      afterEnter();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      activeIdx = e.key === 'ArrowDown'
        ? Math.min(activeIdx + 1, items.length - 1)
        : Math.max(activeIdx - 1, 0);
      highlight();
    } else if (e.key === 'Enter' && activeIdx >= 0) {
      e.preventDefault();
      setRouteStation(input, stationById(items[activeIdx].id) || items[activeIdx].name);
      hide();
      input.dispatchEvent(new CustomEvent('ac:pick'));   // 길찾기 밖(통근권)에서도 고른 역을 알 수 있게
      afterEnter();
    } else if (e.key === 'Escape') { hide(); }
  });
  list.addEventListener('mousedown', e => {
    const el = e.target.closest('.ac-item');
    if (!el) return;
    e.preventDefault();
    const it = items[+el.dataset.i];
    setRouteStation(input, stationById(it.id) || it.name);
    hide();
    input.focus();
    input.dispatchEvent(new CustomEvent('ac:pick'));
  });
}
window.KR_attachAutocomplete = attachAutocomplete;   // commute.js 직장 역 입력도 같은 자동완성(동명역 지역 표시)
/* 사이드바 토글은 ui.js 가 맡는다.
 * 여기서도 리스너를 달면 같은 버튼에 두 개가 붙어서, 클릭 한 번에
 * sidebar-hidden 이 두 번 토글되고 결과적으로 아무 일도 안 일어난다. */
/* ---------- 역 식별 (동명역) ----------
 * 이름이 같은 역이 여러 곳 있다 (시청: 서울·부산·대전, 교대: 서울·부산·대구 등).
 * 이름의 첫 역을 돌려주면 서울 시청을 고를 방법이 없었다 (시청→강남이 부산 경유 421km).
 * 입력칸에는 이름을 보이고, 고른 역의 ID 는 input.dataset.sid 에 담는다.
 */
let stationIndex = null;
function stationById(id) {
  if (!id) return null;
  if (!stationIndex || stationIndex.size !== STATIONS.length) {
    stationIndex = new Map(STATIONS.map(s => [s.properties.id, s]));
  }
  return stationIndex.get(id) || null;
}
function stationsNamed(name) {
  name = (name || '').trim();
  if (!name) return [];
  const exact = STATIONS.filter(s => s.properties.name_ko === name);
  if (exact.length) return exact;
  // 정확한 이름이 없을 때만 (68점 감사 3번): 끝의 '역' 떼기 → 일반 검색에서 '이름 같음'(1000점) 후보가 한 이름뿐이면 그 이름의 역들
  if (name.length >= 2 && name.endsWith('역')) {
    const cut = STATIONS.filter(s => s.properties.name_ko === name.slice(0, -1));
    if (cut.length) return cut;
  }
  if (window.StationSearch && typeof StationSearch.search === 'function') {
    const top = StationSearch.search(STATIONS, name, { limit: 20 }).filter(h => h.score >= 1000);
    const names = new Set(top.map(h => h.feature.properties.name_ko));
    if (names.size === 1) return top.map(h => h.feature);
  }
  return [];
}
// 입력칸에 역을 넣는다. 역(feature)이면 ID 까지, 이름(문자열)이면 이름만.
// 화면에 보일 역 이름 — 자료 이름은 그대로 두고(공식 역명 '서울', station_names 연결) 입력칸에는 '서울역'.
// '서울' 만 보이면 도시 이름처럼 읽혀 '서울역' 을 쳤는데 다른 게 골라진 줄 안다 (P4, 평가① 68점)
const ROUTE_DISPLAY = { '서울': '서울역' };
function routeDisplayName(st) { const n = st.properties.name_ko; return ROUTE_DISPLAY[n] || n; }
function setRouteStation(input, st) {
  if (st && typeof st === 'object') {
    input.value = routeDisplayName(st);
    input.dataset.sid = st.properties.id;
  } else {
    input.value = st || '';
    delete input.dataset.sid;
  }
}
// 입력칸이 가리키는 역. 담긴 ID 가 지금 이름과 맞을 때만 믿는다
// (다른 코드가 value 만 바꿔 놓았으면 ID 는 낡은 것이다).
function routeInputStation(input) {
  const s = stationById(input.dataset.sid);
  if (s && (s.properties.name_ko === input.value.trim() || routeDisplayName(s) === input.value.trim())) return s;
  const c = stationsNamed(input.value);
  return c.length === 1 ? c[0] : null;
}
// 하위 호환: 이름 하나로 역 찾기. 동명역이면 첫 역 (옛 동작).
function resolveStation(name) {
  return stationsNamed(name)[0] || null;
}
// 출발·도착을 함께 확정한다.
//  1) 입력칸에 ID 가 있으면 그 역
//  2) 이름이 유일하면 그 역
//  3) ID 없는 동명역(옛 공유 링크·직접 타이핑·옛 즐겨찾기)은 후보 중 반대편과
//     가장 가까운 쌍으로 해석하고, 어떻게 해석했는지 알린다.
function resolveRoutePair(fromInput, toInput) {
  const cand = input => {
    const s = stationById(input.dataset.sid);
    if (s && s.properties.name_ko === input.value.trim()) return [s];
    return stationsNamed(input.value);
  };
  const A = cand(fromInput), B = cand(toInput);
  if (!A.length || !B.length) return { from: A[0] || null, to: B[0] || null, guessed: [] };
  const d2 = (a, b) => {
    const p = a.geometry.coordinates, q = b.geometry.coordinates;
    const dx = (p[0] - q[0]) * Math.cos((p[1] + q[1]) / 2 * Math.PI / 180), dy = p[1] - q[1];
    return dx * dx + dy * dy;
  };
  let best = null;
  for (const a of A) for (const b of B) {
    if (a === b && (A.length > 1 || B.length > 1)) continue;
    const d = d2(a, b);
    if (!best || d < best.d) best = { a, b, d };
  }
  if (!best) best = { a: A[0], b: B[0] };
  const guessed = [];
  if (A.length > 1) guessed.push(best.a);
  if (B.length > 1) guessed.push(best.b);
  // 해석 결과를 입력칸에 고정한다 (이후 공유 링크에 ID 가 실린다)
  setRouteStation(fromInput, best.a); setRouteStation(toInput, best.b);
  return { from: best.a, to: best.b, guessed };
}
function stationLinesLabel(s) {
  // 노선 3개까지 + 나머지는 '+N' (서울역 10개 중 3개만 보여 1·4호선 역이 아닌 줄 알던 것, P16)
  const names = [...new Set((s.properties.lines || []).map(lid => LineStatus.name(lid, lineNameOf.get(lid))))];
  return names.slice(0, 3).join('·') + (names.length > 3 ? ' +' + (names.length - 3) : '');
}
document.getElementById('route-btn').addEventListener('click', () => {
  const p = document.getElementById('route-panel');
  p.hidden = !p.hidden;
});
// 오른쪽 작업 창은 하나만 (로컬 v381, 2026-12-24): 개통효과·게시판·통근권을 열면 길찾기를 닫는 규칙은 있었는데 그 반대가 없어,
// 개통효과가 열린 채 길찾기를 누르면 길찾기 창이 그 뒤에 숨어 아무 일도 없어 보였다. 길찾기를 여는 곳이 여럿이라 창이 보이는 순간 한곳에서 처리한다.
// 역 정보(#sd-panel)는 나란히 두는 자리가 따로 있어 그대로 둔다.
(function routePanelOnTop() {
  const rp = document.getElementById('route-panel');
  if (!rp || typeof MutationObserver === 'undefined') return;
  new MutationObserver(() => {
    if (rp.hidden) return;
    try {
      if (window.RocketPanel && RocketPanel.isOpen && RocketPanel.isOpen()) RocketPanel.close();
      if (window.BoardPanel && BoardPanel.isOpen && BoardPanel.isOpen()) BoardPanel.close();
      if (window.CommuteMap && CommuteMap.isActive && CommuteMap.isActive()) CommuteMap.hide();
    } catch (e) { /* 무시 */ }
  }).observe(rp, { attributes: true, attributeFilter: ['hidden'] });
})();
document.getElementById('route-close').addEventListener('click', () => {
  document.getElementById('route-panel').hidden = true;
});
document.getElementById('route-swap').addEventListener('click', () => {
  const a = document.getElementById('route-from'), b = document.getElementById('route-to');
  const sa = a.dataset.sid, sb = b.dataset.sid;
  [a.value, b.value] = [b.value, a.value];
  if (sb) a.dataset.sid = sb; else delete a.dataset.sid;
  if (sa) b.dataset.sid = sa; else delete b.dataset.sid;
});
document.getElementById('route-save').addEventListener('click', () => {
  const from = document.getElementById('route-from').value.trim();
  const to = document.getElementById('route-to').value.trim();
  if (!from || !to) { setStatus('출발역과 도착역을 입력하세요.'); return; }
  // 동명역을 구분하도록 역 ID 도 함께 저장한다 (옛 항목은 이름만 있어도 동작)
  const fs = routeInputStation(document.getElementById('route-from'));
  const ts = routeInputStation(document.getElementById('route-to'));
  const fromId = fs ? fs.properties.id : undefined, toId = ts ? ts.properties.id : undefined;
  const exists = favorites.routes.some(r => r.from === from && r.to === to &&
    (!r.fromId || !fromId || r.fromId === fromId) && (!r.toId || !toId || r.toId === toId));
  if (exists) { setStatus('이미 저장된 경로입니다.'); return; }
  favorites.routes.push(Object.assign({ from, to }, fromId ? { fromId } : {}, toId ? { toId } : {}));
  saveFavorites(); renderFavorites();
  setStatus(`경로 저장됨(이 브라우저): ${from} → ${to}`);
});
// 개통 예정 노선 포함 (2026-11-09 결정 1) — 기본은 꺼짐(지금 운행 중인 노선만). 켠 사람에게는 다음 방문에도 켜 둔다.
const UNOPENED_KEY = 'krrail-route-unopened';
const routeUnopenedEl = document.getElementById('route-unopened');
if (routeUnopenedEl) {
  try { routeUnopenedEl.checked = localStorage.getItem(UNOPENED_KEY) === '1'; } catch (e) { /* 저장소 없음 → 기본(꺼짐) */ }
  // 공유 링크의 조건 (H7): ?unopened=1/0 — 이번 방문에만 (저장값은 그대로)
  const qu = new URLSearchParams(location.search).get('unopened');
  if (qu === '1' || qu === '0') routeUnopenedEl.checked = qu === '1';
  routeUnopenedEl.addEventListener('change', () => {
    try { localStorage.setItem(UNOPENED_KEY, routeUnopenedEl.checked ? '1' : '0'); } catch (e) {}
    // 이미 결과가 떠 있으면 바뀐 기준으로 다시 찾는다
    const box = document.getElementById('route-result');
    if (box && box.innerHTML.trim()) document.getElementById('route-go').click();
  });
}
function routeIncludeUnopened() { return !!(routeUnopenedEl && routeUnopenedEl.checked); }
// 길찾기 '시간대': 출근(07~09시, 기본 — 역 상세·순위·통근권과 같은 시간대) / 평시(10~16시) / 지금 시각(고를 때만). 평시 배차(data/headways-off.json)는 고를 때 한 번 받는다.
// 이 브라우저에 기억. 공유 링크 ?band=off 는 이번 방문에만
const BAND_KEY = 'krrail-route-band';
const routeBandEl = document.getElementById('route-band');
let headwaysOffP = null;
function ensureHeadwaysOff() {
  if (typeof RouteFinder === 'undefined' || !RouteFinder.loadHeadwaysOff) return Promise.resolve(false);
  if (RouteFinder.hasHeadwaysOff()) return Promise.resolve(true);
  if (!headwaysOffP) headwaysOffP = watchData('평시 배차', fetch('data/headways-off.json').then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
    .then(doc => RouteFinder.loadHeadwaysOff(doc)));
  return headwaysOffP;
}
// '지금 시각'(auto)은 고를 때만:
// 평일 07~09시·18~20시(공식 출퇴근 시간) = 출근 배차, 그 밖·주말 = 평시 배차. 사용자가 고른 값은 기억
function autoBand(d) {
  d = d || new Date();
  const h = d.getHours(), wd = d.getDay();
  return (wd >= 1 && wd <= 5 && ((h >= 7 && h < 9) || (h >= 18 && h < 20))) ? 'peak' : 'off';
}
function routeBand() {
  const v = routeBandEl ? routeBandEl.value : 'peak';
  if (v === 'auto') return autoBand();
  return v === 'off' ? 'off' : 'peak';
}
function syncAutoLabel() {
  const o = routeBandEl && routeBandEl.querySelector('option[value="auto"]');
  if (o) o.textContent = '지금(' + (autoBand() === 'off' ? '평시' : '출근') + ')';
}
if (routeBandEl) {
  syncAutoLabel();
  try { const sv = localStorage.getItem(BAND_KEY); if (sv === 'off' || sv === 'peak' || sv === 'auto') routeBandEl.value = sv; } catch (e) { /* 저장소 없음 */ }
  const qb = new URLSearchParams(location.search).get('band');
  if (qb === 'off' || qb === 'peak') routeBandEl.value = qb;
  const rerun = () => { const box = document.getElementById('route-result'); if (box && box.innerHTML.trim()) document.getElementById('route-go').click(); };
  // 평시 자료가 늦게 오면(지금=평시로 이미 찾은 뒤) 한 번 다시 찾음
  if (routeBand() === 'off') ensureHeadwaysOff().then(ok => { if (ok && routeBand() === 'off') rerun(); });
  routeBandEl.addEventListener('change', () => {
    try { localStorage.setItem(BAND_KEY, routeBandEl.value); } catch (e) {}
    if (routeBand() === 'off') ensureHeadwaysOff().then(rerun); else rerun();
  });
  // 창을 오래 열어 두면 시각이 바뀜 — 10분마다 '지금' 이름 맞춤 (다음 찾기부터 반영)
  setInterval(() => { syncAutoLabel(); if (routeBand() === 'off') ensureHeadwaysOff(); }, 600000);
}
window.KR_autoBand = autoBand;
window.KR_routeBand = routeBand;
window.KR_ensureHeadwaysOff = ensureHeadwaysOff;
// 길찾기 '배차 넣기' (정반합 8차 A6, 2026-11-15) — 떡상 순위·역 타일·통근권과 같은 설정(KR_WAIT) 하나. 켜면 처음 탈 때도 배차 절반
const routePeakEl = document.getElementById('route-peak');
if (routePeakEl && window.KR_WAIT) {
  routePeakEl.checked = KR_WAIT.isPeak();
  routePeakEl.addEventListener('change', () => KR_WAIT.set(routePeakEl.checked ? 'peak' : 'none'));
  KR_WAIT.onChange(v => {
    routePeakEl.checked = v === 'peak';
    // 이미 결과가 떠 있으면 바뀐 기준으로 다시 찾는다 (다른 화면에서 바꿔도)
    const box = document.getElementById('route-result');
    if (box && box.innerHTML.trim() && !document.getElementById('route-panel').hidden) document.getElementById('route-go').click();
  });
}

/* 휴대폰 길찾기 '요약 한 줄' (2026-11-13, 회장님: 결과가 나와도 창이 지도를 가려 경로가 안 보인다)
 *   휴대폰(≤768px)에서 경로 찾기를 누르면 결과를 그리기 '전에' 창을 접는다 — 지도 맞춤(fitBounds)이 접힌 창 높이로 여백을 잡게.
 *   접힌 창: '총 약 N분 · 환승 · 요금' 한 줄 + [자세히 ▲]. 펼친 창 머리에는 [지도 보기 ▼].
 *   PC 는 바꾸지 않는다(오른쪽 창이라 지도를 덜 가림). */
function isMobileSheet() { return window.innerWidth <= 768; }
function routePeekBar() {
  const rp = document.getElementById('route-panel');
  let bar = rp.querySelector('.rp-peekbar');
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'rp-peekbar';
    bar.innerHTML = '<span class="rp-peek-sum"></span><button type="button" class="rp-peek-open" aria-label="길찾기 결과 자세히 보기">자세히 ▲</button>';
    rp.querySelector('.rp-head').after(bar);
    bar.querySelector('.rp-peek-open').addEventListener('click', () => setRoutePeek(false));
    bar.querySelector('.rp-peek-sum').addEventListener('click', () => setRoutePeek(false));
    const head = rp.querySelector('.rp-head');
    const fold = document.createElement('button');
    fold.type = 'button'; fold.id = 'route-peek-btn'; fold.className = 'rp-peek-fold'; fold.textContent = '지도 보기 ▼';
    fold.setAttribute('aria-label', '길찾기 창 접고 지도 보기');
    fold.addEventListener('click', () => setRoutePeek(true));
    head.insertBefore(fold, head.querySelector('.rp-close'));
  }
  return bar;
}
function routeSummaryText() {
  const t = document.querySelector('#route-result .rc-panel:not([hidden]) .total') || document.querySelector('#route-result .total');
  if (!t) return '';
  const c = t.cloneNode(true);
  // 시간대(출근/평시 배차)는 결과 줄의 그 말을 그대로 옮긴다 — 상태줄만 읽는 사람도 어느 배차로 잰 분인지 알게
  const def = c.querySelector('.rc-def');
  const band = def && (def.textContent.match(/(출근|평시) 배차/) || [])[0];
  c.querySelectorAll('.rc-badge, .rc-def').forEach(x => x.remove());
  const s = c.textContent.replace(/\s+/g, ' ').replace(/^총\s*/, '').trim();
  return band ? s + ' · ' + band : s;
}
// 휴대폰에서 경로를 찾으면 지도를 가리는 것들을 닫는다 (2026-11-14 회장님 지적)
function clearMobileOverlays() {
  try { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) a.blur(); } catch (e) { /* 무시 */ }   // 키보드 내리기
  document.querySelectorAll('.ac-list').forEach(l => { l.hidden = true; });
  try { if (window.UI && UI.closeDrawer && document.body.classList.contains('drawer-open')) UI.closeDrawer(); } catch (e) { /* 무시 */ }
  try { if (typeof StationDetail !== 'undefined' && StationDetail.hide) StationDetail.hide(); } catch (e) { /* 무시 */ }
  try { if (window.TabBar && TabBar.setMore) TabBar.setMore(false); } catch (e) { /* 무시 */ }
  try { closeSearch(); } catch (e) { /* 무시 */ }
}
// 키보드가 내려가면 화면 높이가 바뀐다 — 그 뒤 마지막 경로에 다시 맞춘다
let lastRouteFit = null;
function refitLastRoute() { if (lastRouteFit) { try { map.fitBounds(lastRouteFit.bounds, { padding: lastRouteFit.pad(), maxZoom: 12.2, duration: 300 }); } catch (e) { /* 무시 */ } } }

// 휴대폰: 길찾기 시트가 떠 있으면 오른쪽 아래 지도 단추(나침반·확대)가 시트에 가려 눌리지 않는다
// (WCAG 2.2 target-size) — 시트 높이만큼 단추 묶음을 위로 올린다. 값이 바뀔 때만 쓴다.
(function liftCtrlsOverSheet() {
  const rp = document.getElementById('route-panel'), dp = document.getElementById('draw-panel');
  if (!rp || !window.ResizeObserver) return;
  const mq = window.matchMedia('(max-width: 980px)');   /* style.css 하단 시트 구간과 같게 */
  let lastLift = 0;
  const sync = () => {
    let h = 0;
    if (mq.matches) for (const p of [rp, dp]) if (p && !p.hidden) h = Math.max(h, p.getBoundingClientRect().height);
    const ctrls = document.querySelectorAll('.maplibregl-ctrl-bottom-right > :not(.maplibregl-ctrl-attrib)');
    // 노선 설명 카드(v348): 카드가 범례·지도 단추의 아래쪽을 덮지 않게, 덮는 만큼(+8) 올린다
    const lc = document.getElementById('line-focus-card');
    if (mq.matches && lc && !lc.hidden && ctrls.length) {
      const cr = lc.getBoundingClientRect();
      let botNatural = 0;
      for (const g of ctrls) {
        const r = g.getBoundingClientRect();
        if (r.height > 0) botNatural = Math.max(botNatural, r.bottom + (g.__lift || 0));
      }
      if (cr.height > 0 && botNatural > cr.top - 8) h = Math.max(h, botNatural - cr.top + 8);
    }
    let lift = Math.round(h);
    if (lift > 0 && ctrls.length) {
      // 시트가 크게 펼쳐졌을 때 범례·지도 단추가 맨 위 [우리 역 몇분] 단추와 겹치지 않도록 상한을 둔다
      const topBar = document.getElementById('m-gtx') || document.getElementById('m-search');
      const barRect = topBar ? topBar.getBoundingClientRect() : null;
      const minTop = (barRect && barRect.height > 0 ? Math.ceil(barRect.bottom) : 54) + 8;
      let topNatural = Infinity;
      for (const g of ctrls) {
        const r = g.getBoundingClientRect();
        if (r.height > 0) topNatural = Math.min(topNatural, r.top + (g.__lift || 0));
      }
      if (isFinite(topNatural)) lift = Math.max(0, Math.min(lift, Math.floor(topNatural - minTop)));
    }
    if (lift === lastLift) return;
    lastLift = lift;
    const tf = lift ? 'translateY(-' + lift + 'px)' : '';
    // body class 를 바꾸면 body 를 보는 감시자(탭바·패널 접기)가 덩달아 돈다 — 단추 묶음에만 직접 쓴다
    // 묶음 전체를 올리면 펼친 출처 글(attribution)까지 지도 한가운데로 올라와 지도를 가린다 — 출처 글만 빼고 올린다
    for (const g of ctrls) { g.style.transform = tf; g.__lift = lift; }
  };
  const ro = new ResizeObserver(sync);
  for (const p of [rp, dp]) if (p) { ro.observe(p); new MutationObserver(sync).observe(p, { attributes: true, attributeFilter: ['hidden'] }); }
  const br = document.querySelector('.maplibregl-ctrl-bottom-right');
  if (br) ro.observe(br);
  const sl = document.getElementById('status-legend');
  if (sl) ro.observe(sl);
  const lfc = document.getElementById('line-focus-card');
  if (lfc) { ro.observe(lfc); new MutationObserver(sync).observe(lfc, { attributes: true, attributeFilter: ['hidden'] }); }
  window.addEventListener('resize', sync);
  if (mq.addEventListener) mq.addEventListener('change', sync);
  sync();
})();

function setRoutePeek(on, text) {
  const rp = document.getElementById('route-panel');
  routePeekBar();
  rp.classList.toggle('rp-peek', !!on);
  rp.classList.add('rp-has-result');
  if (text != null) rp.querySelector('.rp-peek-sum').textContent = text;
  else if (on) rp.querySelector('.rp-peek-sum').textContent = routeSummaryText() || '경로 결과';
  placeRouteOthersBtn();
  if (on && window.KRTrack) { /* 접기는 세지 않는다 — 너무 잦음 */ }
}
function clearRoutePeek() {
  const rp = document.getElementById('route-panel');
  if (!rp) return;
  rp.classList.remove('rp-peek', 'rp-has-result');
  const sum = rp.querySelector('.rp-peek-sum');
  if (sum) sum.textContent = '';
  if (document.getElementById('route-others')) placeRouteOthersBtn();
}

// P10: 휴대폰에서 입력칸에 글자를 넣은 채 '경로 찾기'를 누르면, 손을 대는 순간 화면 키보드·후보 목록이 내려가며
// 단추가 손가락 밑에서 빠져나가 첫 탭이 헛도는 일이 있다 → 손가락이 닿는 순간(pointerdown) 바로 실행하고,
// 뒤따라오는 진짜 click 한 번은 버린다 (두 번 찾지 않게)
(function () {
  const go = document.getElementById('route-go');
  let firedAt = 0;
  go.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || e.button > 0) return;
    const a = document.activeElement;
    if (!a || a.tagName !== 'INPUT') return;   // 키보드가 떠 있을 때만 (자리 바뀜이 없으면 평소 click 그대로)
    firedAt = Date.now();
    go.click();
  });
  // 뒤따르는 진짜 click 은 어디에 떨어지든 하나 버린다 — 결과가 그려지며 화면이 밀려 '미개통 포함' 스위치 같은
  // 다른 단추 위에 떨어지면 사용자 설정이 몰래 바뀌기 때문 (시험에서 실제로 그랬다)
  document.addEventListener('click', e => {
    if (e.isTrusted && firedAt && Date.now() - firedAt < 800) { e.preventDefault(); e.stopImmediatePropagation(); firedAt = 0; }
  }, true);
})();
// '로드됨'(노선·역 자료) 뒤 지도 스타일까지 떠야 길찾기 모듈(RouteCompare.init)이 켜진다 — 그 사이(느린 기기 1초 안팎)에 누르면
// '경로를 찾을 수 없습니다'가 떴다(12-03 실측). 준비될 때까지 기다렸다가 한 번만 다시 찾는다.
let routeWaitTimer = 0;
document.getElementById('route-go').addEventListener('click', () => {
  const box = document.getElementById('route-result');
  if (!dataReady) {
    box.innerHTML = '<p class="rc-loading">길찾기 준비 중…</p>';
    if (!routeWaitTimer) {
      const t0 = Date.now();
      routeWaitTimer = setInterval(() => {
        if (!dataReady && Date.now() - t0 < 20000) return;
        clearInterval(routeWaitTimer); routeWaitTimer = 0;
        if (dataReady) document.getElementById('route-go').click();
        else box.innerHTML = '<p class="rc-loading">지도를 불러오지 못해 길찾기를 시작하지 못했어요. 새로고침해 주세요.</p>';
      }, 100);
    }
    return;
  }
  const pair = resolveRoutePair(document.getElementById('route-from'), document.getElementById('route-to'));
  const from = pair.from, to = pair.to;
  if (!from || !to) { box.innerHTML = '출발역과 도착역을 목록에서 선택해주세요.'; return; }
  // 출발 = 도착이면 '0분·0원' 결과 대신 안내만 (같은 이름의 다른 역 — 예: 서울 시청 → 부산 시청 — 은 다른 역이라 그대로 찾는다)
  if (from.properties.id === to.properties.id) {
    box.innerHTML = '<p class="rc-same">출발역과 도착역이 같아요. 다른 역을 골라 주세요.</p>';
    setStatus('출발역과 도착역이 같아요');
    return;
  }
  if (pair.guessed.length) {
    const lastG = pair.guessed[pair.guessed.length - 1];
    const ro = typeof KRJosa !== 'undefined' ? KRJosa.pick(lastG.properties.name_ko, '으로') : '으로';
    setStatus('동명역: ' + pair.guessed.map(s => `${s.properties.name_ko}(${stationLinesLabel(s)})`).join(', ') +
      ro + ' 해석했습니다. 다른 역이면 입력칸 목록에서 고르세요.');
  }
  routeOthersShown = false;   // 새 경로는 기본(경로 밖 역 점 숨김)
  // 3종 비교 모듈이 있으면 사용, 없으면 기존 단일 경로
  if (typeof RouteCompare !== 'undefined') {
    const peek = isMobileSheet();
    if (peek) clearMobileOverlays();   // 키보드·서랍·역 상세·더보기·검색 목록 닫기 (지도가 보이게)
    if (peek) setRoutePeek(true, '경로를 찾는 중…');   // 먼저 접어야 지도 맞춤이 접힌 창 높이로 여백을 잡는다
    RouteCompare.show(from.properties.id, to.properties.id, { includeUnopened: routeIncludeUnopened(), band: routeBand() });
    if (peek) setRoutePeek(true); else placeRouteOthersBtn();
    if (peek) { setTimeout(refitLastRoute, 450); setTimeout(refitLastRoute, 1000); }   // 키보드가 내려간 뒤 화면 높이로 다시 맞춤
    if (window.KRTrack) KRTrack('길찾기', { 개통예정포함: routeIncludeUnopened() ? '예' : '아니오' });
    // 아래 상태 줄에 '도착역을 입력하세요' 같은 옛 안내가 남지 않게 — 동명역 해석 안내는 위에서 이미 띄웠으면 그대로 둔다
    const found = !document.querySelector('#route-result .rc-noroute');   // H10: 결과가 없으면 '찾았어요'라고 하지 않는다
    if (found) if (window.KRTrack && KRTrack.task) KRTrack.task('route');   // 과업: 길찾기 결과까지 (A③)
    if (!found) setStatus(`${from.properties.name_ko} → ${to.properties.name_ko}: 이어지는 철도 경로가 없어요`);
    // 낭독기는 #status 한 줄만 읽는다(결과 칸은 aria-live 없음) — 시간·환승 요약까지 붙여 결과로 안 옮겨 가도 알 수 있게 (11-15)
    else if (!pair.guessed.length) { const sum = routeSummaryText(); setStatus(`${from.properties.name_ko} → ${to.properties.name_ko} 경로를 찾았어요${sum ? ' · ' + sum : ''}`); }
    return;
  }
  const r = RouteFinder.findRoute(from.properties.id, to.properties.id,
    routeIncludeUnopened() ? undefined : { openOnly: true });
  if (!r) { box.innerHTML = '경로를 찾을 수 없습니다.'; return; }
  const sname = id => {
    const s = STATIONS.find(x => x.properties.id === id);
    return s ? s.properties.name_ko : id;
  };
  // 요금 계산 (수도권 전철, 2025-06-28 인상 후 기본 1,550원) — RouteCompare 가 없을 때만 쓰는 예비 경로
  function calcFare(distKm) {
    let fare = 1550; // 기본 10km
    if (distKm > 10) {
      const extra1 = Math.min(distKm - 10, 40); // 10~50km
      fare += Math.ceil(extra1 / 5) * 100;
    }
    if (distKm > 50) {
      fare += Math.ceil((distKm - 50) / 8) * 100;
    }
    return fare;
  }
  // 경로 거리 계산 (역 좌표 기반)
  function routeDistance(path) {
    let km = 0;
    const R = Math.PI / 180;
    const coordOf = id => {
      const s = STATIONS.find(x => x.properties.id === id);
      return s ? s.geometry.coordinates : null;
    };
    for (let i = 0; i < path.length - 1; i++) {
      const c1 = coordOf(path[i]), c2 = coordOf(path[i+1]);
      if (!c1 || !c2) continue;
      const dLat = (c2[1]-c1[1])*R, dLon = (c2[0]-c1[0])*R;
      const h = Math.sin(dLat/2)**2 + Math.cos(c1[1]*R)*Math.cos(c2[1]*R)*Math.sin(dLon/2)**2;
      km += 6371 * 2 * Math.asin(Math.sqrt(h));
    }
    return km;
  }

  let html = `<div class="total">총 약 ${r.minutes}분 · 환승 ${r.transfers}회`;
  const distKm = routeDistance(r.path);
  const fare = calcFare(distKm);
  html += ` · 예상 요금 ${fare.toLocaleString()}원</div>`;
  // 미개통 노선을 지나는 경로는 명시적으로 알린다.
  // (이 지도는 착공·계획 노선까지 그리므로, 지금 갈 수 있는 길로 오해하면 안 된다)
  if (r.unopenedLines && r.unopenedLines.length) {
    const names = r.unopenedLines.map(id => LineStatus.name(id, lineNameOf.get(id))).join(', ');
    html += `<div class="unopened-notice"><i data-ic="alert"></i> 미개통 구간 포함 — ${names}
      <span class="unopened-sub">가정: 계획 노선 모두 개통(시기 미정 포함) — 지금은 탈 수 없어요</span></div>`;
  }
  r.legs.forEach((leg, idx) => {
    const a = sname(leg.from), b = sname(leg.to);
    const i1 = r.path.indexOf(leg.from), i2 = r.path.indexOf(leg.to);
    const n = Math.abs(i2 - i1);
    if (leg.walk || !leg.lineId) {
      html += a === b
        ? `<div class="leg"><i data-ic="walk"></i> ${a}역 내 환승 (도보 이동)</div>`
        : `<div class="leg"><i data-ic="walk"></i> ${a} → ${b} (도보 이동)</div>`;
    } else {
      const ln = LineStatus.name(leg.lineId, lineNameOf.get(leg.lineId)) + (leg.branch ? ` (${leg.branch})` : '');   // 갈래 운행 — 성수지선 등 (11-15)
      const lineColor = (LINES.find(l => l.properties.id === leg.lineId)?.properties.color) || '#888';
      const badge = leg.unopened ? ` <span class="badge-unopened">미개통</span>` : '';
      // 경유역 목록 (네이버 스타일: 세로 타임라인, 전부 표시)
      const segStations = [];
      const step = i2 > i1 ? 1 : -1;
      for (let i = i1; i !== i2; i += step) segStations.push({ id: r.path[i], name: sname(r.path[i]) });
      segStations.push({ id: r.path[i2], name: sname(r.path[i2]) });
      html += `<div class="leg${leg.unopened ? ' leg-unopened' : ''}" style="border-left: 4px solid ${lineColor}; padding-left: 8px; margin: 8px 0;">
        <div class="leg-header"><b>${a}</b> → <b style="color:${lineColor}">${ln}</b>${badge} → <b>${b}</b> (${n}개역)</div>
        <div class="station-timeline">` +
        segStations.map((s, idx) => {
          const isFirst = idx === 0, isLast = idx === segStations.length - 1;
          const dot = isFirst || isLast
            ? `<span class="st-dot start-end" style="background:${lineColor}"></span>`
            : `<span class="st-dot"></span>`;
          const label = isFirst ? '출발' : isLast ? '도착' : `${idx}번째`;
          return `<div class="st-row">${dot}<span class="st-name">${s.name}</span><span class="st-label">${label}</span></div>`;
        }).join('') +
        `</div></div>`;
    }
    // 이 구간을 내린 뒤 갈아타는 시간. 역마다 다르다 (data/transfer-times.json).
    if (leg.transferAfter > 0) {
      // 9호선 일반↔급행은 같은 승강장에서 바로 갈아탄다 — 도보 시간 대신 '급행으로 갈아타기' (v377, 로컬 v376 A5 '0.1666…분' 실패)
      // 도보 분은 정수로 (1분 미만은 '1분 미만')
      const walkTxt = m => m < 1 ? '1분 미만' : `약 ${Math.round(m)}분`;
      html += leg.swap
        ? `<div class="leg leg-transfer leg-platform"><i data-ic="transfer"></i> <b>${b}</b>에서 ${leg.swap === 'express' ? '급행으로' : '일반 열차로'} 갈아타기 · 같은 승강장</div>`
        : leg.platform
        ? `<div class="leg leg-transfer leg-platform"><i data-ic="transfer"></i> <b>${b}</b>역 같은 승강장 평면환승 · 약 10초</div>`
        : `<div class="leg leg-transfer"><i data-ic="walk"></i> <b>${b}</b>역 내 환승 · 도보 ${walkTxt(leg.transferAfter)}</div>`;
    }
  });
  box.innerHTML = html;
  // 경로 하이라이트: 해당 경로 역만 밝게, 나머지는 어둡게
  highlightRoute(r.path, r.legs);
  placeRouteOthersBtn();
  // (경유역은 이제 항상 표시되므로 토글 불필요)
});

/* ---------- 경로 하이라이트 ----------
 * 경로에 쓰인 구간만 노선 색으로 그리고, 나머지 노선은 모두 숨긴다.
 * (예전에는 노선의 전체 선형을 그려서 GTX-C 가 수원까지 이어져 보였다)
 */
let routeLabelMarkers = [];

// 노선 선형에서 두 역 사이 구간만 잘라낸다 (경로가 실제 선로를 따라가도록)
function sliceLineCoords(feature, a, b) {
  if (!feature || !feature.geometry) return null;
  const parts = feature.geometry.type === 'LineString'
    ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  const d2 = (p, q) => {
    const dx = (p[0] - q[0]) * 88, dy = (p[1] - q[1]) * 111;
    return dx * dx + dy * dy;
  };
  let best = null;
  for (const part of parts) {
    if (part.length < 2) continue;
    let ia = 0, ib = 0, da = Infinity, db = Infinity;
    for (let i = 0; i < part.length; i++) {
      const x = d2(part[i], a); if (x < da) { da = x; ia = i; }
      const y = d2(part[i], b); if (y < db) { db = y; ib = i; }
    }
    const score = da + db;
    if (!best || score < best.score) best = { part, ia, ib, score };
  }
  if (!best || best.ia === best.ib) return null;
  const { part, ia, ib } = best;
  const seg = ia < ib ? part.slice(ia, ib + 1) : part.slice(ib, ia + 1).reverse();
  if (seg.length < 2) return null;
  // 역 좌표와 선형 끝점이 어긋나면 이어준다
  const out = seg.slice();
  if (d2(out[0], a) > 4) out.unshift(a);
  if (d2(out[out.length - 1], b) > 4) out.push(b);
  return out;
}

function routeLineInfo(lineId) {
  const l = LINES.find(x => x.properties.id === lineId);
  const x = !l && lineId && RouteFinder.extraLines ? RouteFinder.extraLines().find(e => e.id === lineId) : null;
  return {
    color: (l && l.properties.color) || (x && x.color) || '#8a8f98',
    name: !lineId ? '도보' : LineStatus.name(lineId, (l && l.properties.name_ko) || (x && x.name_ko)),
    walk: !lineId,
  };
}

let lastRoute = null;   // 배경 바꿀 때(스타일 통째 교체) 경로를 다시 그리려고 기억 (K10)
const ROUTE_BG_OPACITY = 0.18;   // 경로 표시 중 배경 노선 (A7)
const ROUTE_OFF_STATION_OPACITY = 0.45;   // [다른 역 보기]를 켰을 때 경로 밖 역 점 — 다음 역을 지도에서 찾아 누를 수 있게 흐리게(이름은 숨김)
// 경로 밖 역 점은 기본 0(경로만 남김). 결과 카드의 [다른 역 보기]를 누를 때만 흐리게 보인다. 새 경로를 찾으면 다시 기본.
let routeOthersShown = false;
function setRouteStationOpacity(path) {
  if (!map || !map.getLayer('rail-stations')) return;
  const only = ['case', ['in', ['get', 'id'], ['literal', [...new Set(path)]]], 1, routeOthersShown ? ROUTE_OFF_STATION_OPACITY : 0];
  map.setPaintProperty('rail-stations', 'circle-opacity', only);
  map.setPaintProperty('rail-stations', 'circle-stroke-opacity', only);
}
function routeOthersBtn() {
  let b = document.getElementById('route-others');
  if (!b) {
    b = document.createElement('button');
    b.type = 'button'; b.id = 'route-others'; b.className = 'rp-others'; b.hidden = true;
    b.addEventListener('click', () => {
      routeOthersShown = !routeOthersShown;
      if (lastRoute) setRouteStationOpacity(lastRoute.path);
      syncRouteOthersBtn();
    });
  }
  return b;
}
// 휴대폰 접힌 결과 카드면 요약 줄 안, 아니면(PC 오른쪽 패널·펼친 시트) 길찾기 머리 줄 닫기 버튼 왼쪽
function placeRouteOthersBtn() {
  const b = routeOthersBtn();
  const rp = document.getElementById('route-panel');
  const bar = rp.querySelector('.rp-peekbar');
  if (rp.classList.contains('rp-peek') && bar) { if (b.parentElement !== bar) bar.insertBefore(b, bar.querySelector('.rp-peek-open')); }
  else { const head = rp.querySelector('.rp-head'); const close = head && head.querySelector('.rp-close'); if (head && (b.parentElement !== head || b.nextElementSibling !== close)) head.insertBefore(b, close); }
  syncRouteOthersBtn();
}
function syncRouteOthersBtn() {
  const b = document.getElementById('route-others');
  if (!b) return;
  b.hidden = !lastRoute;
  b.textContent = routeOthersShown ? '경로만 보기' : '다른 역 보기';
}
function highlightRoute(path, legs, opt) {
  if (!map || !path || !path.length) return;
  clearRouteHighlight();
  lastRoute = { path, legs };
  if (typeof Plan5Layer !== 'undefined' && Plan5Layer.syncRoute) Plan5Layer.syncRoute(true);
  syncRouteOthersBtn();
  if (typeof closeStationPopup === 'function') closeStationPopup();

  // 배경 지도에 그려진 철도·역 심볼까지 숨긴다
  (map.getStyle().layers || []).forEach(l => {
    if (/railway/.test(l.id) && l.id !== 'rail-lines' && l.id !== 'rail-stations') {
      try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch (e) {}
    }
  });

  // 노선 레이어는 흐리게(18%) 남기고, 경로만 따로 진하게 그린다 — 다 지우면 경로가 도시 어디쯤인지 감이 없다
  // (정반합 8차 A7, 2026-11-15 실측: 예전엔 0 — 완전히 지워졌음). 테두리·미개통 점선은 그대로 숨김(경로와 헷갈림)
  if (map.getLayer('rail-lines')) map.setPaintProperty('rail-lines', 'line-opacity', ROUTE_BG_OPACITY);
  if (map.getLayer('rail-lines-casing')) map.setPaintProperty('rail-lines-casing', 'line-opacity', 0);
  UNOPENED_LINE_LAYERS.forEach(id => { if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', 0); });
  if (map.getLayer('rail-lines-unopened-label')) map.setLayoutProperty('rail-lines-unopened-label', 'visibility', 'none');
  setRouteStationOpacity(path);
  // 길찾기 중에는 지도 원래 역 이름을 경로 밖 역까지 전부 숨긴다 — 경로 역 이름은 이름표(+ 숨긴 역은 route-highlight-labels)가 맡는다.
  // filter 는 건드리지 않는다. 닫으면 clearRouteHighlight 가 글자를 되돌린다.
  if (map.getLayer('station-labels')) map.setPaintProperty('station-labels', 'text-opacity', 0);

  const coordOf = id => {
    const s = STATIONS.find(x => x.properties.id === id);
    return s ? s.geometry.coordinates : null;
  };
  const coords = path.map(coordOf).filter(Boolean);
  if (coords.length < 2) return;

  // 구간(leg)별 좌표와 노선 색
  const segs = [];
  let start = 0;
  (legs || []).forEach(leg => {
    let end = path.indexOf(leg.to, start);
    if (end < 0) end = start;
    if (end <= start) return;
    const a = coordOf(path[start]);
    const b = coordOf(path[end]);
    let line = LINES.find(x => x.properties.id === leg.lineId);
    // 급행 계통(line9-express 등)은 LINES 에 따로 없으므로 EXPRESS.via 의 일반 노선 선형으로 자른다 (B7)
    if (!line && leg.lineId && typeof RouteFinder !== 'undefined' && RouteFinder.extraLines) {
      const ex = RouteFinder.extraLines().find(e => e.id === leg.lineId);
      const via = ex && Array.isArray(ex.via) ? ex.via : [];
      if (via.length === 1) {
        line = LINES.find(x => x.properties.id === via[0]);
      } else if (via.length > 1) {
        const sA = STATIONS.find(x => x.properties.id === path[start]);
        const sB = STATIONS.find(x => x.properties.id === path[end]);
        const lA = (sA && sA.properties.lines) || [], lB = (sB && sB.properties.lines) || [];
        const shared = via.find(v => lA.includes(v) && lB.includes(v));
        if (shared) line = LINES.find(x => x.properties.id === shared);
      }
    }
    // 실제 선로 선형을 따라 자른다. 실패하면 역끼리 직선으로 잇는다.
    let segCoords = (line && a && b) ? sliceLineCoords(line, a, b) : null;
    if (!segCoords) {
      segCoords = [];
      for (let i = start; i <= end; i++) {
        const c = coordOf(path[i]);
        if (c) segCoords.push(c);
      }
    }
    const info = routeLineInfo(leg.lineId);
    if (segCoords.length >= 2) {
      segs.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: segCoords },
        properties: { color: info.color, name: info.name, walk: info.walk ? 1 : 0 },
      });
    }
    start = end;
  });
  if (!segs.length) {
    segs.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: { color: '#e23b3b', name: '', walk: 0 },
    });
  }

  // 흰 테두리 — 구간 좌표를 이어 붙여 색 선과 정확히 겹치게 한다.
  // (역 좌표만 이으면 직선이 되어 색 선과 어긋난다)
  const casingCoords = [];
  segs.forEach(sg => {
    const c = sg.geometry.coordinates;
    if (!casingCoords.length) casingCoords.push(...c);
    else casingCoords.push(...c.slice(1));
  });
  map.addSource('route-casing', {
    type: 'geojson',
    data: {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: casingCoords.length >= 2 ? casingCoords : coords },
      properties: {},
    },
  });
  map.addLayer({
    id: 'route-casing', type: 'line', source: 'route-casing',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#ffffff',
      'line-width': ['interpolate', ['linear'], ['zoom'], 8, 7, 14, 12.5, 17, 17.5],
    },
  });

  // 구간별 노선 색
  map.addSource('route-segments', { type: 'geojson', data: { type: 'FeatureCollection', features: segs } });
  // dasharray 에 [1,0] 을 주면 선이 그려지지 않는다. 도보/노선을 레이어로 분리한다.
  map.addLayer({
    id: 'route-highlight-line', type: 'line', source: 'route-segments',
    filter: ['!=', ['get', 'walk'], 1],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 8, 5, 14, 9.5, 17, 14],
    },
  });
  map.addLayer({
    id: 'route-highlight-walk', type: 'line', source: 'route-segments',
    filter: ['==', ['get', 'walk'], 1],
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4, 14, 6, 17, 8],
      'line-dasharray': [2, 2],
    },
  });

  // 역 점
  map.addSource('route-highlight', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: path.map(id => STATIONS.find(x => x.properties.id === id)).filter(Boolean).map(st => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: st.geometry.coordinates },
      properties: { id: st.properties.id, name_ko: st.properties.name_ko, _n: st.properties._n || 1 } })) },
  });
  map.addLayer({
    id: 'route-highlight-stations', type: 'circle', source: 'route-highlight',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 4, 14, 7, 17, 9],
      'circle-color': '#ffffff',
      'circle-stroke-color': '#1b1f24',
      'circle-stroke-width': 2.2,
    },
  });
  // 이름표를 숨긴 역의 이름 — 경로 선·흰 점 위에 그린다. 지도 원래 역 이름은 경로 선 아래라 '?량리'처럼 잘렸다.
  // 이름표가 보이는 역은 같은 이름을 두 번 쓰지 않도록 빼고(layoutRouteChips 가 filter 를 바꾼다), 겹치면 MapLibre 가 숨긴다.
  map.addLayer({
    id: 'route-highlight-labels', type: 'symbol', source: 'route-highlight', minzoom: 11,
    filter: ['in', ['get', 'id'], ['literal', []]],
    layout: {
      'text-field': ['get', 'name_ko'], 'text-size': ['case', ['>=', ['get', '_n'], 2], 13, 11.5], 'text-offset': [0, 1.2],
      'text-font': ['literal', ['Noto Sans Regular']],
    },
    paint: labelPaint('#1f2328', 1.2),
  });

  // 역 이름 마커 — 배지 색은 그 역에 도착하는 구간의 노선 색
  const colorAt = i => {
    let acc = 0;
    for (const leg of (legs || [])) {
      const toIdx = path.indexOf(leg.to, acc);
      if (toIdx < 0) continue;
      if (i <= toIdx) return routeLineInfo(leg.lineId).color;
      acc = toIdx;
    }
    return (legs && legs.length) ? routeLineInfo(legs[legs.length - 1].lineId).color : '#e23b3b';
  };
  // 출발·도착·환승역(is-key)은 늘 보이고, 나머지는 겹칠 때만 숨긴다(layoutRouteChips).
  // 환승역 = 마지막 구간을 뺀 각 구간의 도착역 (걷기 구간 포함 — 내려서 걸어가는 곳도 갈아타는 곳)
  const keyIds = new Set([path[0], path[path.length - 1], ...(legs || []).slice(0, -1).map(l => l.to)]);
  path.forEach((id, i) => {
    const c = coordOf(id);
    const st = STATIONS.find(x => x.properties.id === id);
    if (!c || !st) return;
    const el = document.createElement('div');
    el.className = 'rt-label' + (i === path.length - 1 ? ' is-end' : '') + (keyIds.has(id) ? ' is-key' : ' is-minor');
    el.dataset.sid = id;
    const badge = document.createElement('span');
    badge.className = 'rt-label-n';
    badge.textContent = String(i + 1);
    const bc = i === 0 ? routeLineInfo((legs && legs[0] && legs[0].lineId) || '').color : colorAt(i);
    badge.style.background = window.KRInk ? KRInk.onWhiteText(bc) : bc;   // 흰 숫자 대비 4.5:1 (axe 11-15)
    const nm = document.createElement('span');
    nm.textContent = st.properties.name_ko;
    el.append(badge, nm);
    try {
      routeLabelMarkers.push(new maplibregl.Marker({ element: el, offset: [0, -16], anchor: 'bottom' })
        .setLngLat(c).addTo(map));
    } catch (e) {}
  });

  layoutRouteChips();
  if (!map.__rtZoom) {
    map.__rtZoom = true;
    ['zoom', 'rotate', 'pitch'].forEach(ev => map.on(ev, scheduleRouteChips));
    map.on('resize', () => { routeLabelMarkers.forEach(mk => { mk.getElement().__w = 0; }); scheduleRouteChips(); });
  }

  // 범례 — 어떤 구간이 무슨 노선인지
  const seen = [];
  segs.forEach(sg => {
    if (sg.properties.walk || !sg.properties.name) return;
    if (seen.some(x => x.name === sg.properties.name)) return;
    seen.push({ name: sg.properties.name, color: sg.properties.color });
  });
  if (seen.length) {
    const host = document.getElementById('map-wrap');
    const legend = document.createElement('div');
    legend.className = 'route-legend';
    legend.id = 'route-legend';
    // 겹침 규칙 ② (작업 8): 경로 범례와 처음 안내 카드는 둘 다 왼쪽 아래 — 길찾기를 쓰기 시작했으니 안내는 닫는다
    if (window.Guide && document.getElementById('guide-card')) window.Guide.close();
    legend.innerHTML = seen.map(x =>
      '<span><i style="background:' + x.color + '"></i>' + x.name + '</span>').join('');
    if (host) host.appendChild(legend);
  }

  const bounds = coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
  // 길찾기 창이 가리는 쪽을 비워 둔다 — 데스크톱은 오른쪽 400px 창, 휴대폰은 위 검색바·번호표와 아래 시트·탭바
  const routePad = () => {
    const m = window.innerWidth <= 980, el = document.getElementById('route-panel');
    if (!m) {
      let top = 115;
      const p5 = document.getElementById('plan5-legend');
      if (p5 && !p5.hidden) {
        const pr = p5.getBoundingClientRect();
        const mr = map.getContainer().getBoundingClientRect();
        if (pr.height > 0) top = Math.max(top, Math.min(Math.round(window.innerHeight * 0.3), Math.ceil(pr.bottom - mr.top) + 64));
      }
      return { top, bottom: 85, left: 70, right: 440 };
    }
    const topBar = mobileTopBarHeight();
    const tabH = mobileTabBarHeight();
    const sh = el && !el.hidden ? Math.min(el.getBoundingClientRect().height, window.innerHeight * 0.6) : 0;
    const top = Math.min(Math.round(window.innerHeight * 0.3), topBar + 66);
    const bottom = Math.min(Math.round(window.innerHeight * 0.55), Math.max(tabH + 30, Math.ceil(sh) + tabH + 24));
    return { top, bottom, left: 36, right: 56 };
  };
  const pad = routePad();
  // 나중에 다시 맞출 수 있게 남긴다 (휴대폰 키보드가 내려간 뒤 — refitLastRoute)
  lastRouteFit = { bounds, pad: routePad };
  if (opt && opt.keepView) { /* 배경만 바뀐 경우 — 보던 화면 그대로 */ }
  else try { map.fitBounds(bounds, { padding: pad, maxZoom: 12.2 }); }
  catch (e) { map.fitBounds(bounds, { padding: 40, maxZoom: 12.2 }); }   // 화면이 너무 작아 여백이 안 들어가면
}

// 하이라이트 제거 (원래대로)
// K10: 긴 경로를 넓게 보면 이름표 수십 개가 지도를 덮는다. 줌 숫자로 일괄 숨기면 역 4개짜리 짧은 경로의
// 중간 역도 사라져(번호 1→4) 화면에서 실제로 겹치는 이름표만 숨긴다.
// 출발·도착·환승(is-key)을 먼저 놓고, 나머지는 경로 순서대로 놓되 이미 놓인 상자와 겹치면 숨긴다.
// 겹침은 줌·회전에만 달라지므로(이동은 모두 같이 움직임) 그때만 한 화면에 한 번 다시 계산한다.
const ROUTE_CHIP_GAP = 3;
const ROUTE_CHIP_LIFT = 30;   // 마커 offset 16 + .rt-label translateY 14 (style.css)
let routeChipRaf = 0, routeChipLabelTimer = 0, routeChipHiddenKey = '';
function scheduleRouteChips() {
  if (!routeChipRaf) routeChipRaf = requestAnimationFrame(layoutRouteChips);
}
function layoutRouteChips() {
  routeChipRaf = 0;
  if (!map || !routeLabelMarkers.length) return;
  const els = routeLabelMarkers.map(mk => mk.getElement());
  if (els.some(el => !el.__w)) {
    els.forEach(el => el.classList.remove('is-crowded'));
    els.forEach(el => { el.__w = el.offsetWidth; el.__h = el.offsetHeight; });
  }
  const box = (mk, el) => {
    const p = map.project(mk.getLngLat()), b = p.y - ROUTE_CHIP_LIFT;
    return { l: p.x - el.__w / 2 - ROUTE_CHIP_GAP, r: p.x + el.__w / 2 + ROUTE_CHIP_GAP, t: b - el.__h - ROUTE_CHIP_GAP, b: b + ROUTE_CHIP_GAP };
  };
  const placed = [], hidden = [];
  const hits = a => placed.some(o => a.l < o.r && o.l < a.r && a.t < o.b && o.t < a.b);
  routeLabelMarkers.forEach((mk, i) => { if (els[i].classList.contains('is-key')) placed.push(box(mk, els[i])); });
  routeLabelMarkers.forEach((mk, i) => {
    const el = els[i];
    if (el.classList.contains('is-key')) { el.classList.remove('is-crowded'); return; }
    const b = box(mk, el);
    const crowd = hits(b);
    el.classList.toggle('is-crowded', crowd);
    if (crowd) hidden.push(el.dataset.sid); else placed.push(b);
  });
  const key = hidden.join(',');
  if (key !== routeChipHiddenKey) {
    routeChipHiddenKey = key;
    clearTimeout(routeChipLabelTimer);
    routeChipLabelTimer = setTimeout(() => {
      if (map.getLayer('route-highlight-labels')) map.setFilter('route-highlight-labels', ['in', ['get', 'id'], ['literal', hidden]]);
    }, 120);
  }
}
// K10 (6차 ①A8·②5): 다른 모드(떡상·시세·투자 모드·투자분석)로 바꾸면 길찾기 경로를 지운다.
// 예전엔 패널만 바뀌고 경로 선·역 칩이 지도에 남아, 떡상 순위·시세 색과 겹쳐 무엇을 보는지 헷갈렸다.
// 길찾기 패널을 닫으면 ui.js 가 clearRouteHighlight() 를 부른다 — 입력한 출발·도착은 그대로 남는다.
function leaveRouteMode() {
  const rp = document.getElementById('route-panel');
  if (rp && !rp.hidden) rp.hidden = true;
  else if (routeLabelMarkers.length || (map && map.getLayer && map.getLayer('route-casing'))) clearRouteHighlight();
}
window.leaveRouteMode = leaveRouteMode;

function clearRouteHighlight() {
  lastRoute = null;
  syncRouteOthersBtn();
  if (!map) return;
  lastRouteFit = null;
  ['route-highlight-labels', 'route-highlight-walk', 'route-highlight-stations', 'route-highlight-line', 'route-casing'].forEach(id => {
    if (map.getLayer(id)) map.removeLayer(id);
  });
  ['route-highlight', 'route-highlight-labels', 'route-casing', 'route-segments'].forEach(id => {
    if (map.getSource(id)) map.removeSource(id);
  });
  const lg = document.getElementById('route-legend');
  if (lg) lg.remove();
  routeChipHiddenKey = '';
  clearTimeout(routeChipLabelTimer);
  while (routeLabelMarkers.length) {
    const mk = routeLabelMarkers.pop();
    try { mk.remove(); } catch (e) {}
  }
  if (map.getLayer('rail-lines')) map.setPaintProperty('rail-lines', 'line-opacity', 0.9);
  if (map.getLayer('rail-lines-casing')) map.setPaintProperty('rail-lines-casing', 'line-opacity', CASING_OPACITY);
  UNOPENED_LINE_LAYERS.forEach(id => { if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', UNOPENED_OPACITY); });
  if (map.getLayer('rail-lines-unopened-label')) map.setLayoutProperty('rail-lines-unopened-label', 'visibility', 'visible');
  if (map.getLayer('rail-stations')) {
    map.setPaintProperty('rail-stations', 'circle-opacity', 1);
    map.setPaintProperty('rail-stations', 'circle-stroke-opacity', 1);
  }
  if (map.getLayer('station-labels')) map.setPaintProperty('station-labels', 'text-opacity', 1);
  // 배경 지도의 철도 레이어 복구
  try {
    (map.getStyle().layers || []).forEach(l => {
      if (/railway/.test(l.id) && l.id !== 'rail-lines' && l.id !== 'rail-stations') {
        map.setLayoutProperty(l.id, 'visibility', 'visible');
      }
    });
  } catch (e) {}
  // 라벨 필터를 원래(보이는 노선)로 되돌린다
  if (map.getLayer('station-labels') && typeof updateFilters === 'function') updateFilters();
  if (typeof Plan5Layer !== 'undefined' && Plan5Layer.syncDim) Plan5Layer.syncDim();
  if (typeof Plan5Layer !== 'undefined' && Plan5Layer.syncRoute) Plan5Layer.syncRoute(false);
  if (typeof LandLayer !== 'undefined') LandLayer.sync();
}
window.clearRouteHighlight = clearRouteHighlight;
window.highlightRoute = highlightRoute;
window.KR_routeOn = () => !!lastRoute;

/* ---------- 시작 ---------- */
renderThemes();
applyView();
DrawTools.init(map, setStatus);
// 데이터는 지도 타일과 병렬로 받고, 도착하는 즉시 사이드바를 그린다.
// (지도 load 를 기다리면 타일이 느릴 때 첫 화면이 수 초 늦어진다)
const dataPromise = loadData().then(() => {
  metroIds = computeMetroIds();
  // 기본 표시 범위(수도권)만 지도에 남긴다
  visibleLines.clear();
  scopeLines().forEach(f => visibleLines.add(f.properties.id));
  renderLineList();
  const sc = document.getElementById('scope-count');
  if (sc) sc.textContent = scopeLines().length + '개 노선';
  setupRouteFinder();
  // 출구 좌표는 부동산 거리 계산의 기준점이다(역 중심점은 최대 300m 틀린다).
  // 역 데이터와 함께 받아 두되, 실패해도 앱은 계속 돈다 — 출구가 없으면
  // StationExits 가 조용히 역 중심점으로 물러난다.
  //
  // 두 개를 다 받는다. 예전엔 여기서 return 으로 빠져나가서 아래 시세 로드가
  // 아예 실행되지 않았다 — 시세 섹션이 영원히 안 떴다. 병렬로 띄우고 둘 다 기다린다.
  const extra = [];
  // 출구(exits.geojson, 약 729KB)는 첫 화면에서 받지 않는다 (IMPL12 건 4). 지도에는 줌 16부터 그리고,
  // 거리 기준점으로는 역 상세·투자분석·역세권을 열 때 쓴다 → loadExits() 가 그때 한 번 받는다.
  // 시세·단지·도심 접근성·공급은 역 상세와 투자분석에서만 쓴다 → loadDetailData() 가 필요할 때 받는다.
  // 환승 도보 시간은 없어도 길찾기가 된다(기본 4분). 조용히 실패하고 넘어간다.
  extra.push(fetch('data/transfer-times.json')
    .then(r => r.ok ? r.json() : null)
    .then(doc => { if (doc) RouteFinder.loadTransfers(doc); })
    .catch(() => null));
  // 출근 시간 배차(역별·방향별, 공식 시간표) — 길찾기 환승 기다림·드문 열차(청량리 수인분당 등)에 쓴다 (11-15).
  // 예전엔 '배차 넣기' 스위치를 켤 때만 받아, 길찾기는 노선별 대략값으로 계산했다. 못 받으면 대략값으로 계속 간다
  extra.push(window.KR_ensureHeadways().catch(() => null));
  // 신분당선·GTX-A·공항철도 별도 운임표 (감사 N1~N3). 못 받아도 route-compare.js 의 같은 기본값으로 계산된다
  if (typeof RouteCompare !== 'undefined' && RouteCompare.loadSpecialFares) {
    extra.push(fetch('data/fares-special.json').then(r => r.ok ? r.json() : null)
      .then(doc => { if (doc) RouteCompare.loadSpecialFares(doc); }).catch(() => null));
  }
  // KTX 공식 운임표(2026-09-01, 약 15KB). 없거나 실패하면 KTX 요금은 모두 '추정'으로 표시된다.
  if (typeof RouteCompare !== 'undefined' && RouteCompare.loadKtxFares) {
    extra.push(fetch('data/ktx-fares.json')
      .then(r => r.ok ? r.json() : null)
      .then(doc => { if (doc) RouteCompare.loadKtxFares(doc); })
      .catch(() => null));
  }
  return Promise.all(extra);
});

/* 역 상세·투자분석 전용 데이터 — 첫 화면에서 받지 않는다.
 * 시세(431KB)·단지(1.3MB)·도심 접근성(88KB)·공급(277KB)은 역을 열거나 투자분석을 켜기 전에는
 * 아무 데도 쓰이지 않는데, 예전에는 첫 로딩에 함께 받았다(시세는 지도 준비까지 막았다).
 * 처음 필요해질 때 한 번만 받는다. 받는 동안·실패 시 동작은 예전과 같다:
 * 해당 절 없이 패널을 먼저 띄우고, 도착하면 열린 패널을 다시 그린다. 실패하면 그 절을 조용히 건너뛴다. */
let detailDataRequested = false;
// 출구 자료 — 필요해질 때 한 번만 받는다. 도착하면 출구 레이어를 만들고 열린 패널·결과를 다시 그린다.
// 그 전에는 각 모듈이 지금처럼 역 중심점으로 물러난다 (StationExits 가 준비 전이면 중심점).
let exitsRequested = false;
const EXITS_PRELOAD_ZOOM = 15.5;   // 줌 16(출구 표시 시작) 직전에 받기 시작해 16에서 바로 보이게
function loadExits() {
  if (exitsRequested || typeof StationExits === 'undefined') return;
  exitsRequested = true;
  watchData('출구 위치', StationExits.load('data/exits.geojson')).then(ok => {
    if (ok === false) return;
    addExitLayers();
    if (typeof StationArea !== 'undefined' && StationArea.isOn && StationArea.isOn()) StationArea.refresh();
    if (typeof StationDetail !== 'undefined') StationDetail.refresh();
    if (typeof InvestAnalyzer !== 'undefined' && InvestAnalyzer.refresh) InvestAnalyzer.refresh();
  }).catch(() => null);
}
window.KR_loadExits = loadExits;   // station-area.js 가 역세권을 켤 때 부른다
window.KR_regionOf = id => regionOf.get(id) || '';
// 처음 안내 카드(js/guide.js)의 '우리 동네 역' → 지도 이동 + 역 상세 (검색에서 고른 것과 같게)
window.KR_loadDetailData = () => loadDetailData({ prefetch: true });   // 같은 카드 — 입력칸을 누르면 시간 자료(access.json)를 미리 받는다
window.KR_openStationById = id => { const f = stationById(id); if (f) pickSearchHit(f); return !!f; };   // commute.js — 동명역 지역 표시

// 투자 모드(js/mode.js) — 꺼져 있으면 시세·단지·공급을 받지 않는다(철도만 보는 사람은 약 2MB 절약).
// 도심 접근성(access.json)은 소요시간 = 철도 정보라 모드와 상관없이 받는다.
// KR_MODE 가 없으면(모듈을 못 불러옴) 예전 동작(전부 보임)으로 물러난다.
const investOn = () => typeof KR_MODE === 'undefined' || KR_MODE.isInvest();
let investDataRequested = false;
let priceDataP = null;
function detailRedraw(ok) {
  if (ok === false) return;
  if (typeof StationDetail !== 'undefined') StationDetail.refresh();
  if (typeof InvestAnalyzer !== 'undefined' && InvestAnalyzer.refresh) InvestAnalyzer.refresh();
}
// 시세 요약(station-price.json)만 받는다 — 투자 모드와 무관하게 퀴즈 예산 계산에서도 쓴다(투자 모드는 켜지 않는다).
function loadPriceData() {
  if (typeof StationPrice === 'undefined') return Promise.resolve(false);
  if (StationPrice.isReady()) return Promise.resolve(true);
  if (!priceDataP) {
    priceDataP = watchData('주변 시세', StationPrice.load('data/station-price.json')).then(ok => {
      detailRedraw(ok);
      return ok !== false && StationPrice.isReady();
    });
  }
  return priceDataP;
}
window.KR_loadPriceData = loadPriceData;
function loadInvestData() {
  if (investDataRequested || !investOn()) return;
  investDataRequested = true;
  if (typeof StationPrice !== 'undefined') {
    loadPriceData();
    watchData('단지 정보', StationPrice.loadComplexes('data/station-complex.json')).then(detailRedraw);
  }
  if (typeof StationDev !== 'undefined') watchData('입주 예정 세대', StationDev.load('data/station-dev.json')).then(detailRedraw);
  if (typeof StationMarket !== 'undefined') watchData('실거래 7종', StationMarket.load('data/station-market.json')).then(detailRedraw);   // 실거래 7종 (2026-11-09)
  if (typeof StationJeonse !== 'undefined') watchData('전세가율', StationJeonse.load('data/station-jeonse.json')).then(detailRedraw);   // 전세가율 — 같은 집끼리 짝 (2026-11-11)
  if (typeof StationTrend !== 'undefined') watchData('가격 흐름', StationTrend.load('data/station-trend.json')).then(detailRedraw);   // 가격 흐름 2023~ 반기 (G2, 2026-11-13)
}
function loadDetailData(opts) {
  // 쉬는 동안 미리 받기(prefetch)에서는 출구까지 받지 않는다 — 역을 열거나 분석을 켤 때만
  if (!(opts && opts.prefetch)) loadExits();
  loadInvestData();   // 투자 모드일 때만, 한 번만
  if (detailDataRequested) return;
  detailDataRequested = true;
  if (typeof StationAccess !== 'undefined') watchData('도심 접근성', StationAccess.load('data/access.json')).then(detailRedraw);
  if (typeof StationAccess !== 'undefined' && StationAccess.loadRanks) watchData('역 순위', StationAccess.loadRanks('data/rank-station.json')).then(detailRedraw);   // 홈 카드·떡상 패널과 같은 순위 (data/build_rank.js)
  if (typeof MinuteValue !== 'undefined' && MinuteValue.load) watchData('1분의 값', MinuteValue.load('data/minute-value.json')).then(detailRedraw);
}
// 역 상세 패널이 처음 열릴 때 (지도 load 전에 검색으로 여는 경우도 포함)
if (typeof StationDetail !== 'undefined') StationDetail.beforeShow = loadDetailData;
// 첫 화면이 다 뜬 뒤 쉬는 동안 미리 받기 (IMPL10) — 지도 준비(dataReady) 뒤 첫 렌더가 끝나고(idle),
// 브라우저가 한가할 때(requestIdleCallback, 없으면 2초 뒤) loadDetailData() 를 부른다.
// 이미 받았거나 받는 중이면 loadDetailData() 가 그냥 돌아온다(한 번만 받기). 그 전에 역을 열면 즉시 받기 그대로.
function prefetchDetailData() {
  const go = () => loadDetailData({ prefetch: true });
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(go, { timeout: 5000 });
  else setTimeout(go, 2000);
}
function buildRouteGraphIdle() {
  const go = () => { if (RouteFinder.ensureGraph) RouteFinder.ensureGraph(); };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(go, { timeout: 3000 });
  else setTimeout(go, 1000);
}
let firstReadyDone = false;
Promise.all([styleReadyP, dataPromise]).then(() => {
  if (firstReadyDone) return;   // 한 번만
  firstReadyDone = true;
  dataReady = true;
  map.once('idle', prefetchDetailData);   // 첫 화면 준비를 방해하지 않게 준비 완료 뒤에만
  map.once('idle', buildRouteGraphIdle);   // I9: 길찾기 그래프도 첫 화면 뒤 쉬는 시간에
  // 처음 온 사람 안내 (js/guide.js) — 지도가 다 뜬 뒤 한 번
  map.once('idle', () => { if (typeof Guide !== 'undefined') Guide.show(); });
  addDataLayers(); updateFilters();
  addExitLayers();
  // 출구 표시 줌에 가까워지면 출구 자료를 받는다 (첫 화면이 이미 그 줌이면 바로)
  const exitsByZoom = () => { if (map.getZoom() >= EXITS_PRELOAD_ZOOM) loadExits(); };
  map.on('zoomend', exitsByZoom); exitsByZoom();
  DrawTools.setStations(STATIONS);
  DrawTools.refreshMyLines(); DrawTools.renderMyLineList();
  DrawTools.refreshMemos();
  loadFavorites(); renderFavorites();
  // 새 모듈 초기화
  if (typeof DiagramMode !== 'undefined') {
    DiagramMode.init(map, LINES, STATIONS);
    // 노선도 카드의 출발·도착 — 역 상세 패널과 같은 경로(역 ID 로 지정 → 길찾기 패널 열기)
    DiagramMode.onAction = (action, stationName, stationId) => {
      if (action === 'from' || action === 'to') routeFromStation(stationName, action, stationId);
      else if (action === 'info') {
        const s = (stationId && STATIONS.find(x => x.properties.id === stationId)) || STATIONS.find(x => x.properties.name_ko === stationName);
        if (!s) return;
        map.easeTo({ center: s.geometry.coordinates, zoom: Math.max(map.getZoom(), 13) });
        showStation(s);
      }
    };
  }
  if (typeof StationDetail !== 'undefined') {
    StationDetail.init(map, LINES, STATIONS);
    // 역 상세 패널의 액션 버튼 연동
    StationDetail.onAction = (action, stationName, stationId) => {
      if (action === 'from' || action === 'to') {
        routeFromStation(stationName, action, stationId);
      } else if (action === 'fav') {
        toggleFavStation(stationName, stationId);
      }
    };
  }
  if (typeof LineCompare !== 'undefined') LineCompare.init(LINES, STATIONS);
  if (typeof RailStats !== 'undefined') RailStats.init(LINES, STATIONS);
  if (typeof RailTimeline !== 'undefined') {
    RailTimeline.init(LINES, STATIONS);
    RailTimeline.onSelect = (lineId) => highlightLine(lineId);
  }
  if (typeof RouteCompare !== 'undefined') RouteCompare.init(RouteFinder, STATIONS, LINES);
  if (typeof InvestAnalyzer !== 'undefined') InvestAnalyzer.init(map, STATIONS, LINES);
  if (typeof CoverageMap !== 'undefined') CoverageMap.init(map, STATIONS, LINES);
  if (typeof CommuteMap !== 'undefined') CommuteMap.init(map, STATIONS);
  if (typeof StationPriceLayer !== 'undefined' && StationPriceLayer.initLayer) StationPriceLayer.initLayer(map, STATIONS);
  if (typeof StationJeonse !== 'undefined' && StationJeonse.initLayer) StationJeonse.initLayer(map, STATIONS);   // 전세가율 색칠 레이어
  if (typeof StationRocket !== 'undefined') StationRocket.init(map, STATIONS);   // 떡상 지도 레이어 (rank.json, 켤 때 받음)
  if (typeof RocketPanel !== 'undefined' && RocketPanel.init) RocketPanel.init(map, STATIONS);
  if (typeof MarketMap !== 'undefined' && MarketMap.init) MarketMap.init();
  if (typeof StationQuiz !== 'undefined' && StationQuiz.init) StationQuiz.init();
  if (typeof HomeCards !== 'undefined' && HomeCards.init) HomeCards.init();   
  if (typeof ActiveLayers !== 'undefined' && ActiveLayers.init) ActiveLayers.init();   // 지도 위 '켜진 분석' 표시 (68점 감사 12번)   // 사이드바 TOP 3·커뮤니티 (한가할 때 받음)   // 나에게 맞는 역 찾기 (질문 4개, ?quiz=1 결과 주소)   // RAIL MARKET MAP 역 타일 (?market=1 이면 바로 연다, 2026-11-13)   // 지도 안 떡상 패널 (?rocket=1 이면 바로 연다)
  if (typeof StationArea !== 'undefined') { StationArea.init(map, STATIONS); StationArea.setLines([...visibleLines]); }
  if (typeof Plan5Layer !== 'undefined' && Plan5Layer.init) {
    const baseOpacities = { 'rail-lines': 0.9, 'rail-lines-casing': CASING_OPACITY };
    UNOPENED_LINE_LAYERS.forEach(id => { baseOpacities[id] = UNOPENED_OPACITY; });
    Plan5Layer.init(map, { baseOpacities });
    if (typeof LandLayer !== 'undefined') LandLayer.init(map, { base: baseOpacities });   // 큰길·용도지역·중심지·정비구역 (v399, 켤 때 받음)
  }
  if (!focusLineFromUrl()) { restoreViewFromUrl(); restoreFromUrl(); }
}).catch(e => { console.error('첫 화면 준비 실패', e); setStatus('지도 자료를 불러오지 못했습니다. 새로고침해 주세요.'); });
// 베이스맵 교체(setStyle) 시 커스텀 레이어가 날아가므로 복원
// styleReady=true 는 style.load 경로. 이 시점엔 스타일 JSON 이 적용돼 addLayer 가
// 가능하지만, 타일·스프라이트가 덜 와서 isStyleLoaded() 는 아직 false 다 (실측).
// 그래서 style.load 에서는 isStyleLoaded 검사를 건너뛴다.
function restoreCustomLayers(styleReady) {
  if (dataReady && (styleReady === true || map.isStyleLoaded()) && !map.getSource('lines')) {
    addDataLayers(); updateFilters(); DrawTools.restyle();
    addExitLayers();
    if (typeof StationArea !== 'undefined') StationArea.restore();
    if (typeof StationPriceLayer !== 'undefined' && StationPriceLayer.restore) StationPriceLayer.restore();
    if (typeof StationJeonse !== 'undefined' && StationJeonse.restore) StationJeonse.restore();
    if (typeof StationRocket !== 'undefined') StationRocket.restore();
    if (typeof Plan5Layer !== 'undefined' && Plan5Layer.restore) Plan5Layer.restore();
    if (typeof LandLayer !== 'undefined') LandLayer.restore();
    // K10: 배경(일반·위성·흑백)·테마를 바꾸면 경로 선은 스타일과 함께 사라지고 역 칩만 남던 것 → 경로를 다시 그린다
    if (lastRoute) { const r = lastRoute; highlightRoute(r.path, r.legs, { keepView: true }); }
  }
}
map.on('style.load', () => restoreCustomLayers(true));
// 배경 지도(OpenFreeMap) 지명은 '영문 + 현지어'(Seoul 서울특별시)라 영어가 먼저 보였다 — 한국어 이름만, 없으면 현지어·영문 순으로.
// 우리 레이어(역 이름 name_ko 등)는 건드리지 않는다: 배경 지도의 name:latin / name:nonlatin 을 쓰는 글자 레이어만 바꾼다. (2026-11-13)
function koreanBasemapLabels() {
  const st = map.getStyle && map.getStyle();
  if (!st || !st.layers) return;
  const KO = ['coalesce', ['get', 'name:ko'], ['get', 'name:nonlatin'], ['get', 'name'], ['get', 'name:latin']];
  st.layers.forEach(l => {
    if (l.type !== 'symbol' || !l.layout || !l.layout['text-field']) return;
    const tf = JSON.stringify(l.layout['text-field']);
    if (!/name:(latin|nonlatin)|\{name/.test(tf) || /name_ko/.test(tf)) return;
    try { map.setLayoutProperty(l.id, 'text-field', KO); } catch (e) { /* 그 레이어만 건너뜀 */ }
  });
}
map.on('style.load', koreanBasemapLabels);
// K11: 배경 스타일(positron)의 도로 번호 방패 필터 ['<=', ['get','ref_length'], 6] 가 번호 없는 도로(null)에서
// "Expected value to be of type number, but found null" 경고를 타일마다 쏟는다 → 숫자 비교 안의 ['get', X] 를
// 값이 없으면 비교가 '거짓'이 되는 숫자로 감싼다 (<·<= 는 아주 큰 수, >·>= 는 아주 작은 수). 결과 표시는 같다.
function guardNumericFilter(f) {
  if (!Array.isArray(f)) return f;
  const op = f[0];
  if (['<', '<=', '>', '>='].includes(op) && f.length === 3 && Array.isArray(f[1]) && f[1][0] === 'get' && f[1].length === 2 && typeof f[2] === 'number') {
    return [op, ['coalesce', f[1], op[0] === '<' ? 1e9 : -1e9], f[2]];
  }
  return f.map(guardNumericFilter);
}
function guardBasemapFilters() {
  const st = map.getStyle && map.getStyle();
  if (!st || !st.layers) return;
  st.layers.forEach(l => {
    if (!l.filter || l.source !== 'openmaptiles') return;
    const t = JSON.stringify(l.filter);
    if (!/"(<|<=|>|>=)",\["get"/.test(t)) return;
    try { map.setFilter(l.id, guardNumericFilter(l.filter)); } catch (e) { /* 그 레이어만 건너뜀 */ }
  });
}
map.on('style.load', guardBasemapFilters);
// 흑백 배경 (K8): style.load 때(우리 레이어를 다시 얹기 전이라 지금 있는 레이어 = 배경 스타일) 색 칠 속성만 회색으로.
// 문자열 색만 바꾸고 식(expression)은 그대로 — positron 은 65개 중 63개가 문자열.
function grayOf(c) {
  c = String(c).trim();
  const hs = /^(hsla?)\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*(,\s*[\d.]+\s*)?\)$/i.exec(c);
  if (hs) return `${hs[1]}(${hs[2]},0%,${hs[4]}%${hs[5] || ''})`;   // 채도만 0
  let r, g, b, a = null;
  const hx = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (hx) { const h = hx[1].length === 3 ? hx[1].split('').map(x => x + x).join('') : hx[1]; r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16); }
  else {
    const n = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c);
    if (!n) return null;
    r = +n[1]; g = +n[2]; b = +n[3]; if (n[4] != null) a = +n[4];
  }
  const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  return a == null ? `rgb(${y},${y},${y})` : `rgba(${y},${y},${y},${a})`;
}
function grayBasemap() {
  if (modeFromHash() !== 'gray') return;
  const st = map.getStyle && map.getStyle();
  if (!st || !st.layers) return;
  st.layers.forEach(l => {
    // 배경 스타일 레이어만 (배경색 + OpenFreeMap 타일 출처) — style.load 에서 우리 노선 레이어가 먼저 다시 얹히므로 출처로 가린다
    if (l.type !== 'background' && l.source !== 'openmaptiles' && l.source !== 'ne2_shaded') return;
    Object.keys(l.paint || {}).forEach(k => {
      if (!/color$/.test(k) || typeof l.paint[k] !== 'string') return;
      const gcol = grayOf(l.paint[k]);
      if (gcol) try { map.setPaintProperty(l.id, k, gcol); } catch (e) { /* 그 속성만 건너뜀 */ }
    });
  });
}
map.on('style.load', grayBasemap);
map.on('styledata', restoreCustomLayers); // 동일 스타일 재적용 등 style.load 미발화 대비 안전망

/* ---------- 노선 하이라이트 ---------- */
function highlightLine(lineId) {
  if (!map.getSource('line-highlight')) return;
  if (!lineId) {
    map.getSource('line-highlight').setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  const f = LINES.find(l => l.properties.id === lineId);
  if (f) map.getSource('line-highlight').setData({ type: 'FeatureCollection', features: [f] });
}

/* ---------- 내 위치 ---------- */
function myLocationData() {
  return { type: 'FeatureCollection', features: lastLocation ? [{
    type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: lastLocation }
  }] : [] };
}
document.getElementById('locate-btn').addEventListener('click', () => {
  if (!navigator.geolocation) { setStatus('위치 정보를 지원하지 않는 브라우저입니다.'); return; }
  setStatus('위치 확인 중…');
  navigator.geolocation.getCurrentPosition(pos => {
    const lng = pos.coords.longitude, lat = pos.coords.latitude;
    // 내 위치 표시
    lastLocation = [lng, lat];
    if (map.getSource('my-location')) map.getSource('my-location').setData(myLocationData());
    // 가장 가까운 역 찾기
    let best = null, bestD = Infinity;
    const R = Math.PI / 180;
    STATIONS.forEach(s => {
      const [slng, slat] = s.geometry.coordinates;
      const dLat = (slat - lat) * R, dLon = (slng - lng) * R;
      const h = Math.sin(dLat/2)**2 + Math.cos(lat*R)*Math.cos(slat*R)*Math.sin(dLon/2)**2;
      const d = 6371 * 2 * Math.asin(Math.sqrt(h));
      if (d < bestD) { bestD = d; best = s; }
    });
    map.flyTo({ center: [lng, lat], zoom: 14, duration: 1000 });
    if (best) {
      const nm = best.properties.name_ko;
      const lns = (best.properties.lines || []).map(lid => LineStatus.name(lid, lineNameOf.get(lid))).join('·');
      setStatus(`내 위치: 가장 가까운 역은 ${nm} (${bestD.toFixed(1)}km${lns ? ' · ' + lns : ''})`);
    } else setStatus('내 위치로 이동했습니다.');
  }, err => {
    setStatus('위치를 가져올 수 없습니다: ' + (err.message || '권한 거부'));
  }, { enableHighAccuracy: true, timeout: 10000 });
});

/* ---------- 즐겨찾기 ---------- */
const FAV_KEY = 'kr-rail-map-favorites-v1';
let favorites = { stations: [], routes: [] };
function loadFavorites() {
  try { favorites = JSON.parse(localStorage.getItem(FAV_KEY) || '{"stations":[],"routes":[]}'); } catch {}
  if (!favorites.stations) favorites.stations = [];
  if (!favorites.routes) favorites.routes = [];
  // 역 즐겨찾기는 { name, id } 로 저장한다 (경로 즐겨찾기의 fromId/toId 와 같은 방식).
  // 옛 저장분은 이름 문자열이다. 이름이 하나뿐인 역이면 그 역 ID 로 바꿔 읽고,
  // 동명역 이름(어느 역인지 모름)은 문자열 그대로 둔다 — 깨지지 않게, 추측하지 않게.
  favorites.stations = favorites.stations.map(e => {
    if (typeof e !== 'string') return e;
    const same = STATIONS.filter(s => s.properties.name_ko === e);
    return same.length === 1 ? { name: e, id: same[0].properties.id } : e;
  });
}
function saveFavorites() {
  try { localStorage.setItem(FAV_KEY, JSON.stringify(favorites)); } catch {}
}
// 항목이 그 역인가: ID 가 있는 항목은 ID 로, 옛 이름 문자열은 이름으로 (그 이름의 어느 역이든)
function favMatches(e, name, id) {
  if (typeof e === 'string') return e === name;
  return id ? e.id === id : e.name === name;
}
function isFavStation(name, id) { return favorites.stations.some(e => favMatches(e, name, id)); }
function toggleFavStation(name, id) {
  const i = favorites.stations.findIndex(e => favMatches(e, name, id));
  if (i >= 0) favorites.stations.splice(i, 1);
  else favorites.stations.push(id ? { name, id } : name);
  saveFavorites(); renderFavorites();
}
function renderFavorites() {
  const box = document.getElementById('fav-list');
  if (!box) return;
  box.innerHTML = '';
  if (favorites.stations.length) {
    const h = document.createElement('div'); h.className = 'panel-head'; h.textContent = '즐겨찾는 역';
    box.appendChild(h);
    const nameCount = {};
    STATIONS.forEach(x => { nameCount[x.properties.name_ko] = (nameCount[x.properties.name_ko] || 0) + 1; });
    favorites.stations.forEach(e => {
      const name = typeof e === 'string' ? e : e.name;
      const byId = typeof e === 'string' ? null : stationById(e.id);
      const div = document.createElement('div'); div.className = 'fav-item';
      // 동명역은 지역(있으면)이나 노선으로 구분해 보인다
      div.textContent = byId && nameCount[name] > 1
        ? name + ' · ' + (regionOf.get(byId.properties.id) || stationLinesLabel(byId))
        : name;
      if (byId) div.dataset.sid = byId.properties.id;
      div.onclick = () => {
        const s = byId || STATIONS.find(x => x.properties.name_ko === name);
        if (s) {
          map.flyTo({ center: s.geometry.coordinates, zoom: 14 });
          showStation(s, { lng: s.geometry.coordinates[0], lat: s.geometry.coordinates[1] });
        }
      };
      const del = document.createElement('button'); del.innerHTML = Icons.svg('close'); del.setAttribute('aria-label', '삭제'); del.className = 'memo-del';
      del.onclick = (ev) => { ev.stopPropagation(); const i = favorites.stations.indexOf(e); if (i >= 0) favorites.stations.splice(i, 1); saveFavorites(); renderFavorites(); };
      div.appendChild(del); box.appendChild(div);
    });
  }
  if (favorites.routes.length) {
    const h = document.createElement('div'); h.className = 'panel-head'; h.textContent = '저장된 경로';
    box.appendChild(h);
    favorites.routes.forEach((r, i) => {
      const div = document.createElement('div'); div.className = 'fav-item';
      div.textContent = `${r.from} → ${r.to}`;
      div.onclick = () => {
        document.getElementById('route-panel').hidden = false;
        setRouteStation(document.getElementById('route-from'), stationById(r.fromId) || r.from);
        setRouteStation(document.getElementById('route-to'), stationById(r.toId) || r.to);
        document.getElementById('route-go').click();
      };
      const del = document.createElement('button'); del.innerHTML = Icons.svg('close'); del.setAttribute('aria-label', '삭제'); del.className = 'memo-del';
      del.onclick = (e) => { e.stopPropagation(); favorites.routes.splice(i, 1); saveFavorites(); renderFavorites(); };
      div.appendChild(del); box.appendChild(div);
    });
  }
  if (!favorites.stations.length && !favorites.routes.length) {
    box.innerHTML = '<p class="empty">역 팝업의 ' + Icons.svg('star') + ' 버튼으로 즐겨찾기를 추가하세요</p>';
  } else {
    // 클라우드 보관으로 오해하지 않게 (68점 감사 17번, 2026-11-13) — localStorage 라 다른 기기·브라우저에선 안 보인다
    const note = document.createElement('p'); note.className = 'empty fav-where';
    note.textContent = '이 브라우저에만 저장됩니다 — 다른 기기·브라우저에서는 보이지 않아요';
    box.appendChild(note);
  }
}

/* ---------- 역 클릭 팝업: 출발지/도착지 지정 ---------- */
let stationPopup = null;
function closeStationPopup() {
  if (stationPopup) { stationPopup.remove(); stationPopup = null; }
}
// 역을 골랐을 때 여는 화면.
// 예전에는 지도 위 작은 팝업만 띄웠는데, 팝업에는 노선 이름만 있고
// 인접역·출구·환승 정보가 없었다. 그걸 다 담은 역 상세 패널이 따로 있는데
// **아무도 그 패널을 열어주지 않아서** 한 번도 화면에 나온 적이 없었다.
// 이제 선택은 패널로 통일하고, 패널 모듈을 못 불러왔을 때만 팝업으로 물러난다.
function showStation(feature, lngLat) {
  rememberStation(feature);
  if (window.KRTrack) KRTrack('역 상세', { 역: feature.properties.name_ko });   // 어떤 역을 많이 보나 (js/track.js)
  closeStationPopup();
  // 겹침 규칙 ③: 역 정보를 열면 처음 안내 카드는 닫는다 — 1280 에서 지도 가운데에 그대로 떠 있던 것(로컬 검사 v344 작은 것 5, 12-04)
  if (window.Guide && document.getElementById('guide-card')) window.Guide.close();
  if (window.UI && UI.isMobile && UI.isMobile() && document.body.classList.contains('drawer-open') && UI.closeDrawer) UI.closeDrawer();
  if (typeof StationDetail !== 'undefined' && StationDetail.show) {
    StationDetail.show(feature);
    if (window.UI && UI.isMobile && UI.isMobile() && feature && feature.geometry && Array.isArray(feature.geometry.coordinates)) {
      try { map.easeTo({ center: feature.geometry.coordinates, offset: [0, mobileDetailOffsetY(false)], duration: 350 }); } catch (e) {}
    }
    return;
  }
  openStationPopup(feature, lngLat);
}

// 지도에서 역을 누르면 뜨는 말풍선: [출발] [도착] [역 정보].
// 입력칸에 치지 않고 지도만으로 출발·도착을 정한다. [역 정보]는 역 상세 패널을 그대로 연다.
// 말풍선은 역에 붙어 지도를 따라 움직이고, 역이 화면 밖으로 나가면 닫힌다.
function openStationPopup(feature) {
  closeStationPopup();
  if (typeof Plan5Layer !== 'undefined' && Plan5Layer.closePopup) Plan5Layer.closePopup();
  const p = feature.properties;
  const orig = STATIONS.find(s => s.properties.id === p.id);
  if (!orig) return;
  const sname = orig.properties.name_ko;
  const lineIds = orig.properties.lines || [];
  const lineHtml = lineIds.length ? lineIds.map(lid => {
    const ln = LINES.find(l => l.properties.id === lid);
    const nm = LineStatus.name(lid, lineNameOf.get(lid));
    const col = ln ? (ln.properties.color || '#888') : '#888';
    const st = ln && (ln.properties.status || 'open') !== 'open' ? ' (' + LineStatus.word(ln.properties.status) + ')' : '';
    return `<span class="st-line"><span class="dot" style="background:${col}"></span>${nm}${st}</span>`;
  }).join('') : '노선 정보 없음';
  // 로컬 v379 B1: 통근권이 켜져 있으면 그 역에서 목적지까지 분(목록이 150역에서 접혀도 어느 역이든 볼 수 있게)
  const cmv = typeof CommuteMap !== 'undefined' && CommuteMap.minOf ? CommuteMap.minOf(p.id) : null;
  const cmLine = cmv ? '<div class="st-cm">' + cmv.dest.replace(/[<>&]/g, '') + (cmv.both ? ' 둘 다 ' : '까지 ') + '<b>' + cmv.min + '분</b>' + (cmv.both ? ' <small>(긴 쪽)</small>' : '') + '</div>' : '';
  const el = document.createElement('div');
  el.className = 'st-popup';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', sname + ' — 출발·도착 고르기');
  el.innerHTML =
    '<div class="st-name">' + sname + '</div>' +
    '<div class="st-lines">' + lineHtml + '</div>' +
    (LineStatus.posNote(orig.properties) ? '<div class="st-est">' + LineStatus.posNote(orig.properties) + '</div>' : '') +
    cmLine +
    '<div class="st-btns">' +
      '<button type="button" class="st-from" data-act="from">' + Icons.svg('depart') + '<span>출발</span></button>' +
      '<button type="button" class="st-to" data-act="to">' + Icons.svg('flag') + '<span>도착</span></button>' +
      '<button type="button" class="st-info" data-act="info"><span>역 정보</span></button>' +
    '</div>';
  // 말풍선 버튼 누르기가 지도까지 가면, 바로 이어 역을 누를 때 '두 번 누르기 확대'로 잡혀 말풍선이 안 뜬다
  ['touchstart', 'touchend', 'mousedown', 'pointerdown', 'dblclick'].forEach(t => el.addEventListener(t, ev => ev.stopPropagation()));
  el.querySelectorAll('button').forEach(b => {
    b.addEventListener('click', ev => {
      ev.stopPropagation();
      const act = b.dataset.act;
      closeStationPopup();
      if (act === 'info') { showStation(orig, { lng: orig.geometry.coordinates[0], lat: orig.geometry.coordinates[1] }); return; }
      routeFromStation(sname, act, orig.properties.id, { viaMap: true });
    });
  });
  const ll = orig.geometry.coordinates;
  const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: true, maxWidth: 'none', offset: 14, className: 'st-pop' })
    .setLngLat(ll).setDOMContent(el).addTo(map);
  // 지도 위에 겹친 패널·탭 바·검색 칸·확대 단추에 가리지 않는 방향을 고른다 (지도 라이브러리의 자동 방향은 지도 테두리만 본다)
  const pe = pop.getElement();
  const pc = pe.querySelector('.maplibregl-popup-content');
  const ctrlEl = document.querySelector('.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group');
  const ctrlBox = ctrlEl ? ctrlEl.getBoundingClientRect() : null;
  const hitsCtrl = r => !!(ctrlBox && ctrlBox.width > 0 && ctrlBox.height > 0 &&
    r.left < ctrlBox.right + 4 && r.right > ctrlBox.left - 4 &&
    r.top < ctrlBox.bottom + 4 && r.bottom > ctrlBox.top - 4);
  // 점수: 화면 안에 다 들어오면 10, 다른 요소에 안 가린 모서리 수(0~4), +/− 단추와 안 겹치면 +1, 단추가 다 눌리면 +4 (최대 19)
  const seen = () => {
    const box = pe.getBoundingClientRect(), cb = pc.getBoundingClientRect();
    const n = [[cb.left + 8, cb.top + 8], [cb.right - 8, cb.top + 8], [cb.left + 8, cb.bottom - 8], [cb.right - 8, cb.bottom - 8]]
      .filter(([x, y]) => { const t = document.elementFromPoint(x, y); return t && pe.contains(t); }).length;
    const inside = box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
    // 단추 가운데가 다 눌리나 — 폰에서 길찾기 시트가 올라온 뒤 말풍선이 시트 밑으로 가 [도착]이 안 눌리던 것(12-03 R-96 360px)
    const btnOK = [...pe.querySelectorAll('button')].every(bt => {
      const r = bt.getBoundingClientRect(); if (!r.width) return true;
      const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && pe.contains(t);
    });
    return (inside ? 10 : 0) + n + (hitsCtrl(cb) ? 0 : 1) + (btnOK ? 4 : 0);
  };
  // 역 이름 가운데가 보이나 — 점수가 같을 때만 가르는 덤(기준선 10·19 는 그대로). 폰 '새 버전' 띠가 이름만 덮던 것(로컬 검사 v344 작은 것 2, 12-04)
  const nameOK = () => {
    const nm = pe.querySelector('.st-name'); if (!nm) return true;
    const r = nm.getBoundingClientRect(); if (!r.width) return true;
    const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && pe.contains(t);
  };
  let best = { anchor: undefined, n: seen(), name: nameOK() };
  if (best.n < 19 || !best.name) {
    for (const anchor of ['bottom', 'top', 'left', 'right', 'bottom-left', 'bottom-right', 'top-left', 'top-right']) {
      pop.options.anchor = anchor; pop.setLngLat(ll);
      const n = seen(), name = nameOK();
      if (n > best.n || (n === best.n && name && !best.name)) best = { anchor, n, name };
      if (n === 19 && name) break;
    }
    pop.options.anchor = best.anchor; pop.setLngLat(ll);
  }
  // 폰에서 역이 화면 맨 위(검색줄·새 버전 띠 밑)라 어느 방향도 이름이 가리면: 지도를 내려 역을 띠 아래로, 말풍선은 아래로 (v345 혜화)
  if (!best.name && window.UI && UI.isMobile && UI.isMobile()) {
    const ut = document.getElementById('update-toast');
    const utr = ut && getComputedStyle(ut).visibility !== 'hidden' && ut.getClientRects().length ? ut.getBoundingClientRect() : null;   // 띠는 position:fixed 라 offsetParent 가 늘 null
    const topSafe = Math.max(mobileTopBarHeight(), utr ? Math.ceil(utr.bottom) : 0) + 8;
    const pt = map.project(ll);
    if (pt.y < topSafe + 40) {
      const before = best, dy = pt.y - (topSafe + 40);
      map.panBy([0, dy], { animate: false });
      let got = null;
      for (const anchor of ['top', 'top-left', 'top-right', 'left', 'right', 'bottom', 'bottom-left', 'bottom-right']) {
        pop.options.anchor = anchor; pop.setLngLat(ll);
        const n = seen(), name = nameOK();
        if (name && (!got || n > got.n)) got = { anchor, n, name };
        if (got && got.n === 19) break;
      }
      if (got && got.n >= Math.min(before.n, 10)) best = got;
      else { map.panBy([0, -dy], { animate: false }); best = before; }
      pop.options.anchor = best.anchor; pop.setLngLat(ll);
    }
  }
  // 폰에서 길찾기 시트가 올라와 어느 방향도 단추가 다 안 눌리면: 지도를 밀어 역을 시트 위 빈 곳 아래쪽에 두고 말풍선은 위로 (12-03 R-96 360px)
  let vLock = false; // 위아래 방향이 이미 정해졌나 — 시트 때문에 'bottom'으로 정했으면 옆으로 밀 때도 뒤집지 않는다 (v339)
  if (best.n < 19 && window.UI && UI.isMobile && UI.isMobile()) {
    const rpEl = document.getElementById('route-panel');
    const rr = rpEl && !rpEl.hidden ? rpEl.getBoundingClientRect() : null;
    if (rr && rr.height > 0 && rr.top < window.innerHeight) {
      pop.options.anchor = 'bottom'; pop.setLngLat(ll);
      const h = pe.getBoundingClientRect().height, topY = mobileTopBarHeight() + 4;
      if (rr.top - topY >= h + 8) {
        const want = Math.round(rr.top - 6), pt = map.project(ll);
        map.panBy([0, pt.y - want], { animate: false });
        pop.setLngLat(ll);
        best = { anchor: 'bottom', n: seen() }; vLock = true;
      } else { pop.options.anchor = best.anchor; pop.setLngLat(ll); }
    }
  }
  // 폰에서 통근권 창이 아래를 덮으면: 역을 창 바로 위로 내려 말풍선(이름·단추)이 검색 칸과 창 사이에 다 보이게 (로컬 v381, 2026-12-24)
  if ((!best.name || best.n < 19) && window.UI && UI.isMobile && UI.isMobile()) {
    const cp = document.getElementById('cm-panel');
    const cr = cp && !cp.hidden ? cp.getBoundingClientRect() : null;
    if (cr && cr.height > 0) {
      pop.options.anchor = 'bottom'; pop.setLngLat(ll);
      const h = pe.getBoundingClientRect().height, topY = mobileTopBarHeight() + 4;
      if (cr.top - topY >= h + 8) {
        const pt = map.project(ll), mt = map.getContainer().getBoundingClientRect().top;
        const want = Math.max(topY + h + 16, Math.min(pt.y + mt, cr.top - 8)) - mt;
        map.panBy([0, pt.y - want], { animate: false });
        pop.setLngLat(ll);
        best = { anchor: 'bottom', n: seen(), name: nameOK() }; vLock = true;
      } else { pop.options.anchor = best.anchor; pop.setLngLat(ll); }
    }
  }
  // 어느 방향도 화면에 다 안 들어오거나 +/− 단추와 겹치면 말풍선을 옆으로 밀고, 꼬리는 역을 계속 가리킨다
  if (best.n < 10 || (best.n < 19 && hitsCtrl(pc.getBoundingClientRect()))) {
    // 위·아래는 앞에서 고른 방향을 지킨다(단추가 눌리는 쪽) — 없을 때만 역 높이로 (12-03)
    // 시트 때문에 지도를 밀어 'bottom'으로 정했으면 화면 밖으로 넘쳐(n<10) 있어도 그대로 두고 좌우만 민다 (v339 360px 왼쪽 끝 강남)
    const pt = map.project(ll), a = vLock ? 'bottom' : (best.anchor === 'bottom' || best.anchor === 'top') && best.n >= 10 ? best.anchor : (pt.y > map.getContainer().clientHeight / 2 ? 'bottom' : 'top');
    pop.options.anchor = a; pop.setLngLat(ll);
    const b = pe.getBoundingClientRect(), M = 8;
    const rightMax = (ctrlBox && ctrlBox.width > 0 && b.top < ctrlBox.bottom + 4 && b.bottom > ctrlBox.top - 4 && ctrlBox.left - 6 - b.width >= M)
      ? ctrlBox.left - 6
      : window.innerWidth - M;
    const dx = Math.round(b.left < M ? M - b.left : b.right > rightMax ? rightMax - b.right : 0);
    pop.setOffset({ [a]: [dx, a === 'bottom' ? -14 : 14] });
    const tip = pe.querySelector('.maplibregl-popup-tip');
    if (tip) tip.style.transform = 'translateX(' + (-dx) + 'px)';
  }
  stationPopup = pop;
  pop.on('close', () => { if (stationPopup === pop) stationPopup = null; });
}
// 역이 화면 밖으로 나가면 말풍선을 닫는다 (따라 움직이는 동안은 그대로)
map.on('move', () => {
  if (!stationPopup) return;
  const pt = map.project(stationPopup.getLngLat()), c = map.getContainer();
  if (pt.x < 0 || pt.y < 0 || pt.x > c.clientWidth || pt.y > c.clientHeight) closeStationPopup();
});
// Esc 는 맨 위에 뜬 말풍선부터 닫는다 (길찾기 칸·왼쪽 패널은 그대로)
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !stationPopup || e.isComposing) return;
  e.preventDefault(); e.krEscHandled = true;
  closeStationPopup();
}, true);
// 지도 밖(패널·툴바 등)을 눌러도 닫는다. 지도 위 누르기는 지도 라이브러리가 닫는다.
document.addEventListener('pointerdown', e => {
  if (!stationPopup) return;
  const pe = stationPopup.getElement();
  if (pe && pe.contains(e.target)) return;
  if (e.target === map.getCanvas()) return;
  closeStationPopup();
}, true);
map.on('click', e => {
  // 그리기 모드 중에는 역 팝업 띄우지 않음
  if (document.body.classList.contains('drawing')) return;
  let feats = [];
  try {
    // 탭이 빗나가도 잡히도록 클릭 지점 주변 18px 박스로 조회 (모바일 대응)
    const p = e.point, r = 18;
    feats = map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: ['rail-stations'] });
  } catch (_) { return; }
  if (feats.length) {
    // 상자 안에 역이 여럿이면 누른 자리에서 가장 가까운 역 — 결과 순서는 거리 순이 아니다(여의도 자리를 눌러도 샛강이 먼저 온다)
    const dist = f => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - e.point.x, q.y - e.point.y); };
    feats.sort((a, b) => dist(a) - dist(b));
    // 떡상 패널이 열려 있으면 패널이 그 역을 보여 준다 (역 상세는 패널의 '역 상세' 버튼으로)
    if (typeof RocketPanel !== 'undefined' && RocketPanel.handleMapClick && RocketPanel.handleMapClick(feats[0])) return;
  }
  if (typeof StationPriceLayer !== 'undefined' && StationPriceLayer.handleMapClick && StationPriceLayer.handleMapClick(e)) return;
  if (!feats.length && typeof Plan5Layer !== 'undefined' && Plan5Layer.handleMapClick && Plan5Layer.handleMapClick(e)) return;
  if (!feats.length) return;
  // 역 상세 대신 말풍선 [출발][도착][역 정보] — 지도만으로 출발·도착을 정한다
  openStationPopup(feats[0]);
});
map.on('mouseenter', 'rail-stations', () => { map.getCanvas().style.cursor = 'pointer'; });
map.on('mouseleave', 'rail-stations', () => { map.getCanvas().style.cursor = ''; });

// 다이어그램 모드 / 노선 비교 버튼
document.getElementById('diagram-btn').addEventListener('click', () => {
  if (typeof DiagramMode === 'undefined') { setStatus('다이어그램 모듈을 불러오지 못했습니다.'); return; }
  DiagramMode.isActive() ? DiagramMode.exit() : DiagramMode.enter();
});
document.getElementById('compare-btn').addEventListener('click', () => {
  if (typeof LineCompare === 'undefined') { setStatus('비교 모듈을 불러오지 못했습니다.'); return; }
  LineCompare.show();
});

// DiagramMode에서 역 클릭 시 팝업을 띄우기 위한 전역 노출
window.openStationPopup = openStationPopup;
window.showStation = showStation;   // commute.js 목록에서 역 상세 열기

// 통계 / 타임라인 버튼
document.getElementById('stats-btn').addEventListener('click', () => {
  if (typeof RailStats === 'undefined') { setStatus('통계 모듈을 불러오지 못했습니다.'); return; }
  RailStats.show();
});
document.getElementById('timeline-btn').addEventListener('click', () => {
  if (typeof RailTimeline === 'undefined') { setStatus('타임라인 모듈을 불러오지 못했습니다.'); return; }
  RailTimeline.show();
});
document.getElementById('diagram-save-btn').addEventListener('click', () => {
  if (typeof DiagramExport === 'undefined') { setStatus('저장 모듈을 불러오지 못했습니다.'); return; }
  DiagramExport.save();
});
document.getElementById('report-btn').addEventListener('click', () => {
  window.open('https://docs.google.com/forms/d/e/1FAIpQLScv2JPh45AjKo9Lif7SM4hCQtCqrN5BofI_xeJ04Wh9unPaXw/viewform', '_blank', 'noopener');
});
document.getElementById('invest-btn').addEventListener('click', () => {
  if (typeof InvestAnalyzer === 'undefined') { setStatus('투자분석 모듈을 불러오지 못했습니다.'); return; }
  const on = !InvestAnalyzer.isActive();
  if (on) leaveRouteMode();
  if (on) loadDetailData();   // 투자분석 결과의 도심 접근성·공급 절
  InvestAnalyzer.setMode(on);
  document.getElementById('invest-btn').classList.toggle('active', on);
  if (on) setStatus('투자분석: 분석할 지점을 클릭하세요 (Esc 취소)');
});
// 투자 모드 스위치 — 툴바 '투자' 와 역 상세 맨 아래 안내 줄이 같은 KR_MODE 를 바꾼다.
if (typeof KR_MODE !== 'undefined') {
  document.getElementById('mode-btn').addEventListener('click', () => KR_MODE.toggle());
  KR_MODE.onChange(mode => {
    leaveRouteMode();
    if (mode === 'invest') {
      loadDetailData({ prefetch: true });   // 시세·단지·공급을 지금 받기 시작 (출구는 원래 규칙대로)
      setStatus('투자 모드: 역 상세에 시세·단지·공급이 보입니다');
    } else {
      if (typeof InvestAnalyzer !== 'undefined' && InvestAnalyzer.isActive()) {
        InvestAnalyzer.setMode(false);
        document.getElementById('invest-btn').classList.remove('active');
      }
      setStatus('철도 모드: 부동산 정보를 숨겼습니다');
    }
    if (typeof StationDetail !== 'undefined') StationDetail.refresh();
  });
}
document.getElementById('commute-btn').addEventListener('click', () => {
  if (typeof CommuteMap === 'undefined') { setStatus('통근권 모듈을 불러오지 못했습니다.'); return; }
  if (!dataReady) { setStatus('노선 데이터를 불러오는 중입니다'); return; }
  CommuteMap.isActive() ? CommuteMap.hide() : CommuteMap.show();
});
document.getElementById('coverage-btn').addEventListener('click', () => {
  if (typeof CoverageMap === 'undefined') { setStatus('영향권 모듈을 불러오지 못했습니다.'); return; }
  // 버튼 켜짐 표시는 CoverageMap.show()/hide() 가 맡는다 (패널 ✕ 로 닫을 때도 같이 꺼지게)
  CoverageMap.isActive() ? CoverageMap.hide() : CoverageMap.show();
});

/* 툴바 드롭다운은 ui.js 의 initDropdowns() 가 맡는다.
 *
 * 여기서 한 번 더 리스너를 달면 안 된다. 같은 버튼에 두 개가 붙으면
 * 첫 번째가 'open' 을 붙이고 두 번째가 '이미 열려 있네' 하고 다시 닫아서,
 * 도구·분석·저장 버튼이 아무 반응도 하지 않는 것처럼 보인다.
 * (사이드바 토글에서 똑같은 사고가 있었다 — 위 주석 참고)
 * aria-expanded 갱신과 바깥 클릭 닫기도 ui.js 쪽에만 있다. */


/* ---------- 지도 위 역 키보드 탐색 (접근성) ----------
 * 지도(캔버스)에 포커스가 있을 때:
 *   N 또는 ]  : 다음 역 (화면 가운데에서 가까운 순)
 *   P 또는 [  : 이전 역
 *   Enter     : 고른 역의 상세 열기
 *   Esc       : 고르기 끝내기
 * 화살표·+/- 는 MapLibre 기본(지도 이동·확대)을 그대로 둔다.
 * 한글 자판에서도 되도록 e.key 가 아니라 e.code(KeyN·KeyP·BracketLeft/Right)로 본다.
 * 고른 역은 둥근 테두리로 보이고, 이름·노선은 상태 줄(aria-live)로 읽어 준다. */
const KbNav = (() => {
  let list = [], idx = -1, marker = null, chosen = null;
  function candidates() {
    const b = map.getBounds(), c = map.getCenter();
    const cos = Math.cos(c.lat * Math.PI / 180);
    return STATIONS
      .filter(s => (s.properties.lines || []).some(l => visibleLines.has(l)) && b.contains(s.geometry.coordinates))
      .map(s => { const [x, y] = s.geometry.coordinates; return { s, d: ((x - c.lng) * cos) ** 2 + (y - c.lat) ** 2 }; })
      .sort((a, z) => a.d - z.d)
      .slice(0, 200)
      .map(o => o.s);
  }
  function show(s) {
    chosen = s;
    if (!marker) {
      const el = document.createElement('div');
      el.className = 'kb-station-ring';
      el.setAttribute('aria-hidden', 'true');
      marker = new maplibregl.Marker({ element: el });
    }
    marker.setLngLat(s.geometry.coordinates).addTo(map);
    const lines = (s.properties.lines || []).map(l => LineStatus.name(l, lineNameOf.get(l))).slice(0, 4).join('·');
    setStatus(`${s.properties.name_ko}역 (${lines}) — ${idx + 1}/${list.length}. Enter: 열기 · N/P: 다음/이전`);
  }
  function step(dir) {
    // 지도가 움직였으면 목록을 다시 만든다 (지금 고른 역은 그대로 출발점으로)
    const fresh = candidates();
    if (!fresh.length) { setStatus('화면 안에 역이 없습니다. 지도를 옮기거나 축소해 보세요'); return; }
    const same = fresh.length === list.length && fresh.every((s, i) => s === list[i]);
    if (!same) { list = fresh; idx = chosen ? list.indexOf(chosen) : -1; }
    idx = idx < 0 ? (dir > 0 ? 0 : list.length - 1) : (idx + dir + list.length) % list.length;
    show(list[idx]);
  }
  function clear() { chosen = null; idx = -1; list = []; if (marker) marker.remove(); }
  function onKey(e) {
    if (!dataReady || e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.code;
    if (k === 'KeyN' || k === 'BracketRight') { e.preventDefault(); step(1); }
    else if (k === 'KeyP' || k === 'BracketLeft') { e.preventDefault(); step(-1); }
    else if (k === 'Enter' && chosen) { e.preventDefault(); const s = chosen; showStation(s, s.geometry.coordinates); }
    else if (k === 'Escape' && chosen) { e.krEscHandled = true; clear(); setStatus('역 고르기를 끝냈습니다'); }
  }
  const canvas = map.getCanvas();
  canvas.setAttribute('aria-label', '지도. 화살표: 이동, +/−: 확대·축소, N/P: 화면 안의 역을 하나씩 고르기, Enter: 고른 역 열기');
  canvas.addEventListener('keydown', onKey);
  canvas.addEventListener('blur', () => { if (marker) marker.remove(); });
  canvas.addEventListener('focus', () => { if (chosen && marker) marker.addTo(map); });
  return { step, clear, current: () => chosen };
})();
