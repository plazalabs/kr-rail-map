/* 서울 아파트 계보(국평 80~86㎡) 순수 계산·문구·금지어 모듈
 *
 * DOM 의존성 없음. 브라우저 전역 LadderCore + Node module.exports 지원.
 * 계산 규칙은 data/build_ladder.py 와 동일하다:
 *   - 반올림: Python round() 와 동일한 IEEE-754 ties-to-even (roundPy)
 *   - 순위: now(만원 원값) 내림차순 표준 경쟁 순위 (1, 2, 2, 4)
 *   - 한 칸 위: ratio_now +step%p 이상(0.1%p 정수화 비교), 같은 구 우선 → 서울 전체, 6단계 동점 정렬
 *   - 좁음 순위: 양쪽 분기 거래 2건 이상, G(t)=round(P_up/P_me, 2), k=1+|{G<g_now}|, ok=(|V|>=16 && span>=5.0)
 */
(function (global) {
  'use strict';

  var DEFAULT_STEP_PP = 5;
  var RANGE_MIN_QUARTERS = 16;
  var RANGE_MIN_SPAN_YEARS = 5.0;

  var DISCLAIMER = '과거 실거래 관측 기록 · 투자 권유·가격 예측 아님';
  var GAP_CAVEAT = '국평 중위값끼리 · 세금·대출·수리비 미포함';

  var BANNED = [
    /저평가/,
    /고평가/,
    /기회/,
    /바닥/,
    /꼭지/,
    /오를/,
    /떨어질/,
    /사세요/,
    /사라(?=$|[\s.,!?'"()·…])/,
    /갈아타라/,
    /지금\s*사/,
    /투자\s*추천/
  ];

  /* Python 3 round(x, ndigits) 와 비트 단위로 동일한 IEEE-754 ties-to-even 반올림 */
  var _f64Buf = typeof ArrayBuffer === 'function' ? new ArrayBuffer(8) : null;
  var _f64View = _f64Buf ? new DataView(_f64Buf) : null;

  function roundPy(x, ndigits) {
    var d = ndigits || 0;
    if (typeof x !== 'number' || !isFinite(x) || x === 0) return 0;
    if (_f64View && typeof BigInt === 'function') {
      var neg = x < 0;
      var absX = neg ? -x : x;
      _f64View.setFloat64(0, absX, false);
      var hi = _f64View.getUint32(0, false);
      var lo = _f64View.getUint32(4, false);
      var expBits = (hi >>> 20) & 0x7ff;
      var mantHi = hi & 0xfffff;
      var mant;
      var exp2;
      if (expBits === 0) {
        mant = (BigInt(mantHi) << BigInt(32)) | BigInt(lo);
        exp2 = 1 - 1023 - 52;
      } else {
        mant = (BigInt(mantHi | 0x100000) << BigInt(32)) | BigInt(lo);
        exp2 = expBits - 1023 - 52;
      }
      var scale10 = BigInt(Math.round(Math.pow(10, d)));
      var num;
      var den;
      if (exp2 >= 0) {
        num = mant * (BigInt(1) << BigInt(exp2)) * scale10;
        den = BigInt(1);
      } else {
        num = mant * scale10;
        den = BigInt(1) << BigInt(-exp2);
      }
      var q = num / den;
      var r = num % den;
      var twiceR = r << BigInt(1);
      if (twiceR > den || (twiceR === den && (q & BigInt(1)) === BigInt(1))) {
        q = q + BigInt(1);
      }
      var res = Number(q) / Math.pow(10, d);
      return neg ? -res : res;
    }
    var factor = Math.pow(10, d);
    var scaled = x * factor;
    var fl = Math.floor(scaled);
    var diff = scaled - fl;
    var rounded;
    if (diff > 0.5) rounded = fl + 1;
    else if (diff < 0.5) rounded = fl;
    else rounded = (fl % 2 === 0) ? fl : fl + 1;
    return rounded / factor;
  }

  function quarterToIndex(qLabel) {
    if (!qLabel || typeof qLabel !== 'string' || qLabel.length < 6) return 0;
    return parseInt(qLabel.slice(0, 4), 10) * 4 + (parseInt(qLabel.slice(5, 6), 10) - 1);
  }

  function won(v) {
    if (global.StationPrice && typeof global.StationPrice.won === 'function') {
      return global.StationPrice.won(v);
    }
    if (v == null || !isFinite(v)) return '—';
    var neg = v < 0;
    var n = Math.round(Math.abs(v));
    var out;
    if (n >= 10000) {
      var eok = Math.floor(n / 10000);
      var man = n % 10000;
      out = eok + '억' + (man ? ' ' + man.toLocaleString('ko-KR') + '만원' : '원');
    } else {
      out = n.toLocaleString('ko-KR') + '만원';
    }
    return neg ? '-' + out : out;
  }

  function fmtNum1(v) {
    if (v == null || !isFinite(v)) return '—';
    var r = roundPy(v, 1);
    return (r % 1 === 0) ? String(Math.round(r)) : r.toFixed(1);
  }

  function fmtPct1(v) {
    if (v == null || !isFinite(v)) return '—';
    return roundPy(v, 1).toFixed(1);
  }

  function fmtYm(ym) {
    var s = String(ym || '').trim();
    if (/^\d{6}$/.test(s)) {
      return s.slice(0, 4) + '년 ' + parseInt(s.slice(4, 6), 10) + '월';
    }
    return s;
  }

  function windowLabel(win) {
    if (win === '6m') return '최근 6개월';
    if (win === '12m') return '최근 12개월';
    if (win === 'few') return '거래 적음';
    return win ? String(win) : '';
  }

  /* 표준 경쟁 순위(1, 2, 2, 4).
   * - rankOf(me, all): 단일 단지(객체 또는 id)의 순위(정수 또는 null)
   * - rankOf(all): 전체 순위 계산 결과 { ranks: {id: rank}, rankedCount, fewCount }
   */
  function rankMap(all) {
    var list = Array.isArray(all) ? all.slice() : [];
    list.sort(function (a, b) {
      var an = a.now == null ? 1 : 0;
      var bn = b.now == null ? 1 : 0;
      if (an !== bn) return an - bn;
      if ((b.now || 0) !== (a.now || 0)) return (b.now || 0) - (a.now || 0);
      if ((b.ratio_now || 0) !== (a.ratio_now || 0)) return (b.ratio_now || 0) - (a.ratio_now || 0);
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    var ranks = {};
    var rankedCount = 0;
    var fewCount = 0;
    var prevNow = null;
    var curRank = 0;
    for (var i = 0; i < list.length; i++) {
      var cx = list[i];
      if (cx.now == null) {
        ranks[cx.id] = null;
        fewCount++;
        continue;
      }
      rankedCount++;
      if (prevNow === null || cx.now !== prevNow) {
        curRank = i + 1;
        prevNow = cx.now;
      }
      ranks[cx.id] = curRank;
    }
    return { ranks: ranks, rankedCount: rankedCount, fewCount: fewCount };
  }

  function rankOf(me, all) {
    if (Array.isArray(me) && all === undefined) {
      return rankMap(me);
    }
    if (!me || !Array.isArray(all)) return null;
    var target = typeof me === 'string'
      ? all.find(function (c) { return c && c.id === me; })
      : me;
    if (!target || target.now == null) return null;
    var higher = 0;
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      if (c && c.now != null && c.now > target.now) higher++;
    }
    return 1 + higher;
  }

  function emptyUp(status) {
    return {
      status: status,
      id: null,
      display_name: null,
      sgg: null,
      dong: null,
      scope: null,
      now: null,
      ratio_now: null,
      now_window: null,
      gap_man: null,
      g_now: null,
      narrow_k: null,
      narrow_n: null,
      narrow_span: null,
      narrow_ok: false
    };
  }

  function sameSgg(a, b) {
    var aCd = a && a.sggCd ? String(a.sggCd) : '';
    var bCd = b && b.sggCd ? String(b.sggCd) : '';
    if (aCd && bCd) return aCd === bCd;
    return (a && a.sgg || '') === (b && b.sgg || '');
  }

  /* 한 칸 위 동점 후보 6단계 정렬:
   * 1) round(ratio_now*10) 오름
   * 2) now 오름
   * 3) range.ok 참 우선
   * 4) now_n 내림
   * 5) h 내림
   * 6) id 사전순 오름
   */
  function compareUpCandidate(a, b) {
    var ra = roundPy(a.ratio_now * 10, 0);
    var rb = roundPy(b.ratio_now * 10, 0);
    if (ra !== rb) return ra - rb;
    if (a.now !== b.now) return a.now - b.now;
    var oa = (a.range && a.range.ok) ? 0 : 1;
    var ob = (b.range && b.range.ok) ? 0 : 1;
    if (oa !== ob) return oa - ob;
    var na = a.now_n || 0;
    var nb = b.now_n || 0;
    if (na !== nb) return nb - na;
    var ha = a.h || 0;
    var hb = b.h || 0;
    if (ha !== hb) return hb - ha;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  function pickUp(me, all, step) {
    var stepPp = (step == null) ? DEFAULT_STEP_PP : step;
    if (!me || me.now == null || me.ratio_now == null || me.now <= 0) {
      return emptyUp('no_now');
    }
    var list = Array.isArray(all) ? all : [];
    var stepT = roundPy(stepPp * 10, 0);
    var meRT = roundPy(me.ratio_now * 10, 0);
    var same = [];
    var seoul = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || c.id === me.id) continue;
      if (c.ratio_now == null || c.now == null) continue;
      if (roundPy(c.ratio_now * 10, 0) - meRT < stepT) continue;
      seoul.push(c);
      if (sameSgg(me, c)) same.push(c);
    }
    var pool;
    var scope;
    if (same.length) {
      pool = same;
      scope = 'sgg';
    } else if (seoul.length) {
      pool = seoul;
      scope = 'seoul';
    } else {
      return emptyUp('no_upper');
    }
    var chosen = pool[0];
    for (var j = 1; j < pool.length; j++) {
      if (compareUpCandidate(pool[j], chosen) < 0) chosen = pool[j];
    }
    return {
      status: 'found',
      id: chosen.id,
      display_name: chosen.display_name || chosen.name,
      sgg: chosen.sgg || null,
      dong: chosen.dong || null,
      scope: scope,
      now: chosen.now,
      ratio_now: chosen.ratio_now,
      now_window: chosen.now_window || null,
      gap_man: chosen.now - me.now,
      g_now: roundPy(chosen.now / me.now, 2),
      narrow_k: null,
      narrow_n: null,
      narrow_span: null,
      narrow_ok: false
    };
  }

  function cellMedianCount(cell) {
    if (!cell) return null;
    if (Array.isArray(cell)) {
      if (cell.length < 2) return null;
      return { median: cell[0], count: cell[1] };
    }
    if (typeof cell === 'object' && cell.median != null && cell.count != null) {
      return { median: cell.median, count: cell.count };
    }
    return null;
  }

  /* 좁음 순위 계산.
   * meSeries, upSeries: 분기별 [[median, count] | null] 또는 [{median, count} | null]
   * gNow: roundPy(P_up_now / P_me_now, 2)
   * quarters(선택): ['2016Q1', ...] — 생략 시 연속 분기 인덱스로 span 계산
   */
  function narrow(meSeries, upSeries, gNow, quarters) {
    var meArr = Array.isArray(meSeries) ? meSeries : [];
    var upArr = Array.isArray(upSeries) ? upSeries : [];
    var len = Math.min(meArr.length, upArr.length);
    var vPoints = [];
    for (var qi = 0; qi < len; qi++) {
      var cm = cellMedianCount(meArr[qi]);
      var cu = cellMedianCount(upArr[qi]);
      if (!cm || !cu) continue;
      if (cm.count < 2 || cu.count < 2) continue;
      if (cm.median <= 0 || cu.median <= 0) continue;
      var gt = roundPy(cu.median / cm.median, 2);
      vPoints.push({ qi: qi, g: gt });
    }
    var n = vPoints.length;
    var span = 0;
    if (n > 0) {
      var firstQi = vPoints[0].qi;
      var lastQi = vPoints[n - 1].qi;
      var qDiff;
      if (Array.isArray(quarters) && quarters[firstQi] && quarters[lastQi]) {
        qDiff = quarterToIndex(quarters[lastQi]) - quarterToIndex(quarters[firstQi]) + 1;
      } else {
        qDiff = lastQi - firstQi + 1;
      }
      span = roundPy(qDiff / 4.0, 1);
    }
    var ok = (n >= RANGE_MIN_QUARTERS) && (span >= RANGE_MIN_SPAN_YEARS);
    var k = null;
    var eqCount = 0;
    if (ok && gNow != null) {
      var less = 0;
      for (var i = 0; i < n; i++) {
        if (vPoints[i].g < gNow) less++;
        else if (vPoints[i].g === gNow) eqCount++;
      }
      k = 1 + less;
    }
    return {
      narrow_k: k,
      narrow_n: n,
      narrow_span: span,
      narrow_ok: ok,
      has_tie: ok && gNow != null ? eqCount > 0 : false,
      eq_count: eqCount
    };
  }

  /* 사용자가 고른 위 단지(now > me.now 인 것만 후보) 계산 */
  function pickOther(me, target, series) {
    if (!me || me.now == null || me.now <= 0 || !target || target.now == null || target.now <= 0) {
      return emptyUp('no_now');
    }
    if (target.id === me.id || target.now <= me.now) {
      return emptyUp('not_higher');
    }
    var gapMan = target.now - me.now;
    var gNow = roundPy(target.now / me.now, 2);
    var map = (series && series.series && typeof series.series === 'object') ? series.series : (series || {});
    var quarters = (series && Array.isArray(series.quarters)) ? series.quarters : null;
    var nr = narrow(map[me.id] || [], map[target.id] || [], gNow, quarters);
    return {
      status: 'found',
      custom: true,
      id: target.id,
      display_name: target.display_name || target.name,
      sgg: target.sgg || null,
      dong: target.dong || null,
      scope: sameSgg(me, target) ? 'sgg' : 'seoul',
      now: target.now,
      ratio_now: target.ratio_now,
      now_window: target.now_window || null,
      gap_man: gapMan,
      g_now: gNow,
      narrow_k: nr.narrow_k,
      narrow_n: nr.narrow_n,
      narrow_span: nr.narrow_span,
      narrow_ok: nr.narrow_ok,
      has_tie: nr.has_tie
    };
  }

  function upperCandidates(me, all) {
    if (!me || me.now == null || !Array.isArray(all)) return [];
    return all
      .filter(function (c) { return c && c.id !== me.id && c.now != null && c.now > me.now; })
      .sort(function (a, b) {
        if (a.now !== b.now) return a.now - b.now;
        return (b.h || 0) - (a.h || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      });
  }

  /* 기본 단지: 종로구 등재 단지 중 세대수 가장 많은 곳 (단지 이름 하드코딩 없음) */
  function pickDefault(complexes) {
    if (!Array.isArray(complexes) || !complexes.length) return null;
    var jongno = complexes.filter(function (c) {
      return c && (c.sggCd === '11110' || c.sgg === '종로구');
    });
    var pool = jongno.length ? jongno : complexes;
    var best = pool[0];
    for (var i = 1; i < pool.length; i++) {
      var c = pool[i];
      var bh = best.h || 0;
      var ch = c.h || 0;
      if (ch > bh || (ch === bh && String(c.id || '') < String(best.id || ''))) {
        best = c;
      }
    }
    return best;
  }

  // 역 상세 링크(?gu=&dong=)로 왔을 때: 같은 구·동 → 없으면 같은 구에서 세대수 최대(기본 단지와 같은 규칙, 특정 단지 앞세우지 않음)
  // 돌려줌: { c, level: 'dong' | 'gu' } 또는 null
  function pickInArea(complexes, gu, dong) {
    if (!Array.isArray(complexes) || !gu) return null;
    function biggest(pool) {
      var best = null;
      for (var i = 0; i < pool.length; i++) {
        var c = pool[i], bh = best ? (best.h || 0) : -1, ch = c.h || 0;
        if (!best || ch > bh || (ch === bh && String(c.id || '') < String(best.id || ''))) best = c;
      }
      return best;
    }
    var inGu = complexes.filter(function (c) { return c && c.sgg === gu; });
    if (!inGu.length) return null;
    if (dong) {
      var inDong = inGu.filter(function (c) { return c.dong === dong; });
      if (inDong.length) return { c: biggest(inDong), level: 'dong' };
    }
    return { c: biggest(inGu), level: 'gu' };
  }

  function normQuery(q) {
    return String(q || '').trim().toLowerCase().replace(/\s+/g, '');
  }

  function searchComplexes(complexes, query, limit) {
    var list = Array.isArray(complexes) ? complexes : [];
    var raw = String(query || '').trim().toLowerCase();
    var compact = normQuery(query);
    var scored = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c) continue;
      if (!compact) {
        scored.push({ c: c, pri: 3 });
        continue;
      }
      var dn = String(c.display_name || c.name || '').toLowerCase();
      var dnC = dn.replace(/\s+/g, '');
      var rt = String(c.name_rtms || '').toLowerCase().replace(/\s+/g, '');
      var sgg = String(c.sgg || '').toLowerCase();
      var dong = String(c.dong || '').toLowerCase();
      var full = (sgg + dong + dnC);
      var pri = 0;
      if (dn.indexOf(raw) === 0 || dnC.indexOf(compact) === 0) pri = 1;
      else if (dn.indexOf(raw) >= 0 || dnC.indexOf(compact) >= 0 || rt.indexOf(compact) >= 0) pri = 2;
      else if (sgg.indexOf(compact) >= 0 || dong.indexOf(compact) >= 0 || full.indexOf(compact) >= 0) pri = 3;
      if (pri > 0) scored.push({ c: c, pri: pri });
    }
    scored.sort(function (a, b) {
      if (a.pri !== b.pri) return a.pri - b.pri;
      var ar = a.c.rank == null ? 999999 : a.c.rank;
      var br = b.c.rank == null ? 999999 : b.c.rank;
      if (ar !== br) return ar - br;
      return (b.c.h || 0) - (a.c.h || 0);
    });
    var out = scored.map(function (x) { return x.c; });
    return limit ? out.slice(0, limit) : out;
  }

  /* 기간 라벨: 9.5년 이상은 "10년", 5.0~9.4년은 "관측 N년" */
  function periodLabel(span) {
    if (span == null || !isFinite(span)) return '';
    var r = roundPy(span, 1);
    if (r >= 9.5) return '10년';
    return '관측 ' + fmtNum1(r) + '년';
  }

  function shortRangeMsg(rng) {
    if (rng && rng.span_years != null && rng.span_years > 0) {
      return '기록 ' + fmtNum1(rng.span_years) + '년(' + (rng.q_count || 0) + '분기)뿐 — 범위 안 보여 줌';
    }
    return '관측 기록 부족 — 범위 안 보여 줌';
  }

  /* 범위 바 좌표 계산 (0~100% 클램프) */
  function rangeBarPos(c) {
    var r = c && c.range;
    if (!r || !r.ok || r.min == null || r.max == null) return null;
    var clamp = function (v) { return v < 0 ? 0 : v > 100 ? 100 : v; };
    var span = r.max - r.min;
    var medPct = span > 0 ? clamp(((r.med - r.min) / span) * 100) : 50;
    var nowPct = null;
    var outOfRange = null;
    if (c.ratio_now != null) {
      var nowT = roundPy(c.ratio_now * 10, 0);
      var minT = roundPy(r.min * 10, 0);
      var maxT = roundPy(r.max * 10, 0);
      if (nowT > maxT) {
        outOfRange = 'high';
        nowPct = 100;
      } else if (nowT < minT) {
        outOfRange = 'low';
        nowPct = 0;
      } else {
        outOfRange = 'in';
        nowPct = span > 0 ? clamp(((c.ratio_now - r.min) / span) * 100) : 50;
      }
    }
    return {
      min: r.min,
      minQ: r.minQ,
      med: r.med,
      max: r.max,
      maxQ: r.maxQ,
      medPct: roundPy(medPct, 1),
      nowPct: nowPct == null ? null : roundPy(nowPct, 1),
      outOfRange: outOfRange
    };
  }

  function positionText(c) {
    var r = c && c.range;
    if (!r || !r.ok || c.ratio_now == null) return '';
    var nowT = roundPy(c.ratio_now * 10, 0);
    var minT = roundPy(r.min * 10, 0);
    var maxT = roundPy(r.max * 10, 0);
    if (nowT > maxT) return '지금은 관측 최고 위';
    if (nowT < minT) return '지금은 관측 최저 아래';
    return '지금은 ' + periodLabel(r.span_years) + ' 중 아래에서 ' + fmtNum1(r.pctl) + '% 자리';
  }

  function baseLabel(base) {
    var lbl = (base && base.label) || '몇분컷 55';
    return lbl + '(시가총액 상위 55단지)';
  }

  function changeReasonLabel(reason) {
    if (reason === 'new_build') return '신축';
    if (reason === 'rank_up') return '순위 상승';
    if (reason === 're_entry') return '재진입';
    if (reason === 'rank_out') return '순위 하락';
    if (reason === 'low_trades') return '거래 부족';
    return reason ? String(reason) : '';
  }

  function fmtCapEok(eok) {
    if (eok == null || !isFinite(eok)) return '—';
    var n = Math.round(Number(eok));
    if (n >= 10000) {
      var jo = Math.floor(n / 10000);
      var rem = n % 10000;
      return jo + '조' + (rem ? ' ' + rem.toLocaleString('ko-KR') + '억' : '');
    }
    return n.toLocaleString('ko-KR') + '억';
  }

  function summaryLine(c, base, idx) {
    if (!c) return '';
    var name = c.display_name || c.name || '';
    var baseName = (base && base.label) || '몇분컷 55';
    var r = c.range;
    if (c.now == null || c.ratio_now == null || c.now_window === 'few') {
      if (r && r.ok) {
        return name + ' · 최근 거래 적음 — 순위 없음 · ' + periodLabel(r.span_years) +
          ' 최저 ' + fmtPct1(r.min) + '%(' + r.minQ + ') ~ 최고 ' + fmtPct1(r.max) + '%(' + r.maxQ + ')';
      }
      return name + ' · 최근 거래 적음 — 순위 없음 · ' + shortRangeMsg(r);
    }
    var head = name + ' = ' + baseName + '의 ' + fmtPct1(c.ratio_now) + '%';
    if (!r || !r.ok) {
      return head + ' · ' + shortRangeMsg(r);
    }
    return head + ' · ' + periodLabel(r.span_years) +
      ' 최저 ' + fmtPct1(r.min) + '%(' + r.minQ + ') ~ 최고 ' + fmtPct1(r.max) + '%(' + r.maxQ + ') · ' +
      positionText(c);
  }

  function rankLine(c, idx) {
    var ranked = idx && idx.ranked_count != null ? idx.ranked_count : 0;
    var few = idx && idx.few_count != null ? idx.few_count : 0;
    if (!c || c.rank == null) {
      return '최근 거래 적음 — 순위 없음';
    }
    return '현재값 있는 서울 ' + ranked.toLocaleString('ko-KR') + '단지 중 ' +
      c.rank.toLocaleString('ko-KR') + '위 (최근 거래 적은 ' + few.toLocaleString('ko-KR') + '곳 제외)';
  }

  function narrowText(u) {
    if (!u || u.status !== 'found') return '';
    if (!u.narrow_ok) {
      if (u.narrow_n != null && u.narrow_n > 0) {
        return '함께 관측된 유효 분기 부족(' + u.narrow_n + '분기 · ' + fmtNum1(u.narrow_span) + '년) — 좁음 순위 안 보여 줌';
      }
      return '함께 관측된 유효 분기 부족 — 좁음 순위 안 보여 줌';
    }
    var pLbl = periodLabel(u.narrow_span);
    var prefix = pLbl + ' ' + u.narrow_n + '분기 중 ';
    if (u.narrow_k > u.narrow_n) {
      return prefix + '가장 넓었던 때보다 넓음';
    }
    if (u.narrow_k === 1) {
      if (u.has_tie === true) return prefix + '가장 좁은 수준(같은 때 있음)';
      if (u.has_tie === false) return prefix + '가장 좁음';
      return prefix + '가장 좁은 수준';
    }
    return prefix + u.narrow_k + '번째로 좁음';
  }

  function windowDiffNote(meWin, upWin) {
    if (!meWin || !upWin || meWin === upWin) return '';
    return ' (내 단지 ' + windowLabel(meWin) + ' · 위 단지 ' + windowLabel(upWin) + ' 기준)';
  }

  function upLine(c, upOverride, stepPp) {
    if (!c) return '';
    var u = upOverride || c.up;
    var step = (stepPp == null) ? DEFAULT_STEP_PP : stepPp;
    if (!u || u.status === 'no_now' || c.now == null) {
      return '최근 거래 적음 — 한 칸 위 비교 없음';
    }
    if (u.status === 'no_upper') {
      return '서울 등재 단지 중 +' + step + '%p 이상 높은 단지 없음';
    }
    if (u.status !== 'found') {
      return '비교할 위 단지를 고르세요';
    }
    var title = u.display_name || '';
    if (u.scope === 'seoul' && !u.custom) {
      title += ' (같은 구에 없어 서울 전체에서)';
    }
    var wNote = windowDiffNote(c.now_window, u.now_window);
    var head = (u.custom ? '비교 위 단지' : '한 칸 위') + ' = ' + title;
    var gapPart = '지금 차이 ' + won(u.gap_man) + ' (' + GAP_CAVEAT + ')' + wNote;
    var gPart = '값 비율 ' + Number(u.g_now).toFixed(2) + '배 · ' + narrowText(u);
    return head + ' · ' + gapPart + ' · ' + gPart;
  }

  function checkCopy(text) {
    var s = String(text == null ? '' : text);
    var hits = [];
    for (var i = 0; i < BANNED.length; i++) {
      var m = s.match(BANNED[i]);
      if (m) hits.push(m[0]);
    }
    return { ok: hits.length === 0, hits: hits };
  }

  var api = {
    DEFAULT_STEP_PP: DEFAULT_STEP_PP,
    RANGE_MIN_QUARTERS: RANGE_MIN_QUARTERS,
    RANGE_MIN_SPAN_YEARS: RANGE_MIN_SPAN_YEARS,
    DISCLAIMER: DISCLAIMER,
    GAP_CAVEAT: GAP_CAVEAT,
    BANNED: BANNED,
    roundPy: roundPy,
    quarterToIndex: quarterToIndex,
    won: won,
    fmtNum1: fmtNum1,
    fmtPct1: fmtPct1,
    fmtYm: fmtYm,
    windowLabel: windowLabel,
    rankMap: rankMap,
    rankOf: rankOf,
    pickUp: pickUp,
    narrow: narrow,
    pickOther: pickOther,
    upperCandidates: upperCandidates,
    pickDefault: pickDefault,
    pickInArea: pickInArea,
    searchComplexes: searchComplexes,
    periodLabel: periodLabel,
    shortRangeMsg: shortRangeMsg,
    rangeBarPos: rangeBarPos,
    positionText: positionText,
    baseLabel: baseLabel,
    changeReasonLabel: changeReasonLabel,
    fmtCapEok: fmtCapEok,
    summaryLine: summaryLine,
    rankLine: rankLine,
    narrowText: narrowText,
    windowDiffNote: windowDiffNote,
    upLine: upLine,
    checkCopy: checkCopy
  };

  global.LadderCore = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
