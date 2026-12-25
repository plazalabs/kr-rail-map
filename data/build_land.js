/* 땅 자료 → 앱 자료 (data/land-zone.json · land-road.json · land-redev.json, 화면 = home.html 「집 둘레는 어떤 땅?」, 계산·그리기 = js/home-land.js)
 *
 * 원자료 (모두 클로드 듀엣이 공식 자료에서 옮김, data/_walk/ 아래, 깃 제외)
 *   용도지역 = 서울 OA-21136(2026-09-11) · 경기 토지이음 UQ111(2026-11-01) / 중심지 = 서울 OA-15531(2021-12-28 고시) · 경기 시·군 도시기본계획(이름만, 자리 없음)
 *   큰길(폭 25m 넘는 길) = 서울 도시계획시설(도로)·서비스링크 · 경기 토지이음 UQ151 + OpenStreetMap 선 / 정비구역 = 서울플랜+ (2026-09, 2026-12-25)
 * 모양: 자리는 칸 자리 × 20 (5m) 정수, 첫 점 뒤로는 앞 점과의 차이 [x, y, dx, dy, …]. 다각형 = [바깥 고리, 구멍…]
 * 실행: node data/build_land.js */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), W = path.join(__dirname, '_walk'), E = path.join(W, 'duet_1225e'), D = path.join(W, 'duet_1225d');
const J = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')), dir = d => fs.readdirSync(d).filter(f => f.endsWith('.geojson')).sort().flatMap(f => J(path.join(d, f)).features);
const doc = J(path.join(__dirname, 'walk-cells.json')), Z = 20, TOL = 0.04;
const toCell = ([lng, lat]) => { const g = lng - 127, l = lat - 37.55, v = [1, g, l, g * l, l * l, g * g, g * g * l, g * l * l, l * l * l, g * g * g]; return ['x', 'y'].map(k => doc.fit[k].reduce((s, a, i) => s + a * v[i], 0)); };
function thin(P) {   // 4m 안에서 점을 줄인다 (더글러스–포이커)
  const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1; const st = [[0, P.length - 1]];
  while (st.length) { const [a, b] = st.pop(), [x, y] = P[a], dx = P[b][0] - x, dy = P[b][1] - y, L = dx * dx + dy * dy; let m = TOL, k = -1; for (let i = a + 1; i < b; i++) { const t = L ? Math.max(0, Math.min(1, ((P[i][0] - x) * dx + (P[i][1] - y) * dy) / L)) : 0, d = Math.hypot(P[i][0] - x - t * dx, P[i][1] - y - t * dy); if (d > m) { m = d; k = i; } } if (k > 0) { keep[k] = 1; st.push([a, k], [k, b]); } }
  return P.filter((_, i) => keep[i]);
}
function pack(c, ring) { const o = []; let px = 0, py = 0; const P = thin(c.map(toCell)); P.forEach((p, i) => { if (ring && i === P.length - 1) return; const x = Math.round(p[0] * Z), y = Math.round(p[1] * Z); if (i && x === px && y === py) return; o.push(x - px, y - py); px = x; py = y; }); return o; }
const polys = g => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : (() => { throw new Error('모르는 도형 ' + g.type); })()).map(p => p.map(r => pack(r, true)).filter((r, i) => r.length >= 6 || (i === 0 && r.length))).filter(p => p[0] && p[0].length >= 6);
const save = (f, o) => { const b = Buffer.from(JSON.stringify(o)); fs.writeFileSync(path.join(__dirname, f), b); console.log(f, Math.round(b.length / 1024) + 'KB', '눌러서', Math.round(zlib.gzipSync(b, { level: 9 }).length / 1024) + 'KB'); };
const csv = f => { const t = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(l => { const o = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; }); return t.slice(1).map(r => Object.fromEntries(t[0].map((k, i) => [k, r[i]]))); };

// 용도지역 (상업 4종 · 준주거 · 준공업) + 중심지
const KIND = ['중심상업지역', '일반상업지역', '근린상업지역', '유통상업지역', '준주거지역', '준공업지역'], zone = [];
for (const f of dir(path.join(E, 'zone_seoul/용도지역')).concat(dir(path.join(D, 'zone_gg')))) { const k = KIND.indexOf(f.properties['종류']); if (k < 0) throw new Error('모르는 용도지역 ' + f.properties['종류']); polys(f.geometry).forEach(p => zone.push([k, p])); }
const GRADE = ['도심', '광역중심', '지역중심', '지구중심'], center = J(path.join(E, 'zone_seoul/중심지/서울_중심지_75곳.geojson')).features.map(f => { const p = f.properties, g = GRADE.indexOf(p['등급']); if (g < 0) throw new Error(p['등급']); const c = toCell([p['이름표 경도'], p['이름표 위도']]); return [g, p['이름'].replace(/(도심|광역중심|지역중심|지구중심)$/, ''), Math.round(c[0] * Z), Math.round(c[1] * Z), polys(f.geometry)]; });
if (center.length !== 75 || [3, 7, 12, 53].some((n, g) => center.filter(c => c[0] === g).length !== n)) throw new Error('중심지 수가 다름');
const cities = {}; for (const r of csv(path.join(E, '11_경기도_중심지_2판.csv'))) { const c = cities[r['시군']] || (cities[r['시군']] = []); let g = c.find(x => x[0] === r['등급']); if (!g) c.push(g = [r['등급'], []]); g[1].push(r['이름']); }
save('land-zone.json', { schema: 'mincut/land-zone/1', scale: Z, kinds: KIND, grades: GRADE, zone, center, cities });

// 큰길: 서울은 한쪽(상행)만, 폭이 들쭉날쭉한 구간은 폭을 0 으로 (숨긴다)
const names = [], at = new Map(), nm = n => { n = n && n !== '모름' ? n : ''; if (!at.has(n)) { at.set(n, names.length); names.push(n); } return at.get(n); }, road = [];
const put = f => { const p = f.properties, w = p['폭 고름'] === '들쭉날쭉' ? 0 : Math.round(+p['폭_m']) || 0, L = w && w < 25 ? [] : f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates; L.forEach(c => { const l = pack(c, false); if (l.length >= 4) road.push([nm(p['길 이름']), w, l]); }); };
dir(path.join(E, 'road_seoul/선')).filter(f => (f.properties['묶음'] || '큰길') === '큰길' && f.properties['방향'] !== '하행').forEach(put); const nS = road.length;
const gg = path.join(D, 'road_gg'), line = fs.readdirSync(gg).find(d => { try { return d === '선' || Buffer.from(d, 'latin1').length && fs.statSync(path.join(gg, d)).isDirectory() && dir(path.join(gg, d))[0].geometry.type.includes('Line'); } catch { return false; } });
dir(path.join(gg, line)).filter(f => +f.properties['폭_m'] >= 25).forEach(put);
save('land-road.json', { schema: 'mincut/land-road/1', scale: Z, names, road });

// 정비구역: 대표만. 미리내집(이미 지은 집)은 뺀다. 넓은 틀(재정비촉진지구·모아타운 따위)은 1
const STAGE = ['준비', '구역 정함', '조합', '허가', '공사 중', '끝남'], redev = [], types = [], tp = t => { let i = types.indexOf(t); if (i < 0) i = types.push(t) - 1; return i; }, steps = [];
const sp = t => { let i = steps.indexOf(t); if (i < 0) i = steps.push(t) - 1; return i; };
for (const f of dir(path.join(E, 'redev/구별_경계'))) { const p = f.properties; if (p['대표'] !== 'Y' || p['사업 갈래'] === '미리내집') continue; const s = STAGE.indexOf(p['쉬운 단계']); if (s < 0) throw new Error('모르는 단계 ' + p['쉬운 단계']); const g = polys(f.geometry); if (g.length) redev.push([s, p['넓은 틀'] === 'Y' ? 1 : 0, p['이름'], tp(p['사업 갈래']), sp(p['단계']), +p['짓는 세대수'] || 0, g]); }
save('land-redev.json', { schema: 'mincut/land-redev/1', scale: Z, stages: STAGE, types, steps, redev });
console.log('용도지역', zone.length, '중심지', center.length, '경기 시·군', Object.keys(cities).length, '큰길', nS, road.length - nS, '정비구역', redev.length, STAGE.map((s, i) => s + redev.filter(r => r[0] === i).length).join(' '));
