/* v395 교통 종합 점수 (js/home-score.js · data/score.*) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..'), req = createRequire(import.meta.url), rd = p => readFileSync(join(ROOT, p), 'utf8'), doc = JSON.parse(rd('data/score.json')), b = readFileSync(join(ROOT, 'data/score.bin'));
const H = req(join(ROOT, 'js/home-score.js')).create(doc, b.buffer.slice(b.byteOffset, b.byteOffset + b.length), i => '동' + (i / 500 | 0), new Uint8Array(doc.n));
test('[v395] 배점의 합은 100, 칸 수는 서울 칸과 같다', () => { assert.equal(doc.weights.reduce((a, c) => a + c), 100); assert.equal(doc.n, JSON.parse(rd('data/walk-cells.json')).n); assert.equal(b.length, doc.n * 9); });
test('[v395] 여섯 몫의 합 = 점수, 0~100 안, 2031년이 지금보다 낮지 않다', () => {
  for (let i = 0; i < doc.n; i += 7) for (const t of [false, true]) { const p = H.parts(i, t), v = H.total(i, t); assert.ok(Math.abs(p.reduce((a, c) => a + c) - v) < 1e-6 && v >= 0 && v <= 100); if (!t) { assert.equal(p[4], 0); assert.ok(H.total(i, true) >= v - 1, i + ' ' + v + ' ' + H.total(i, true)); } }
});
test('[v395] 동 차례는 1부터 빠짐없이, 서울 밖은 점수가 없다', () => { const T = H.towns(); for (const k of ['a', 'b']) assert.deepEqual(T.map(r => r[k]).sort((x, y) => x - y), T.map((_, i) => i + 1)); const f = H.fill(doc.n + 5, true); assert.ok(f.slice(doc.n).every(v => v === 255)); });
test('[v395] 화면: 배점과 뺀 것을 적고, 누를 때만 받는다', () => { const p = rd('js/home-page.js'); assert.match(p, /배점은 몇분컷이 정한 것/); assert.doesNotMatch(rd('home.html'), /home-score\.js/); for (const f of ['json', 'bin']) assert.ok(rd('tools/build_public.js').includes("'data/score." + f + "'")); });
