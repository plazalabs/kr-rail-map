/* e2e: RAIL MARKET MAP — 역 타일 지도 (js/market-map.js, 2026-11-13)
 *  PC 1440×900
 *  - 분석 메뉴 'RAIL MARKET MAP' → 패널 열림, GTX-A 묶음이 맨 앞, 부제 '집값 예측 아님'
 *  - 타일이 판 밖으로 안 나가고 서로 안 겹침 (화면에서 직접 잼)
 *  - 광운대 타일 누르기 → 지도가 광운대로 가고 카드만(K6), 카드 '역 상세 열기'로 역 상세 + 카드에 지금→개통 후
 *  - 지도에서 다른 역(청량리)을 열면 그 타일이 골라짐 (양방향)
 *  - 색 '순위 변화' → 범례 바뀜, 연도 2027 → 타일 다시 그림
 *  - Esc 로 닫힘, 닫은 뒤 포커스가 연 단추로
 *  휴대폰 390×844
 *  - 아래 시트 + 탭 지도|타일|분석, 타일 누르면 '분석' 탭, '지도' 탭 → 시트 숨고 '타일로 돌아가기'
 * 실행: node tests/e2e/run.js --only market-map
 */
'use strict';
const { launch, sleep, BASE, recorder, clickStation, ensureToolbar } = require('./lib/cdp');
const R = recorder('market-map');

async function ready(b) {
  for (let i = 0; i < 120; i++) { await sleep(300); if (await b.evaluate(`typeof dataReady!=='undefined'&&dataReady&&!!map.getSource('lines')&&typeof MarketMap!=='undefined'`).catch(() => false)) break; }
  await sleep(800);
}
async function until(b, expr, n = 40) {
  for (let i = 0; i < n; i++) { if (await b.evaluate(expr).catch(() => false)) return true; await sleep(250); }
  return false;
}

(async () => {
  // ── PC ──
  let b = await launch({ port: 9671, w: 1440, h: 900 });
  await b.goto(BASE + '#normal', 1500); await ready(b);
  const opened = await b.evaluate(`(() => { const btn = document.getElementById('market-btn'); if (!btn) return 'no-btn'; btn.click(); return 'ok'; })()`);
  const tilesUp = await until(b, `document.querySelectorAll('#mm-panel .mm-tile').length > 10`, 60); await sleep(500);
  const head = await b.evaluate(`(() => { const p = document.getElementById('mm-panel'); return { hidden: p.hidden, groups: [...p.querySelectorAll('.mm-gname')].map(g => g.textContent.split(' · ')[0]),
    def: (p.querySelector('.mm-def') || {}).textContent || '', n: p.querySelectorAll('.mm-tile').length }; })()`);
  R.check("분석 메뉴 'RAIL MARKET MAP' → 패널·타일", opened === 'ok' && tilesUp && !head.hidden, { opened, tilesUp, n: head.n });
  R.check('GTX-A 묶음이 맨 앞, GTX-B·C 도 있음', head.groups[0] === 'GTX-A' && ['GTX-B', 'GTX-C'].every(g => head.groups.includes(g)), head.groups.slice(0, 6));
  // 회장님 11-14: 기본은 GTX-A·B·C 만, 나머지는 '더보기'
  R.check('기본은 GTX-A·B·C 묶음만', head.groups.length > 0 && head.groups.every(g => ['GTX-A', 'GTX-B', 'GTX-C'].includes(g)), head.groups);
  const more1 = await b.evaluate(`(() => { const m = document.querySelector('#mm-panel .mm-more'); if (!m || m.hidden) return null; const t = m.textContent; m.click(); return t; })()`);
  await sleep(600);
  const moreOpen = await b.evaluate(`(() => { const p = document.getElementById('mm-panel'); const m = p.querySelector('.mm-more'); return { n: p.querySelectorAll('.mm-tile').length, groups: [...p.querySelectorAll('.mm-gname')].map(g => g.textContent.split(' · ')[0]), txt: m.textContent, exp: m.getAttribute('aria-expanded') }; })()`);
  R.check("'더보기 N곳' 누르면 다른 묶음이 늘고 '접기'로 바뀜", !!more1 && /더보기.*\d+곳/.test(more1) && moreOpen.n > head.n && moreOpen.groups.some(g => !['GTX-A', 'GTX-B', 'GTX-C'].includes(g)) && /접기/.test(moreOpen.txt) && moreOpen.exp === 'true', { more1, n0: head.n, n1: moreOpen.n, g: moreOpen.groups.slice(0, 8) });
  await b.evaluate(`document.querySelector('#mm-panel .mm-more').click(); 0`); await sleep(600);
  const moreClosed = await b.evaluate(`document.querySelectorAll('#mm-panel .mm-tile').length`);
  R.check("'접기' → 처음 개수로", moreClosed === head.n, { moreClosed, n0: head.n });
  R.check("부제에 '집값이나 투자수익 예측이 아닙니다'", /집값이나 투자수익 예측이 아닙니다/.test(head.def), head.def);

  const geo = await b.evaluate(`(() => { const bd = document.querySelector('#mm-panel .mm-board').getBoundingClientRect();
    const ts = [...document.querySelectorAll('#mm-panel .mm-tile')].map(t => t.getBoundingClientRect());
    const out = ts.filter(r => r.left < bd.left - 1 || r.top < bd.top - 1 || r.right > bd.right + 1 || r.bottom > bd.bottom + 1).length;
    let ov = 0; for (let i = 0; i < ts.length && ov < 3; i++) for (let j = i + 1; j < ts.length; j++) { const a = ts[i], c = ts[j];
      const w = Math.min(a.right, c.right) - Math.max(a.left, c.left), h = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top); if (w > 1.5 && h > 1.5) { ov++; break; } }
    const p = document.getElementById('mm-panel').getBoundingClientRect();
    return { out, ov, panelInView: p.left >= 0 && p.right <= innerWidth && p.bottom <= innerHeight }; })()`);
  R.check('타일이 판 안에 있고 서로 안 겹침, 패널이 화면 안', geo.out === 0 && geo.ov === 0 && geo.panelInView, geo);

  // 타일 → 지도·카드 (K6: 상세는 패널 카드 한 곳만 — 큰 역 상세 창은 카드의 '역 상세 열기'로)
  const cardShows = `(() => { const sel = MarketMap.state().sel; const f = STATIONS.find(x => x.properties.id === sel); const c = document.querySelector('#mm-panel .mm-card'); return !!f && !!c && c.textContent.includes(f.properties.name_ko); })()`;
  const kw = await b.evaluate(`(() => { const s = STATIONS.find(f => f.properties.name_ko === '광운대'); const t = s && document.querySelector('#mm-panel .mm-tile[data-id="' + s.properties.id + '"]');
    if (!t) return null; t.click(); return s.properties.id; })()`);
  await sleep(1400);
  const afterTile = await b.evaluate(`(() => { const c = map.getCenter(); const s = STATIONS.find(f => f.properties.id === ${JSON.stringify(kw)});
    const d = s ? Math.hypot(c.lng - s.geometry.coordinates[0], c.lat - s.geometry.coordinates[1]) : 9;
    const sd = document.getElementById('sd-panel'); const card = document.querySelector('#mm-panel .mm-card').textContent;
    return { near: d < 0.02, sdOpen: !!sd && sd.classList.contains('sd-open'), sdName: sd ? /광운대/.test(sd.textContent) : false, card: /광운대/.test(card) && /→/.test(card),
      sel: !!document.querySelector('#mm-panel .mm-tile.sel[data-id=' + JSON.stringify(${JSON.stringify(kw)}) + ']') }; })()`);
  R.check('광운대 타일 → 지도가 광운대로 + 카드(지금→개통 후)만, 역 상세 창은 안 열림(K6 한 곳만)', !!kw && afterTile.near && !afterTile.sdOpen && afterTile.card && afterTile.sel, afterTile);
  await b.evaluate(`document.querySelector('#mm-panel .mm-card [data-a="detail"]').click(); 0`); await sleep(900);
  const sdBtn = await b.evaluate(`(() => { const sd = document.getElementById('sd-panel'); return !!sd && sd.classList.contains('sd-open') && /광운대/.test(sd.textContent); })()`);
  R.check("K6: 카드 '역 상세 열기' → 그 역 상세 창 열림", sdBtn);
  // 패널이 역 상세와 겹치지 않는다 (PC: 패널 왼쪽, 상세 오른쪽)
  const noOverlap = await b.evaluate(`(() => { const a = document.getElementById('mm-panel').getBoundingClientRect(), c = document.getElementById('sd-panel').getBoundingClientRect(); return a.right <= c.left + 1; })()`);
  R.check('PC: 타일 패널과 역 상세가 안 겹침', noOverlap);

  // 지도 → 타일 (양방향): 청량리를 역 상세로 열면 그 타일이 골라진다
  const cr = await b.evaluate(`(() => { const s = STATIONS.find(f => f.properties.name_ko === '청량리' && (f.properties.lines || []).some(l => /gtx-c/.test(l))); if (!s) return null;
    StationDetail.show(s); return s.properties.id; })()`);
  await sleep(500);
  const back = await b.evaluate(`(() => { const t = document.querySelector('#mm-panel .mm-tile.sel'); return { sel: t ? t.dataset.id : null, card: /청량리/.test(document.querySelector('#mm-panel .mm-card').textContent) }; })()`);
  R.check('지도·검색에서 청량리 열기 → 청량리 타일이 골라짐', !!cr && back.sel === cr && back.card, { cr, back });

  // 비교에 추가 (최대 4역): 청량리(지금 골라짐) + 광운대 → 표 2칸, × 로 빼기
  const cmp = await b.evaluate(`(() => {
    const add = () => { const x = document.querySelector('#mm-panel .mm-card [data-a="cmp"]'); if (x && !x.disabled) x.click(); };
    add();
    const kw = STATIONS.find(f => f.properties.name_ko === '광운대'); MarketMap.pick(kw.properties.id, {}); add();
    const heads = [...document.querySelectorAll('#mm-panel .mm-cmp th .mm-cx')].map(b => b.parentElement.textContent.replace('×', '').trim());
    const rows = [...document.querySelectorAll('#mm-panel .mm-cmp tr')].map(tr => tr.firstChild.textContent);
    const btn = document.querySelector('#mm-panel .mm-card [data-a="cmp"]');
    const r = { heads, rows, btn: btn ? btn.textContent : null };
    document.querySelector('#mm-panel .mm-cmp .mm-cx').click();
    r.after = document.querySelectorAll('#mm-panel .mm-cmp .mm-cx').length;
    return r; })()`);
  R.check("'비교에 추가' → 표에 청량리·광운대 (지금·개통 후·줄어듦·순위), × 로 빼면 1칸", cmp.heads.join() === '청량리,광운대' && ['지금', '개통 후', '줄어듦', '순위'].every(k => cmp.rows.includes(k)) && cmp.btn === '비교에 있음' && cmp.after === 1, cmp);
  // 목록(순위) 보기: 빨라지는 분 큰 순(신규 먼저), 줄 누르면 역 상세 → 다시 타일로
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'list'; s.dispatchEvent(new Event('change')); })()`); await sleep(400);
  const lst = await b.evaluate(`(() => { const rows = [...document.querySelectorAll('#mm-panel .mm-row')]; const m = MarketMap.model();
    const g = id => { for (const G of m.groups) for (const t of G.tiles) if (t.row.id === id) return t.row.isNew ? 1e6 : (t.gain == null ? -1e6 : t.gain); return null; };
    const ks = rows.map(r => g(r.dataset.id)); const sorted = ks.every((k, i) => i === 0 || ks[i - 1] >= k);
    return { n: rows.length, total: m.total, sorted, first: rows[0] ? rows[0].textContent.slice(0, 40) : null }; })()`);
  R.check('목록 보기: 타일과 같은 역 수, 빨라지는 분 큰 순', lst.n === lst.total && lst.n > 10 && lst.sorted, lst);
  await b.evaluate(`(() => { const r = [...document.querySelectorAll('#mm-panel .mm-row')][3]; r.click(); })()`); await sleep(900);
  const lsd = await b.evaluate(`({ card: ${cardShows}, sel: !!document.querySelector('#mm-panel .mm-row.sel') })`);
  R.check('목록 줄 누르면 그 줄 골라지고 카드에 그 역', lsd.card && lsd.sel, lsd);
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'tiles'; s.dispatchEvent(new Event('change')); })()`); await sleep(400);
  // ▶ 재생 (전후 비교): 타일을 다시 그리지 않고 색만, 연도 배지, 끝나면 전체·멈춤
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="color"]'); s.value = 'gain'; s.dispatchEvent(new Event('change')); const y = document.querySelector('#mm-panel .mm-years button[data-y="all"]'); y && y.click(); })()`); await sleep(400);
  await b.evaluate(`(() => { const t = document.querySelector('#mm-panel .mm-tile'); t.dataset.keep = '1'; document.querySelector('#mm-panel .mm-play').click(); })()`);
  await sleep(1600);
  const p1 = await b.evaluate(`({ playing: MarketMap.playing(), y: MarketMap.state().y, badge: (document.querySelector('#mm-panel .mm-yb') || {}).textContent || '', kept: !!document.querySelector('#mm-panel .mm-tile[data-keep="1"]') })`);
  R.check('▶ 재생: 연도가 넘어가고 큰 연도 글씨, 타일은 다시 그리지 않음(색만 바뀜)', p1.playing && p1.y !== 'all' && /년까지 개통하면/.test(p1.badge) && p1.kept, p1);
  // 재생은 연도마다 1.3초 + 마지막 '전체' — 연도 수가 늘면(v349: 2026·2032 추가) 기다림도 늘린다
  const nYears = (JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../../data/rank.json'), 'utf8')).years || []).length;
  await sleep(Math.max(8000, (nYears + 1) * 1300 - 1600 + 1500));
  const p2 = await b.evaluate(`({ playing: MarketMap.playing(), y: MarketMap.state().y })`);
  R.check('재생이 끝나면 멈추고 마지막은 전체', !p2.playing && p2.y === 'all', p2);
  // H2 묶음 확대 (2026-11-14): 묶음 이름 누르면 그 묶음만 → 다른 보기로 바꿔도 유지 → 링크에 &f= → '전체 보기'로 복귀
  const g0 = await b.evaluate(`MarketMap.model().groups.length`);
  const gname = await b.evaluate(`(() => { const g = document.querySelector('#mm-panel .mm-board button.mm-gname'); const n = g.dataset.g; g.click(); return n; })()`); await sleep(500);
  const fz = await b.evaluate(`(() => { const m = MarketMap.model(), bar = document.querySelector('#mm-panel .mm-focus');
    return { focus: MarketMap.state().focus, groups: m.groups.length, total: m.total, bar: !bar.hidden && bar.textContent, tiles: document.querySelectorAll('#mm-panel .mm-board .mm-tile').length,
      act: document.activeElement && document.activeElement.className }; })()`);
  R.check('묶음 이름 누르면 그 묶음만(묶음 1개·알림 줄·타일 수 = 그 묶음 역 수)·포커스는 전체 보기 단추', fz.focus === gname && fz.groups === 1 && fz.tiles === fz.total && /묶음만 보는 중/.test(fz.bar || '') && /mm-unfocus/.test(fz.act), { g0, ...fz });
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'list'; s.dispatchEvent(new Event('change')); })()`); await sleep(400);
  const fl = await b.evaluate(`({ rows: document.querySelectorAll('#mm-panel .mm-row').length, focus: MarketMap.state().focus })`);
  R.check('목록 보기로 바꿔도 그 묶음만 유지', fl.focus === gname && fl.rows === fz.total, fl);
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'tiles'; s.dispatchEvent(new Event('change')); })()`); await sleep(400);
  await b.evaluate(`document.querySelector('#mm-panel .mm-unfocus').click(); 0`); await sleep(500);
  const fb = await b.evaluate(`({ focus: MarketMap.state().focus, groups: MarketMap.model().groups.length, bar: document.querySelector('#mm-panel .mm-focus').hidden })`);
  R.check("'전체 보기' 누르면 묶음이 다 돌아옴", fb.focus === null && fb.groups === g0 && fb.bar, fb);
  // H8 노선×빨라짐 구간 표 (2026-11-14): 행 = 묶음, 칸 = 역 수, 칸 누르면 그 묶음·구간 역만 목록 → '전체 보기'
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'bands'; s.dispatchEvent(new Event('change')); })()`); await sleep(400);
  const bd = await b.evaluate(`(() => { const rows = [...document.querySelectorAll('#mm-panel .mm-bd tbody tr')]; const cells = [...document.querySelectorAll('#mm-panel .mm-bcell')];
    const sum = cells.reduce((a, c) => a + (+c.textContent), 0); return { rows: rows.length, groups: MarketMap.model().groups.length, total: MarketMap.model().total, sum,
      head: (document.querySelector('#mm-panel .mm-bd-t') || {}).textContent || '', hscroll: document.getElementById('mm-panel').scrollWidth > document.getElementById('mm-panel').clientWidth + 1 }; })()`);
  R.check('구간 표: 줄 = 묶음 수 · 칸 숫자 합 = 역 수 · 단위(역 수) 설명 · 패널 가로 넘침 없음', bd.rows === bd.groups && bd.sum === bd.total && /역 수/.test(bd.head) && !bd.hscroll, bd);
  const pickCell = await b.evaluate(`(() => { const c = document.querySelector('#mm-panel .mm-bcell[data-b="b4"]') || document.querySelector('#mm-panel .mm-bcell'); const r = { g: c.dataset.g, b: c.dataset.b, n: +c.textContent }; c.click(); return r; })()`); await sleep(500);
  const bl = await b.evaluate(`({ st: MarketMap.state(), rows: document.querySelectorAll('#mm-panel .mm-row').length, bar: document.querySelector('#mm-panel .mm-focus').textContent })`);
  R.check('구간 칸 누르면 그 묶음·구간 역만 목록으로 (줄 수 = 칸 숫자)', bl.st.view === 'list' && bl.st.focus === pickCell.g && bl.st.band === pickCell.b && bl.rows === pickCell.n && /만 보는 중/.test(bl.bar), { pickCell, rows: bl.rows, bar: bl.bar });
  await b.evaluate(`document.querySelector('#mm-panel .mm-unfocus').click(); 0`); await sleep(400);
  const bu = await b.evaluate(`({ band: MarketMap.state().band, focus: MarketMap.state().focus })`);
  R.check("'전체 보기'로 구간 거르기도 풀림", bu.band === null && bu.focus === null, bu);
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'tiles'; s.dispatchEvent(new Event('change')); })()`); await sleep(400);
  // 표(노선×역)
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'matrix'; s.dispatchEvent(new Event('change')); })()`); await sleep(400);
  const mx = await b.evaluate(`(() => { const rows = [...document.querySelectorAll('#mm-panel .mm-mxr')]; return { rows: rows.length, groups: MarketMap.model().groups.length, cells: document.querySelectorAll('#mm-panel .mm-cell').length, total: MarketMap.model().total, first: rows[0] ? rows[0].querySelector('.mm-mxh b').textContent : null }; })()`);
  R.check('표(노선×역): 줄 = 묶음 수, 칸 = 역 수', mx.rows === mx.groups && mx.cells === mx.total && mx.cells > 10, mx);
  await b.evaluate(`document.querySelectorAll('#mm-panel .mm-cell')[2].click(); 0`); await sleep(700);
  const mxs = await b.evaluate(`({ sel: !!document.querySelector('#mm-panel .mm-cell.sel'), card: ${cardShows} })`);
  R.check('표 칸 누르면 골라지고 카드에 그 역', mxs.sel && mxs.card, mxs);
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'tiles'; s.dispatchEvent(new Event('change')); })()`); await sleep(400);
  // 이미지 저장 캔버스
  const png = await b.evaluate(`(() => { const c = MarketMap._pngCanvas(); if (!c) return null; const g = c.getContext('2d'); const px = g.getImageData(300, 300, 1, 1).data; return { w: c.width, h: c.height, url: c.toDataURL('image/png').length, painted: !(px[0] === 255 && px[1] === 255 && px[2] === 255) }; })()`);
  // 공유 카드 ④ (11-14): '이미지로 저장' = 세로 1080×1350 어두운 카드 (옛 1200px 그림은 카드 부품이 없을 때만)
  const card4 = await b.evaluate(`(() => { const c = MarketMap._cardCanvas(); if (!c) return null; const px = c.getContext('2d').getImageData(540, 700, 1, 1).data; return { w: c.width, h: c.height, len: c.toDataURL('image/png').length, painted: px[3] > 0 }; })()`);
  R.check('공유 카드 ④: 타일 히트맵 카드 1080×1350 그려짐', !!card4 && card4.w === 1080 && card4.h === 1350 && card4.len > 50000 && card4.painted, card4);
  R.check('이미지 저장: 1200px 캔버스에 타일이 그려짐', !!png && png.w === 1200 && png.h > 800 && png.url > 20000 && png.painted, png);
  // 색·연도
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="color"]'); s.value = 'tier'; s.dispatchEvent(new Event('change')); })()`);
  await sleep(300);
  const leg = await b.evaluate(`document.querySelector('#mm-panel .mm-legend').textContent`);
  R.check("색 '순위 변화' → 범례에 축지법급·상대 하락", /축지법급/.test(leg) && /상대 하락/.test(leg), leg.slice(0, 120));
  const before = await b.evaluate(`[...document.querySelectorAll('#mm-panel .mm-tile')].map(t => t.style.backgroundColor).join('|')`);
  await b.evaluate(`(() => { const y = document.querySelector('#mm-panel .mm-years button[data-y="2027"]'); if (y) y.click(); })()`);
  await sleep(400);
  const after = await b.evaluate(`({ c: [...document.querySelectorAll('#mm-panel .mm-tile')].map(t => t.style.backgroundColor).join('|'), pressed: (document.querySelector('#mm-panel .mm-years button[aria-pressed="true"]') || { getAttribute: () => null }).getAttribute('data-y') })`);
  R.check('연도 2027 → 타일 색이 바뀜(그해까지 개통 가정)', after.c !== before && after.pressed === '2027', after.pressed);

  // Esc 닫기
  await b.evaluate(`document.querySelector('#mm-panel .mm-tile[tabindex="0"]') && document.querySelector('#mm-panel .mm-tile[tabindex="0"]').focus(); 0`);
  await b.key('Escape', 'Escape', 27); await sleep(300);
  const closed = await b.evaluate(`document.getElementById('mm-panel').hidden`);
  R.check('Esc → 패널 닫힘', closed === true);
  // 역 상세 → '타일 지도에서 보기' (홍대입구 2호선: 새 노선 역이 아니라 기본 보기에 없음 → 전체로 넓혀 고름)
  await b.evaluate(`(() => { const s = STATIONS.find(f => f.properties.name_ko === '홍대입구' && f.properties.lines.includes('seoul-subway-line-2')); StationDetail.show(s); })()`);
  const hasLink = await until(b, `!!document.querySelector('#sd-panel [data-market-st]')`, 40);
  const linkId = await b.evaluate(`(() => { const a = document.querySelector('#sd-panel [data-market-st]'); if (!a) return null; a.click(); return a.getAttribute('data-market-st'); })()`);
  await sleep(1200);
  const viaSd = await b.evaluate(`(() => { const t = document.querySelector('#mm-panel .mm-tile.sel'); return { open: !document.getElementById('mm-panel').hidden, sel: t ? t.dataset.id : null,
    scope: document.querySelector('#mm-panel [data-k="scope"]').value }; })()`);
  R.check("역 상세 '타일 지도에서 보기' → 패널이 열리고 그 역 타일이 골라짐", hasLink && !!linkId && viaSd.open && viaSd.sel === linkId, Object.assign({ linkId }, viaSd));
  await b.key('Escape', 'Escape', 27); await sleep(200);
  const exc = b.logs.filter(l => /EXC/.test(l));
  R.check('예외 0 (PC)', exc.length === 0, exc.slice(0, 3));
  b.close();

  // ── 링크 복사 → 같은 조건으로 다시 열림 ──
  b = await launch({ port: 9673, w: 1440, h: 900 });
  await b.goto(BASE + '?market=1&y=2031&w=gbd&c=tier&g=line&s=affected#normal', 1500); await ready(b);
  await until(b, `document.querySelectorAll('#mm-panel .mm-tile').length > 30`, 60); await sleep(500);
  await b.evaluate(`(() => { const s = STATIONS.find(f => f.properties.name_ko === '광운대'); MarketMap.pick(s.properties.id, {}); window.__copied = null;
    if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }; document.querySelector('#mm-panel .mm-link').click(); })()`);
  await sleep(300);
  const copied = await b.evaluate(`window.__copied`);
  const st1 = await b.evaluate(`MarketMap.state()`);
  R.check('주소의 조건대로 열림 (2031·강남·순위 변화·빨라지는 역 모두)', st1.y === '2031' && st1.w === 'gbd' && st1.color === 'tier', st1);
  b.close();
  b = await launch({ port: 9674, w: 1440, h: 900 });
  await b.goto(copied ? copied.replace(/^https?:\/\/[^/]+\/[^?]*/, BASE) : BASE, 1500); await ready(b);
  await until(b, `document.querySelectorAll('#mm-panel .mm-tile').length > 30`, 60); await sleep(500);
  const st2 = await b.evaluate(`({ s: MarketMap.state(), scope: document.querySelector('#mm-panel [data-k="scope"]').value, sel: (document.querySelector('#mm-panel .mm-tile.sel') || {}).dataset })`);
  R.check('링크 복사한 주소로 열면 같은 조건 + 같은 역 골라짐', !!copied && st2.s.y === '2031' && st2.s.w === 'gbd' && st2.s.color === 'tier' && st2.scope === 'affected' && st2.s.sel === st1.sel && !!st1.sel, { copied, st2: st2.s, scope: st2.scope });
  b.close();
  b = await launch({ port: 9675, w: 1440, h: 900 });
  await b.goto(BASE + '?market=1&y=1999&w=evil&c=%3Cimg%3E&g=x#normal', 1500); await ready(b);
  await until(b, `document.querySelectorAll('#mm-panel .mm-tile').length > 30`, 60);
  const st4 = await b.evaluate(`MarketMap.state()`);
  // 기본 연도 = rank.json default_year (홈 카드·랭킹과 같은 기준, 회장 결정 11-18) — 숫자를 박아 두지 않는다
  const defaultYear = String(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'data', 'rank.json'), 'utf8')).default_year);
  R.check('엉뚱한 주소 값은 무시하고 기본값 (연도 ' + defaultYear + '(rank.json default_year)·평균·빨라지는 분·새 노선)', st4.y === defaultYear && st4.w === 'avg' && st4.color === 'gain' && st4.group === 'line', { defaultYear, st4 });
  b.close();

  // ── 투자 색: 투자 모드에서만 ──
  b = await launch({ port: 9676, w: 1440, h: 900, invest: true });
  await b.goto(BASE + '?market=1&c=jeonse&s=all#invest', 1500); await ready(b);
  await until(b, `document.querySelectorAll('#mm-panel .mm-tile').length > 100`, 60);
  await until(b, `typeof StationJeonse !== 'undefined' && StationJeonse.isReady && StationJeonse.isReady()`, 60); await sleep(800);
  const jv = await b.evaluate(`(() => { const st = MarketMap.state(); const m = MarketMap.model(); const keys = {}; m.groups.forEach(G => G.tiles.forEach(t => { keys[t.color.key] = (keys[t.color.key] || 0) + 1; }));
    return { color: st.color, keys, legend: document.querySelector('#mm-panel .mm-legend').textContent.slice(0, 80) }; })()`);
  const jk = Object.keys(jv.keys).filter(k => /^j\d$/.test(k)).length;
  R.check('투자 모드: 색 = 전세가율 → 전세가율 구간 색 3개 이상 + 범례', jv.color === 'jeonse' && jk >= 3 && /전세가율|50%/.test(jv.legend), jv);
  // P6: 단위 칸이 범례 맨 앞에 늘 보임 (휴대폰에서 숨는 긴 설명과 따로)
  const un = await b.evaluate(`(() => { const u = document.querySelector('#mm-panel .mm-legend .mm-unit'); return u ? { t: u.textContent, first: u === u.parentElement.firstElementChild, vis: u.getBoundingClientRect().width > 0 } : null; })()`);
  await b.evaluate(`MarketMap.open({ color: 'price' }); 0`).catch(() => {}); await sleep(600);
  const unP = await b.evaluate(`(() => { const u = document.querySelector('#mm-panel .mm-legend .mm-unit'); return u ? u.textContent : null; })()`);
  R.check('P6 범례 맨 앞 단위 칸: 전세가율 %, 평당가 만원/평', !!un && un.first && un.vis && /%/.test(un.t) && /만원\/평/.test(unP || ''), { un, unP });
  // K4: 시세를 쓰면 타일 바로 위에 출처 기관·기간(자료 파일에서 자동)·'법정동 기준'
  const srcLine = await b.evaluate(`(() => { const p = document.querySelector('#mm-panel .mm-src'); return p && !p.hidden ? p.textContent : null; })()`);
  R.check('K4: 전세가율 색 → 타일 위에 국토교통부·기간(년 월)·법정동 기준', !!srcLine && /국토교통부/.test(srcLine) && /\d{4}년 \d+~\d+월/.test(srcLine) && /법정동 기준/.test(srcLine), srcLine);
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="size"]'); s.value = 'supply'; s.dispatchEvent(new Event('change')); })()`);
  await until(b, `typeof StationDev !== 'undefined' && StationDev.isReady()`, 40); await sleep(900);
  const sv = await b.evaluate(`(() => { const m = MarketMap.model(); const vs = []; m.groups.forEach(G => G.tiles.forEach(t => vs.push(t.v)));
    return { size: MarketMap.state().size, distinct: new Set(vs).size, max: Math.max(...vs), legend: /입주|인허가/.test(document.querySelector('#mm-panel .mm-legend').textContent) }; })()`);
  R.check('투자 모드: 크기 = 입주 예정 세대 → 타일 크기가 역마다 다름 + 범례 설명', sv.size === 'supply' && sv.distinct > 10 && sv.max > 100 && sv.legend, sv);
  // 가격 흐름 (G2): 타일 하나 고르면 상세 카드에 반기 막대 8개
  await until(b, `typeof StationTrend !== 'undefined' && StationTrend.isReady()`, 40);
  await b.evaluate(`(() => { const id = STATIONS.find(s => s.properties.name_ko === '잠실' && s.properties.lines.includes('seoul-subway-line-2')).properties.id; MarketMap.pick(id, {}); })()`); await sleep(900);
  const tr = await b.evaluate(`(() => { const s = document.querySelector('#mm-panel .sd-trend-sec'); return s ? { n: s.querySelectorAll('.pt-col').length, note: /효과를 뜻하지 않습니다/.test(s.textContent) } : null; })()`);
  R.check('투자 모드: 타일 상세 카드에 가격 흐름 반기 막대 8개 + 인과 아님 안내', !!tr && tr.n === 8 && tr.note, tr);
  // H1 산점도 (2026-11-14): 보기 '산점도' → 점 수백 개·사분면 4칸·관찰 지표 안내·'저평가' 말 없음 · 점 누르면 역 상세
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'scatter'; s.dispatchEvent(new Event('change')); })()`);
  await until(b, `document.querySelectorAll('#mm-panel .mm-dot').length > 100`, 40); await sleep(300);
  const sc = await b.evaluate(`(() => { const bd = document.querySelector('#mm-panel .mm-board'), r = bd.getBoundingClientRect();
    const dots = [...bd.querySelectorAll('.mm-dot')]; const out = dots.filter(d => { const q = d.getBoundingClientRect(); return q.left < r.left - 7 || q.right > r.right + 7 || q.top < r.top - 7 || q.bottom > r.bottom + 7; }).length;
    return { view: MarketMap.state().tab, n: dots.length, out, q: bd.querySelectorAll('.mm-sc-q').length, note: (bd.querySelector('.mm-sc-note') || {}).textContent || '',
      bad: [...bd.querySelectorAll('.mm-sc-q')].some(q => /저평가|매수|추천/.test(q.textContent)), lab: dots[0] && dots[0].getAttribute('aria-label') }; })()`);
  R.check('산점도: 점 100개 이상 · 사분면 4칸 · 점이 판 안', sc.n > 100 && sc.q === 4 && sc.out === 0, { n: sc.n, q: sc.q, out: sc.out });
  R.check("산점도: '관찰 지표·인과 아님' 안내와 기간·5건 기준, '저평가·매수' 말 없음", /관찰 지표/.test(sc.note) && /인과/.test(sc.note) && /5건/.test(sc.note) && !sc.bad, sc.note.slice(0, 120));
  R.check('산점도: 점 낭독 이름에 빨라지는 분·가격 변화·법정동·건수', /분 빨라짐/.test(sc.lab) && /%/.test(sc.lab) && /거래 \d+→\d+건/.test(sc.lab), sc.lab);
  await b.evaluate(`document.querySelectorAll('#mm-panel .mm-dot')[5].click(); 0`); await sleep(800);
  const scs = await b.evaluate(`({ sel: !!document.querySelector('#mm-panel .mm-dot.sel'), lab: !!document.querySelector('#mm-panel .mm-sc-lab'), card: ${cardShows} })`);
  R.check('산점도: 점 누르면 골라지고(이름 표시) 카드에 그 역', scs.sel && scs.lab && scs.card, scs);
  b.close();
  b = await launch({ port: 9677, w: 1440, h: 900 });
  await b.goto(BASE + '?market=1&c=jeonse#normal', 1500); await ready(b);
  await until(b, `document.querySelectorAll('#mm-panel .mm-tile').length > 30`, 60);
  const nv = await b.evaluate(`MarketMap.state().color`);
  R.check('투자 모드가 아니면 전세가율 색은 막히고 기본(빨라지는 분)', nv === 'gain', nv);
  R.check('K4: 보통 모드(빨라지는 분)에선 시세 출처 줄 숨김', await b.evaluate(`document.querySelector('#mm-panel .mm-src').hidden`));
  await b.evaluate(`(() => { const s = document.querySelector('#mm-panel [data-k="view"]'); s.value = 'scatter'; s.dispatchEvent(new Event('change')); })()`); await sleep(400);
  const nsc = await b.evaluate(`({ dots: document.querySelectorAll('#mm-panel .mm-dot').length, view: document.querySelector('#mm-panel [data-k="view"]').value })`);
  R.check('투자 모드가 아니면 산점도(가격)는 막히고 타일로', nsc.dots === 0 && nsc.view === 'tiles', nsc);
  b.close();

  // ── 휴대폰 ──
  b = await launch({ port: 9672, w: 390, h: 844, mobile: true });
  await b.goto(BASE + '?market=1#normal', 1500); await ready(b);
  const mUp = await until(b, `document.querySelectorAll('#mm-panel .mm-tile').length > 30`, 60);
  const m1 = await b.evaluate(`(() => { const p = document.getElementById('mm-panel'), r = p.getBoundingClientRect(); const tabs = [...p.querySelectorAll('.mm-tabs button')].filter(x => x.offsetParent).map(x => x.textContent);
    return { tabs, bottom: Math.round(r.bottom), h: Math.round(r.height), inView: r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 }; })()`);
  R.check('휴대폰: ?market=1 로 열림, 탭 지도|타일|분석, 화면 안', mUp && m1.tabs.join('|') === '지도|타일|분석' && m1.inView, m1);
  await b.evaluate(`(() => { const t = document.querySelector('#mm-panel .mm-tile'); t && t.click(); })()`);
  await sleep(500);
  const m2 = await b.evaluate(`({ tab: document.getElementById('mm-panel').dataset.tab, card: document.querySelector('#mm-panel .mm-card').offsetHeight > 40 })`);
  R.check("휴대폰: 타일 누르면 '분석' 탭에 카드", m2.tab === 'card' && m2.card, m2);
  await b.evaluate(`document.querySelector('#mm-panel .mm-tabs button[data-tab="map"]').click(); 0`); await sleep(300);
  const m3 = await b.evaluate(`({ hidden: document.getElementById('mm-panel').hidden, back: !document.getElementById('mm-return').hidden, sel: (document.querySelector('#mm-panel .mm-tabs [aria-selected="true"]') || {dataset:{}}).dataset.tab })`);
  R.check("휴대폰: '지도' 탭 → 시트 숨고 '타일로 돌아가기' + 지도 탭이 선택 표시(P8)", m3.hidden && m3.back && m3.sel === 'map', m3);
  await b.evaluate(`document.getElementById('mm-return').click(); 0`); await sleep(300);
  const m4 = await b.evaluate(`!document.getElementById('mm-panel').hidden && document.getElementById('mm-panel').dataset.tab === 'tiles'`);
  R.check("휴대폰: '타일로 돌아가기' → 타일 탭", m4);
  const exc2 = b.logs.filter(l => /EXC/.test(l));
  R.check('예외 0 (휴대폰)', exc2.length === 0, exc2.slice(0, 3));
  b.close();
  R.finish();
})().catch(e => { console.error(e); process.exit(1); });
