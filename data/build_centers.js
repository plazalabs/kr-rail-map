/* 역마다 3도심(도심·여의도·강남)까지 몇 분인지 + 한 번도 안 갈아타고 몇 분인지 + GTX 가 서는 자리 (data/centers.json)
 *
 * 화면 = home.html 의 「GTX 입구」·「환승 0번」 지도. 칸마다 완성된 시간은 저장하지 않는다 — 역 값만 담고 걷는 분은 화면에서 더한다.
 * 3도심에 드는 역은 data/access.json 의 묶음을 그대로 읽는다 (회장 결정 12-24, 정의는 data/build_access.js 한 곳).
 * 값 = [지금, 2031년] × [도심, 여의도, 강남] 여섯 칸씩, 255 = 못 감. best = 가장 빠른 길, zero = 갈아타지 않는 길(같은 승강장 맞은편 10초는 됨).
 * 실행: node data/build_centers.js  (route.js·headways·walk-cells·lines 가 바뀌면 다시)
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), ROOT = path.join(__dirname, '..');
const rd = p => fs.readFileSync(path.join(ROOT, p), 'utf8'), J = p => JSON.parse(rd(p));
function build() {
  const lines = J('data/lines.geojson').features, st = J('data/stations.geojson').features, ctx = vm.createContext({ console });
  vm.runInContext(rd('js/route.js').replace('const RouteFinder', 'globalThis.RouteFinder'), ctx);
  const RF = ctx.RouteFinder; RF.buildGraph(lines, st); RF.loadTransfers(J('data/transfer-times.json')); RF.loadHeadways(J('data/headways.json'));
  const doc = J('data/walk-cells.json'), gg = J('data/walk-gg.json'), by = new Map(st.map(f => [f.properties.id, f]));
  const W = require('../js/walk-time.js').create({ RF, lines, doc, bin: fs.readFileSync(path.join(ROOT, 'data/walk-cells.bin')), more: { doc: gg, bin: fs.readFileSync(path.join(ROOT, 'data/walk-gg.bin')) }, stops: new Map(st.map(f => [f.properties.id, f.properties.lines || []])) });
  const hubs = hubIds(J('data/access.json'), st), n = doc.stations.length + gg.stations.length, cap = v => v === Infinity ? 255 : Math.min(254, Math.round(v));
  const best = Array.from({ length: n }, () => []), zero = Array.from({ length: n }, () => []);
  for (const w of ['now', 'then']) for (const h of hubs) {
    const a = W.to({ ids: h.ids }, w).t, z = W.direct({ ids: h.ids }, w);
    for (let i = 0; i < n; i++) { best[i].push(cap(a[i])); zero[i].push(cap(z[i])); }
  }
  const gates = W.gtxStops().map(g => { const c = by.get(g.ids[0]).geometry.coordinates, q = W.toCell(c[0], c[1]); return { i: g.i, name: by.get(g.ids[0]).properties.name_ko.replace(/역$/, ''), x: +q[0].toFixed(1), y: +q[1].toFixed(1), now: g.now, then: g.then }; });
  return { schema: 'mincut/centers/1', hubs: hubs.map(h => h.name), best, zero, gates };
}
function hubIds(acc, st) {
  return ['cbd', 'ybd', 'gbd'].map((k, q) => {
    const d = acc.destinations.find(x => x.id === k); if (!d) throw new Error('access.json 에 ' + k + ' 없음');
    const ids = d.member_ids; if (!Array.isArray(ids) || !ids.every(i => st.some(f => f.properties.id === i))) throw new Error(k + ' 역 번호를 못 읽음: ' + JSON.stringify(d).slice(0, 300));
    return { name: ['도심', '여의도', '강남'][q], ids };
  });
}
module.exports = { build };
if (require.main === module) {
  const t = Date.now(), d = build(); fs.writeFileSync(path.join(ROOT, 'data/centers.json'), JSON.stringify(d));
  console.log(`역 ${d.best.length} · GTX 자리 ${d.gates.length} (지금 ${d.gates.filter(g => g.now).length}) · ${Date.now() - t}ms · ${(fs.statSync(path.join(ROOT, 'data/centers.json')).size / 1024).toFixed(0)}KB`);
  for (const g of d.gates) console.log(g.i, g.name, '지금', g.now || '-', '2031', g.then, '가장 빠른', d.best[g.i].join(), '환승0', d.zero[g.i].join());
}
