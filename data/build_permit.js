/* 아파트를 살 때 구청 허가가 필요한 시·군·구 (data/permit.json) — 토지거래허가구역 가운데 시·군·구 전체의 아파트가 걸린 곳만.
 * 원자료: 듀엣이 정부·경기도 공고에서 옮긴 표(08_아파트_허가대상_시군구, 40줄). 작은 구역은 경계가 없어 넣지 않는다. 한 달에 한 번 다시 본다.
 * 실행: node data/build_permit.js <표.csv> */
'use strict';
const fs = require('fs'), path = require('path');
const src = process.argv[2] || path.join(__dirname, '_walk/duet_1225c/permit/08_아파트_허가대상_시군구_1판.csv');
const rows = fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map(l => l.split(','));
const areas = rows.map(([, sgg, now, next]) => { const [a, b] = now.split('~'), n = next ? next.split('~') : null; if (n) { const d = new Date(b + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); if (d.toISOString().slice(0, 10) !== n[0]) throw new Error(sgg + ' 기간이 안 이어짐'); } return { sgg, from: a, to: n ? n[1] : b }; });
if (areas.length !== 40 || areas.some(r => !/^\d{4}-\d\d-\d\d$/.test(r.from + '') || !/^\d{4}-\d\d-\d\d$/.test(r.to))) throw new Error('표가 이상함 ' + areas.length);
fs.writeFileSync(path.join(__dirname, 'permit.json'), JSON.stringify({ schema: 'mincut/permit/1', checked: '2026-12-25', source: ['https://www.korea.kr/news/policyNewsView.do?newsId=148978329', 'https://gnews.gg.go.kr/briefing/brief_gongbo_view.do?BS_CODE=S017&number=70759'], areas }));
console.log('허가 대상 시·군·구', areas.length, new Set(areas.map(r => r.to)));
