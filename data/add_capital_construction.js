/* 수도권 공사 중 노선 10개 추가 (2026-12-04) — 한 번 돌리는 자료 정리 스크립트
 *
 * 왜: 신안산선·9호선 4단계·월곶판교선 등 수도권 공사 중 노선이 앱에 통째로 없었다 (회장님 발견, 수도권 오류 0 원칙).
 * 근거: 개통 시기·단계는 data/plan_status.js (국가철도공단 착공·개통일 표 kr.or.kr m=05010102 등 공식 대조).
 * 역: 이름·순서 = 공식 발표(가칭). 좌표 = 이미 앱에 있는 역(환승역) 또는 OpenStreetMap(ODbL) 공사 중 역 점.
 *     OSM 에 점이 없는 역은 좌표를 지어내지 않고 뺀다 → 노선 note 와 line-membership 의 unconfirmed 에 적는다.
 * 선: 여기서는 역을 이은 임시선만 넣는다. 실제 선 모양은 `python data/build_own_alignments.py --apply <id>` 가
 *     OSM 공사 중 선로로 바꾼다 (own_align_config.py).
 * 공사 중(status construction)이라 지금 길찾기에는 안 들어간다.
 * 실행: node data/add_capital_construction.js   (이미 있는 노선은 건너뜀)
 *       node data/add_capital_construction.js --repair   (이미 있는 10개 노선의 note·opened 만 복구)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const LP = path.join(ROOT, 'data/lines.geojson'), SP = path.join(ROOT, 'data/stations.geojson'), MP = path.join(ROOT, 'data/line-membership.json');
const lines = JSON.parse(fs.readFileSync(LP, 'utf8'));
const stations = JSON.parse(fs.readFileSync(SP, 'utf8'));
const byId = id => stations.features.find(f => f.properties.id === id);
const colorOf = id => lines.features.find(f => f.properties.id === id).properties.color;
const { PLAN } = require('./plan_status.js');
const planOpened = id => (PLAN[id] && PLAN[id].opened) || '';
const planBasis = id => (PLAN[id] && PLAN[id].basis) || '';
const ALIGN_SUFFIX_RE = /\s*·\s*선형:[^\r\n]*$/;

// 역 표기: 'st-…' = 앱에 이미 있는 역 / '@이름' = 이 스크립트에서 앞서 만든 새 역 / [이름, 경도, 위도, 영문, OSM 점 id] = 새 역
const L7 = colorOf('seoul-subway-line-7');
const KTX = colorOf('gyeongbu-line-ktx');
const DEF = [
  {
    id: 'sinansan-line', name_ko: '신안산선', name_en: 'Sinansan Line', color: '#F04938', category: 'metro',
    operator: '넥스트레인(민자 BTO)',
    stops: ['st-2847440772', 'st-5444366645', 'st-6033314429', 'st-6048953575', 'st-5835544502', 'st-6039313670'],
    missing: ['한양대(ERICA)', '호수', '중앙', '성포', '목감', '시흥사거리', '독산', '대림삼거리', '도림사거리'],
    note: '본선 한양대(ERICA)~여의도 · 시흥시청 지선은 광명~시흥시청 구간 월곶~판교선 선로를 같이 씀',
  },
  {
    id: 'seoul-subway-line-9-phase4', name_ko: '9호선 4단계 연장', name_en: 'Line 9 Phase 4 Extension',
    color: colorOf('seoul-subway-line-9'), category: 'metro', operator: '서울시',
    stops: ['st-6102706368', ['길동생태공원', 127.15244, 37.53821, 'Gildong Ecological Park', 8076737238],
      ['한영고', 127.15588, 37.54769, 'Hanyoung High School', 414685254], 'st-6039313593',
      ['고덕강일1지구', 127.16608, 37.56261, 'Godeok Gangil 1', 14015527131]],
    missing: [], note: '중앙보훈병원~고덕강일1지구 4.1km · 역 이름 가칭(OSM 역 번호 939·940·942)',
  },
  {
    id: 'wolgot-pangyo-line', name_ko: '월곶~판교선', name_en: 'Wolgot–Pangyo Line',
    color: colorOf('seoul-metropolitan-subway-gyeonggang-line'), category: 'metro', operator: '국가철도공단(건설)',
    stops: ['st-5320511383', ['장곡', 126.78897, 37.37919, 'Janggok', 14015624837], 'st-5921531691',
      ['매화', 126.82525, 37.40752, 'Maehwa', 14015624840], ['학온', 126.86225, 37.40920, 'Hagon', 14015624843],
      'st-2847440772', ['만안', 126.90912, 37.41360, 'Manan', 14015624844], 'st-5444507509',
      ['안양운동장', 126.95004, 37.40178, 'Anyang Stadium', 14015624845], 'st-6035746707',
      ['청계', 126.99758, 37.38897, 'Cheonggye', 14015624846], ['서판교', 127.07583, 37.39166, 'Seopangyo', 14015624847],
      'st-5927786493'],
    missing: [], note: '월곶~판교 39.8km(신안산선과 공용 9.8km) · 개통 뒤 경강선과 이어 운행 예정 · 새 역 이름 가칭',
  },
  {
    id: 'indeogwon-dongtan-line', name_ko: '인덕원~동탄선', name_en: 'Indeogwon–Dongtan Line', color: '#3F8F3A', category: 'metro',
    operator: '국가철도공단(건설)',
    stops: ['st-6035746707', ['호계', 126.96048, 37.37088, 'Hogye', null],
      ['장안구청', 127.00619, 37.30333, 'Jangan-gu Office', 14283784362],
      ['수원월드컵경기장', 127.03241, 37.28896, 'Suwon World Cup Stadium', 14283784343],
      ['아주대입구', 127.04348, 37.27493, 'Ajou Univ.', 14283784345], ['원천', 127.05909, 37.27084, 'Woncheon', 14069099495],
      ['흥덕', 127.07186, 37.27617, 'Heungdeok', 14345078666], 'st-5878492789',
      ['서천', 127.07336, 37.23856, 'Seocheon', 14283788934], ['나노시티', 127.05868, 37.22404, 'Nano City', 14283788936],
      ['능동', 127.05567, 37.21169, 'Neungdong', 14283788953], ['메타폴리스', 127.06994, 37.20574, 'Metapolis', 14283788956],
      'st-5535381367'],
    missing: ['안양농수산물시장', '의왕시청', '북수원', '동탄중앙'],
    note: '인덕원~동탄 38.3km · 새 역 이름 가칭(OSM 표기)',
  },
  {
    id: 'shinbundang-line-homaesil', name_ko: '신분당선 광교~호매실 연장', name_en: 'Shinbundang Line Homaesil Extension',
    color: colorOf('seoul-metropolitan-subway-shinbundang-line'), category: 'metro', operator: '국가철도공단(건설)',
    stops: ['st-6264104129', '@수원월드컵경기장', ['수성중사거리', 127.01096, 37.29326, 'Suseong Middle School', 14283784314],
      'st-4860929592', ['구운', 126.97358, 37.28163, 'Guun', 14283784310], ['호매실', 126.95408, 37.27422, 'Homaesil', 14283784309]],
    missing: [], note: '광교중앙~호매실 9.9km · 새 역 이름 가칭',
  },
  {
    id: 'daejang-hongdae-line', name_ko: '대장홍대선', name_en: 'Daejang–Hongdae Line', color: '#8A4FA3', category: 'metro',
    operator: '서부광역메트로(민자 BTO)',
    stops: ['st-9417728897', 'st-6039314002', 'st-9181579793', 'st-5919544685'],
    missing: ['대장', '오정', '고강', '신월', '강서구청', '덕은', '상암DMC', '성산'],
    note: '부천 대장~홍대입구 20.1km·12개 역',
  },
  {
    id: 'seoul-subway-line-7-cheongna', name_ko: '7호선 청라 연장', name_en: 'Line 7 Cheongna Extension',
    color: L7, category: 'metro', operator: '인천시',
    stops: ['st-8298678455', 'st-3408263979'],
    missing: ['루원시티', '가정', '청라커낼웨이', '청라시티타워', '청라국제업무단지', '스타필드청라(추가역)'],
    note: '석남~청라국제도시 10.8km',
  },
  {
    id: 'dobongsan-okjeong-line', name_ko: '7호선 도봉산~옥정 연장', name_en: 'Line 7 Dobongsan–Okjeong Extension',
    color: L7, category: 'metro', operator: '경기도',
    stops: ['st-6046633857', 'st-1793029926'],
    missing: ['옥정(고읍)'],
    note: '장암~탑석~옥정 15.1km',
  },
  {
    id: 'okjeong-pocheon-line', name_ko: '7호선 옥정~포천 연장', name_en: 'Line 7 Okjeong–Pocheon Extension',
    color: L7, category: 'metro', operator: '경기도',
    stops: [], placeholder: [[127.0821, 37.8069], [127.2051, 37.8965]],
    missing: ['옥정중앙', '소흘', '대진대', '포천'],
    note: '옥정~포천 16.9km',
    km_official: 16.9,   // 2025-06 사업계획 승인 연장(경인일보 kyeongin.com/article/1744441 · 2022 기본계획 땐 17.1km)
  },
  {
    id: 'wirye-line', name_ko: '위례선(트램)', name_en: 'Wirye Line (Tram)', color: '#808080', category: 'urban',
    operator: '서울시',
    stops: ['st-6039313042', ['북위례', 127.15364, 37.49003, 'Bukwirye', 13437053833],
      ['위례솔', 127.14936, 37.48777, 'Wiryesol', 13437053865], ['덕수고등학교', 127.14579, 37.48527, 'Deoksu High School', 13437053892],
      ['위례호수공원', 127.14316, 37.48096, 'Wirye Lake Park', 13437053944], ['위례별', 127.14296, 37.47761, 'Wiryebyeol', 13437053977],
      ['위례중앙광장', 127.14217, 37.47359, 'Wirye Central Plaza', 13437053988],
      '#st-gtx-h-cm3@127.14196,37.47057',
      ['위례스마트시티', 127.13477, 37.46896, 'Wirye Smart City', 7992560080], 'st-5408273777'],
    // 갈래는 위례역사공원에서 남쪽으로 (OSM 선로 '위례선 지선' + 위키백과 108→109→110). 전엔 두 역이 뒤바뀌어 있었다 (v383)
    branch: ['@위례역사공원', ['위례트램스퀘어', 127.14177, 37.46752, 'Wirye Tram Square', 13437054011], 'st-6094326926'],
    missing: [], note: '마천~복정 본선 + 위례역사공원~남위례 지선, 5.4km 노면전차',
  },
  {
    // OSM 에 공사 중 선로 없음 → 회장 결정 12-05 A안: GTX-D 처럼 역과 역을 이은 개략선(own_align_config sketch)
    id: 'ui-sinseol-bangak', name_ko: '우이신설선 방학 연장', name_en: 'Ui–Sinseol Line Banghak Extension',
    color: colorOf('ui-sinseol-line'), category: 'metro', operator: '서울시',
    stops: ['st-9459739626', 'st-355172784'],
    missing: ['방학 연장 중간 신설역 2곳(가칭)'],
    note: planBasis('ui-sinseol-bangak'),
    // v355: '지도에 몇 역 찍었나'는 노선 카드에만 (타임라인 설명엔 안 씀 — v354 로컬 작음 2)
    card_note: '지도에는 솔밭공원·방학 2역 표시',
    stations_label: '신설 3곳(위치 확정 1곳)',
  },
  {
    id: 'incheon-ktx-link', name_ko: '인천발 KTX 직결', name_en: 'Incheon KTX Direct Connection',
    color: KTX, category: 'ktx', operator: '국가철도공단(건설)',
    stops: ['st-5910775653', 'st-5921531579', 'st-5511790790'],
    segmentedStops: true,
    missing: [],
    note: '송도~초지~어천(수인선 선로) + 어천~경부고속선 연결선 3.19km(화성고속연결선) · 연결선 지나 경부고속선 KTX 로 이어짐(지방 구간은 기존 KTX 노선)',
  },
  {
    id: 'suwon-ktx-link', name_ko: '수원발 KTX 직결', name_en: 'Suwon KTX Direct Connection',
    color: KTX, category: 'ktx', operator: '국가철도공단(건설)',
    stops: ['st-4860959660', 'st-3406450397'],
    segmentedStops: true,
    missing: [],
    note: '수원~서정리(경부선 선로, 서정리는 서지 않음) + 서정리~평택지제 연결선(평택고속연결선, 수원시 사업 연장 9.99km) · 평택지제 지나 고속선 KTX 로 이어짐(지방 구간은 기존 KTX 노선)',
  },
  {
    id: 'yeoju-wonju-line', name_ko: '여주~원주선', name_en: 'Yeoju–Wonju Line',
    color: colorOf('seoul-metropolitan-subway-gyeonggang-line'), category: 'metro', operator: '국가철도공단(건설)',
    stops: ['st-5930629972', 'st-4826452445'],
    missing: [],
    note: '여주~서원주 약 22km(경강선 복선전철) · 개통 뒤 경강선과 이어 운행 예정',
  },
];

const missOf = d => (d.missing.length ? ` · 정거장 위치 공식 확인 중(지도에 아직 안 찍음): ${d.missing.join('·')}` : '');

if (process.argv.includes('--repair')) {
  const byLineId = new Map(lines.features.map(f => [f.properties.id, f]));
  let repaired = 0;
  for (const d of DEF) {
    const f = byLineId.get(d.id);
    if (!f) { console.log('없음(건너뜀):', d.id); continue; }
    const prevAlign = (f.properties.note || '').match(ALIGN_SUFFIX_RE);
    const note = d.note + missOf(d) + (prevAlign ? prevAlign[0] : '');
    const opened = planOpened(d.id);
    let dirty = false;
    if (f.properties.note !== note) { f.properties.note = note; dirty = true; }
    if (f.properties.opened !== opened) { f.properties.opened = opened; dirty = true; }
    if (d.stations_label) {
      if (f.properties.stations_label !== d.stations_label) { f.properties.stations_label = d.stations_label; dirty = true; }
    } else if ('stations_label' in f.properties) {
      delete f.properties.stations_label; dirty = true;
    }
    if (d.card_note) {
      if (f.properties.card_note !== d.card_note) { f.properties.card_note = d.card_note; dirty = true; }
    } else if ('card_note' in f.properties) {
      delete f.properties.card_note; dirty = true;
    }
    if (d.km_official && f.properties.km_official !== d.km_official) { f.properties.km_official = d.km_official; dirty = true; }
    if (dirty) repaired++;
  }
  if (repaired) fs.writeFileSync(LP, JSON.stringify(lines));
  console.log(`복구 ${repaired}개 노선`);
  process.exit(0);
}

const exists = new Set(lines.features.map(f => f.properties.id));
const added = [], memb = {};
const newByName = {};
for (const d of DEF) {
  if (exists.has(d.id)) { console.log('이미 있음:', d.id); continue; }
  let n = 0;
  const resolve = s => {
    if (typeof s === 'string' && s.startsWith('st-')) { const f = byId(s); if (!f) throw new Error(d.id + ' 역 없음 ' + s); return f; }
    // '#기존id@경도,위도' = 기존 역을 쓰되 좌표를 OSM 실제 위치로 옮김. GTX-H 구상역 '위례역사공원'은 개략 좌표가
    // 실제 위례중앙광장 정거장 자리(68m)에 찍혀 있었다 → 위례선 위례역사공원 정거장(OSM 점 13437053995)으로 옮겨 한 역으로 쓴다.
    if (typeof s === 'string' && s.startsWith('#')) {
      const [id, ll] = s.slice(1).split('@'); const f = byId(id); if (!f) throw new Error(d.id + ' 역 없음 ' + id);
      f.geometry.coordinates = ll.split(',').map(Number); return f;
    }
    if (typeof s === 'string' && s.startsWith('@')) { const f = newByName[s.slice(1)]; if (!f) throw new Error(d.id + ' 앞 역 없음 ' + s); return f; }
    const [name, lon, lat, en, osm] = s;
    if (newByName[name]) return newByName[name];
    n++;
    const f = { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { id: `st-${d.id}-${n}`, name_ko: name, name_en: en, line_id: d.id, lines: [], provisional: true,
        coord_source: osm ? `osm-node-${osm}` : 'osm', name_note: '가칭' } };
    stations.features.push(f); newByName[name] = f;
    return f;
  };
  const main = d.stops.map(resolve);
  const br = (d.branch || []).map(resolve);
  for (const f of [...main, ...br]) if (!f.properties.lines.includes(d.id)) f.properties.lines.push(d.id);
  const coords = (seq) => seq.map(f => f.geometry.coordinates.slice(0, 2));
  const parts = [main.length >= 2 ? coords(main) : d.placeholder];
  if (br.length >= 2) parts.push(coords(br));
  const miss = missOf(d);
  lines.features.push({ type: 'Feature',
    properties: { id: d.id, name_ko: d.name_ko, name_en: d.name_en, color: d.color, category: d.category,
      status: 'construction', variants: parts.length, note: d.note + miss, opened: planOpened(d.id), operator: d.operator,
      stops: br.length >= 2 ? [main.map(f => f.properties.name_ko), br.map(f => f.properties.name_ko)] : (d.segmentedStops ? [main.map(f => f.properties.name_ko)] : main.map(f => f.properties.name_ko)), stops_source: '공식 발표(가칭) · 좌표 OpenStreetMap(ODbL)',
      provisional: true, plan_source: '국가·지자체 계획 발표', coord_source: 'osm', coord_method: 'own-align',
      ...(d.km_official ? { km_official: d.km_official } : {}),
      ...(d.stations_label ? { stations_label: d.stations_label } : {}),
      ...(d.card_note ? { card_note: d.card_note } : {}) },
    geometry: parts.length === 1 ? { type: 'LineString', coordinates: parts[0] } : { type: 'MultiLineString', coordinates: parts } });
  const cnt = new Set([...main, ...br].map(f => f.properties.id)).size;
  // 증빙은 지도에 찍은 역만 센다 (unconfirmed 는 그 노선에 실제 있는 역 이름만 — tests/membership.test.js).
  // 역이 하나도 없는 노선(옥정~포천)은 증빙 줄을 만들지 않는다. 아직 못 찍은 역은 gap_reason 에 적는다.
  if (cnt) memb[d.id] = { name: d.name_ko, status: 'construction', stations: cnt, confirmed: cnt,
    sources: ['osm-geometry'], unconfirmed: [], provisional: true, partial: false,
    gap_reason: d.missing.length ? `공사 중 — 정거장 위치 공식 확인 중: ${d.missing.join('·')}` : '' };
  added.push(d.id);
}
if (!added.length) { console.log('추가할 것 없음'); process.exit(0); }
fs.writeFileSync(LP, JSON.stringify(lines));
fs.writeFileSync(SP, JSON.stringify(stations));

const raw = fs.readFileSync(MP, 'utf8');
const crlf = raw.includes('\r\n');
const m = JSON.parse(raw);
const ind = (raw.replace(/\r/g, '').match(/\n( +)"/) || [, ''])[1].length;
for (const [k, v] of Object.entries(memb)) { m.lines[k] = v; m.summary.lines++; }
let txt = JSON.stringify(m, null, ind); if (raw.replace(/\r/g, '').endsWith('\n')) txt += '\n'; if (crlf) txt = txt.replace(/\n/g, '\r\n');
fs.writeFileSync(MP, txt);
console.log(`추가 ${added.length}개: ${added.join(', ')}`);
console.log(`노선 ${lines.features.length}개, 역 ${stations.features.length}개`);
