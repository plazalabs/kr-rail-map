/* LineStatus — 노선 상태(status)와 화면 표시 이름의 단일 출처.
 * 표기 규칙(CLAUDE.md 3장): '운행 중 / 공사 중 / 계획 / 구상'. 화면 파일은 이 말을 직접 쓰지 않고 여기서 받는다.
 * status 가 없는 노선은 운행 중(lines.geojson 기본). */
(function () {
  'use strict';
  var WORDS = { open: '운행 중', construction: '공사 중', planned: '계획', proposed: '구상' };
  var registry = Object.create(null);
  var FALLBACK_NAMES = {
    'gtx-c-sangnoksu': 'GTX-C 상록수 갈래',
    'gtx-a-seoul-suseo': 'GTX-A 서울역~수서',
    'gtx-a-changneung': 'GTX-A 창릉 정차',
    'gtx-a-pyeongtaek': 'GTX-A 평택 연장',
    'gtx-a-samseong-stop': 'GTX-A 삼성역 정차',
    'gyeongui-line-seoul': '경의선 (서울역 방면)',
    'great-train-express-line-a': 'GTX-A',
    'gtx-b': 'GTX-B',
    'gtx-c': 'GTX-C',
    'gtx-d': 'GTX-D',
    'gtx-e': 'GTX-E',
    'gtx-f': 'GTX-F',
    'gtx-g': 'GTX-G',
    'gtx-h': 'GTX-H',
    'itx-cheongchun': 'ITX-청춘',
    'arex': '인천국제공항철도',
    'gyeongui-jungang-line': '경의·중앙선',
    'suin-bundang-line': '수인·분당선',
    'seoul-metropolitan-subway-line-1': '수도권 전철 1호선',
    'seoul-subway-line-2': '서울 지하철 2호선',
    'seoul-metro-line-3': '수도권 전철 3호선',
    'seoul-metropolitan-subway-line-4': '수도권 전철 4호선',
    'seoul-subway-line-5': '서울 지하철 5호선',
    'seoul-subway-line-6': '서울 지하철 6호선',
    'seoul-subway-line-7': '서울 지하철 7호선',
    'seoul-subway-line-8': '서울 지하철 8호선',
    'seoul-subway-line-9': '서울 지하철 9호선',
    'line9-express': '9호선 급행',
    'seoul-metropolitan-subway-shinbundang-line': '신분당선',
    'seoul-metropolitan-subway-gyeongchun-line': '경춘선',
    'seoul-metropolitan-subway-gyeonggang-line': '경강선',
    'seoul-metropolitan-subway-seohae-line': '서해선(광역전철)',
    'sillim-line': '신림선',
    'ui-sinseol-line': '우이신설선',
    'gimpo-goldline': '김포 골드라인',
    'incheon-subway-line-1': '인천 도시철도 1호선',
    'incheon-subway-line-2': '인천 도시철도 2호선',
    'dongbuk-line': '동북선',
    'dongbu-line': '동부선',
    'donghae-line': '동해선',
    'daegyeong-line': '대경선',
    'yangsan-line': '양산선',
    'busan-metro-line-2-yangsan-ext': '부산 2호선 양산중앙 연장',
    'daejeon-metro-line-2': '대전 도시철도 2호선',
    'daegusaneop-line': '대구산업선',
    'gwangju-metro-line-2-inner-circle-line': '광주 도시철도 2호선'
  };
  var RAW_ID_RE = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)+$/;

  function isRawId(s) {
    if (!s || typeof s !== 'string') return false;
    return RAW_ID_RE.test(s) || Object.prototype.hasOwnProperty.call(FALLBACK_NAMES, s);
  }
  function word(st) { return WORDS[st || 'open'] || String(st); }

  /* 노선 데이터(GeoJSON Feature 배열 · {id, name_ko} 배열 · {id: {n}|[이름]|이름} 사전)를 등록한다. */
  function register(src) {
    if (!src) return;
    if (Array.isArray(src)) {
      for (var i = 0; i < src.length; i++) {
        var item = src[i];
        var p = item && item.properties ? item.properties : item;
        if (p && p.id && p.name_ko && !isRawId(p.name_ko)) registry[p.id] = p.name_ko;
      }
      return;
    }
    if (typeof src === 'object') {
      var keys = Object.keys(src);
      for (var k = 0; k < keys.length; k++) {
        var id = keys[k], v = src[id];
        var nm = typeof v === 'string' ? v : Array.isArray(v) ? v[0] : (v && (v.n || v.name_ko));
        if (nm && !isRawId(nm)) registry[id] = nm;
      }
    }
  }

  /* 내부 노선 ID 가 화면에 그대로 찍히지 않도록 사람 읽는 한국어 이름을 돌려준다. */
  function name(id, known) {
    var k = typeof known === 'string' ? known.trim() : '';
    if (k && !isRawId(k)) return k;
    var key = id == null ? '' : String(id).trim();
    if (!key) return '';
    if (!isRawId(key)) return key;
    if (registry[key]) return registry[key];
    if (Object.prototype.hasOwnProperty.call(FALLBACK_NAMES, key)) return FALLBACK_NAMES[key];
    var gm = /^gtx-([a-h])(?:-.+)?$/i.exec(key);
    if (gm) return 'GTX-' + gm[1].toUpperCase();
    return '철도 노선';
  }

  /* 노선 글자 {id?, n: 이름, s: status, y: open_year} — 지도 라벨·rank.html 역 카드·공유 그림·길찾기 비교 카드가
   * 이 함수 하나를 쓴다. 개통 전: '이름 (상태 말 · 연도)', 연도 없으면 '이름 (상태 말)'. 운행 중: 이름만. */
  function label(m) {
    if (!m) return '';
    var nm = name(m.id || m.n, m.n);
    if ((m.s || 'open') === 'open') return nm;
    return nm + ' (' + word(m.s) + (typeof m.y === 'number' ? ' · ' + m.y : '') + ')';
  }
  /* v352: 노선 길이 한 곳 — 공식 연장(km_official, 개략선 노선)이 있으면 그것, 없으면 지도 선을 잰 값(measured).
   * 사이드바 목록·타임라인이 이 함수 하나를 쓴다 (v351 로컬 검사: 목록 3.0km vs 타임라인 3.9km) */
  function lengthKm(props, measured) {
    return props && typeof props.km_official === "number" ? props.km_official : measured;
  }
  /* 노선 역 수 표기 한 곳 — stations_label 우선, 다음은 stations_total > 지도 역 수일 때 주요역·전체 정거장 병기 */
  /* v355: opts.short = 사이드바 노선 줄(좁은 칸) — '정거장 45개소'만. '주요역 ○곳 표시'는 카드·노선 페이지에만 (v354 로컬: 이름이 세로로 깨짐)
   * v355: 지도에 역을 하나도 안 찍은 공사·계획 노선은 '0역' 대신 '정거장 위치 확인 중' (7호선 옥정~포천) */
  function stationLabel(props, count, opts) {
    if (props && props.stations_label) return props.stations_label;
    if (props && typeof props.stations_total === 'number' && count != null && props.stations_total > count) {
      if (opts && opts.short) return '정거장 ' + props.stations_total + '개소';
      return '주요역 ' + count + '곳 표시 · 전체 정거장 ' + props.stations_total + '개소';
    }
    // 운행 중인 0역 줄(차량기지선·삼각선)은 역 수를 안 붙인다('' — 부르는 쪽이 길이만 씀)
    if (count === 0) return (props && props.status && props.status !== 'open') ? NO_STATIONS : '';
    return count != null ? count + '역' : '';
  }
  var NO_STATIONS = '정거장 위치 확인 중';
  /* v383: 아직 안 연 역 가운데 자리가 추정인 역의 한 줄 (말풍선·역 정보·노선 페이지가 같은 말). 자리가 확인된 역은 빈 글.
   * pos_estimated = 발표 주소·거리를 공사 선로 위에 맞춘 역, '미확정' = 지명 자리에 둔 계획 역 */
  function posNote(p) {
    if (!p || !(p.pos_estimated || /미확정/.test(p.coord_source || ''))) return '';
    return '역 자리는 추정' + (p.name_note === '가칭' ? ' · 이름은 가칭' : '');
  }

  var api = { posNote: posNote, WORDS: WORDS, word: word, label: label, name: name, register: register, lengthKm: lengthKm, stationLabel: stationLabel, NO_STATIONS: NO_STATIONS };
  if (typeof globalThis !== 'undefined') globalThis.LineStatus = api;
  if (typeof window !== 'undefined') window.LineStatus = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
