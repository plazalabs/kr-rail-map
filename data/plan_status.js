/* 미래 노선의 사업 단계·근거·출처 링크·확인일 (H3, 2026-11-14)
 *
 * 왜: 연도 버튼(축지법 랭킹·타일 지도)은 미래를 매우 구체적으로 보이게 한다. 68점 평가 10번·기획서 11.5 —
 *     "공식 목표 연도와 시나리오 연도를 나누고, 노선마다 근거·발표 시점·사업 단계·마지막 확인일을 연결하라."
 * 무엇: data/lines.geojson 의 개통 전 노선마다 properties 에
 *     plan_stage   — 공사 중 / 설계 중 / 신설 승인 / 정부 계획(구상) / 지자체 제안 / 검토 중 (확인 가능한 상태만, 확률 같은 숫자 안 붙임)
 *     plan_basis   — 한 줄 근거 (누가 언제 무엇을 발표)
 *     plan_url     — 근거 링크 (보도자료 원문을 못 찾으면 그 발표를 전한 보도)
 *     plan_checked — 이 내용을 마지막으로 확인한 날
 *     plan5        — (있을 때만) 제5차 국가철도망 계획 안에서의 자리: '5차 계획안' / '5차 추가 검토'. 노선 카드·노선 페이지 배지 (v351)
 *     open_year    — 개통 연도(숫자) 또는 null(시기 미정). 타임라인·순위·홈 카드·타일 지도가 모두 이 값 하나만 읽는다.
 *                    여러 단계면 첫 단계 연도. opened(자유 문장)는 설명용이다.
 *   을 붙인다. opened(화면 글자)도 최신 발표와 다르면 고친다.
 * 실행: node data/plan_status.js   (같은 값이면 바뀌는 것 없음)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = path.join(__dirname, 'lines.geojson');
const CHECKED = '2026-11-14';

const PLAN = {
  'gtx-a-seoul-suseo': { year: 2027, stage: '공사 중', basis: '국토교통부: 삼성역 구간 보강 후 2027년 상반기 무정차 통과 전망, 삼성역 정차는 2028년 10월 목표보다 늦어지고 새 날짜는 없음 (2026-12-21 보도)', checked: '2026-12-25', url: 'https://www.khan.co.kr/article/202612212026015/' },
  'gtx-a-changneung': { year: 2030, stage: '신설 승인', basis: '2021-08 신설 승인(LH 비용 부담), LH 광역교통개선대책 개통 2030년으로 변경 (2026-09 보도)', url: 'https://biz.newdaily.co.kr/site/data/html/2026/09/30/2026093000143.html' },
  'gtx-a-pyeongtaek': { year: null, stage: '설계 중', basis: '국가철도공단: 2027년 4분기 설계 마치고 2028년 착공 구상 — 개통 시기 미확정 (2026-04 보도)', url: 'https://news.mtn.co.kr/news-detail/2026042005021558065' },
  'gtx-b': { year: 2031, stage: '공사 중', basis: '민자 구간 착공 보고(2025-03), 공사 72개월 — 2031년 운행 목표 (보도)', url: 'https://news.mtn.co.kr/news-detail/2025080716382129857' },
  'gtx-c': { year: 2031, stage: '공사 중', basis: '국토교통부: 2026-09-15 민간투자 본공사 착수, 공사 60개월 (2031년 목표)', url: 'https://www.sidae.com/article/2026091509243569574', opened: '2031년 목표 (2026-09-15 착공 (국토교통부 2026-09-14 발표), 공사 기간 60개월)' },
  'gtx-c-sangnoksu': { year: 2031, stage: '공사 중', basis: 'GTX-C 본선과 같이 2026-09-15 본공사 착수 (2031년 목표)', url: 'https://www.sidae.com/article/2026091509243569574', opened: '2031년 목표 (GTX-C 본선과 같이 — 2026-09-15 착공)' },
  // 제5차 국가철도망 구축계획 '안'(2026-12-04 공청회, 연내 확정 고시 목표 — 국토교통부 2026-12-02 보도자료). 사업 목록 = 한국교통연구원 발표 화면(철도경제 보도). 확정 고시 전이라 '안'
  'gtx-d': { year: 2035, stage: '정부 계획(구상)', plan5: '5차 계획안', checked: '2026-12-05', basis: '제5차 국가철도망 계획 안(2026-12-04 공청회) 신규 사업에 GTX-D 포함 — 확정 고시 전. 1단계 2035년 개통 목표는 정부 2기 GTX 구상(2024-01-25 민생토론회, 국토교통부 원문 "1단계 구간은 ’35년 개통 목표" — 목표이며 확정 아님), 노선·역 확정 전', url: 'https://www.redaily.co.kr/news/articleView.html?idxno=18411' },
  'gtx-e': { year: 2035, stage: '정부 계획(구상)', plan5: '5차 계획안', checked: '2026-12-05', basis: '제5차 국가철도망 계획 안(2026-12-04 공청회) 신규 사업에 GTX-E 포함 — 확정 고시 전. 2035년 개통 목표는 정부 2기 GTX 구상(2024-01-25 민생토론회), 노선·역 확정 전', url: 'https://www.redaily.co.kr/news/articleView.html?idxno=18411' },
  'gtx-f': { year: 2035, stage: '정부 계획(구상)', plan5: '5차 계획안', checked: '2026-12-05', basis: '제5차 국가철도망 계획 안(2026-12-04 공청회) 신규 사업에 GTX-F 포함 — 확정 고시 전. 1단계(교산~왕숙2) 2035년 목표는 정부 2기 GTX 구상(2024-01-25 민생토론회), 노선·역 확정 전', url: 'https://www.redaily.co.kr/news/articleView.html?idxno=18411' },
  // G·H: 5차 안 '추가 검토' 표에 경기도 안과 양 끝이 같은 사업이 다른 이름으로 들어 있음 (G = 숭의~송우, H = 위례~문산). 추가 검토 = 계획 반영이 아님
  'gtx-g': { year: null, stage: '지자체 제안', plan5: '5차 추가 검토', checked: '2026-12-05', basis: '경기도 GTX 플러스 노선안(2024-04-01). 제5차 국가철도망 계획 안(2026-12-04 공청회)에서는 같은 양 끝(숭의~송우)의 「숭의송우선」이 \'추가 검토\' 사업 — 계획 반영 아님', url: 'https://www.redaily.co.kr/news/articleView.html?idxno=18411' },
  'gtx-h': { year: null, stage: '지자체 제안', plan5: '5차 추가 검토', checked: '2026-12-05', basis: '경기도 GTX 플러스 노선안(2024-04-01). 제5차 국가철도망 계획 안(2026-12-04 공청회)에서는 같은 양 끝(위례~문산)의 「위례문산선」이 \'추가 검토\' 사업 — 계획 반영 아님', url: 'https://www.redaily.co.kr/news/articleView.html?idxno=18411' },
  'dongbuk-line': { year: 2028, stage: '공사 중', checked: '2026-12-24', basis: '서울시: 준공 목표 2027년 11월 → 2028년 8월로 9개월 늦춤, 공정률 81.3%(2026-10 말) — 공사기간 변경 고시 전, 개통일은 시운전 뒤 정해짐 (2026-11 보도)', url: 'https://www.sisajournal-e.com/news/articleView.html?idxno=424921', opened: '2028년 (준공 목표 2028년 8월 — 고시 전)' },
  'dongbu-line': { year: null, stage: '검토 중', basis: '서울시 제3차 도시철도망 구축계획(2026-06)에 안 들어감 — 사업 타당성 검토 뒤 계획 변경으로 추진 예정', url: 'https://www.nocutnews.co.kr/news/6531171' },
  // 수도권 공사 중 노선 (2026-12-04 추가 — 국가철도공단 착공·개통일 표·사업 현황(26.9 공정률), 서울시·경기도·인천시 발표 대조)
  'sinansan-line': { year: 2028, stage: '공사 중', checked: '2026-12-04', basis: '국가철도공단 표: 2020-01-31 착공. 2025-04 광명 붕괴 사고 뒤 2026-09 복구 재개, 공정률 75.6% — 개통 2028 하반기~2029 전망(보도, 공식 일정 고시 전)', url: 'https://biz.sbs.co.kr/amp/article/20000275878', opened: '2028년 하반기~2029년 전망 (사고 뒤 지연, 공식 고시 전)' },
  'seoul-subway-line-9-phase4': { year: 2028, stage: '공사 중', checked: '2026-12-04', basis: '서울시: 공사기간 2021-08 ~ 2028-07, 2028년 완공 목표', url: 'https://mediahub.seoul.go.kr/archives/2006605', opened: '2028년 목표 (서울시 공사기간 ~2028-07)' },
  'wolgot-pangyo-line': { year: 2029, stage: '공사 중', checked: '2026-12-25', basis: '국가철도공단 자료 보도: 2029년 12월 개통 예정(2024-05-29). 공단 표의 사업기간은 2015~2028, 공정률 20.5%(2026-09)', url: 'https://www.kyeongin.com/article/1693492', opened: '2029년 말 목표 (공정률 20%대라 늦어질 수 있음)' },
  'indeogwon-dongtan-line': { year: 2029, stage: '공사 중', checked: '2026-12-25', basis: '전 구간 노반공사 시작, 2029년 개통 목표(2026-08-20 보도). 공정률 20.4%(국가철도공단 2026-09)', url: 'https://www.kyeongin.com/article/1769309', opened: '2029년 목표 (공정률 20%대라 늦어질 수 있음)' },
  'shinbundang-line-homaesil': { year: 2029, stage: '공사 중', checked: '2026-12-04', basis: '국가철도공단 표: 2024-04-26 착공 · 국토교통부 고시 제2024-314호 실시계획 승인, 2029년 개통 목표', url: 'https://www.korea.kr/news/policyNewsView.do?newsId=148972101', opened: '2029년 목표' },
  'daejang-hongdae-line': { year: 2031, stage: '공사 중', checked: '2026-12-04', basis: '국토교통부 2025-12-15 착공식(공단 표 착공 2026-04-30), 공사 72개월 — 2031년 개통 목표', url: 'https://biz.sbs.co.kr/amp/article/20000278547', opened: '2031년 목표' },
  'seoul-subway-line-7-cheongna': { year: 2029, stage: '공사 중', checked: '2026-12-25', basis: '인천시 2026-12-16: 2027년 개통 어려움, 1단계 공사를 2028-09까지 끝낼 계획, 협의와 공사가 잘되면 2029-07 개통 가능(조건 붙음). 6월 인수위 예상은 1단계 2030-04, 2단계 2033-04 — 청라국제도시역은 2단계', url: 'https://www.inews24.com/view/2037933', opened: '2029년 7월 목표 (1단계, 조건 붙음) · 청라국제도시역은 2단계로 더 늦음' },
  'dobongsan-okjeong-line': { year: 2029, stage: '공사 중', checked: '2026-12-25', basis: '서울시 안내(2026-10-27): 2029년 예정. 경기도 계약 준공은 2027-12, 집행부 "실제 준공 2029 하반기 전망"(2026-09 도의회)', url: 'https://mediahub.seoul.go.kr/archives/2019857', opened: '2029년 예정' },
  'okjeong-pocheon-line': { year: 2031, stage: '공사 중', checked: '2026-12-25', basis: '경기도: 2025-03 착공, 2030년 하반기 공사 완료 계획. 개통은 2031년 목표라는 보도(서울경제 2025-03-26)', url: 'https://gnews.gg.go.kr/briefing/brief_gongbo_view.do?BS_CODE=s017&number=66542', opened: '2030년 하반기 공사 끝 · 개통은 2031년 보도' },
  'wirye-line': { year: 2027, stage: '공사 중', checked: '2026-12-25', basis: '서울시 2026-10-28: 공정률 97%, 교통시설안전진단 2027-03까지 → 2027 상반기 중 개통 일정 발표 (2026-12 개통 무산)', url: 'https://biz.sbs.co.kr/amp/article/20000342611', opened: '날짜 미정 (서울시가 2027년 상반기에 날짜를 발표할 예정)' },
  // 수도권 공사 중 남은 4노선 (2026-12-05 추가)
  'ui-sinseol-bangak': {
    year: 2032, stage: '공사 중', checked: '2026-12-08',
    basis: '서울시: 솔밭공원~방학 3.94km · 신설 3곳(위치 확정 1곳) · 2025년 11월 기공식 · 본공사 착공 2026년 10월 목표에서 늦어짐(지하안전영향평가 협의) · 2032년 개통 목표',
    url: 'https://mediahub.seoul.go.kr/archives/2016301',
    urls: [
      { label: '기공식', url: 'https://mediahub.seoul.go.kr/archives/2016301' },
      // v355: 9월 기사는 지연 '우려' 단계 → 실제 10월→11월→연내로 미뤄진 근거(2026-11 행정사무감사)로 바꿈
      { label: '착공 지연', url: 'https://go.seoul.co.kr/news/newsView.php?id=20261109500331' },
    ],
    opened: '2032년 목표 (본공사 착공 지연)',
  },
  'incheon-ktx-link': { year: 2027, stage: '공사 중', checked: '2026-12-25', basis: '국가철도공단(2026-12-10 보도): 개통 목표는 2027년 상반기, 구체적인 날짜는 정해지지 않음 (전에는 2026년 12월 말 목표)', url: 'https://www.incheontoday.com/news/articleView.html?idxno=327585', opened: '2027년 상반기 목표 (날짜 미정)' },
  'suwon-ktx-link': { year: 2027, stage: '공사 중', checked: '2026-12-05', basis: '수원시: 서정리~평택지제 연결선 L=9.99km, 수원역·평택지제역 정차 — 공단 사업기간 2016~2027, 2027년 개통 예정', url: 'https://www.suwon.go.kr/sw-www/deptHome/dep_traffic/traffic01/traffic01_03.jsp', opened: '2027년 개통 예정 (공단 사업기간 2016~2027)' },
  'yeoju-wonju-line': { year: 2029, stage: '공사 중', checked: '2026-12-05', basis: '국가철도공단 표: 2023-12-26 착공, 사업기간 2014~2029 (여주~서원주 약 22km 복선전철)', url: 'https://www.kr.or.kr/sub/info.do?m=05010102', opened: '2029년 (공단 사업기간 2014~2029, 착공 2023-12-26)' },
  'gwangju-metro-line-2-inner-circle-line': { year: 2028, stage: '공사 중', basis: '전남광주통합특별시 발표(2026-10-02): 1단계 2028년 12월, 2단계 2035년 12월로 연기', url: 'https://news.mtn.co.kr/news-detail/2026100214544582969' },
  'daegusaneop-line': { year: 2030, stage: '공사 중', basis: '국가철도공단: 2025-11 제2공구 착공, 2030년 12월 개통 예정', url: 'https://www.hankyung.com/article/2025111200281' },
  'daejeon-metro-line-2': {
    year: 2030, stage: '공사 중', checked: '2026-12-08',
    basis: '대전시 발표(2026-06-23): 보상 지연·시운전 연장으로 2028년 말 → 2030년 하반기 · 잠정 일정(통합공정계획 세운 뒤 최종 확정)',
    url: 'https://www.segye.com/newsView/20260623517601',
    urls: [
      { label: '개통 연기', url: 'https://www.segye.com/newsView/20260623517601' },
      { label: '잠정 일정', url: 'https://news.tf.co.kr/read/ogmeta/2335461.htm' },
    ],
    opened: '2030년 하반기(잠정) (대전시 2026-06-23 발표 — 당초 2028년 말)',
    stations_total: 45,
    stations_total_src: 'https://www.heraldk.com/article/2025102616134632010',
    stations_total_checked: '2026-12-07',
  },
  'yangsan-line': { year: 2026, stage: '공사 중', basis: '부산시·양산시 운영 협약(2026-03-30), 종합시험운행 중 — 2026년 12월 개통 예정(보도, 확정 공고 전)', url: 'https://www.segye.com/newsView/20260828503196' },
  'busan-metro-line-2-yangsan-ext': { year: 2026, stage: '공사 중', basis: '양산선과 같이 2026년 12월 개통 예정 — 부산시 운영(2026-03-30 협약)', url: 'https://www.segye.com/newsView/20260828503196' },
};

function applyPlanStatus() {
  const raw = fs.readFileSync(P, 'utf8');
  const doc = JSON.parse(raw);
  let n = 0;
  const missing = [];
  for (const f of doc.features) {
    const p = f.properties;
    if (p.status === 'open') continue;
    const x = PLAN[p.id];
    if (!x) { missing.push(p.id); continue; }
    if (!('year' in x)) { missing.push(p.id + '(year)'); continue; }
    const want = { open_year: x.year, plan_stage: x.stage, plan_basis: x.basis, plan_url: x.url, plan_checked: x.checked || CHECKED };
    if (x.opened) want.opened = x.opened;
    if (x.plan5) want.plan5 = x.plan5; else if ('plan5' in p) { delete p.plan5; n++; }
    if (typeof x.stations_total === 'number') {
      want.stations_total = x.stations_total;
      if (x.stations_total_src) want.stations_total_src = x.stations_total_src;
      if (x.stations_total_checked) want.stations_total_checked = x.stations_total_checked;
    } else {
      for (const k of ['stations_total', 'stations_total_src', 'stations_total_checked']) {
        if (k in p) { delete p[k]; n++; }
      }
    }
    if (Array.isArray(x.urls) && x.urls.length) {
      if (JSON.stringify(p.plan_urls) !== JSON.stringify(x.urls)) { p.plan_urls = x.urls; n++; }
    } else if ('plan_urls' in p) {
      delete p.plan_urls; n++;
    }
    for (const [k, v] of Object.entries(want)) if (p[k] !== v) { p[k] = v; n++; }
  }
  if (missing.length) { console.error('근거 없는 개통 전 노선:', missing.join(', ')); process.exit(1); }
  if (n) fs.writeFileSync(P, JSON.stringify(doc));

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const linksHtml = p => {
    if (Array.isArray(p.plan_urls) && p.plan_urls.length) {
      return p.plan_urls.map(u => '<a href="' + esc(u.url) + '" rel="noopener" target="_blank">출처(' + esc(u.label) + ')</a>').join(' · ');
    }
    return '<a href="' + esc(p.plan_url) + '" rel="noopener" target="_blank">출처</a>';
  };
  const DP = path.join(__dirname, '..', 'data.html');
  const page = fs.readFileSync(DP, 'utf8');
  const rows = doc.features.filter(f => f.properties.status !== 'open' && f.properties.plan_stage)
    .sort((a, b) => a.properties.name_ko.localeCompare(b.properties.name_ko, 'ko', { numeric: true }))
    .map(f => { const p = f.properties; const has = fs.existsSync(path.join(__dirname, '..', 'line', p.id + '.html')); return '<tr><td>' + (has ? '<a href="line/' + esc(p.id) + '.html">' + esc(p.name_ko) + '</a>' : esc(p.name_ko)) + '</td><td>' + esc(p.plan_stage) + '</td><td>' + esc(p.opened || '미정') + '</td><td>' + esc(p.plan_basis) + ' · ' + linksHtml(p) + '</td><td>' + esc(p.plan_checked) + '</td></tr>'; });
  const block = '<!-- plans:start -->\n<h2 id="plans">미래 노선 근거 — 사업 단계·출처·확인일</h2>\n' +
    '<p>축지법 순위·타일 지도의 연도 버튼은 <b>그해까지 그 노선이 개통한다고 가정</b>한 계산입니다. 개통 시기는 아래 발표 기준이며 바뀔 수 있습니다. ' +
    '단계는 확인할 수 있는 상태(공사 중·설계 중·신설 승인·정부 계획(구상)·지자체 제안·검토 중)만 적고, 개통 확률 같은 숫자는 붙이지 않습니다. ' +
    '보도자료 원문을 찾지 못한 경우 그 발표를 전한 보도를 링크했습니다.</p>\n' +
    '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>노선</th><th>단계</th><th>개통(발표 기준)</th><th>근거</th><th>확인일</th></tr></thead><tbody>\n' + rows.join('\n') + '\n</tbody></table></div>\n<!-- plans:end -->';
  let next;
  if (page.includes('<!-- plans:start -->')) next = page.replace(/<!-- plans:start -->[\s\S]*?<!-- plans:end -->/, block);
  else { const at = page.indexOf('<h2>정확성의 한계</h2>'); if (at < 0) throw new Error('data.html 자리 못 찾음'); next = page.slice(0, at) + block + '\n\n' + page.slice(at); }
  if (next !== page) { fs.writeFileSync(DP, next); console.log('data.html 미래 노선 근거 표 갱신', rows.length + '줄'); }
  console.log('바꾼 값', n, '· 개통 전 노선', Object.keys(PLAN).length);
}

if (require.main === module) applyPlanStatus();
module.exports = { PLAN };
