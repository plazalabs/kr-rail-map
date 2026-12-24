/* 몇분컷 55 정합성 · 변동(changes) · 금지 문구/구ID 누출 0건 검사 (v368)
 * 실행: node tests/ladder-55.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const readJson = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const readText = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (info != null ? ' — ' + info : ''));
  }
}

const idx = readJson('data/ladder-index.json');
const ser = readJson('data/ladder-series-seoul.json');
const base = idx.base || {};

console.log('\n[1. 몇분컷 55 기본 스키마 · 55곳 · years 6필드]');
{
  check('base.label === "몇분컷 55" && base.size === 55',
    base.label === '몇분컷 55' && base.size === 55,
    `label=${base.label} size=${base.size}`);
  check('base.rule 이 yearly_cap_top55 계열',
    /^yearly_cap_top55(?:_prev_year_now|_insufficient_now)?$/.test(base.rule || ''),
    base.rule);
  check('base.as_of · base.apply_year · base.gukpyeong_n 존재',
    typeof base.as_of === 'string' && /^\d{4}-12$/.test(base.as_of)
    && typeof base.apply_year === 'number' && base.apply_year === parseInt(String(idx.basis.to).slice(0, 4), 10)
    && base.as_of === `${base.apply_year - 1}-12`
    && typeof base.gukpyeong_n === 'number' && base.gukpyeong_n >= base.now_n && base.gukpyeong_n <= 55,
    `as_of=${base.as_of} apply_year=${base.apply_year} gp=${base.gukpyeong_n} now_n=${base.now_n}`);
  check('base.now 유효 · now_n >= 28',
    typeof base.now === 'number' && base.now > 0 && typeof base.now_n === 'number' && base.now_n >= 28,
    `now=${base.now} now_n=${base.now_n}`);

  const REQ_KEYS = ['cap_eok', 'display_name', 'id', 'qualified', 'rank', 'sgg'];
  const years = Object.keys(base.years || {}).sort();
  check('base.years 2016~최신 연도 모두 55곳',
    years.length >= 11 && years[0] === '2016'
    && years.every(y => Array.isArray(base.years[y]) && base.years[y].length === 55),
    years.map(y => `${y}:${(base.years[y] || []).length}`).join(', '));

  let badItem = null;
  for (const y of years) {
    const arr = base.years[y] || [];
    const seen = new Set();
    for (let i = 0; i < arr.length; i++) {
      const it = arr[i];
      const ks = Object.keys(it || {}).sort();
      // 12-13 F2(회장 결정 Q1·Q2): 선택 표시 few_deals_new(신축 예외)·cap_est(면적대 없어 추정)는 true 일 때만 붙는다
      const OPT_KEYS = ['cap_est', 'few_deals_new'];
      if (OPT_KEYS.some(k => k in it && it[k] !== true)
        || JSON.stringify(ks.filter(k => !OPT_KEYS.includes(k))) !== JSON.stringify(REQ_KEYS)
        || it.rank !== i + 1
        || typeof it.id !== 'string' || !it.id
        || typeof it.display_name !== 'string' || !it.display_name
        || typeof it.sgg !== 'string'
        || typeof it.cap_eok !== 'number' || it.cap_eok <= 0
        || typeof it.qualified !== 'boolean'
        || seen.has(it.id)) {
        badItem = `${y}[${i}]: ${JSON.stringify(it)}`;
        break;
      }
      seen.add(it.id);
    }
    if (badItem) break;
  }
  check('base.years 모든 원소 정확히 6필드·중복 id 없음·rank 1..55', !badItem, badItem);

  const curOk = Array.isArray(base.current) && base.current.length === 55
    && JSON.stringify(base.current) === JSON.stringify(base.years[String(base.apply_year)]);
  check('base.current === base.years[apply_year] (동일 6필드 구조)', curOk);

  const qOk = Array.isArray(ser.base) && ser.base.every(cell => cell === null || (Array.isArray(cell) && cell[1] >= 19));
  check('series.base 모든 비-null 분기 참여 단지 수 >= 19', qOk);
}

console.log('\n[2. base.changes 정합성 (2017~, |Y|=|Y-1|+in-out, in∩out=∅)]');
{
  const ch = base.changes || {};
  const years = Object.keys(base.years || {}).sort();
  check('changes["2016"] 미생성', !('2016' in ch));

  const expChangeYears = years.slice(1);
  check('changes 연도 키가 2017..최신과 정확히 일치',
    JSON.stringify(Object.keys(ch).sort()) === JSON.stringify(expChangeYears),
    JSON.stringify(Object.keys(ch).sort()));

  const VALID_IN = new Set(['new_build', 'rank_up', 're_entry']);
  const VALID_OUT = new Set(['rank_out', 'low_trades']);
  let badCh = null;
  for (let i = 1; i < years.length; i++) {
    const y = years[i];
    const py = years[i - 1];
    const row = ch[y];
    if (!row || !Array.isArray(row.in) || !Array.isArray(row.out)) {
      badCh = `${y}: missing in/out`;
      break;
    }
    const prevIds = new Set((base.years[py] || []).map(x => x.id));
    const curIds = new Set((base.years[y] || []).map(x => x.id));
    const inIds = new Set(row.in.map(x => x.id));
    const outIds = new Set(row.out.map(x => x.id));
    const overlap = [...inIds].filter(id => outIds.has(id));
    const eqSize = curIds.size === prevIds.size + inIds.size - outIds.size;
    const exactIn = [...inIds].every(id => curIds.has(id) && !prevIds.has(id))
      && [...curIds].filter(id => !prevIds.has(id)).length === inIds.size;
    const exactOut = [...outIds].every(id => prevIds.has(id) && !curIds.has(id))
      && [...prevIds].filter(id => !curIds.has(id)).length === outIds.size;
    const reasonsOk = row.in.every(x => VALID_IN.has(x.reason))
      && row.out.every(x => VALID_OUT.has(x.reason));
    if (overlap.length || !eqSize || !exactIn || !exactOut || !reasonsOk) {
      badCh = `${y}: overlap=${overlap.length} eqSize=${eqSize} exactIn=${exactIn} exactOut=${exactOut} reasonsOk=${reasonsOk}`;
      break;
    }
  }
  check('모든 연도 |Y|=|Y-1|+in-out · in∩out=∅ · 집합·사유 완전 정합', !badCh, badCh);

  const re2017 = (ch['2017'] && ch['2017'].in || []).filter(x => x.reason === 're_entry');
  check('2017년 changes 에 re_entry 없음', re2017.length === 0, JSON.stringify(re2017));
}

console.log('\n[3. 금지 문구 · 구 식별자 0건 검사 (구 명칭 · 구 ID · 외부 지수명)]');
{
  // 정규식은 자기 자신 오탐을 피하기 위해 분리 조립
  const RE_OLD_NAME = new RegExp('시총\\s*' + '50');
  const RE_OLD_ID = new RegExp('leader' + '50');
  // 숫자 뒤 용량 단위(예: 120K+B) 및 toFixed(...) + 'K'+'B' 포맷만 제외하고 단독/어두 표기 검사
  const RE_EXT_BRAND = new RegExp('(?<![0-9.])' + 'K' + 'B(?![a-zA-Z])');
  const RE_BYTE_UNIT_FMT = new RegExp("\\.toFixed\\([^)]*\\)\\s*\\+\\s*['\"]" + 'K' + "B['\"]", 'g');

  function walk(dir, out) {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'node_modules' || ent.name === 'fixtures' || ent.name === 'test-results') continue;
        walk(full, out);
      } else if (/\.(html|js|mjs|json|md)$/.test(ent.name)) {
        out.push(full);
      }
    }
  }

  const targets = [
    path.join(ROOT, 'ladder.html'),
    path.join(ROOT, 'docs', 'PRODUCT.md'),
    path.join(ROOT, 'docs', 'INVARIANTS.md'),
    path.join(ROOT, 'data', 'ladder-index.json'),
    path.join(ROOT, 'data', 'ladder-series-seoul.json'),
  ];
  walk(path.join(ROOT, 'js'), targets);
  walk(path.join(ROOT, 'tests'), targets);

  const hitsOldName = [];
  const hitsOldId = [];
  const hitsExtBrand = [];

  for (const full of targets) {
    if (!fs.existsSync(full)) continue;
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    const text = fs.readFileSync(full, 'utf8');
    if (RE_OLD_NAME.test(text)) hitsOldName.push(rel);
    if (RE_OLD_ID.test(text)) hitsOldId.push(rel);
    const scrubbed = text.replace(RE_BYTE_UNIT_FMT, '');
    if (RE_EXT_BRAND.test(scrubbed)) {
      const lines = scrubbed.split(/\r?\n/);
      lines.forEach((ln, idxL) => {
        if (RE_EXT_BRAND.test(ln)) hitsExtBrand.push(`${rel}:${idxL + 1}: ${ln.trim().slice(0, 80)}`);
      });
    }
  }

  check('대상 전체 구 명칭(50) 0건', hitsOldName.length === 0, hitsOldName.join(', '));
  check('대상 전체 구 식별자(50) 0건', hitsOldId.length === 0, hitsOldId.join(', '));
  check('대상 전체 외부 지수 표기 0건', hitsExtBrand.length === 0, hitsExtBrand.slice(0, 10).join(' | '));
}

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
