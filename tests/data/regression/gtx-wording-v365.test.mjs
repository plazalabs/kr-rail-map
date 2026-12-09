// 회귀(v365): GTX-C 날짜 문구 · GTX-D·E·F 설명 첫 줄을 5차 계획(안) 기준으로 일치 (GTX-G·H 유지)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');
const lines = JSON.parse(read('data/lines.geojson'));
const byId = id => lines.features.find(f => f.properties && f.properties.id === id);

test('[R-365-1] lines.geojson gtx-d·e·f note 에 "2024년 정부 구상안" 없음 · "제5차 국가철도망 구축계획(안)" 있음', () => {
  for (const id of ['gtx-d', 'gtx-e', 'gtx-f']) {
    const f = byId(id);
    assert.ok(f, `${id} 노선 없음`);
    const note = String(f.properties.note || '');
    assert.ok(!note.includes('2024년 정부 구상안'), `${id} note 에 예전 문구("2024년 정부 구상안") 남아 있음: ${note}`);
    assert.ok(note.includes('제5차 국가철도망 구축계획(안)'), `${id} note 에 "제5차 국가철도망 구축계획(안)" 없음: ${note}`);
    assert.ok(note.includes('세부 경유지는 2024년 구상안 기준, 최종 고시 후 확정'), `${id} note 에 경유지 기준 문구 없음: ${note}`);
  }
  const fNote = String(byId('gtx-f').properties.note || '');
  assert.ok(fNote.includes('수도권 순환'), `gtx-f note 에 "수도권 순환" 유지 안 됨: ${fNote}`);
});

test('[R-365-2] gtx-c 문구에 "2026-09-15 착공" 과 "2026-09-14 발표" 둘 다 있음 (상록수 갈래도 2026-09-15 착공)', () => {
  const gtxc = byId('gtx-c');
  assert.ok(gtxc, 'gtx-c 노선 없음');
  const opened = String(gtxc.properties.opened || '');
  assert.ok(opened.includes('2026-09-15 착공'), `gtx-c opened 에 "2026-09-15 착공" 없음: ${opened}`);
  assert.ok(opened.includes('2026-09-14 발표'), `gtx-c opened 에 "2026-09-14 발표" 없음: ${opened}`);
  assert.ok(!opened.includes('2026년 9월 본공사 착공'), `gtx-c opened 에 예전 날짜 문구 남음: ${opened}`);

  const page = read('line/gtx-c.html');
  assert.ok(page.includes('2026-09-15 착공'), 'line/gtx-c.html 에 "2026-09-15 착공" 없음');
  assert.ok(page.includes('2026-09-14 발표'), 'line/gtx-c.html 에 "2026-09-14 발표" 없음');

  const dataHtml = read('data.html');
  assert.ok(dataHtml.includes('2026-09-15 착공 (국토교통부 2026-09-14 발표)'), 'data.html 에 GTX-C 새 날짜 문구 없음');

  const sn = byId('gtx-c-sangnoksu');
  assert.ok(sn, 'gtx-c-sangnoksu 노선 없음');
  assert.ok(String(sn.properties.note || '').includes('2026-09-15 착공'), 'gtx-c-sangnoksu note 에 "2026-09-15 착공" 없음');
  assert.ok(String(sn.properties.opened || '').includes('2026-09-15 착공'), 'gtx-c-sangnoksu opened 에 "2026-09-15 착공" 없음');
  assert.ok(!String(sn.properties.note || '').includes('2026년 9월 본공사 착공'), 'gtx-c-sangnoksu note 에 예전 문구 남음');
  assert.ok(!String(sn.properties.opened || '').includes('2026년 9월 본공사 착공'), 'gtx-c-sangnoksu opened 에 예전 문구 남음');

  const addSn = read('data/add_sangnoksu.js');
  assert.ok(addSn.includes('2026-09-15 착공'), 'data/add_sangnoksu.js 에 "2026-09-15 착공" 없음');
  assert.ok(!addSn.includes('2026년 9월 본공사 착공'), 'data/add_sangnoksu.js 에 예전 문구 남음');
});

test('[R-365-3] gtx-g·h note 변경 없음 (경기도 제안 · 5차 추가 검토 유지)', () => {
  const expected = '경기도 제안 (GTX 플러스, 2024) — 정부 계획 미반영, 노선·역 변경 가능. 색상 임시(공식 미정) · 선형: 역과 역을 이은 개략선(자체 작성) — 실제 선로 모양이 아님';
  for (const id of ['gtx-g', 'gtx-h']) {
    const f = byId(id);
    assert.ok(f, `${id} 노선 없음`);
    assert.equal(f.properties.note, expected, `${id} note 가 변경됨`);
    assert.equal(f.properties.plan5, '5차 추가 검토', `${id} plan5 배지 변경됨`);
  }
});
