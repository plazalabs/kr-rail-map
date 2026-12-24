/* 1분의 값 자료 — data/minute-value.json
 *
 * 실행: node data/build_minute_value.js
 *
 * 서울 법정동 아파트 매매 중위 평당가(station-price.json)와
 * 강남권(GBD) 현재 소요시간(access.json now)의 단순 선형 회귀 기울기·상관계수를 계산한다.
 * 인과가 아니라 관측된 시장 평균이며, 역 단위·동 묶음·상하위 2.5% 절사 세 방법을 함께 기록한다.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const round1 = v => Math.round(v * 10) / 10 + 0;
const round2 = v => Math.round(v * 100) / 100 + 0;

function todayYMD(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const g = t => p.find(x => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

function destIndex(access, id) {
  const idx = (access.destinations || []).findIndex(d => d && d.id === id);
  if (idx < 0) throw new Error(`access.json destinations 에 '${id}' 가 없다`);
  return idx;
}

function collectSeoulStations(price, access, idx) {
  const rows = [];
  const pStations = price.stations || {};
  const aStations = access.stations || {};
  for (const [id, st] of Object.entries(pStations)) {
    if (!st || !String(st.sido || '').startsWith('서울')) continue;
    if (typeof st.medianPerPyeong !== 'number' || !Number.isFinite(st.medianPerPyeong)) continue;
    if (!st.lawd || !st.dong) continue;
    const acc = aStations[id];
    if (!acc || !Array.isArray(acc.now)) continue;
    const min = acc.now[idx];
    if (typeof min !== 'number' || !Number.isFinite(min)) continue;
    rows.push({
      id,
      key: `${st.lawd}|${st.dong}`,
      x: min,
      y: st.medianPerPyeong,
    });
  }
  return rows;
}

function groupByDong(stationRows) {
  const map = new Map();
  for (const r of stationRows) {
    let g = map.get(r.key);
    if (!g) {
      g = { key: r.key, sumX: 0, count: 0, y: r.y };
      map.set(r.key, g);
    }
    g.sumX += r.x;
    g.count += 1;
  }
  return Array.from(map.values(), g => ({
    key: g.key,
    x: g.sumX / g.count,
    y: g.y,
  }));
}

function trimByY(rows, ratio = 0.025) {
  const sorted = rows.slice().sort((a, b) => (a.y - b.y) || a.key.localeCompare(b.key));
  const cut = Math.floor(sorted.length * ratio);
  return cut > 0 ? sorted.slice(cut, sorted.length - cut) : sorted;
}

function ols(points) {
  const n = points.length;
  if (n < 2) {
    return { slope: 0, r: 0, n, mean_min: 0, mean_price: 0 };
  }
  let sumX = 0;
  let sumY = 0;
  for (const p of points) {
    sumX += p.x;
    sumY += p.y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of points) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const r = (sxx === 0 || syy === 0) ? 0 : sxy / Math.sqrt(sxx * syy);
  return {
    slope: round1(slope),
    r: round2(r),
    n,
    mean_min: round1(meanX),
    mean_price: round1(meanY),
  };
}

function computeForDest(price, access, destId) {
  const idx = destIndex(access, destId);
  const stationRows = collectSeoulStations(price, access, idx);
  const dongRows = groupByDong(stationRows);
  const dongTrimRows = trimByY(dongRows, 0.025);
  return {
    station: ols(stationRows),
    dong: ols(dongRows),
    dong_trim: ols(dongTrimRows),
  };
}

function buildMinuteValue(price, access, now = new Date()) {
  const gbd = computeForDest(price, access, 'gbd');
  const cbd = computeForDest(price, access, 'cbd').dong_trim;
  const ybd = computeForDest(price, access, 'ybd').dong_trim;

  return {
    updated: todayYMD(now),
    price_basis: {
      updated: price.updated || '',
      source: price.source || '',
    },
    access_updated: access.updated || '',
    unit: '만원/평(전용)/분',
    scope: '서울 법정동 관측 평균 · 인과 아님',
    dest: '강남권(강남·역삼·선릉·삼성·신논현·언주·선정릉 중 가장 빠른 역)',
    headline: Math.round(Math.abs(gbd.dong_trim.slope)),
    headline_method: 'dong_trim',
    station: gbd.station,
    dong: gbd.dong,
    dong_trim: gbd.dong_trim,
    others: {
      cbd: Object.assign({}, cbd, { show: Math.abs(cbd.r) >= 0.4 }),
      ybd: Object.assign({}, ybd, { show: Math.abs(ybd.r) >= 0.4 }),
    },
  };
}

function main() {
  const price = read('data/station-price.json');
  const access = read('data/access.json');
  const doc = buildMinuteValue(price, access);
  const outPath = path.join(ROOT, 'data/minute-value.json');
  fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + '\n');
  console.log(`minute-value.json: headline=${doc.headline} (${doc.headline_method})`);
  console.log(`  station:   slope=${doc.station.slope}, r=${doc.station.r}, n=${doc.station.n}, mean_min=${doc.station.mean_min}, mean_price=${doc.station.mean_price}`);
  console.log(`  dong:      slope=${doc.dong.slope}, r=${doc.dong.r}, n=${doc.dong.n}, mean_min=${doc.dong.mean_min}, mean_price=${doc.dong.mean_price}`);
  console.log(`  dong_trim: slope=${doc.dong_trim.slope}, r=${doc.dong_trim.r}, n=${doc.dong_trim.n}, mean_min=${doc.dong_trim.mean_min}, mean_price=${doc.dong_trim.mean_price}`);
  console.log(`  others:    cbd(slope=${doc.others.cbd.slope}, r=${doc.others.cbd.r}, n=${doc.others.cbd.n}, show=${doc.others.cbd.show}) / ybd(slope=${doc.others.ybd.slope}, r=${doc.others.ybd.r}, n=${doc.others.ybd.n}, show=${doc.others.ybd.show})`);
  return doc;
}

if (require.main === module) main();

module.exports = {
  destIndex,
  collectSeoulStations,
  groupByDong,
  trimByY,
  ols,
  computeForDest,
  buildMinuteValue,
};
