// 회귀(1분의 값 1단계, 12-03): data/minute-value.json 이 원자료(station-price × access)를 다시 계산한 값과 같고,
// 동 묶음 키가 '구코드|동' 이라 같은 이름 다른 구(신사동: 강남구·은평구)가 섞이지 않는다.
// 기준값(클로드 원자료 재계산 12-03): 역 단위 −140.1 / 동 묶음 −144.6 / 동 묶음+위아래 2.5% 뺌 −120.7(n 132)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const J = p => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const mv = J('data/minute-value.json');
const price = J('data/station-price.json');
const access = J('data/access.json');
const M = createRequire(import.meta.url)(join(ROOT, 'data/build_minute_value.js'));

test('[MV-1] json = 원자료 다시 계산 (세 방법 slope·r·n)', () => {
  const g = M.computeForDest(price, access, 'gbd');
  for (const k of ['station', 'dong', 'dong_trim']) {
    assert.equal(mv[k].n, g[k].n, k + ' n');
    assert.ok(Math.abs(mv[k].slope - g[k].slope) <= 0.1, k + ' slope');
    assert.ok(Math.abs(mv[k].r - g[k].r) <= 0.01, k + ' r');
  }
  assert.equal(mv.headline, Math.round(Math.abs(mv.dong_trim.slope)));
  assert.equal(mv.headline_method, 'dong_trim');
});

test('[MV-2] 강남권: 가까울수록 비쌈(slope 음수), 표본 100 넘음, 관계 뚜렷(|r| ≥ 0.4)', () => {
  for (const k of ['station', 'dong', 'dong_trim']) {
    assert.ok(mv[k].slope < 0, k);
    assert.ok(mv[k].n >= 100, k);
    assert.ok(Math.abs(mv[k].r) >= 0.4, k);
  }
});

test('[MV-3] 도심·여의도는 관계 약해 화면에 안 씀(show false)', () => {
  for (const k of ['cbd', 'ybd']) {
    assert.ok(mv.others && mv.others[k], k);
    assert.equal(mv.others[k].show, false, k);
    assert.ok(Math.abs(mv.others[k].r) < 0.4, k);
  }
  assert.ok(!mv.others.pangyo, '판교는 강남과 겹친 효과라 넣지 않음');
});

test('[MV-4] 동 묶음 키 = 구코드|동 — 이름 같은 다른 구가 안 섞임', () => {
  const rows = M.groupByDong(M.collectSeoulStations(price, access, M.destIndex(access, 'gbd')));
  const keys = rows.map(r => r.key);
  assert.equal(new Set(keys).size, keys.length, '키 중복');
  const byName = {};
  for (const r of rows) { const d = r.key.split('|')[1]; (byName[d] = byName[d] || new Set()).add(r.key.split('|')[0]); }
  const multi = Object.entries(byName).filter(([, s]) => s.size > 1);
  for (const [d, s] of multi) assert.equal(rows.filter(r => r.key.endsWith('|' + d)).length, s.size, d + ' 은 구마다 따로');
});

test('[MV-5] 위아래 2.5% 빼기는 양쪽 같은 수', () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ x: i, y: i }));
  const t = M.trimByY(rows, 0.025);
  assert.equal(t.length, 38);
  assert.equal(Math.min(...t.map(r => r.y)), 1);
  assert.equal(Math.max(...t.map(r => r.y)), 38);
});
