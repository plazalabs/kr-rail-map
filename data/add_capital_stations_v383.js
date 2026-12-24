/* 수도권 공사 중 노선의 빠진 역 넣기 (v383, 2026-12-24)
 *
 * 왜: v346 때는 OpenStreetMap 에 역 점이 없으면 뺐다 → 신안산선 17곳 중 6곳, 대장홍대선 12곳 중 4곳만 지도에 있었다.
 * 자리: 듀엣 표 '다_공사중노선_역.csv'(2026-12-24, 발표된 주소·거리를 공사 중 선로 위에 맞춘 것)를
 *       우리 노선 선 위로 다시 내려 찍는다. 선에서 150m 넘게 벗어나면 넣지 않고 멈춘다. 전부 '자리 추정' 표시.
 * 이름: 역명 심의 전이라 전부 가칭. 순서는 선을 따라간 거리로 다시 확인한다(표 차례와 다르면 멈춤).
 * 실행: node data/add_capital_stations_v383.js <표.csv> [자료 폴더]   (자료 폴더 기본 = 이 폴더. 시험은 복사본으로)
 */
'use strict';
const fs = require('fs'), path = require('path');
const CSV = process.argv[2], DIR = process.argv[3] || __dirname;
if (!CSV) { console.error('표 경로가 필요합니다'); process.exit(1); }
const P = f => path.join(DIR, f);
const lines = JSON.parse(fs.readFileSync(P('lines.geojson'), 'utf8')), stations = JSON.parse(fs.readFileSync(P('stations.geojson'), 'utf8'));

const byId = id => stations.features.find(f => f.properties.id === id);
// 표 이름 → [우리 이름, 영문]. 여기 있는 역만 새로 넣는다 (이미 있는 역은 이름으로 확인만)
const ADD = {
  'sinansan-line': { csv: '신안산선', branch: '본선', add: {
    도림사거리: ['도림사거리', 'Dorim Sageori'], 대림삼거리: ['대림삼거리', 'Daerim Samgeori'], 신독산: ['신독산', 'Sindoksan'],
    시흥사거리: ['시흥사거리', 'Siheung Sageori'], 목감: ['목감', 'Mokgam'], 장하: ['장하', 'Jangha'], 성포: ['성포', 'Seongpo'],
    중앙: '@seoul-metropolitan-subway-line-4', 호수: ['호수', 'Hosu'], 한양대에리카캠퍼스: ['한양대(ERICA)', 'Hanyang Univ. ERICA'] } },
  'indeogwon-dongtan-line': { csv: '인덕원동탄선', branch: '본선', same: { 광교원천: '원천', 메타: '메타폴리스' }, add: {
    안양농수산물시장: ['안양농수산물시장', 'Anyang Agricultural Market'], 오전: ['오전', 'Ojeon'], 의왕시청: ['의왕시청', 'Uiwang City Hall'], 북수원: ['북수원', 'Buksuwon'] } },
  'daejang-hongdae-line': { csv: '대장홍대선', branch: '본선', add: {
    대장: '#st-gtx-d-cm4', 오정: ['오정', 'Ojeong'], 고강: ['고강', 'Gogang'], 신월: ['신월', 'Sinwol'], 강서구청: ['강서구청', 'Gangseo-gu Office'],
    덕은: ['덕은', 'Deogeun'], 상암: ['상암', 'Sangam'], 성산: ['성산', 'Seongsan'] } },
  'seoul-subway-line-7-cheongna': { csv: '7호선 청라 연장', branch: '본선', add: {
    독골사거리: ['독골사거리', 'Dokgol Sageori'], 가현: ['가현', 'Gahyeon'], 심곡천: ['심곡천', 'Simgokcheon'], 커낼웨이: ['커낼웨이', 'Canalway'],
    청라시티타워: ['청라시티타워', 'Cheongna City Tower'], 청라국제업무단지: '#st-gtx-d-cm3', 정서진: ['스타필드청라', 'Starfield Cheongna'] } },
  'dobongsan-okjeong-line': { csv: '7호선 도봉산~옥정', branch: '본선', skip: ['도봉산'], add: { '고읍·옥정(104정거장)': ['고읍·옥정', 'Goeup–Okjeong'] } },
  'okjeong-pocheon-line': { csv: '7호선 옥정~포천', branch: '본선', first: '고읍·옥정', add: {
    옥정중앙: ['옥정중앙', 'Okjeong Jungang'], 소흘: ['소흘', 'Soheul'], 대진대: ['대진대', 'Daejin Univ.'], 포천: ['포천', 'Pocheon'] } },
};

function parseCsv(t) {
  const out = []; let row = [], cur = '', q = false;
  t = t.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur.replace(/\r$/, '')); out.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  const h = out.shift();
  return out.filter(r => r.length > 1).map(r => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}
const KX = 111.32 * Math.cos(37.5 * Math.PI / 180), KY = 110.95;
// 점을 선 위로 내린다 → { m: 벗어난 거리, km: 선을 따라간 거리, pt }
function drop(pt, c) {
  let best = { m: Infinity }, run = 0;
  for (let i = 0; i + 1 < c.length; i++) {
    const dx = (c[i + 1][0] - c[i][0]) * KX, dy = (c[i + 1][1] - c[i][1]) * KY, l = Math.hypot(dx, dy);
    if (!l) continue;
    const px = (pt[0] - c[i][0]) * KX, py = (pt[1] - c[i][1]) * KY;
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / l / l)), m = Math.hypot(px - t * dx, py - t * dy) * 1000;
    if (m < best.m) best = { m, km: run + t * l, pt: [c[i][0] + t * (c[i + 1][0] - c[i][0]), c[i][1] + t * (c[i + 1][1] - c[i][1])].map(v => +v.toFixed(6)) };
    run += l;
  }
  return best;
}

const rows = parseCsv(fs.readFileSync(CSV, 'utf8')), fail = [];
let added = 0, linked = 0;
for (const [id, d] of Object.entries(ADD)) {
  const line = lines.features.find(f => f.properties.id === id), c = line.geometry.coordinates;
  const on = stations.features.filter(s => s.properties.lines.includes(id));
  const table = rows.filter(r => r['노선'] === d.csv && r['갈래'] === d.branch && r['위도'] && !(d.skip || []).includes(r['역이름']));
  const seq = [];
  if (d.first) { const f = stations.features.find(s => s.properties.name_ko === d.first); if (!f) fail.push(`${id}: ${d.first} 없음`); else { if (!f.properties.lines.includes(id)) { f.properties.lines.push(id); linked++; } seq.push(f); } }
  let n = 0;
  for (const r of table) {
    const spec = d.add[r['역이름']];
    if (!spec) {   // 이미 우리 지도에 있어야 하는 역
      const want = (d.same || {})[r['역이름']] || r['역이름'], f = on.find(s => s.properties.name_ko.replace(/\(.*\)/, '') === want);
      if (!f) fail.push(`${id}: '${r['역이름']}' 이 우리 지도에 없음`); else seq.push(f);
      continue;
    }
    if (typeof spec === 'string' && spec[0] === '#') {   // GTX-D·E 구상역이 이미 대략 자리에 있는 역 — 하나로 합치고 공사 중 선로 위로 옮긴다(그 노선 선의 꼭짓점도 같이)
      const f = byId(spec.slice(1)), at = drop([+r['경도'], +r['위도']], c), old = f.geometry.coordinates.slice();
      if (at.m > 150) { fail.push(`${id}: ${r['역이름']} 이 선에서 ${Math.round(at.m)}m`); continue; }
      if (!f.properties.lines.includes(id)) {
        for (const l of lines.features) (l.geometry.type === 'LineString' ? [l.geometry.coordinates] : l.geometry.coordinates)
          .forEach(p => p.forEach(q => { if (q[0] === old[0] && q[1] === old[1]) { q[0] = at.pt[0]; q[1] = at.pt[1]; } }));
        f.geometry.coordinates = at.pt; f.properties.lines.push(id); f.properties.coord_source = 'announced-on-osm-track'; f.properties.pos_estimated = true; linked++;
        console.log(`  ${f.properties.name_ko} 옮김 ${old} → ${at.pt}`);
      }
      seq.push(f); continue;
    }
    if (typeof spec === 'string') {   // 다른 노선에 이미 있는 환승역을 잇는다
      const f = stations.features.find(s => s.properties.name_ko === r['역이름'] && s.properties.lines.includes(spec.slice(1)));
      if (!f) fail.push(`${id}: 환승역 ${r['역이름']} 없음`); else { if (!f.properties.lines.includes(id)) { f.properties.lines.push(id); linked++; } seq.push(f); }
      continue;
    }
    const at = drop([+r['경도'], +r['위도']], c);
    if (at.m > 150) { fail.push(`${id}: ${r['역이름']} 이 선에서 ${Math.round(at.m)}m`); continue; }
    n++;
    const had = on.find(s => s.properties.name_ko === spec[0]);
    if (had) { seq.push(had); continue; }   // 다시 돌려도 두 번 안 들어감
    const f = { type: 'Feature', geometry: { type: 'Point', coordinates: at.pt }, properties: { id: `st-${id}-e${n}`, name_ko: spec[0], name_en: spec[1],
      line_id: id, lines: [id], provisional: true, coord_source: 'announced-on-osm-track', name_note: '가칭', pos_estimated: true } };
    stations.features.push(f); seq.push(f); added++;
  }
  const km = seq.map(f => drop(f.geometry.coordinates, c).km), dir = Math.sign(km[km.length - 1] - km[0]);
  for (let i = 0; i + 1 < km.length; i++) if ((km[i + 1] - km[i]) * dir <= 0) fail.push(`${id}: 차례 어긋남 ${seq[i].properties.name_ko}→${seq[i + 1].properties.name_ko}`);
  line.properties.stops = seq.map(f => f.properties.name_ko);
  line.properties.note = line.properties.note.replace(/ · 정거장 위치 공식 확인 중\(지도에 아직 안 찍음\): .*?(?= · 선형:|$)/, ' · 새 역의 이름은 가칭, 자리는 추정');
  console.log(id, seq.length + '곳:', line.properties.stops.join(' '));
}
if (fail.length) { console.error('멈춤 — 아무것도 안 씀\n' + fail.join('\n')); process.exit(1); }
// 역 증빙표: 새로 찍은 역은 자리가 추정이라 unconfirmed 로 센다
const MP = P('line-membership.json');
if (fs.existsSync(MP)) {
  const raw = fs.readFileSync(MP, 'utf8'), crlf = raw.includes('\r\n'), m = JSON.parse(raw), ind = (raw.replace(/\r/g, '').match(/\n( +)"/) || [, ''])[1].length;
  for (const id of Object.keys(ADD)) {
    const L = lines.features.find(f => f.properties.id === id).properties, on = stations.features.filter(s => s.properties.lines.includes(id));
    const est = on.filter(s => s.properties.pos_estimated).map(s => s.properties.name_ko);
    if (!m.lines[id]) m.summary.lines++;
    m.lines[id] = { name: L.name_ko, status: 'construction', stations: on.length, confirmed: on.length - est.length, sources: ['osm-geometry'], unconfirmed: est,
      provisional: true, partial: false, gap_reason: est.length ? `공사 중 — 자리 추정(발표 주소·거리를 선로 위에 맞춤): ${est.join('·')}` : '' };
  }
  let txt = JSON.stringify(m, null, ind); if (raw.replace(/\r/g, '').endsWith('\n')) txt += '\n';
  fs.writeFileSync(MP, crlf ? txt.replace(/\n/g, '\r\n') : txt);
}
fs.writeFileSync(P('lines.geojson'), JSON.stringify(lines)); fs.writeFileSync(P('stations.geojson'), JSON.stringify(stations));
console.log(`새 역 ${added}, 환승 이음 ${linked}, 전체 역 ${stations.features.length}`);
