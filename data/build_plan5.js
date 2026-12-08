#!/usr/bin/env node
/* 제5차 국가철도망 구축계획(안) 수도권 레이어 GeoJSON 빌더
 *
 * 입력: data/plan5_config.js · data/lines.geojson · data/stations.geojson
 * 출력: data/plan5.geojson
 * 실행: node data/build_plan5.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { PLAN5_ITEMS, SRC_HEARING } = require('./plan5_config.js');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = __dirname;
const OUT_PATH = path.join(DATA_DIR, 'plan5.geojson');

const VALID_KINDS = new Set(['신규', '이월', '추가 검토']);
// 수도권 좌표 상자 (앱 METRO_BBOX 128.02 · GTX-D 원주 127.92 · 천안 36.81 · 백마고지 38.26 · 청주공항 36.72 포함)
const BBOX = { minLon: 126.0, maxLon: 128.05, minLat: 36.7, maxLat: 38.36 };
const RAD = Math.PI / 180;

function round5(n) {
  return Math.round(n * 1e5) / 1e5;
}

function roundCoord(c) {
  return [round5(c[0]), round5(c[1])];
}

function havKm(a, b) {
  const dLat = (b[1] - a[1]) * RAD;
  const dLon = (b[0] - a[0]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function projectToSegment(p, a, b) {
  const cos = Math.cos(p[1] * RAD);
  const ax = a[0] * cos, ay = a[1];
  const bx = b[0] * cos, by = b[1];
  const px = p[0] * cos, py = p[1];
  const vx = bx - ax, vy = by - ay;
  const len2 = vx * vx + vy * vy;
  let t = 0;
  if (len2 > 1e-16) {
    t = ((px - ax) * vx + (py - ay) * vy) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const lon = a[0] + (b[0] - a[0]) * t;
  const lat = a[1] + (b[1] - a[1]) * t;
  const q = [lon, lat];
  return { coord: q, t, distKm: havKm(p, q) };
}

function nearestOnPolyline(coords, pt) {
  let best = { segIdx: 0, t: 0, distKm: Infinity, coord: coords[0] };
  for (let i = 0; i < coords.length - 1; i++) {
    const proj = projectToSegment(pt, coords[i], coords[i + 1]);
    if (proj.distKm < best.distKm) {
      best = { segIdx: i, t: proj.t, distKm: proj.distKm, coord: proj.coord };
    }
  }
  return best;
}

function slicePolyline(coords, aCoord, bCoord) {
  const pA = nearestOnPolyline(coords, aCoord);
  const pB = nearestOnPolyline(coords, bCoord);
  const posA = pA.segIdx + pA.t;
  const posB = pB.segIdx + pB.t;
  const rev = posA > posB;
  const start = rev ? pB : pA;
  const end = rev ? pA : pB;

  const out = [start.coord];
  for (let i = start.segIdx + 1; i <= end.segIdx; i++) {
    out.push(coords[i]);
  }
  out.push(end.coord);
  if (rev) out.reverse();

  const dedup = [];
  for (const c of out) {
    const rc = roundCoord(c);
    if (!dedup.length || dedup[dedup.length - 1][0] !== rc[0] || dedup[dedup.length - 1][1] !== rc[1]) {
      dedup.push(rc);
    }
  }
  return dedup;
}

function sliceLineGeometry(itemId, lineFeature, fromCoord, toCoord, warnings) {
  const g = lineFeature.geometry;
  const parts = g.type === 'LineString' ? [g.coordinates]
    : g.type === 'MultiLineString' ? g.coordinates : [];
  if (!parts.length) return null;

  // MultiLineString: 두 역에서 1km 안인 조각을 우선 선택, 없으면 가장 가까운 조각(최대 5km) 허용 후 경고
  const scored = parts
    .filter(part => Array.isArray(part) && part.length >= 2)
    .map((part, idx) => {
      const pA = nearestOnPolyline(part, fromCoord);
      const pB = nearestOnPolyline(part, toCoord);
      return { part, idx, dA: pA.distKm, dB: pB.distKm, maxD: Math.max(pA.distKm, pB.distKm), sumD: pA.distKm + pB.distKm };
    });
  if (!scored.length) return null;

  const within1km = scored.filter(s => s.maxD <= 1.0).sort((a, b) => a.sumD - b.sumD);
  let chosen = within1km[0];
  if (!chosen) {
    scored.sort((a, b) => a.sumD - b.sumD);
    chosen = scored[0];
    if (chosen.maxD > 5.0) {
      throw new Error(`[${itemId}] '${lineFeature.properties.id}' 에 두 역과 가까운 선 조각 없음(최대 거리 ${chosen.maxD.toFixed(2)}km)`);
    }
    warnings.push(`[${itemId}] '${lineFeature.properties.id}' 조각 #${chosen.idx}: 끝점 거리 (${chosen.dA.toFixed(2)}km, ${chosen.dB.toFixed(2)}km) — 1km 초과 통과 구간`);
  }

  const sliced = slicePolyline(chosen.part, fromCoord, toCoord);
  return sliced.length >= 2 ? { type: 'LineString', coordinates: sliced } : null;
}

function lookupStation(stations, stationsById, itemId, name, explicitId) {
  if (explicitId) {
    const found = stationsById.get(explicitId);
    if (!found) {
      throw new Error(`[${itemId}] id '${explicitId}'(역명 '${name}') 를 stations.geojson 에서 못 찾음`);
    }
    if (found.properties.name_ko !== name) {
      throw new Error(`[${itemId}] id '${explicitId}' 의 역명이 '${found.properties.name_ko}' (기대: '${name}')`);
    }
    return found;
  }
  const matches = stations.filter(s => s.properties && s.properties.name_ko === name);
  if (matches.length === 0) {
    throw new Error(`[${itemId}] 역 이름 '${name}' 을 stations.geojson 에서 못 찾음`);
  }
  if (matches.length > 1) {
    const ids = matches.map(m => `${m.properties.id}(${(m.properties.lines || []).join(',')})`).join(' / ');
    throw new Error(`[${itemId}] 역 이름 '${name}' 이 stations.geojson 에 ${matches.length}개 중복됨: ${ids} — id 로 지정 필요`);
  }
  return matches[0];
}

function roundGeometry(g) {
  if (g.type === 'LineString') {
    return { type: 'LineString', coordinates: g.coordinates.map(roundCoord) };
  }
  if (g.type === 'MultiLineString') {
    return { type: 'MultiLineString', coordinates: g.coordinates.map(part => part.map(roundCoord)) };
  }
  throw new Error('지원하지 않는 지오메트리 형식: ' + g.type);
}

function iterCoords(g) {
  if (g.type === 'LineString') return g.coordinates;
  if (g.type === 'MultiLineString') return g.coordinates.flat();
  return [];
}

function checkBbox(itemId, geom) {
  for (const c of iterCoords(geom)) {
    const [lon, lat] = c;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      throw new Error(`[${itemId}] 유효하지 않은 좌표: ${JSON.stringify(c)}`);
    }
    if (lon < BBOX.minLon || lon > BBOX.maxLon || lat < BBOX.minLat || lat > BBOX.maxLat) {
      throw new Error(`[${itemId}] 좌표가 수도권 상자(${BBOX.minLon}~${BBOX.maxLon}, ${BBOX.minLat}~${BBOX.maxLat}) 밖임: [${lon}, ${lat}]`);
    }
  }
}

function checkNoRedirectUrl(itemId, field, url) {
  if (url && /vertexaisearch/i.test(String(url))) {
    throw new Error(`[${itemId}] ${field} 에 리다이렉트 주소(vertexaisearch) 금지: ${url}`);
  }
}

function linePageOf(lineId) {
  if (!lineId) return null;
  const rel = 'line/' + lineId + '.html';
  return fs.existsSync(path.join(ROOT, rel)) ? rel : null;
}

function buildPlan5() {
  const linesDoc = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'lines.geojson'), 'utf8'));
  const stationsDoc = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'stations.geojson'), 'utf8'));
  const linesById = new Map(linesDoc.features.map(f => [f.properties.id, f]));
  const stations = stationsDoc.features;
  const stationsById = new Map(stations.map(f => [f.properties.id, f]));

  const seenIds = new Set();
  const features = [];
  const unmapped = [];
  const warnings = [];

  for (const item of PLAN5_ITEMS) {
    if (!item.id || !/^p5-[a-z0-9-]+$/.test(item.id)) {
      throw new Error(`잘못된 id 형식: ${item.id}`);
    }
    if (seenIds.has(item.id)) {
      throw new Error(`중복 id: ${item.id}`);
    }
    seenIds.add(item.id);

    if (!VALID_KINDS.has(item.kind)) {
      throw new Error(`[${item.id}] 허용되지 않은 kind: ${item.kind} (허용: 신규 · 이월 · 추가 검토)`);
    }
    if (!item.src) {
      throw new Error(`[${item.id}] src 비어 있음`);
    }
    checkNoRedirectUrl(item.id, 'src', item.src);
    checkNoRedirectUrl(item.id, 'src2', item.src2);

    const style = item.kind === '추가 검토' ? 'review' : 'plan';

    if (item.geom === null) {
      unmapped.push({
        id: item.id,
        name: item.name,
        kind: item.kind,
        span: item.span || '',
        reason: item.reason || '세부 구간 미확인',
        src: item.src,
        src2: item.src2 || '',
      });
      continue;
    }

    let geometry = null;
    let approx = false;
    let mode = '';
    let lineId = null;
    let linePage = null;

    if (item.geom.line && !item.geom.from && !item.geom.to) {
      // (가) 앱에 이미 있는 선 그대로
      const lf = linesById.get(item.geom.line);
      if (!lf) {
        throw new Error(`[${item.id}] lines.geojson 에서 노선 id '${item.geom.line}' 를 못 찾음`);
      }
      geometry = roundGeometry(lf.geometry);
      approx = false;
      mode = 'line';
      lineId = item.geom.line;
      linePage = linePageOf(lineId);
    } else if (item.geom.line && item.geom.from && item.geom.to) {
      // (나) 기존 선의 일부 구간 자르기(개량)
      const lf = linesById.get(item.geom.line);
      if (!lf) {
        throw new Error(`[${item.id}] lines.geojson 에서 노선 id '${item.geom.line}' 를 못 찾음`);
      }
      const stFrom = lookupStation(stations, stationsById, item.id, item.geom.from, item.geom.fromId);
      const stTo = lookupStation(stations, stationsById, item.id, item.geom.to, item.geom.toId);
      geometry = sliceLineGeometry(item.id, lf, stFrom.geometry.coordinates, stTo.geometry.coordinates, warnings);
      if (!geometry) {
        throw new Error(`[${item.id}] '${item.geom.line}' 구간 자르기 실패 (${item.geom.from} ~ ${item.geom.to})`);
      }
      approx = false;
      mode = 'slice';
      lineId = item.geom.line;
      linePage = linePageOf(lineId);
    } else if (Array.isArray(item.geom.sketch)) {
      // (다) 개략선
      if (item.geom.sketch.length < 2) {
        throw new Error(`[${item.id}] sketch 꼭짓점이 2개 미만`);
      }
      const coords = [];
      for (const pt of item.geom.sketch) {
        if (pt.station) {
          const st = lookupStation(stations, stationsById, item.id, pt.station, pt.id || pt.stationId);
          coords.push(roundCoord(st.geometry.coordinates));
        } else if (pt.place && Array.isArray(pt.lonlat) && pt.lonlat.length === 2) {
          if (!pt.src) {
            throw new Error(`[${item.id}] place '${pt.place}' 에 좌표 출처(src)가 없음`);
          }
          checkNoRedirectUrl(item.id, `sketch(${pt.place}).src`, pt.src);
          coords.push(roundCoord(pt.lonlat));
        } else {
          throw new Error(`[${item.id}] 잘못된 sketch 꼭짓점: ${JSON.stringify(pt)}`);
        }
      }
      geometry = { type: 'LineString', coordinates: coords };
      approx = true;
      mode = 'sketch';
    } else {
      throw new Error(`[${item.id}] 지원하지 않는 geom 구조: ${JSON.stringify(item.geom)}`);
    }

    checkBbox(item.id, geometry);

    const props = {
      id: item.id,
      name: item.name,
      kind: item.kind,
      upgrade: !!(item.upgrade || mode === 'slice'),
      span: item.span || '',
      approx,
      mode,
      line_id: lineId,
      line_page: linePage,
      src: item.src,
      src2: item.src2 || '',
      src_label: item.srcLabel || '',
      note: item.note || '',
      style,
    };

    features.push({
      type: 'Feature',
      properties: props,
      geometry,
    });
  }

  const planCount = features.filter(f => f.properties.style === 'plan').length;
  const reviewCount = features.filter(f => f.properties.style === 'review').length;

  const doc = {
    type: 'FeatureCollection',
    meta: {
      plan: '제5차 국가철도망 구축계획(2026~2035)(안)',
      hearing_date: '2026-12-04',
      status: '확정 고시 전',
      src: SRC_HEARING,
      counts: {
        total: PLAN5_ITEMS.length,
        mapped: features.length,
        unmapped: unmapped.length,
        plan: planCount,
        review: reviewCount,
      },
    },
    unmapped,
    features,
  };

  return { doc, warnings };
}

if (require.main === module) {
  try {
    const { doc, warnings } = buildPlan5();
    fs.writeFileSync(OUT_PATH, JSON.stringify(doc));
    const c = doc.meta.counts;
    console.log(`plan5.geojson 생성 완료: 전체 ${c.total}건 (지도 표시 ${c.mapped}건: 계획 반영 ${c.plan} · 추가 검토 ${c.review} / 못 그림 ${c.unmapped}건)`);
    if (warnings.length) {
      console.log('참고:');
      for (const w of warnings) console.log('  -', w);
    }
  } catch (err) {
    console.error('빌드 실패:', err.message);
    process.exit(1);
  }
}

module.exports = { buildPlan5, BBOX, VALID_KINDS };
