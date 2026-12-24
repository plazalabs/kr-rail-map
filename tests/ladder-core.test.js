/* 서울 아파트 계보(ladder.html · js/ladder-core.js · js/ladder-page.js) 단위 시험
 * 실행: node tests/ladder-core.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const LC = require(path.join(ROOT, 'js/ladder-core.js'));

const readJson = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const readText = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const idx = readJson('data/ladder-index.json');
const serDoc = readJson('data/ladder-series-seoul.json');
const complexes = idx.complexes;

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

console.log('\n[반올림] roundPy (Python round ties-to-even 일치)');
check('0.5 → 0, 1.5 → 2, 2.5 → 2, 3.5 → 4',
  LC.roundPy(0.5, 0) === 0 && LC.roundPy(1.5, 0) === 2 && LC.roundPy(2.5, 0) === 2 && LC.roundPy(3.5, 0) === 4);
check('분기 연수 span 반올림: 1/4 → 0.2, 13/4 → 3.2, 33/4 → 8.2, 15/4 → 3.8',
  LC.roundPy(1 / 4, 1) === 0.2 && LC.roundPy(13 / 4, 1) === 3.2 && LC.roundPy(33 / 4, 1) === 8.2 && LC.roundPy(15 / 4, 1) === 3.8);
check('배수 반올림: 1.125 → 1.12, 1.135 → 1.14, 1.005 → 1.0',
  LC.roundPy(1.125, 2) === 1.12 && LC.roundPy(1.135, 2) === 1.14 && LC.roundPy(1.005, 2) === 1.0);

console.log(`\n[전수 일치] rankOf · rankMap (${complexes.length}단지)`);
{
  const rm = LC.rankMap(complexes);
  check('rankedCount · fewCount가 ladder-index.json 메타와 일치',
    rm.rankedCount === idx.ranked_count && rm.fewCount === idx.few_count,
    `${rm.rankedCount}/${rm.fewCount} vs ${idx.ranked_count}/${idx.few_count}`);

  let badRank = 0, firstBad = null;
  for (const c of complexes) {
    const r1 = LC.rankOf(c, complexes);
    const r2 = rm.ranks[c.id];
    if (r1 !== c.rank || r2 !== c.rank) {
      badRank++;
      if (!firstBad) firstBad = `${c.id} ${c.display_name}: got ${r1}/${r2}, want ${c.rank}`;
    }
  }
  check(`전체 ${complexes.length}단지 rankOf · rankMap 100% 일치`, badRank === 0, firstBad);

  // 표준 경쟁 순위(1, 2, 2, 4) 확인
  const toy = [
    { id: 'a', now: 300000 },
    { id: 'b', now: 200000 },
    { id: 'c', now: 200000 },
    { id: 'd', now: 100000 },
    { id: 'e', now: null }
  ];
  const tr = LC.rankMap(toy).ranks;
  check('표준 경쟁 순위 1, 2, 2, 4 및 null 처리',
    tr.a === 1 && tr.b === 2 && tr.c === 2 && tr.d === 4 && tr.e === null,
    JSON.stringify(tr));
}

console.log(`\n[전수 일치] pickUp · narrow (${complexes.length}단지)`);
{
  let badUp = 0, firstUpBad = null;
  let badNarrow = 0, firstNarrowBad = null;
  let badNarrowNoQ = 0, firstNoQBad = null;
  let foundCount = 0;

  for (const c of complexes) {
    const got = LC.pickUp(c, complexes, idx.step_pp);
    const exp = c.up;
    const sameBasic = got.status === exp.status
      && got.id === exp.id
      && got.scope === exp.scope
      && got.gap_man === exp.gap_man
      && got.g_now === exp.g_now
      && got.display_name === exp.display_name;
    if (!sameBasic) {
      badUp++;
      if (!firstUpBad) {
        firstUpBad = `${c.id} ${c.display_name}: got=${JSON.stringify({ s: got.status, id: got.id, sc: got.scope, g: got.gap_man, gn: got.g_now })} want=${JSON.stringify({ s: exp.status, id: exp.id, sc: exp.scope, g: exp.gap_man, gn: exp.g_now })}`;
      }
    }

    if (exp.status === 'found') {
      foundCount++;
      const meS = serDoc.series[c.id] || [];
      const upS = serDoc.series[exp.id] || [];
      const nr = LC.narrow(meS, upS, exp.g_now, serDoc.quarters);
      const sameNr = nr.narrow_k === exp.narrow_k
        && nr.narrow_n === exp.narrow_n
        && nr.narrow_span === exp.narrow_span
        && nr.narrow_ok === exp.narrow_ok;
      if (!sameNr) {
        badNarrow++;
        if (!firstNarrowBad) {
          firstNarrowBad = `${c.id}→${exp.id}: got=${JSON.stringify(nr)} want=${JSON.stringify({ k: exp.narrow_k, n: exp.narrow_n, span: exp.narrow_span, ok: exp.narrow_ok })}`;
        }
      }
      const nrNoQ = LC.narrow(meS, upS, exp.g_now);
      if (nrNoQ.narrow_k !== nr.narrow_k || nrNoQ.narrow_n !== nr.narrow_n || nrNoQ.narrow_span !== nr.narrow_span || nrNoQ.narrow_ok !== nr.narrow_ok) {
        badNarrowNoQ++;
        if (!firstNoQBad) firstNoQBad = `${c.id}→${exp.id}`;
      }
    }
  }
  check(`전체 ${complexes.length}단지 pickUp 100% 일치`, badUp === 0, firstUpBad);
  check(`한 칸 위 ${foundCount}쌍 narrow(quarters 포함) 100% 일치`, badNarrow === 0, firstNarrowBad);
  check(`한 칸 위 ${foundCount}쌍 narrow(quarters 생략) 100% 일치`, badNarrowNoQ === 0, firstNoQBad);
}

console.log('\n[몇분컷 55 기준 스키마 · 배지]');
{
  const b = idx.base || {};
  check('base.label="몇분컷 55" · size=55 · 구 필드(names/display_names/kaptCodes/ids) 제거',
    b.label === '몇분컷 55'
    && b.size === 55
    && typeof b.as_of === 'string' && /^\d{4}-12$/.test(b.as_of)
    && typeof b.apply_year === 'number'
    && typeof b.gukpyeong_n === 'number'
    && !('names' in b) && !('display_names' in b) && !('kaptCodes' in b) && !('ids' in b),
    JSON.stringify(Object.keys(b)));

  const startY = parseInt(String(idx.basis.from).slice(0, 4), 10);
  const endY = parseInt(String(idx.basis.to).slice(0, 4), 10);
  const allYearsOk = b.years && Array.from({ length: endY - startY + 1 }, (_, i) => String(startY + i))
    .every(y => Array.isArray(b.years[y]) && b.years[y].length === 55
      && b.years[y].every(it => it && typeof it.id === 'string' && typeof it.display_name === 'string'
        && typeof it.sgg === 'string' && typeof it.rank === 'number'
        && typeof it.cap_eok === 'number' && typeof it.qualified === 'boolean'));
  check(`base.years(${startY}~${endY}) 연도별 55곳 6필드 {id, display_name, sgg, rank, cap_eok, qualified}`, !!allYearsOk);

  const curOk = Array.isArray(b.current) && b.current.length === 55
    && b.current.every(it => it && typeof it.id === 'string' && typeof it.display_name === 'string'
      && typeof it.sgg === 'string' && typeof it.rank === 'number'
      && typeof it.cap_eok === 'number' && typeof it.qualified === 'boolean');
  check('base.current 55곳 6필드 및 now/now_n(≥28) 존재',
    curOk && typeof b.now === 'number' && b.now > 0 && typeof b.now_n === 'number' && b.now_n >= 28,
    `now=${b.now} now_n=${b.now_n}`);

  const curIds = new Set((b.current || []).map(x => x.id));
  const flagOk = complexes.every(c => typeof c.leader55 === 'boolean' && c.leader55 === curIds.has(c.id));
  check('모든 complexes[].leader55 boolean 일치', flagOk);

  check('baseLabel · 금지어("대장" 허용)',
    LC.baseLabel(b) === '몇분컷 55(시가총액 상위 55단지)'
    && LC.checkCopy('몇분컷 55').ok);
}

console.log('\n[기본 단지 & 위 단지 직접 고르기]');
{
  const def = LC.pickDefault(complexes);
  const jongnoAll = complexes.filter(c => c.sgg === '종로구' || c.sggCd === '11110');
  const maxH = Math.max(...jongnoAll.map(c => c.h || 0));
  check('기본 단지 = 종로구 등재 단지 중 세대수 최다 (경희궁자이2단지)',
    def && def.sgg === '종로구' && def.h === maxH && def.id === '11110-2445' && def.display_name === '경희궁자이2단지',
    def && `${def.id} ${def.display_name} (${def.sgg}, ${def.h}세대)`);

  const cands = LC.upperCandidates(def, complexes);
  check('upperCandidates는 모두 target.now > me.now 이고 now 오름차순',
    cands.length > 0 && cands.every((x, i) => x.now > def.now && (i === 0 || x.now >= cands[i - 1].now)),
    `count=${cands.length}`);

  const higher = cands[0];
  const po = LC.pickOther(def, higher, serDoc);
  check('pickOther: 높은 단지 정상 계산 (status=found, custom=true, gap_man·g_now 정확)',
    po.status === 'found' && po.custom === true && po.gap_man === higher.now - def.now && po.g_now === LC.roundPy(higher.now / def.now, 2),
    JSON.stringify(po));

  const lower = complexes.find(c => c.now != null && c.now < def.now);
  check('pickOther: 자기 자신·낮은 단지는 status=not_higher',
    LC.pickOther(def, def, serDoc).status === 'not_higher' && LC.pickOther(def, lower, serDoc).status === 'not_higher');

  const fewC = complexes.find(c => c.now == null);
  check('pickOther: 현재값 없는 단지는 status=no_now',
    fewC && LC.pickOther(fewC, def, serDoc).status === 'no_now');
}

console.log('\n[문구 함수 경계]');
{
  check('periodLabel 경계: 9.5→10년, 10.8→10년, 9.4→관측 9.4년, 5.0→관측 5년',
    LC.periodLabel(9.5) === '10년'
    && LC.periodLabel(10.8) === '10년'
    && LC.periodLabel(9.4) === '관측 9.4년'
    && LC.periodLabel(5.0) === '관측 5년');

  const fewC = complexes.find(c => c.now == null || c.now_window === 'few');
  check('summaryLine / rankLine / upLine: 거래 적음(few) 문구',
    fewC
    && /최근 거래 적음 — 순위 없음/.test(LC.summaryLine(fewC, idx.base, idx))
    && LC.rankLine(fewC, idx) === '최근 거래 적음 — 순위 없음'
    && LC.upLine(fewC, null, idx.step_pp) === '최근 거래 적음 — 한 칸 위 비교 없음');

  const shortRangeC = complexes.find(c => c.now != null && c.range && !c.range.ok);
  check('summaryLine: range.ok=false → "범위 안 보여 줌"',
    shortRangeC && /범위 안 보여 줌/.test(LC.summaryLine(shortRangeC, idx.base, idx)),
    shortRangeC && LC.summaryLine(shortRangeC, idx.base, idx));

  const outHighC = complexes.find(c => c.now != null && c.range && c.range.ok && LC.roundPy(c.ratio_now * 10, 0) > LC.roundPy(c.range.max * 10, 0))
    || { display_name: '시험상한단지', now: 300000, ratio_now: 70.0, now_window: '6m', range: { ok: true, min: 45.0, minQ: '2018Q1', med: 55.0, max: 65.0, maxQ: '2021Q1', pctl: 100, span_years: 10.0, q_count: 30 } };
  const outLowC = complexes.find(c => c.now != null && c.range && c.range.ok && LC.roundPy(c.ratio_now * 10, 0) < LC.roundPy(c.range.min * 10, 0))
    || { display_name: '시험하한단지', now: 100000, ratio_now: 40.0, now_window: '6m', range: { ok: true, min: 45.0, minQ: '2018Q1', med: 55.0, max: 65.0, maxQ: '2021Q1', pctl: 0, span_years: 10.0, q_count: 30 } };
  check('summaryLine · rangeBarPos: 관측 최고 위 클램프(100%)',
    outHighC
    && /관측 최고 위/.test(LC.summaryLine(outHighC, idx.base, idx))
    && LC.rangeBarPos(outHighC).nowPct === 100 && LC.rangeBarPos(outHighC).outOfRange === 'high',
    outHighC && outHighC.display_name);
  check('summaryLine · rangeBarPos: 관측 최저 아래 클램프(0%)',
    /관측 최저 아래/.test(LC.summaryLine(outLowC, idx.base, idx))
    && LC.rangeBarPos(outLowC).nowPct === 0 && LC.rangeBarPos(outLowC).outOfRange === 'low',
    outLowC.display_name);

  const topC = complexes.find(c => c.up && c.up.status === 'no_upper');
  check('upLine: 최상위(no_upper) → "서울 등재 단지 중 +5%p 이상 높은 단지 없음"',
    topC && LC.upLine(topC, null, idx.step_pp) === '서울 등재 단지 중 +5%p 이상 높은 단지 없음',
    topC && LC.upLine(topC, null, idx.step_pp));

  const seoulScopeC = complexes.find(c => c.up && c.up.status === 'found' && c.up.scope === 'seoul');
  check('upLine: 서울 전체 확장 → "(같은 구에 없어 서울 전체에서)"',
    seoulScopeC && LC.upLine(seoulScopeC, null, idx.step_pp).includes('(같은 구에 없어 서울 전체에서)'),
    seoulScopeC && LC.upLine(seoulScopeC, null, idx.step_pp));

  const widestC = complexes.find(c => c.up && c.up.status === 'found' && c.up.narrow_ok && c.up.narrow_k > c.up.narrow_n);
  check('upLine: k > n → "가장 넓었던 때보다 넓음"',
    widestC && LC.upLine(widestC, null, idx.step_pp).includes('가장 넓었던 때보다 넓음'),
    widestC && LC.upLine(widestC, null, idx.step_pp));

  // k=1 동률 유무 분기: 실제 데이터에서 동률 있는 k=1 쌍 확인 + 합성 미동률/미지정 확인
  let tiePair = null;
  for (const c of complexes) {
    if (c.up && c.up.status === 'found' && c.up.narrow_ok && c.up.narrow_k === 1) {
      const nr = LC.narrow(serDoc.series[c.id], serDoc.series[c.up.id], c.up.g_now, serDoc.quarters);
      if (nr.has_tie) { tiePair = { c, nr }; break; }
    }
  }
  check('narrowText: k=1 동률 있음(실제 자료) → "가장 좁은 수준(같은 때 있음)"',
    tiePair && LC.narrowText(Object.assign({}, tiePair.c.up, { has_tie: true })).includes('가장 좁은 수준(같은 때 있음)'),
    tiePair && `${tiePair.c.display_name}→${tiePair.c.up.display_name}`);

  const noTieTxt = LC.narrowText({ status: 'found', narrow_ok: true, narrow_span: 10.0, narrow_n: 30, narrow_k: 1, has_tie: false });
  const unknownTieTxt = LC.narrowText({ status: 'found', narrow_ok: true, narrow_span: 10.0, narrow_n: 30, narrow_k: 1 });
  check('narrowText: k=1 동률 없음 → "가장 좁음" / 미지정 → "가장 좁은 수준"',
    noTieTxt === '10년 30분기 중 가장 좁음' && unknownTieTxt === '10년 30분기 중 가장 좁은 수준',
    `${noTieTxt} | ${unknownTieTxt}`);

  const diffWinC = complexes.find(c => c.up && c.up.status === 'found' && c.now_window && c.up.now_window && c.now_window !== c.up.now_window);
  const sameWinC = complexes.find(c => c.up && c.up.status === 'found' && c.now_window && c.up.now_window && c.now_window === c.up.now_window);
  check('upLine: 기간 창 다를 때만 괄호 주석 표시',
    diffWinC && LC.upLine(diffWinC, null, idx.step_pp).includes('기준)')
    && sameWinC && !LC.upLine(sameWinC, null, idx.step_pp).includes('기준)'),
    diffWinC && LC.upLine(diffWinC, null, idx.step_pp));

  const allFoundHaveCaveat = complexes
    .filter(c => c.up && c.up.status === 'found')
    .every(c => LC.upLine(c, null, idx.step_pp).includes('국평 중위값끼리 · 세금·대출·수리비 미포함'));
  check('모든 한 칸 위 문구에 "국평 중위값끼리 · 세금·대출·수리비 미포함" 포함', allFoundHaveCaveat);
}

console.log('\n[금지어] BANNED · checkCopy');
{
  let badCopy = 0, firstHit = null;
  for (const c of complexes) {
    const texts = [
      LC.summaryLine(c, idx.base, idx),
      LC.rankLine(c, idx),
      LC.upLine(c, null, idx.step_pp)
    ];
    for (const t of texts) {
      const r = LC.checkCopy(t);
      if (!r.ok) {
        badCopy++;
        if (!firstHit) firstHit = `${c.id}: ${r.hits.join(',')} in "${t}"`;
      }
    }
  }
  check(`${complexes.length}단지 전체 생성 문구 금지어 0건`, badCopy === 0, firstHit);
  check('고지·단서 문구 금지어 0건',
    LC.checkCopy(LC.DISCLAIMER).ok && LC.checkCopy(LC.GAP_CAVEAT).ok);

  const htmlRaw = readText('ladder.html');
  const htmlVisible = htmlRaw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  const htmlRes = LC.checkCopy(htmlVisible);
  check('ladder.html 화면 본문 금지어 0건', htmlRes.ok, htmlRes.hits.join(', '));

  const samples = [
    '이 단지는 저평가 상태',
    '지금은 고평가 구간',
    '갈아타기 기회입니다',
    '바닥 찍었다',
    '꼭지에 물림',
    '앞으로 오를 단지',
    '값이 떨어질 전망',
    '지금 사세요',
    '이 단지 사라',
    '이 단지 사라.',
    '바로 갈아타라',
    '지금 사 두면 좋다',
    '강력 투자 추천'
  ];
  const missed = samples.filter(s => LC.checkCopy(s).ok);
  check('금지어 12종 표본 모두 걸림', missed.length === 0, missed.join(' / '));

  check('오탐 방지: "사라지다·사라진·사라졌다"는 허용',
    LC.checkCopy('격차가 사라지다').ok && LC.checkCopy('사라진 거래').ok && LC.checkCopy('사라졌다').ok);
}

console.log('\n[금액 형식] won() ↔ js/price.js 일치');
{
  const sandbox = { window: {} };
  vm.runInNewContext(readText('js/price.js'), sandbox);
  const priceWon = sandbox.window.StationPrice.won;
  const nums = [0, 500, 9500, 10000, 24250, 30000, 100000, 470000, 585000, null];
  const diffs = nums.filter(v => LC.won(v) !== priceWon(v));
  check('StationPrice.won 과 표본 10종 100% 일치', diffs.length === 0, JSON.stringify(diffs));
  check('24250 → "2억 4,250만원", 30000 → "3억원"',
    LC.won(24250) === '2억 4,250만원' && LC.won(30000) === '3억원',
    `${LC.won(24250)} / ${LC.won(30000)}`);
}

console.log('\n[화면·서비스워커·카드 저장 연결]');
{
  const html = readText('ladder.html');
  const pageJs = readText('js/ladder-page.js');
  const shareJs = readText('js/station-share.js');
  const sw = readText('sw.js');

  check('ladder.html: ladder-core.js · ladder-page.js · station-share.js · price.js 불러옴',
    /<script src="js\/price\.js"><\/script>/.test(html)
    && /<script src="js\/station-share\.js"><\/script>/.test(html)
    && /<script src="js\/ladder-core\.js"><\/script>/.test(html)
    && /<script src="js\/ladder-page\.js"><\/script>/.test(html));

  // 인라인 스크립트(JSON-LD 제외) 없음
  const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(m => !/src=/.test(m[1]) && !/application\/ld\+json/i.test(m[1]) && m[2].trim().length > 0);
  check('ladder.html: 인라인 스크립트 없음 (CSP)', inlineScripts.length === 0);

  // font-size는 var(--fs-*) 7단계만 사용
  const styleBlock = (html.match(/<style>([\s\S]*?)<\/style>/i) || ['', ''])[1];
  const badFs = [...styleBlock.matchAll(/font-size\s*:\s*([^;}\n]+)/g)]
    .map(m => m[1].trim())
    .filter(v => !/^var\(--fs-(?:xs|sm|md|lg|xl|2xl|3xl)\)$/.test(v));
  check('ladder.html: 모든 font-size가 7단계 var(--fs-*) 토큰만 사용', badFs.length === 0, badFs.join(', '));

  // 이모지·도형 문자 없음
  const BAD_EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{25A0}-\u{25B1}\u{25B4}-\u{25BB}\u{25BE}-\u{25FF}\u{FE0F}\u{2194}-\u{21FF}]/u;
  check('ladder.html · ladder-core.js · ladder-page.js 이모지·도형 문자 0건',
    !BAD_EMOJI.test(html) && !BAD_EMOJI.test(readText('js/ladder-core.js')) && !BAD_EMOJI.test(pageJs));

  check('ladder-page.js: 시계열은 지연 로딩 구조 (ensureSeries)',
    /data\/ladder-series-seoul\.json/.test(pageJs) && /function ensureSeries/.test(pageJs));

  check('station-share.js: drawLadder · saveLadder · drawLadder55Changes · 몇분컷 55 기준 줄 · 고지 문구 존재',
    /function drawLadder/.test(shareJs)
    && /function saveLadder/.test(shareJs)
    && /function drawLadder55Changes/.test(shareJs)
    && /function saveLadder55Changes/.test(shareJs)
    && shareJs.includes('시가총액 상위 55단지')
    && !shareJs.includes('base_names')
    && shareJs.includes('과거 실거래 관측 기록 · 투자 권유·가격 예측 아님'));

  check('ladder.html · ladder-page.js: 몇분컷 55 기준 줄 · [?] 설명 · 명단 접힘 · 배지 · 변동 영역',
    html.includes('몇분컷 55(시가총액 상위 55단지) = 100%')
    && html.includes('서울 아파트 시가총액(면적대별 세대수×실거래가) 상위 55곳')
    && html.includes('leader55-list')
    && html.includes('sec-y55')
    && pageJs.includes('몇분컷 55')
    && !pageJs.includes('display_names'));

  check('sw.js: APP_SHELL에 ladder.html · ladder-core.js · ladder-page.js 등록',
    /'\.\/ladder\.html'/.test(sw) && /'\.\/js\/ladder-core\.js'/.test(sw) && /'\.\/js\/ladder-page\.js'/.test(sw));
}

console.log('\n[역 상세 링크 ?gu=&dong= → pickInArea]');
{
  const T = [
    { id: 'a', sgg: '종로구', dong: '홍파동', h: 500 }, { id: 'b', sgg: '종로구', dong: '홍파동', h: 900 },
    { id: 'c', sgg: '종로구', dong: '무악동', h: 2000 }, { id: 'd', sgg: '중구', dong: '신당동', h: 700 },
    { id: 'e', sgg: '종로구', dong: '홍파동', h: 900 },
  ];
  const r1 = LC.pickInArea(T, '종로구', '홍파동');
  check('같은 동 세대수 최대 · 동점이면 id 앞', r1 && r1.c.id === 'b' && r1.level === 'dong', r1);
  const r2 = LC.pickInArea(T, '종로구', '없는동');
  check('동에 없으면 같은 구 세대수 최대', r2 && r2.c.id === 'c' && r2.level === 'gu', r2);
  check('구에도 없으면 null', LC.pickInArea(T, '강서구', '화곡동') === null);
  check('gu 없으면 null', LC.pickInArea(T, '', '') === null);
  const gus = [...new Set(complexes.map(c => c.sgg))];
  let ok = true;
  for (const g of gus) {
    const r = LC.pickInArea(complexes, g, null);
    const mx = Math.max(...complexes.filter(c => c.sgg === g).map(c => c.h || 0));
    if (!r || r.c.sgg !== g || (r.c.h || 0) !== mx) { ok = false; break; }
  }
  check(`실데이터 ${gus.length}개 구 전부 = 그 구 세대수 최대`, ok);
}

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
