// 제5차 국가철도망 구축계획(안) 수도권 레이어 데이터 무결성 시험 (v357)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = process.env.KR_RAIL_ROOT || process.cwd();

const { PLAN5_ITEMS } = require(join(ROOT, 'data/plan5_config.js'));
const { buildPlan5, BBOX, VALID_KINDS } = require(join(ROOT, 'data/build_plan5.js'));

const plan5Doc = JSON.parse(readFileSync(join(ROOT, 'data/plan5.geojson'), 'utf8'));
const linesDoc = JSON.parse(readFileSync(join(ROOT, 'data/lines.geojson'), 'utf8'));
const lineIds = new Set(linesDoc.features.map(f => f.properties.id));

function iterCoords(g) {
  if (g.type === 'LineString') return g.coordinates;
  if (g.type === 'MultiLineString') return g.coordinates.flat();
  return [];
}

test('[P5-1] plan5.geojson 이 plan5_config.js 다시 빌드한 결과와 완전히 같다', () => {
  const { doc } = buildPlan5();
  assert.deepEqual(plan5Doc, doc);
});

test('[P5-2] 전체 항목(features + unmapped) id 겹침이 0이다', () => {
  const allIds = [
    ...plan5Doc.features.map(f => f.properties.id),
    ...(plan5Doc.unmapped || []).map(u => u.id),
  ];
  assert.equal(allIds.length, PLAN5_ITEMS.length);
  assert.equal(new Set(allIds).size, allIds.length, '중복 id 존재');
  for (const id of allIds) {
    assert.match(id, /^p5-[a-z0-9-]+$/, `id 형식 불일치: ${id}`);
  }
});

test('[P5-3] 모든 feature 에 src 가 있고 kind 가 3가지(신규·이월·추가 검토) 중 하나이며 style 이 맞다', () => {
  assert.ok(plan5Doc.features.length > 0);
  for (const f of plan5Doc.features) {
    const p = f.properties;
    assert.ok(p.src && typeof p.src === 'string' && p.src.startsWith('http'), `[${p.id}] src 누락/오류`);
    assert.ok(VALID_KINDS.has(p.kind), `[${p.id}] 잘못된 kind: ${p.kind}`);
    const expectedStyle = p.kind === '추가 검토' ? 'review' : 'plan';
    assert.equal(p.style, expectedStyle, `[${p.id}] style 불일치`);
    assert.equal(typeof p.approx, 'boolean', `[${p.id}] approx 불리언 아님`);
    assert.equal(typeof p.upgrade, 'boolean', `[${p.id}] upgrade 불리언 아님`);
  }
  for (const u of (plan5Doc.unmapped || [])) {
    assert.ok(u.src && u.src.startsWith('http'), `[${u.id}] unmapped src 누락`);
    assert.ok(VALID_KINDS.has(u.kind), `[${u.id}] unmapped 잘못된 kind: ${u.kind}`);
    assert.ok(u.reason && u.reason.length > 0, `[${u.id}] unmapped reason 누락`);
  }
});

test('[P5-4] 모든 좌표가 수도권 상자(126.0~128.05, 36.7~38.36) 안이다', () => {
  for (const f of plan5Doc.features) {
    const p = f.properties;
    const coords = iterCoords(f.geometry);
    assert.ok(coords.length >= 2, `[${p.id}] 좌표 2개 미만`);
    for (const [lon, lat] of coords) {
      assert.ok(
        lon >= BBOX.minLon && lon <= BBOX.maxLon && lat >= BBOX.minLat && lat <= BBOX.maxLat,
        `[${p.id}] 좌표 범위 초과: [${lon}, ${lat}] (허용: ${BBOX.minLon}~${BBOX.maxLon}, ${BBOX.minLat}~${BBOX.maxLat})`
      );
    }
  }
});

test('[P5-5] src·src2 및 config 내 모든 출처 URL 에 vertexaisearch 리다이렉트가 없다', () => {
  for (const f of plan5Doc.features) {
    const p = f.properties;
    assert.doesNotMatch(String(p.src || ''), /vertexaisearch/i, `[${p.id}] src 리다이렉트`);
    assert.doesNotMatch(String(p.src2 || ''), /vertexaisearch/i, `[${p.id}] src2 리다이렉트`);
  }
  for (const u of (plan5Doc.unmapped || [])) {
    assert.doesNotMatch(String(u.src || ''), /vertexaisearch/i, `[${u.id}] unmapped src 리다이렉트`);
    assert.doesNotMatch(String(u.src2 || ''), /vertexaisearch/i, `[${u.id}] unmapped src2 리다이렉트`);
  }
  for (const item of PLAN5_ITEMS) {
    assert.doesNotMatch(String(item.src || ''), /vertexaisearch/i, `[${item.id}] config src 리다이렉트`);
    assert.doesNotMatch(String(item.src2 || ''), /vertexaisearch/i, `[${item.id}] config src2 리다이렉트`);
    if (item.geom && Array.isArray(item.geom.sketch)) {
      for (const pt of item.geom.sketch) {
        if (pt.src) {
          assert.doesNotMatch(String(pt.src), /vertexaisearch/i, `[${item.id}] sketch(${pt.place}) src 리다이렉트`);
        }
      }
    }
  }
});

test('[P5-6] (가)·(나)형은 lines.geojson 에 해당 id 가 있고 line_page 가 실제 파일과 일치한다', () => {
  const lineBacked = plan5Doc.features.filter(f => f.properties.mode === 'line' || f.properties.mode === 'slice');
  assert.ok(lineBacked.length >= 13, '기존 앱 선·개량 구간 13건 이상');
  for (const f of lineBacked) {
    const p = f.properties;
    assert.ok(p.line_id && lineIds.has(p.line_id), `[${p.id}] lines.geojson 에 '${p.line_id}' 없음`);
    const expectedPage = existsSync(join(ROOT, 'line', p.line_id + '.html')) ? ('line/' + p.line_id + '.html') : null;
    assert.equal(p.line_page, expectedPage, `[${p.id}] line_page 불일치`);
  }
});
