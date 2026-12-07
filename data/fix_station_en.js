/* 역 영문명(name_en) 정리 스크립트.
 *
 * 규칙:
 * - 공식 고시·운영사 발표로 확인된 영문명만 OFFICIAL_EN 에 출처·확인일과 함께 적는다.
 * - 계획·가칭역 등 공식 영문명이 확인되지 않은 역은 빈칸("")으로 둔다.
 * - name_en 칸에 한글이 잘못 들어간 항목(예: 가칭역 한글 복사)은 빈칸("")으로 비운다.
 *
 * 실행: node data/fix_station_en.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const SP = path.join(__dirname, 'stations.geojson');
const HANGUL_RE = /[가-힣]/;

// 공식 영문명 확인표: { [stationId]: { en: 'Official Name', src: 'https://...', checked: 'YYYY-MM-DD' } }
// 미확정·가칭역·공식 영문 고시 미확인 역은 여기에 넣지 않고 빈칸("")으로 유지한다.
const OFFICIAL_EN = {};

function run() {
  const raw = fs.readFileSync(SP, 'utf8');
  const doc = JSON.parse(raw);
  let filled = 0;
  let cleared = 0;

  for (const f of doc.features) {
    const p = f.properties;
    const spec = OFFICIAL_EN[p.id];
    if (spec && spec.en) {
      if (p.name_en !== spec.en) {
        p.name_en = spec.en;
        filled++;
      }
      continue;
    }
    if (typeof p.name_en === 'string' && HANGUL_RE.test(p.name_en)) {
      p.name_en = '';
      cleared++;
    }
  }

  if (filled || cleared) {
    fs.writeFileSync(SP, JSON.stringify(doc));
  }
  console.log(`영문명 정리 완료: 채움 ${filled}건, 한글 오기 비움 ${cleared}건`);
}

if (require.main === module) run();
module.exports = { OFFICIAL_EN };
