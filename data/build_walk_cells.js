/* 서울 100m 칸·아파트 정문 → 걸어서 갈 수 있는 역 (data/walk-cells.bin · walk-cells.json · walk-apts.json, 화면 = home.html)
 *
 * 왜: '우리 집에서 몇 분' 을 칸마다 완성된 시간으로 저장하면 길찾기(js/route.js)와 숫자가 갈라지고 목적지도 정해 둔 곳만 된다.
 *     걷는 분만 저장하고 전철 시간은 화면에서 route.js 로 더한다 → 어느 역이든 '내 직장' 으로 고를 수 있다 (2026-12-24 설계 v2).
 * 원자료: data/_walk/*.csv (클로드 듀엣이 만든 것 — 걷는 길 1분 67m, 비탈 1+1.2×기울기, 역 출구까지. README_duet.md)
 * 서울 = walk-cells.*, 경기도 = walk-gg.* (화면은 서울을 먼저 그리고 경기도를 이어 받는다. 역 차례 번호·칸 차례는 서울 뒤에 이어진다)
 * 모양: .bin = 칸마다 역 수(n 바이트, 건물 없는 칸은 +128) + 칸-역 줄 × 3바이트 [역 차례 번호 uint16 LE, 걷는 분×5 uint8], 칸 안은 가까운 순.
 *       .json = { n, total, runs:[y, x 시작, 칸 수, 동 차례 …], dongs:['구·시 동'…], stations:[[우리 역 id…]…], only:{ 차례 번호: [노선 id…] } }
 * 실행: node data/build_walk_cells.js
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const ROOT = path.join(__dirname, '..'), W = path.join(__dirname, '_walk');
const csv = f => fs.readFileSync(path.join(W, f), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map(l => {
  if (!l.includes('"')) return l.split(',');
  const o = []; let c = '', q = false;
  for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; }
  o.push(c); return o;
});
const ST = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/stations.geojson'), 'utf8')).features;
const m = (a, b, c, d) => { const r = Math.PI / 180; return 6371000 * Math.hypot((c - a) * r * Math.cos((b + d) / 2 * r), (d - b) * r); };
// 이름이 다른 같은 역 (듀엣 이름 → 우리 이름)
const ALIAS = { '이수': '총신대입구', '서울역': '서울', '전대.에버랜드': '전대·에버랜드', '광교원천': '원천', '메타': '메타폴리스' };
// 듀엣 표의 대표 좌표가 틀린 역(걷는 분은 출구로 재서 맞음) — 우리 역 번호로 바로 잇는다. 양평: 5호선 양평과 경의중앙선 양평을 평균 낸 자리(하남)로 적혀 있음
// 듀엣 표의 역 자리가 틀려 걷는 분을 못 쓰는 역 번호 (청산 662·야목 564 는 12-25 고친 표를 받아 지웠다). 자리가 다른 역은 아래 far 로 알려 준다
const WRONG = new Set([]), far = [];
const FIX = { '183': 'st-6039313683' };
// 공사 중 새 역은 가칭이 서로 달라 이름 대신 '같은 예정 노선 + 400m 안' 으로 짝짓는다
const PLAN = { '동북선': 'dongbuk-line', '신안산선': 'sinansan-line', '대장홍대선': 'daejang-hongdae-line', '9호선 4단계': 'seoul-subway-line-9-phase4', '위례선': 'wirye-line', '우이신설': 'ui-sinseol-bangak' };
const bare = s => s.replace(/\(.*?\)/g, '').replace(/\s/g, '').replace(/역$/, '');

// GTX 승강장은 일반 역 출구와 떨어져 있다(삼성 329m) → 역은 같은 번호로 잇되 '이 노선을 탈 때만' 쓰는 걷기로 따로 둔다 (6판, 2026-12-25)
const LINES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/lines.geojson'), 'utf8')).features.map(f => f.properties.id);
const only = new Map();
const seoulList = csv('stations.csv'), list = seoulList.concat(csv('gg/stations.csv')), map = new Map(), miss = [];
for (const s of list) {
  const [no, name, , plan, lat, lng, state] = s, x = +lng, y = +lat;
  const want = bare(ALIAS[name] || name) || '서울';
  let hit = ST.filter(f => bare(f.properties.name_ko) === want && m(x, y, ...f.geometry.coordinates) < 800);
  if (FIX[no]) hit = ST.filter(f => f.properties.id === FIX[no]);
  if (!hit.length) {
    const lids = Object.keys(PLAN).filter(k => plan.includes(k)).map(k => PLAN[k]);
    hit = ST.filter(f => (f.properties.lines || []).some(l => lids.includes(l)) && m(x, y, ...f.geometry.coordinates) < 400)
      .sort((a, b) => m(x, y, ...a.geometry.coordinates) - m(x, y, ...b.geometry.coordinates)).slice(0, 1);
  }
  if (WRONG.has(no)) hit = [];
  const gtx = /\((GTX-[A-Z])\)$/.exec(name);
  if (hit.length && !gtx && state === '운행 중' && !FIX[no]) { const d = Math.min(...hit.map(f => m(x, y, ...f.geometry.coordinates))); if (d > 250) far.push(`${no} ${name} ${Math.round(d)}m`); }
  if (gtx) {
    const lids = LINES.filter(l => l === gtx[1].toLowerCase() || l.startsWith(gtx[1].toLowerCase() + '-') || (gtx[1] === 'GTX-A' && l === 'great-train-express-line-a'));
    hit = hit.filter(f => (f.properties.lines || []).some(l => lids.includes(l)));
    if (hit.length) only.set(no, lids);
  }
  if (hit.length) map.set(no, hit.map(f => f.properties.id)); else miss.push(`${name}[${state}${plan ? ' ' + plan : ''}]`);
}
// 가로줄로 이어진 같은 동 칸을 한 묶음으로 적는다 → 칸 차례도 그 차례로 다시 놓는다
const byRow = (a, b) => a[2] - b[2] || (a[5] + a[6] < b[5] + b[6] ? -1 : a[5] + a[6] > b[5] + b[6] ? 1 : 0) || a[1] - b[1];
const reach = new Map(); csv('gg/walk30.csv').forEach(([c, s]) => reach.set(c, (reach.get(c) || !WRONG.has(s))));
const lost = new Set([...reach].filter(([, ok]) => !ok).map(([c]) => c));   // 자리가 틀린 역만 닿는 칸은 뺀다 ('역 없음'이라고 거짓말하지 않게)
const seoul = csv('cells.csv').sort(byRow), taken = new Set(seoul.map(c => c[1] + ',' + c[2]));
const gg = csv('gg/cells.csv').filter(c => { const k = c[1] + ',' + c[2], dup = taken.has(k); taken.add(k); return !dup && !lost.has(c[0]); }).sort(byRow);   // 서울과 맞닿은 칸은 서울 것
const cells = seoul.concat(gg), numbers = [...map.keys()], fromSeoul = new Set(seoulList.map(s => s[0]));
const keys = numbers.filter(k => fromSeoul.has(k)).concat(numbers.filter(k => !fromSeoul.has(k))), at = new Map(keys.map((k, i) => [k, i])), nS = numbers.filter(k => fromSeoul.has(k)).length;
let none = 0;
// 앞 n 바이트 = 칸마다 역 수, 그 뒤 = [역 차례 번호 uint16 LE, 걷는 분×5 uint8] 을 칸 차례로 죽 이음 (자르지 않음 — 8곳까지만 넣으니 칸 20% 가 잘렸다)
function part(part, walkFile, extra) {
  const n = part.length, idx = new Map(part.map((c, i) => [c[0], i])), near = Array.from({ length: n }, () => []);
  for (const [c, s, w] of csv(walkFile)) if (map.has(s) && idx.has(c)) near[idx.get(c)].push([s, +w]);
  const total = near.reduce((t, a) => t + a.length, 0), bin = Buffer.alloc(n + total * 3);
  let o = n;
  near.forEach((a, i) => {
    if (!a.length) none++;
    if (a.length > 127) throw new Error('칸 ' + i + ' 역이 127곳 넘음');
    bin[i] = a.length + (part[i][7] === '1' && extra ? 128 : 0);
    a.sort((p, q) => p[1] - q[1]).forEach(([s, w]) => { bin.writeUInt16LE(at.get(s), o); bin[o + 2] = Math.round(w * 5); o += 3; });
  });
  const dongs = [], dn = new Map(), runs = []; let last = null;
  for (const c of part) {
    const x = c[1] / 10, y = c[2] / 10, d = c[5] + ' ' + c[6]; if (!Number.isInteger(x) || !Number.isInteger(y)) throw new Error('칸 자리가 100m 눈금이 아님');
    if (!dn.has(d)) { dn.set(d, dongs.length); dongs.push(d); }
    if (last && last.y === y && last.d === d && last.x === x - 1) runs[runs.length - 2]++; else runs.push(y, x, 1, dn.get(d));
    last = { x, y, d };
  }
  return { bin, doc: Object.assign({ schema: 'mincut/walk-cells/3', updated: '2026-12-25', n, total, unit: '걷는 분 × 5', speed: '1분 67m, 비탈 가산, 역 출구까지', runs, dongs }, extra) };
}
const onlyOf = (a, b) => Object.fromEntries(keys.map((k, i) => [i, only.get(k)]).filter(([i, v]) => v && i >= a && i < b));   // 역 차례 번호 → 이 노선들을 탈 때만
const G = part(gg, 'gg/walk30.csv', { stations: keys.slice(nS).map(k => map.get(k)), only: onlyOf(nS, keys.length) });
const A = part(seoul, 'walk30.csv', null), doc = A.doc, bin = A.bin, n = cells.length, total = A.doc.total + G.doc.total;
doc.origin = { epsg: 5186, e: 179350, n: 566550, step: 100 }; doc.stations = keys.slice(0, nS).map(k => map.get(k)); doc.only = onlyOf(0, nS);
// 칸 자리는 지도 x, y(1 = 10m, 100m 칸이라 10 의 배수) → 10 으로 나눠 저장. view = 서울만, box = 경기도까지
const frame = cs => { const X = cs.map(c => c[1] / 10), Y = cs.map(c => c[2] / 10), lo = a => a.reduce((p, q) => Math.min(p, q)), hi = a => a.reduce((p, q) => Math.max(p, q)); return { x: lo(X) - 1, y: lo(Y) - 1, w: hi(X) - lo(X) + 3, h: hi(Y) - lo(Y) + 3 }; };
doc.view = frame(seoul); doc.box = frame(cells);
// 위도·경도 → 칸 자리 3차식 (칸 표의 위경도로 맞춤, 오차 0.05칸 = 5m 안) — 화면이 역·아파트를 지도에 찍을 때 쓴다
const terms = (lng, lat) => { const g = lng - 127, l = lat - 37.55; return [1, g, l, g * l, l * l, g * g, g * g * l, g * l * l, l * l * l, g * g * g]; }, K = 10;
function fit(col) {
  const A = Array.from({ length: K }, () => Array(K + 1).fill(0));
  for (const c of cells) { const v = terms(+c[4], +c[3]); for (let a = 0; a < K; a++) { for (let b = 0; b < K; b++) A[a][b] += v[a] * v[b]; A[a][K] += v[a] * c[col] / 10; } }
  for (let a = 0; a < K; a++) {
    let p = a; for (let r = a; r < K; r++) if (Math.abs(A[r][a]) > Math.abs(A[p][a])) p = r;
    [A[a], A[p]] = [A[p], A[a]];
    for (let r = 0; r < K; r++) if (r !== a) { const z = A[r][a] / A[a][a]; for (let k = a; k <= K; k++) A[r][k] -= z * A[a][k]; }
  }
  return A.map((r, i) => +(r[K] / r[i]).toPrecision(10));
}
doc.fit = { x: fit(1), y: fit(2) };
const to = (lng, lat) => { const v = terms(lng, lat); return ['x', 'y'].map(k => doc.fit[k].reduce((s, a, i) => s + a * v[i], 0)); };
const worst = cells.reduce((m, c) => { const q = to(+c[4], +c[3]); return Math.max(m, Math.hypot(q[0] - c[1] / 10, q[1] - c[2] / 10)); }, 0);
if (worst > 0.05) throw new Error('위경도 식 오차 ' + worst + '칸');
// 구 이름 자리 = 그 구 칸들의 가운데에서 가장 가까운 칸 (25개 모두 — 몇 곳만 적으면 자기 구가 없는 사람이 이상하게 본다)
const middle = (cs, label) => {
  const by = new Map(); cs.forEach(c => { const k = label(c); if (k) (by.get(k) || by.set(k, []).get(k)).push([c[1] / 10, c[2] / 10]); });
  return [...by].map(([name, p]) => {
    const mx = p.reduce((s, q) => s + q[0], 0) / p.length, my = p.reduce((s, q) => s + q[1], 0) / p.length;
    const b = p.reduce((a, q) => Math.hypot(q[0] - mx, q[1] - my) < Math.hypot(a[0] - mx, a[1] - my) ? q : a);
    return [name, b[0], b[1], p.length];
  });
};
doc.gu = middle(seoul, c => c[5] === '중구' ? c[5] : c[5].replace(/구$/, ''));
G.doc.cities = middle(gg, c => c[5].split(' ')[0]).map(([k, x, y, n]) => [k.replace(/[시군]$/, ''), x, y, n, k]);
fs.writeFileSync(path.join(ROOT, 'data/walk-cells.bin'), bin);
fs.writeFileSync(path.join(ROOT, 'data/walk-gg.bin'), G.bin);
fs.writeFileSync(path.join(ROOT, 'data/walk-gg.json'), JSON.stringify(G.doc));
if (doc.gu.length !== 25) throw new Error('구가 25개가 아님: ' + doc.gu.map(g => g[0] + g[3]).join(' '));
fs.writeFileSync(path.join(ROOT, 'data/walk-cells.json'), JSON.stringify(doc));

// 아파트: [단지번호, 이름, 구, 동, 세대수(0=모름), 잰 자리(1=찾은 정문(단지로 드는 찻길, 지도에서 본 문), 2=주소로 짐작한 정문 자리, 0=단지 가운데), x, y, 역 차례 번호, 걷는 분×5, …]
// 세대수는 서울시 공동주택 자료만 — 건축물대장 값은 같은 지번의 여러 단지를 합친 수라 한 단지 세대수가 아니다.
// 6019 는 잠실5단지(2915)와 같은 단지라 뺀다.
const APT_SKIP = new Set(['6019']);
let noWalk = 0;
// 경기도(gg/apts.csv, 3판)는 따로 담는다 — 서울을 먼저 보여 준 뒤 이어 받는다. 정문은 거의 다 주소나 같은 주소의 상가 자리(2 = 정문 근처)이고, 세대수·준공은 한국부동산원 자료.
const aptRows = (file, seoul) => {
const apts = [], years = [];
for (const a of csv(file)) {
  if (APT_SKIP.has(a[0])) continue;
  const w = [];
  for (const [no, min] of [[20, 22], [23, 25], [26, 28], [29, 32]]) if (a[no] && a[min] !== '' && at.has(a[no]) && +a[min] <= 51) w.push(at.get(a[no]), Math.round(+a[min] * 5));
  const gate = seoul ? (a[19] === '정문' && a[15] ? (/^[가라]/.test(a[17]) ? 1 : 2) : 0) : a[15] && a[19] !== '단지 가운데' ? 2 : 0, lat = gate ? a[15] : a[12], lng = gate ? a[16] : a[13];
  if (!lat || !lng) { noWalk++; continue; }   // 역이 51분 안에 없어도 담는다 — 버스로는 갈 수 있다
  const p = to(+lng, +lat);
  apts.push([+a[0], a[2], a[3], a[4], (a[9] === '서울시 공동주택 자료' || a[9].startsWith('한국부동산원')) ? +a[8] || 0 : 0, gate, +p[0].toFixed(1), +p[1].toFixed(1), ...w]);
  years.push(+a[7] || 0);
}
return { schema: 'mincut/walk-apts/2', updated: '2026-12-25', apts, years };   // years = 준공 연도 (apts 와 같은 차례, 0 = 모름)
};
const aS = aptRows('apts.csv', true), skipS = noWalk; noWalk = 0; const aG = aptRows('gg/apts.csv', false), apts = aS.apts;
fs.writeFileSync(path.join(ROOT, 'data/walk-apts.json'), JSON.stringify(aS));
fs.writeFileSync(path.join(ROOT, 'data/walk-apts-gg.json'), JSON.stringify(aG));
console.log(`경기 아파트 ${aG.apts.length} (정문 근처 ${aG.apts.filter(a => a[5] === 2).length} · 가운데 ${aG.apts.filter(a => !a[5]).length}) · 뺀 단지 ${noWalk} · ${(fs.statSync(path.join(ROOT, 'data/walk-apts-gg.json')).size / 1024).toFixed(0)}KB`);
console.log(`아파트 ${apts.length} (정문 찾음 ${apts.filter(a => a[5] === 1).length} · 주소로 짐작 ${apts.filter(a => a[5] === 2).length} · 가운데 ${apts.filter(a => !a[5]).length}) · 자리를 몰라 뺀 단지 ${skipS} · 위경도 식 오차 ${worst.toFixed(3)}칸`);
const kb = b => (zlib.gzipSync(b, { level: 9 }).length / 1024).toFixed(0) + 'KB';
console.log(`칸 ${n} · 짝지은 역 ${map.size}/${list.length} · 30분 안에 역 없는 칸 ${none} · 칸-역 줄 ${total} · GTX 전용 걷기 ${only.size}`);
console.log(`크기(줄인 것): bin ${kb(bin)} · json ${kb(Buffer.from(JSON.stringify(doc)))} · 아파트 ${kb(fs.readFileSync(path.join(ROOT, 'data/walk-apts.json')))}`);
console.log('자리 틀린 역 때문에 뺀 칸 ' + lost.size + ' · 우리 자리와 250m 넘게 다른 역 ' + (far.join(', ') || '없음'));
console.log('짝 없는 역 ' + miss.length + ': ' + miss.join(', '));
