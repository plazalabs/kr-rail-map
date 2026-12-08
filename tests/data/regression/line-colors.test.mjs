// 회귀(v356, 12-08): 수도권 노선색 = 확인된 공식 값.
// 12-08 회장님 "수도권은 무조건 맞아야 한다" — 공사 노선을 넣으며 색을 공식 확인 없이 골라
// 신안산선(청록)·동북선·위례선이 틀렸던 것. 값 출처: itwiki 「틀:한국 철도 노선색」 + 나무위키 대조(반중력 조사 + 클로드 확인).
// 공식 색이 바뀌면 여기와 data/fix_colors.py 를 같이 고친다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const lines = JSON.parse(readFileSync(join(ROOT, 'data/lines.geojson'), 'utf8'));

const CAPITAL = {
  'seoul-metropolitan-subway-line-1': '#0052A4',
  'seoul-subway-line-2': '#00A84D',
  'seoul-metro-line-3': '#EF7C1C',
  'seoul-metropolitan-subway-line-4': '#00A5DE',
  'seoul-subway-line-5': '#996CAC',
  'seoul-subway-line-6': '#CD7C2F',
  'seoul-subway-line-7': '#747F00',
  'seoul-subway-line-8': '#E6186C',
  'seoul-subway-line-9': '#BDB092',
  'gyeongui-jungang-line': '#77C4A3',
  'gyeongui-line-seoul': '#77C4A3',
  'suin-bundang-line': '#F5A200',
  'seoul-metropolitan-subway-gyeonggang-line': '#003DA5',
  'seoul-metropolitan-subway-gyeongchun-line': '#0C8E72',
  'seoul-metropolitan-subway-shinbundang-line': '#D4003B',
  'arex': '#0090D2',
  'incheon-subway-line-1': '#7CA8D5',
  'incheon-subway-line-2': '#ED8B00',
  'uijeongbu-lrt': '#FDA600',
  'yongin-light-rail-transit': '#509F22',
  'ui-sinseol-line': '#B0CE18',
  'gimpo-goldline': '#A17800',
  'sillim-line': '#6789CA',
  'seoul-metropolitan-subway-seohae-line': '#81A914',
  'great-train-express-line-a': '#9A6292',
  'gtx-b': '#234699',
  'gtx-c': '#306E5B',
  'incheon-airport-maglev-line-eastbound': '#FFCD12',
  // 공사 중 — v356 고침
  'sinansan-line': '#F04938',
  'dongbuk-line': '#B21935',
  'wirye-line': '#808080',
  // 연장선 = 본선 색
  'seoul-subway-line-9-phase4': '#BDB092',
  'seoul-subway-line-7-cheongna': '#747F00',
  'dobongsan-okjeong-line': '#747F00',
  'okjeong-pocheon-line': '#747F00',
  'shinbundang-line-homaesil': '#D4003B',
  'ui-sinseol-bangak': '#B0CE18',
  'wolgot-pangyo-line': '#003DA5',
  'yeoju-wonju-line': '#003DA5',
  'gtx-a-changneung': '#9A6292',
  'gtx-a-seoul-suseo': '#9A6292',
  'gtx-a-pyeongtaek': '#9A6292',
  'gtx-c-sangnoksu': '#306E5B',
};

test('수도권 노선색이 확인된 공식 값과 같다 (v356)', () => {
  const byId = new Map();
  for (const f of lines.features) byId.set(f.properties.id, f.properties);
  const wrong = [];
  for (const [id, want] of Object.entries(CAPITAL)) {
    const p = byId.get(id);
    if (!p) { wrong.push(`${id}: 노선 없음`); continue; }
    if (String(p.color || '').toUpperCase() !== want) wrong.push(`${p.name_ko}(${id}): ${p.color} → ${want}`);
  }
  assert.deepEqual(wrong, []);
});

test('같은 id 의 조각들이 모두 같은 색 (v356)', () => {
  const seen = new Map(), mixed = [];
  for (const f of lines.features) {
    const { id, color } = f.properties;
    const c = String(color || '').toUpperCase();
    if (seen.has(id) && seen.get(id) !== c) mixed.push(`${id}: ${seen.get(id)} / ${c}`);
    else seen.set(id, c);
  }
  assert.deepEqual(mixed, []);
});
