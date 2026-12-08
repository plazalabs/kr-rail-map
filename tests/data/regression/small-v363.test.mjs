// 회귀(v363): 베타 전 작은 버그(경의·중앙선 순서 · 역 정보 시트/서랍 · GTX 안내 팝업 · 저장 핸들러 중복 점검)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.KR_RAIL_ROOT || process.cwd();
const read = p => readFileSync(join(ROOT, p), 'utf8');

// build_pages.py 의 parts / chain_parts / order_stations 로직(v363 반영)을 그대로 재현해 데이터로 검증
function geomParts(geom) {
  if (!geom) return [];
  if (geom.type === 'LineString') return [geom.coordinates];
  return geom.coordinates.filter(p => p.length >= 2);
}

function chainParts(ps, kx, ky, joinKm = 1.5) {
  const P = c => [c[0] * kx, c[1] * ky];
  const plen = p => {
    let s = 0;
    for (let i = 0; i < p.length - 1; i++) {
      const a = P(p[i]), b = P(p[i + 1]);
      s += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return s;
  };
  const left = ps.map(p => p.slice());
  const out = [];
  while (left.length) {
    left.sort((a, b) => plen(b) - plen(a));
    let chain = left.shift();
    let grown = true;
    while (grown && left.length) {
      grown = false;
      let best = null;
      for (let i = 0; i < left.length; i++) {
        const q = left[i];
        for (const end of ['head', 'tail']) {
          const e = P(end === 'head' ? chain[0] : chain[chain.length - 1]);
          for (const rev of [false, true]) {
            const qq = rev ? q.slice().reverse() : q;
            const c = P(end === 'tail' ? qq[0] : qq[qq.length - 1]);
            const d = Math.hypot(e[0] - c[0], e[1] - c[1]);
            if (!best || d < best.d) best = { d, i, end, qq };
          }
        }
      }
      if (best && best.d <= joinKm) {
        left.splice(best.i, 1);
        chain = best.end === 'tail' ? chain.concat(best.qq) : best.qq.concat(chain);
        grown = true;
      }
    }
    out.push(chain);
  }
  out.sort((a, b) => plen(b) - plen(a));
  for (let i = 1; i < out.length; i++) {
    const pts = [];
    for (let j = 0; j < i; j++) for (const c of out[j]) pts.push(P(c));
    const near = c => {
      const pc = P(c);
      let m = Infinity;
      for (const q of pts) {
        const d = Math.hypot(pc[0] - q[0], pc[1] - q[1]);
        if (d < m) m = d;
      }
      return m;
    };
    if (near(out[i][out[i].length - 1]) < near(out[i][0])) out[i] = out[i].slice().reverse();
  }
  if (out.length > 1) {
    let main = out[0];
    for (let i = 1; i < out.length; i++) {
      const b0 = P(out[i][0]);
      let k = 0, bestD = Infinity;
      for (let j = 0; j < main.length; j++) {
        const pm = P(main[j]);
        const d = Math.hypot(pm[0] - b0[0], pm[1] - b0[1]);
        if (d < bestD) { bestD = d; k = j; }
      }
      if (bestD <= joinKm && k > 0 && k < main.length - 1 && plen(main.slice(k)) < plen(out[i])) {
        const tail = main.slice(k);
        main = main.slice(0, k + 1).concat(out[i]);
        out[i] = tail;
      }
    }
    out[0] = main;
  }
  return out;
}

function orderStations(geom, sts, lat0, stops = null, loopStart = null) {
  const kx = 111.32 * Math.cos(lat0 * Math.PI / 180);
  const ky = 110.57;
  const segs = [];
  let acc = 0;
  let mainLen = null;
  const chained = chainParts(geomParts(geom), kx, ky);
  for (const part of chained) {
    let prev = null;
    for (const c of part) {
      const p = [c[0] * kx, c[1] * ky];
      if (prev) {
        segs.push([prev, p, acc]);
        acc += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      }
      prev = p;
    }
    if (mainLen === null) mainLen = acc;
    acc += 100000.0;
  }
  let isLoop = false;
  if (chained.length && chained[0].length >= 3 && mainLen !== null && mainLen > 3.0) {
    const a = chained[0][0], b = chained[0][chained[0].length - 1];
    isLoop = Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * ky) <= 1.5;
  }
  let out = [];
  for (const s of sts) {
    const c = s.geometry.coordinates;
    const p = [c[0] * kx, c[1] * ky];
    let best = [1e18, 0];
    const cand = [];
    for (const [a, b, base] of segs) {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
      const px = a[0] + t * dx, py = a[1] + t * dy;
      const d = (p[0] - px) ** 2 + (p[1] - py) ** 2;
      const pos = base + t * Math.sqrt(l2);
      cand.push([d, pos]);
      if (d < best[0]) best = [d, pos];
    }
    const tol = Math.min((Math.sqrt(best[0]) + 0.1) ** 2, 0.15 ** 2);
    const near = cand.filter(x => x[0] <= tol);
    if (near.length) {
      let minChain = Infinity;
      for (const x of near) {
        const ch = Math.floor(x[1] / 100000);
        if (ch < minChain) minChain = ch;
      }
      const same = near.filter(x => Math.floor(x[1] / 100000) === minChain);
      let firstPos = Infinity;
      for (const x of same) if (x[1] < firstPos) firstPos = x[1];
      const firstPass = same.filter(x => x[1] - firstPos <= 0.5);
      best = firstPass.reduce((a, b) => (b[0] < a[0] ? b : a));
    }
    out.push([best[1], s]);
  }
  out.sort((a, b) => a[0] - b[0]);
  if (loopStart && !stops && isLoop) {
    const mainItems = out.filter(([d]) => Math.floor(d / 100000) === 0);
    const branchItems = out.filter(([d]) => Math.floor(d / 100000) > 0);
    const idx = mainItems.findIndex(([, s]) => s.properties.name_ko === loopStart);
    if (idx >= 0) out = mainItems.slice(idx).concat(mainItems.slice(0, idx), branchItems);
  }
  return out.map(([, s]) => s.properties.name_ko);
}

test('[R-363-1] build_pages.py: 경의·중앙선 홍대입구→가좌→디지털미디어시티→수색→한국항공대→강매→행신→능곡 순서와 기존 주요 노선 유지', () => {
  const py = read('build_pages.py');
  assert.match(py, /first_pos\s*=\s*min\(x\[1\]\s+for\s+x\s+in\s+same\)/, 'build_pages.py 에 같은 줄 앞 구간 우선 로직 없음');
  assert.match(py, /x\[1\]\s*-\s*first_pos\s*<=\s*0\.5/, 'build_pages.py 에 첫 통과 구간(0.5km) 필터 없음');

  const lines = JSON.parse(read('data/lines.geojson')).features;
  const stations = JSON.parse(read('data/stations.geojson')).features;
  const byLine = id => {
    const line = lines.find(f => f.properties.id === id);
    const sts = stations.filter(s => (s.properties.lines || [s.properties.line_id]).includes(id));
    const lat0 = sts.reduce((sum, s) => sum + s.geometry.coordinates[1], 0) / sts.length;
    return orderStations(line.geometry, sts, lat0, line.properties.stops || null, id === 'seoul-subway-line-2' ? '시청' : null);
  };

  const gj = byLine('gyeongui-jungang-line');
  assert.equal(gj[0], '지평');
  assert.equal(gj[gj.length - 1], '도라산');
  const i = gj.indexOf('홍대입구');
  assert.deepEqual(
    gj.slice(i, i + 8),
    ['홍대입구', '가좌', '디지털미디어시티', '수색', '한국항공대', '강매', '행신', '능곡'],
    `경의·중앙선 순서 오류: ${gj.slice(i, i + 8).join(' → ')}`
  );

  // 기존 회귀 노선(1·2·4·5·9호선) 회귀 확인
  const l1 = byLine('seoul-metropolitan-subway-line-1');
  const i1 = l1.indexOf('신길');
  assert.deepEqual(l1.slice(i1, i1 + 7), ['신길', '영등포', '신도림', '구로', '가산디지털단지', '독산', '금천구청']);
  assert.ok(l1.indexOf('서동탄') > l1.indexOf('신창'));

  const l2 = byLine('seoul-subway-line-2');
  assert.equal(l2[0], '시청');
  const k2 = l2.indexOf('신도림');
  assert.deepEqual(l2.slice(k2 - 1, k2 + 2), ['문래', '신도림', '대림']);

  const l4 = byLine('seoul-metropolitan-subway-line-4');
  assert.deepEqual([l4[0], l4[l4.length - 1]].sort(), ['오이도', '진접'].sort());

  const l5 = byLine('seoul-subway-line-5');
  assert.equal(l5[0], '하남검단산');
  assert.ok(l5.indexOf('둔촌동') > l5.indexOf('방화'));

  const l9 = byLine('seoul-subway-line-9');
  assert.equal(l9[0], '개화');
  assert.equal(l9[1], '김포공항');
  assert.equal(l9[l9.length - 1], '중앙보훈병원');
});

test('[R-363-2-check] 저장 > 노선도 PNG 버튼 핸들러 중복 등록 여부 전수 검사', () => {
  const jsFiles = readdirSync(join(ROOT, 'js')).filter(f => f.endsWith('.js'));
  const hitsDiagramSaveBtn = [];
  const hitsDiagramExportSave = [];
  const hitsSaveBtn = [];
  for (const f of jsFiles) {
    const src = read(join('js', f));
    for (const m of src.matchAll(/diagram-save-btn/g)) hitsDiagramSaveBtn.push(`${f}@${m.index}`);
    for (const m of src.matchAll(/DiagramExport\.save\s*\(/g)) hitsDiagramExportSave.push(`${f}@${m.index}`);
    for (const m of src.matchAll(/['"]save-btn['"]/g)) hitsSaveBtn.push(`${f}@${m.index}`);
  }
  assert.equal(hitsDiagramSaveBtn.length, 1, `diagram-save-btn 참조: ${hitsDiagramSaveBtn.join(', ')}`);
  assert.equal(hitsDiagramExportSave.length, 2, `DiagramExport.save() 호출(메뉴·노선도 단추 각 1회): ${hitsDiagramExportSave.join(', ')}`);
  assert.equal(hitsSaveBtn.length, 1, `save-btn 참조: ${hitsSaveBtn.join(', ')}`);
});

test('[R-363-3] 폰: 검색 서랍을 열 때 역 정보 시트(#sd-panel)를 닫고 서랍 뒤(z-index 43)로 보낸다', () => {
  const ui = read('js/ui.js');
  const openFn = ui.match(/function openDrawer\(\)\s*\{([\s\S]*?)\n  \}/);
  assert.ok(openFn, 'js/ui.js openDrawer() 없음');
  assert.match(openFn[1], /StationDetail\.hide\(\)/, 'openDrawer() 에서 StationDetail.hide() 호출 없음');

  const sd = read('js/station-detail.js');
  assert.match(sd, /body\.drawer-open #sd-panel\{z-index:43\}/, 'station-detail.js 모바일 drawer-open 시 #sd-panel z-index:43 규칙 없음');

  const css = read('css/style.css');
  const sb = css.match(/#sidebar\s*\{[^}]*z-index:\s*(\d+)/);
  const bd = css.match(/#sidebar-backdrop\s*\{[^}]*z-index:\s*(\d+)/);
  assert.ok(sb && Number(sb[1]) > 43, '#sidebar z-index > 43 이어야 함');
  assert.ok(bd && Number(bd[1]) > 43, '#sidebar-backdrop z-index > 43 이어야 함');
});

test('[R-363-4] 폰(≤768px): 첫 화면 GTX 안내 팝업(#guide-card)이 오른쪽 아래 확대·축소 단추(−)를 피한다', () => {
  const css = read('css/style.css');
  const m = css.match(/@media \(max-width:\s*768px\)\s*\{\s*#guide-card\s*\{([^}]+)\}/);
  assert.ok(m, 'css/style.css 768px 이하 #guide-card 규칙 없음');
  const r = m[1].match(/right:\s*(\d+)px/);
  assert.ok(r, '모바일 #guide-card right 값 없음');
  assert.ok(Number(r[1]) >= 56, `모바일 #guide-card right(${r[1]}px) 가 오른쪽 아래 줌 단추(36px+여백 10px)를 피하려면 56px 이상이어야 함`);
});
