/* e2e: 교통 순위표 (rank.html, 2026-11-12)
 *  - 데스크톱·휴대폰: 가로 스크롤 없음, 1~3위 카드 3장, 목록 50줄
 *  - 기준 버튼(GBD 중시)을 누르면 순위가 바뀌고 주소에 남는다
 *  - 찾기 '광운대' → 그 줄만, 더 보기 버튼 숨김
 *  - 역을 누르면 지도(index.html?rocket=1&st=)로 가서 축지법 패널이 그 역을 보여 준다 (v109)
 * 실행: node tests/e2e/run.js --only rank
 */
'use strict';
const { launch, sleep, BASE, recorder, outDir } = require('./lib/cdp');
const R = recorder('rank');
// 광운대 기대값 — 화면과 같은 계산(js/rank.js)으로 rank.json 에서 직접 낸다 (숫자를 박아 두지 않는다)
const KW = (() => {
  const fs = require('fs'), p = require('path');
  const RT = require(p.join(__dirname, '..', '..', 'js', 'rank.js'));
  const doc = JSON.parse(fs.readFileSync(p.join(__dirname, '..', '..', 'data', 'rank.json'), 'utf8'));
  const r = RT.compute(doc, { weight: 'avg', region: 'capital' }).rows.find(x => x.name === '광운대');
  return { now: r.now.rank, aft: r.aft.rank, change: r.change };
})();
const RANK = BASE.replace(/index\.html.*$/, '').replace(/#.*$/, '') + 'rank.html';

async function rows(b) {
  for (let i = 0; i < 50; i++) { await sleep(200); if (await b.evaluate(`document.querySelectorAll('#list .row').length > 0`).catch(() => false)) break; }
}
const layout = b => b.evaluate(`(() => ({
  hscroll: document.documentElement.scrollWidth > innerWidth + 1,
  pod: document.querySelectorAll('#podium .pod').length,
  rows: document.querySelectorAll('#list .row').length,
  first: (document.querySelector('#podium .pod .nm') || {}).textContent,
  hint: document.getElementById('hint').textContent,
  rowFits: [...document.querySelectorAll('#list .row')].slice(0, 10).every(r => { const x = r.getBoundingClientRect(); return x.left >= 0 && x.right <= innerWidth + 1; }),
}))()`);

(async () => {
  for (const [w, h, mobile] of [[1440, 900, false], [360, 780, true]]) {
    const b = await launch({ port: 9795 + (mobile ? 1 : 0), w, h, mobile });
    await b.send('Network.setBypassServiceWorker', { bypass: true });
    await b.goto(RANK, 800); await rows(b);
    const l = await layout(b);
    R.check(`${w}px 가로 스크롤 없음·줄이 화면 안`, !l.hscroll && l.rowFits, l);
    R.check(`${w}px 1~3위 카드 3장, 목록 50줄(4~53위)`, l.pod === 3 && l.rows === 50, l);
    R.check(`${w}px 수도권 기본, 1위는 서울역`, /수도권/.test(l.hint) && l.first === '서울', l);
    // 기대값은 '창 안 크기'로 정한다 — rank.html 은 폭 600 이하 또는 높이 760 이하면 일부러 static (조작부가 화면을 덮지 않게).
    // 같은 1440×900 창이라도 브라우저마다 안 높이가 달라 760 경계를 넘나든다 → 감사에서 static 이 나와 실패로 잡혔다(N14, 2026-11-13).
    const pos = await b.evaluate(`({ p: getComputedStyle(document.querySelector('.ctl')).position, w: innerWidth, h: innerHeight })`);
    const want = (pos.w > 600 && pos.h > 760) ? 'sticky' : 'static';
    R.check(`${w}px 조작부: 넓고 높은 창은 sticky, 휴대폰·낮은 창은 같이 스크롤(static)`, pos.p === want, pos);
    if (!mobile) {
      const before = await b.evaluate(`[...document.querySelectorAll('#podium .pod .nm')].map(e => e.textContent).join(',')`);
      await b.evaluate(`document.querySelector('.seg[data-k="w"] button[data-v="gbd"]').click()`); await sleep(300);
      const after = await b.evaluate(`({ top: [...document.querySelectorAll('#podium .pod .nm')].map(e => e.textContent).join(','), url: location.search, pressed: document.querySelector('.seg[data-k="w"] button[data-v="gbd"]').getAttribute('aria-pressed') })`);
      R.check('GBD 중시를 누르면 순위가 바뀌고 주소에 w=gbd', after.top !== before && /w=gbd/.test(after.url) && after.pressed === 'true', { before, after });
      await b.evaluate(`(() => { const q = document.getElementById('q'); q.value = '광운대'; q.dispatchEvent(new Event('input')); })()`); await sleep(500);
      const s = await b.evaluate(`({ names: [...document.querySelectorAll('#list .row .nm')].map(e => e.textContent), more: document.getElementById('more').hidden, pod: document.getElementById('podium').hidden })`);
      R.check("찾기 '광운대' → 광운대가 첫 줄, 더 보기·1~3위 카드 숨김", s.names[0] === '광운대' && s.more && s.pod, s);
      await b.evaluate(`document.querySelector('.seg[data-k="t"] button[data-v="now"]').click()`); await sleep(300);
      const now = await b.evaluate(`({ chg: document.querySelectorAll('#list .badge').length, sortOff: document.getElementById('sort').disabled, tiers: document.getElementById('tiers').hidden, slope: document.getElementById('slope-sec').hidden })`);
      R.check("'지금' 시점은 ▲변동·등급 칩·TOP 10 없음, 오름 정렬 끔", now.chg === 0 && now.sortOff && now.tiers && now.slope, now);
      // 등급 칩 '떡상' → 떡상 역만, 많이 오르는 순
      await b.goto(RANK, 800); await rows(b);
      await b.evaluate(`document.querySelector('#tiers .tchip[data-tier="rocket"]').click()`); await sleep(300);
      const tr = await b.evaluate(`({ n: document.querySelectorAll('#list .row').length, allRocket: [...document.querySelectorAll('#list .row')].every(r => r.classList.contains('t-rocket')), url: location.search, sort: document.getElementById('sort').value })`);
      R.check("등급 칩 '떡상' → 떡상 역만·많이 오르는 순·주소에 tier=rocket", tr.n > 10 && tr.allRocket && /tier=rocket/.test(tr.url) && tr.sort === 'rise', tr);
      // 개통 연도 슬라이더 — 2027년(GTX-C 전)엔 광운대가 200위 밖, 2031년(GTX-B·C 개통)엔 10위 안
      const kwAt = async y => {
        await b.goto(RANK + '?q=' + encodeURIComponent('광운대') + '&y=' + y, 800); await rows(b);
        return b.evaluate(`({ rank: +document.querySelector('#list .row .rk b').firstChild.textContent, now: document.getElementById('yr-now').textContent,
          opens: document.getElementById('yr-opens').textContent, url: location.search })`);
      };
      const y27 = await kwAt(2027), y31 = await kwAt(2031);
      R.check('연도 2027: 광운대 200위 밖·동북선은 아직 없음 (준공 목표 2028년 8월, 2026-12-24)', y27.rank > 200 && /2027년까지/.test(y27.now) && !/동북선/.test(y27.opens), y27);
      R.check('연도 2031: 광운대 10위 안·GTX-B·C 개통 표시', y31.rank <= 10 && /GTX-B/.test(y31.opens) && /GTX-C/.test(y31.opens), y31);
      await b.goto(RANK, 800); await rows(b);
      // 단추 순서는 자료에 따라 바뀐다(11-15 2028 삼성 정차 추가) — 번호를 박지 않고 '31 눈금 자리를 찾는다
      await b.evaluate(`(() => { const r = document.getElementById('yr'); const t = [...document.querySelectorAll('#yr-ticks span')].map(s => s.textContent); r.value = String(t.indexOf("'27")); r.dispatchEvent(new Event('input')); })()`); await sleep(300);
      const sl3 = await b.evaluate(`({ url: location.search, h: document.getElementById('slope-h').textContent })`);
      R.check('슬라이더를 밀면 주소에 y= 와 TOP 10 제목이 그 해로 (기본 2031 → 2027)', /y=2027/.test(sl3.url) && /2027년까지/.test(sl3.h), sl3);
      await b.evaluate(`document.getElementById('yr-play').click()`); await sleep(1800);
      const pl = await b.evaluate(`({ btn: document.getElementById('yr-play').getAttribute('aria-label'), stopIc: !!document.querySelector('#yr-play svg.ic-stop'), url: location.search })`);
      R.check('▶ 누르면 연도가 차례로 넘어간다 (멈춤 버튼 = 정지 아이콘·이름표 멈추기)', pl.btn === '멈추기' && pl.stopIc && /y=20(27|28|30)/.test(pl.url), pl);
      // 2028 = GTX-A 삼성역 정차 단계 (2027 개통 땐 무정차) — 연도 줄에 이름이 나온다 (평가① P1, 11-15)
      await b.evaluate(`document.getElementById('yr-play').click()`); await sleep(200);
      await b.evaluate(`(() => { const r = document.getElementById('yr'); const t = [...document.querySelectorAll('#yr-ticks span')].map(s => s.textContent); r.value = String(t.indexOf("'28")); r.dispatchEvent(new Event('input')); })()`); await sleep(300);
      const y28 = await b.evaluate(`({ url: location.search, opens: document.getElementById('yr-opens').textContent })`);
      R.check('2028 단계: "2028년 개통: GTX-A 삼성역 정차" 가 보인다', /y=2028/.test(y28.url) && /삼성역 정차/.test(y28.opens), y28);
      R.check('2028 단계에 동북선이 보인다', /동북선/.test(y28.opens), y28);
      await b.evaluate(`document.getElementById('yr-play').click()`);
      // ?open=역ID (지도 역 상세 '축지법 랭킹에서 보기') — 그 역 카드가 펼쳐져 있다. 수도권 밖(부산 서면)이면 전국으로
      await b.goto(RANK + '?open=st-355172776', 800); await rows(b);
      const o1 = await b.evaluate(`({ card: !!document.querySelector('#card-st-355172776'), q: document.getElementById('q').value })`);
      R.check('?open=광운대 → 광운대 카드가 펼쳐져 있다', o1.card && o1.q === '광운대', o1);
      await b.goto(RANK + '?open=st-5782717000', 800); await rows(b);
      const o2 = await b.evaluate(`({ card: !!document.querySelector('#card-st-5782717000'), r: document.querySelector('.seg[data-k="r"] [aria-pressed="true"]').dataset.v })`);
      R.check('?open=부산 서면 → 전국으로 바꿔 카드 펼침', o2.card && o2.r === 'all', o2);
      // ⏱ 배차 포함 (출퇴근) 스위치 — 켜면 주소 wait=1, 안내 줄, 광운대 시간이 늘어난다
      await b.goto(RANK + '?q=' + encodeURIComponent('광운대'), 800); await rows(b);
      const w0 = await b.evaluate(`document.querySelector('#list .row .tms').textContent`);
      await b.evaluate(`document.getElementById('wait').click()`); await sleep(300);
      const w1 = await b.evaluate(`({ tms: document.querySelector('#list .row .tms').textContent, pressed: document.getElementById('wait').getAttribute('aria-pressed'), url: location.search, hint: document.getElementById('hint').textContent })`);
      R.check('⏱ 배차 포함 켜면 주소 wait=1·안내·광운대 9분→12분', w1.pressed === 'true' && /wait=1/.test(w1.url) && /배차 포함/.test(w1.hint) && /9분/.test(w0) && /12분/.test(w1.tms), { w0, w1 });
      // P11: 기본 연도 = 지도 축지법 패널과 같은 해(RankTable.defaultYear), 숫자가 다른 이유 한 줄, 지도 링크에 같은 연도
      await b.goto(RANK, 800); await rows(b);
      const p11 = await b.evaluate(`(async () => { const d = await (await fetch('data/rank.json')).json(); const dy = RankTable.defaultYear(d);
        const a = document.querySelector('#podium .pod'); return { dy, now: document.getElementById('yr-now').textContent, hint: document.getElementById('hint').textContent, href: a && a.getAttribute('href'), url: location.search }; })()`);
      R.check('P11 기본 연도 = 축지법 패널 기본(' + p11.dy + ') · 안내에 뒤에 생기는 역 제외 · 지도 링크 &y=', p11.dy !== 'all' && p11.now.indexOf(p11.dy) >= 0 && /새로 생기는 \d+역 제외/.test(p11.hint) && (p11.href || '').indexOf('&y=' + p11.dy) > 0 && !/y=/.test(p11.url), p11);
      // P16: 1~3위 카드에 '서울 서울' 처럼 역 이름과 같은 지역이 겹치지 않는다
      await b.goto(RANK, 800); await rows(b);
      const pd = await b.evaluate(`(() => { const out = []; document.querySelectorAll('#podium .pod').forEach(p => { const nm = p.querySelector('.nm').textContent; const rg = p.querySelector('.rg').textContent; out.push([nm, rg]); }); return out; })()`);
      R.check('P16 podium 지역 칸에 역 이름 반복 없음', pd.length === 3 && pd.every(([nm, rg]) => rg.split(' ').indexOf(nm) < 0), pd);
      // P9: 개통 후 시간의 취소선(지금 분)은 낭독기에 숨기고 'N분에서' 로 읽힌다 ('346분' 방지)
      const s9 = await b.evaluate(`(() => { const s = document.querySelector('#list .tms s'); return s ? { hid: s.getAttribute('aria-hidden'), sr: (s.nextElementSibling || {}).textContent || '', cls: (s.nextElementSibling || {}).className } : null })()`);
      R.check('P9 순위표 취소선 aria-hidden + sr-only N분에서', !s9 || (s9.hid === 'true' && s9.cls === 'sr-only' && /^\d+분에서 $/.test(s9.sr)), s9);
    }
    // 줄을 누르면 역 카드가 펼쳐지고, '지도에서 보기' 를 누르면 지도에서 그 역 상세
    await b.goto(RANK, 800); await rows(b);
    const sl0 = await b.evaluate(`(() => { const s = document.querySelector('#slope svg'); return { lines: document.querySelectorAll('#slope svg a line').length, chips: document.querySelectorAll('#tiers .tchip').length,
      fits: !!s && s.getBoundingClientRect().right <= innerWidth + 1 && s.getBoundingClientRect().width > 200 }; })()`);
    R.check(`${w}px 축지법 TOP 10 선 10개·등급 칩 6개(전체+5)·그림이 화면 안`, sl0.lines === 10 && sl0.chips === 6 && sl0.fits, sl0);
    await b.goto(RANK + '?y=all&q=' + encodeURIComponent('광운대'), 800); await rows(b);   // 전체 개통 기준 (기본은 2031 — P11)
    await b.evaluate(`document.querySelector('#list .row').click()`); await sleep(300);
    const card = await b.evaluate(`(() => { const c = document.querySelector('#list .card'); if (!c) return null; const g = c.querySelector('a.go');
      return { big: c.querySelector('.big').textContent.replace(/\\s+/g, ' '), bars: c.querySelectorAll('.bar-row').length, yr: c.textContent.includes('GTX-C (공사 중 · 2031)'),
        href: g && g.getAttribute('href'), exp: document.querySelector('#list .row').getAttribute('aria-expanded'), fits: c.getBoundingClientRect().right <= innerWidth + 1 }; })()`);
    R.check(`${w}px 광운대 카드: 지금 ${KW.now}위 → 개통 후 ${KW.aft}위 (rank.json 과 같음), 막대 3줄, GTX-C (공사 중 · 2031), 지도 링크 ?rocket=1&st=`,
      !!card && card.big.includes('지금 ' + KW.now + '위') && card.big.includes('개통 후 ' + KW.aft + '위') && card.bars === 3 && card.yr && /^\.\/\?rocket=1&st=st-/.test(card.href || '') && card.exp === 'true' && card.fits, card);
    // 📸 공유 이미지 — 1080×1080 그림이 만들어지고, (헤드리스는 파일 공유 불가) 내려받기로 저장했다는 안내가 뜬다
    const img = await b.evaluate(`(() => { const c = RankShare.canvas('st-355172776'); return c ? { w: c.width, h: c.height, len: c.toDataURL('image/png').length } : null; })()`);
    // 내려받기는 사용자 '다운로드' 폴더가 아니라 e2e 결과 폴더로 (2026-11-12 — 처음엔 다운로드 폴더에 남았다)
    await b.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: outDir('rank') }).catch(() => {});
    await b.evaluate(`document.querySelector('#list .card [data-share]').click()`); await sleep(800);
    const msg = await b.evaluate(`(document.querySelector('#list .card .share-msg') || {}).textContent || ''`);
    R.check(`${w}px 공유 이미지 1080×1080 만들기·저장 안내`, !!img && img.w === 1080 && img.h === 1080 && img.len > 50000 && /저장했어요|공유했어요/.test(msg), { img, msg });
    // 🔗 링크 복사 — 이 역 카드가 펼쳐진 순위표 주소
    // 헤드리스는 창에 초점이 없어 클립보드를 막는다 → 초점 흉내 + 실제 마우스 클릭(사용자 동작)
    await b.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    const lb = await b.evaluate(`(() => { const e = document.querySelector('#list .card [data-link]'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await b.click(lb.x, lb.y); await sleep(500);
    const lk = await b.evaluate(`(async () => { let clip = ''; try { clip = await navigator.clipboard.readText(); } catch (e) { clip = 'ERR ' + e.message; }
      return { msg: document.querySelector('#list .card .share-msg').textContent, clip }; })()`);
    R.check(`${w}px 링크 복사 → open=광운대 주소`, /복사했어요/.test(lk.msg) && /rank\.html\?.*open=st-355172776/.test(lk.clip) && !/[?&]q=/.test(lk.clip), lk);
    await b.evaluate(`document.querySelector('#list .card a.go').click()`);
    let opened = null;
    for (let i = 0; i < 80; i++) {
      await sleep(400);
      opened = await b.evaluate(`(() => { const p = document.getElementById('rocket-panel'); const n = p && !p.hidden && p.querySelector('.rkp-name'); return n ? n.textContent : null; })()`).catch(() => null);
      if (opened) break;
    }
    R.check(`${w}px 순위표에서 누르면 지도 안 축지법 패널이 광운대를 보여 준다`, !!opened && /광운대/.test(opened), opened);
    const exc = b.logs.filter(x => /EXC/.test(x));
    R.check(`${w}px 예외 0`, exc.length === 0, exc.slice(0, 3));
    b.close(); await sleep(600);
  }
  R.finish();
})().catch(e => { console.error(e); process.exit(1); });
