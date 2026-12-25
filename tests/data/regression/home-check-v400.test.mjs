// v400: 로컬 검사 v399(91점) 실패 둘이 다시 나오지 않게 + 메뉴에 「우리 집 몇 분」
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, readdirSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), rd = p => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n'), H = rd('js/home-page.js');

test('[v400] 경기도 자료로 칸 표를 바꾸는 바로 그 자리에서 돌던 그림을 멈추고 새 칸 수로 다시 채운다', () => {
  const f = H.slice(H.indexOf('function loadMore()'), H.indexOf('// 서울 둘레와 시 사이 금')); assert.ok(f.indexOf('W = WalkTime.create(raw)') < f.indexOf('fresh(); paint();'));
  const g = /function fresh\(\) \{(.*)\}\n/.exec(H)[1]; for (const s of ['seq++', 'cancelAnimationFrame(frame)', "view.from = grid('now')", 'view.to = ']) assert.ok(g.includes(s), s);
});
test('[v400] 한 파일 안에 같은 이름의 함수가 둘 있지 않다 (뒤의 것이 앞의 것을 말없이 덮는다)', () => {
  for (const f of readdirSync(join(ROOT, 'js')).filter(f => /^(home|land|bus|car|walk)-/.test(f))) { const n = [...rd('js/' + f).matchAll(/^  function (\w+)\(/gm)].map(m => m[1]); assert.deepEqual(n.filter((x, i) => n.indexOf(x) !== i), [], f); }
});
test('[v400] 맞대결 이름표: 가까운 두 집이어도 이름표가 남의 점이나 다른 이름표를 덮지 않는다', () => {
  const code = H.slice(H.indexOf('  // 이름표마다 자리 여섯'), H.indexOf('  function size()')), size = { pin: [69, 21], foe: [77, 21], goal: [43, 21] }, ids = ['pin', 'foe', 'goal'];
  const run = marks => {
    const E = { map: { clientWidth: 378, clientHeight: 315 } }; ids.forEach(i => { const c = new Set(); E[i] = { c, firstElementChild: { offsetWidth: size[i][0], offsetHeight: size[i][1] }, classList: { toggle: (x, v) => v ? c.add(x) : c.delete(x) } }; });
    new Function('$', 'marks', 'scale', 'px', code + "\nseat(['pin', 'foe', 'goal']);")(i => E[i], marks, () => 1, q => q);
    return ids.map(i => { const c = E[i].c, [x, y] = marks[i], [w, h] = size[i], v = c.has('low') || c.has('high'), L = c.has('flip') ? (v ? x + 6 - w : x - 12 - w) : v ? x - 6 : x + 12, T = c.has('high') ? y - 9 - h : c.has('low') ? y + 9 : y - 11; return [L, T, L + w, T + h]; });
  };
  const over = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  for (const m of [{ pin: [261, 89], foe: [292, 100], goal: [227, 235] }, { pin: [261, 89], foe: [233, 246], goal: [227, 235] }, { pin: [100, 100], foe: [118, 108], goal: [300, 40] }, { pin: [360, 90], foe: [330, 95], goal: [200, 200] }]) {
    const R = run(m); ids.forEach((a, i) => { assert.ok(R[i][0] >= 0 && R[i][2] <= 378, a); ids.forEach((b, j) => { if (i === j) return; assert.equal(over(R[i], R[j]), 0, a + '-' + b); assert.ok(over(R[i], [m[b][0] - 6, m[b][1] - 6, m[b][0] + 6, m[b][1] + 6]) === 0, a + ' 이름표가 ' + b + ' 점을 덮음'); }); });
  }
});
test('[v400] 다섯 화면 위쪽 메뉴에서 「우리 집에서 몇 분」으로 갈 수 있다', () => {
  for (const f of ['gtx', 'rank', 'board', 'data', 'ladder']) assert.match(rd(f + '.html'), /<nav><a href="\.\/">지도<\/a><a href="home\.html\?ref=entry-nav">우리 집 몇 분<\/a>/, f);
});
