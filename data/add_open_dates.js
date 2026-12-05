/* 운행 중 노선의 개통일 → data/lines.geojson (노선의 opened 칸)
 *
 * 왜: 노선 페이지·노선 카드에 운행 중 노선의 개통일이 없었다(v349 로컬 검사, SRT 페이지). 운행 노선 72개 중
 *     개통일이 있는 건 SRT 하나뿐이라, 반중력이 공식 자료로 71개를 조사하고(12-06 job 20261206-002830)
 *     클로드가 검수한 값만 data/_open-dates.json 에 둔다.
 * 규칙: confidence 'low' 이거나 first_open 이 비면 넣지 않는다(짐작 금지). 이미 opened 가 있으면 덮지 않는다.
 * 글 모양: '2009-07-24 (개화~신논현) · 최근 연장 2018-12-01 (종합운동장~중앙보훈병원)'
 * 실행: node data/add_open_dates.js   (같은 값이면 바뀌는 것 없음)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const LP = path.join(__dirname, 'lines.geojson');
const DP = path.join(__dirname, '_open-dates.json');

function text(d) {
  let t = d.first_open + (d.first_section ? ` (${d.first_section})` : '');
  if (d.last_extension) t += ` · 최근 연장 ${d.last_extension}` + (d.last_section ? ` (${d.last_section})` : '');
  return t;
}

const raw = fs.readFileSync(LP, 'utf8');
const lines = JSON.parse(raw);
const doc = JSON.parse(fs.readFileSync(DP, 'utf8'));
let put = 0, skip = 0;
for (const d of doc.lines) {
  const f = lines.features.find(x => x.properties.id === d.id);
  if (!f) { console.error('노선 없음: ' + d.id); process.exit(1); }
  if (f.properties.status !== 'open') { console.error('운행 중 아님: ' + d.id); process.exit(1); }
  if (!d.first_open || d.confidence === 'low') { skip++; continue; }
  const t = text(d);
  if (f.properties.opened && f.properties.opened !== t && !f.properties.opened_src) { skip++; continue; }
  if (f.properties.opened !== t) { f.properties.opened = t; f.properties.opened_src = d.source_url || ''; put++; }
}
if (put) fs.writeFileSync(LP, JSON.stringify(lines) + (raw.endsWith('\n') ? '\n' : ''));
console.log(`개통일 넣음 ${put} · 건너뜀 ${skip} · 표 ${doc.lines.length}줄`);
