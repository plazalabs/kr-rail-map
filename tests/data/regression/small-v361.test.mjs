// 회귀(v361): 베타 전 작은 정리 2·4·5·6 번 문자열·로직 검사
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');
const require = createRequire(import.meta.url);

test('[R-361-2] 노선 설명(note)과 timeline.js 에 내부 노선 ID(gtx-c-sangnoksu 등)가 그대로 남지 않는다', () => {
  const lines = JSON.parse(read('data/lines.geojson'));
  const ids = lines.features.map(f => f.properties && f.properties.id).filter(Boolean);
  const leaked = [];
  for (const f of lines.features) {
    const note = String((f.properties && f.properties.note) || '');
    for (const id of ids) {
      const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp('(^|[^a-z0-9-])' + esc + '(?=$|[^a-z0-9-])').test(note)) {
        leaked.push(`${f.properties.id}: ${id}`);
      }
    }
  }
  assert.deepEqual(leaked, [], `note 에 내부 노선 ID 노출: ${leaked.join(', ')}`);
  const gtxc = lines.features.find(f => f.properties.id === 'gtx-c');
  assert.ok(gtxc && gtxc.properties.note.includes('GTX-C 상록수 갈래'), 'GTX-C note 에 사람 이름 없음');
  const tl = read('js/timeline.js');
  assert.match(tl, /function humanizeNote\(/, 'js/timeline.js 에 humanizeNote 헬퍼 없음');
  assert.match(tl, /note:\s*humanizeNote\(/, 'js/timeline.js buildEntries 가 humanizeNote 를 쓰지 않음');
});

test('[R-361-4] 역 수 0: 운행 중은 빈 문자열, 공사·계획은 v355 "정거장 위치 확인 중" 그대로 · timeline.js 는 0역을 붙이지 않는다', () => {
  const LineStatus = require(join(ROOT, 'js/line-status.js'));
  assert.equal(LineStatus.stationLabel({ status: 'construction' }, 0, { short: true }), LineStatus.NO_STATIONS);
  assert.equal(LineStatus.stationLabel({ status: 'open' }, 0, { short: true }), '');
  assert.equal(LineStatus.stationLabel({ status: 'planned' }, 0), LineStatus.NO_STATIONS);
  assert.equal(LineStatus.stationLabel({ status: 'open' }, 12), '12역');
  const tl = read('js/timeline.js');
  assert.match(tl, /else if \(e\.stations != null && e\.stations > 0\)/, 'timeline.js itemHtml 에 stations > 0 검사 없음');
});

test('[R-361-5] 노선도 역 카드 지도에서 보기 단추에 white-space:nowrap 과 flex-shrink:0, 단추 줄 flex-wrap:wrap 이 있다', () => {
  const dg = read('js/diagram.js');
  assert.match(dg, /display:flex;flex-wrap:wrap;gap:5px;margin-top:8px/, '역 카드 단추 줄 flex-wrap:wrap 없음');
  const infoBtn = dg.match(/<button data-act="info"[^>]*>지도에서 보기<\/button>/);
  assert.ok(infoBtn, '지도에서 보기 단추 없음');
  assert.match(infoBtn[0], /white-space:nowrap/, '지도에서 보기 단추 white-space:nowrap 없음');
  assert.match(infoBtn[0], /flex-shrink:0/, '지도에서 보기 단추 flex-shrink:0 없음');
});

test('[R-361-6] build_pages.py 의 노선 페이지 5차 배지에 노선 카드(app.js)와 같은 title 이 붙는다', () => {
  const app = read('js/app.js');
  const m = app.match(/plan5\.title\s*=\s*p\.plan5\s*\?\s*'([^']+)'/);
  assert.ok(m, 'js/app.js 에서 plan5.title 문자열을 찾지 못함');
  const expectedTitle = m[1];
  const py = read('build_pages.py');
  assert.ok(py.includes(expectedTitle), `build_pages.py 에 5차 배지 title 문구 없음: ${expectedTitle}`);
  assert.match(py, /<span class="p5" title="/, 'build_pages.py <span class="p5"> 에 title 속성 없음');
});
