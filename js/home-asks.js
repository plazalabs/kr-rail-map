/* HomeAsks — 「우리 집에서 몇 분」 카드: 다음에 궁금한 것 셋 고르기 · 비슷한 단지 · 30분 안 동네 (화면 home.html, v390)
 *
 * 보기 열 가지를 단추로 늘어놓지 않는다. 지도 하나 + 답 한 장 + 그 집에서 눈에 띄는 질문 셋 (회장 결정 12-25).
 *  - 질문 오른쪽에는 개수가 아니라 답을 미리 적는다. 아직 못 센 답은 a = null → 화면이 「재 보기」라고 적는다.
 *  - 셋에 못 든 질문은 rest 로, 네 묶음으로 나눈 것은 groups 로 준다 → 화면의 「다른 질문」에서 모두 누를 수 있다. 없어지는 기능이 없게.
 *  - 비슷한 단지: 세대수 0.7~1.4배, 준공 7년 안쪽 차이, 가는 곳까지 5분 이상 짧은 단지를 우리 집에서 가까운 차례로. 권하는 말은 쓰지 않는다.
 * 화면(document)을 안 쓴다 — node 시험이 그대로 부른다.
 */
(function (global) {
  'use strict';
  var FAR_WALK = 15, NEAR_GATE = 15, GAIN = 5, SOME = 0.7, MORE = 1.4, AGE = 7, REACH = 30, FASTER = 10;

  // 셋에 못 든 질문은 네 묶음으로 접는다 (회장 결정 12-25). 새 질문을 만들면 여기에도 넣을 것 — 빠지면 시험이 잡는다
  var GROUPS = [['가는 길', ['time', 'rail', 'bus', 'town', 'car', 'morn', 'eve', 'then', 'now', 'lines', 'zero', 'gate', 'gate31']], ['동네', ['reach', 'wave', 'score']], ['견주기', ['like', 'duel', 'swap', 'gu']], ['땅과 집값', ['land', 'insight', 'info']]];

  // f: { card, kind, when, bus, car(0 | 1 출근 | 2 낮 | 3 저녁), carOk(두 곳 다 서울), carMin([출근, 낮, 저녁] | undefined), carThen, place, dest(이름), apt, min(지금 보는 답, 없으면 null), walk(타는 역까지), tf(갈아타는 횟수), other(다른 때의 분),
  //      railMin, busMin(모르면 undefined), townMin, gate, gateThen(분 | null), zero(도심 이름들), zeroThen, like(첫 단지의 분 | null), reach·reach2(단지 수, 다른 때의 단지 수), info(짧은 답), score(그 집의 종합 점수, 자료를 안 받았으면 없음), past(「그때 이 집」 카드가 떴나 — 떴으면 「새 노선이 열릴 동네」는 그 카드 밑 「더 보기」에 있다), soon(카드의 「GTX가 열리면」 칸이 2031년 분을 이미 보여 주나 — 그러면 「2031년에는?」을 안 묻는다), auto(버스가 더 빨라 저절로 버스로 답했나), seen(본 질문들) }
  function asks(f) {
    var Q = [], min = function (v) { return v === undefined ? null : v === null ? '길 없음' : v + '분'; };
    var same = function (v) { return v === undefined ? null : v === f.min ? '그대로' : min(v); };
    var add = function (w, k, q, a) { Q.push({ w: w, k: k, q: q, a: a }); };
    var time = f.kind === 'time' && !f.card, then = f.when === 'then', near = function (v) { return v != null && v <= NEAR_GATE; };
    var hubs = function (z) { return z === undefined ? null : !z ? '걸어갈 역 없음' : z.length === 3 ? '세 곳 다' : z.length ? z.join('·') : '없음'; };
    if (!time) add(100, 'time', (then && ['land', 'insight', 'lines'].indexOf(f.kind) >= 0 ? '2031년에 ' : '') + f.dest + '까지 몇 분?', min(f.min));
    if (time && f.bus) add(f.auto ? 90 : 70, 'rail', '전철만 타면?', same(f.railMin));
    if (time && f.car) add(90, 'rail', '전철로 가면?', min(f.railMin));
    var C = f.carMin || [];   // 차: 전철보다 10분 넘게 빠르면 앞으로. 이미 차를 보고 있으면 저녁(또는 아침)에는?
    if (f.carOk && !f.car && !f.card) add(C[0] != null && f.kind === 'time' && (f.min == null || f.min - C[0] >= FASTER) ? 80 : 54, 'car', '차로 가면?', f.carMin ? min(C[0]) : null);
    if (time && f.car && f.carOk !== false) add(75, f.car === 3 ? 'morn' : 'eve', f.car === 3 ? '차로 아침에는?' : '차로 저녁에는?', min(f.car === 3 ? C[0] : C[2]));
    if (f.bus === 1 && time) add(55, 'town', '마을버스까지 타면?', same(f.townMin));
    if (!f.bus) add(f.car ? 44 : f.min == null ? 95 : f.walk > FAR_WALK ? 90 : f.tf >= 2 ? 58 : 45, 'bus', f.car ? '버스와 전철로는?' : f.walk > FAR_WALK || f.min == null ? '역이 먼데 버스는?' : '버스도 타면?', same(f.busMin));
    var o = f.other, saved = then || o == null ? 0 : f.min == null ? 99 : f.min - o;   // 지금은 못 가는데 2031년에는 가면 99
    if (f.card === 'reach') add(92, then ? 'now' : 'then', then ? '지금은 몇 단지?' : '2031년에는 몇 단지?', f.reach2 === undefined ? null : f.reach2.toLocaleString() + '단지');
    else if (['land', 'insight', 'lines'].indexOf(f.kind) < 0 && (then || !f.soon)) add(then ? 58 : saved === 99 ? 99 : saved >= GAIN ? 85 : 34, then ? 'now' : 'then', then ? '지금은?' : f.car ? '동부간선 지하도로가 열리면?' : '2031년에는?', time ? same(o) : null);
    if (f.kind !== 'gate') { var g = then ? f.gateThen : f.gate, soon = !then && !near(f.gate) && near(f.gateThen);
      add(near(g) || soon ? 75 : 20, soon ? 'gate31' : 'gate', soon ? 'GTX가 열리면 입구까지는?' : '걸어서 GTX 입구까지는?', soon ? f.gateThen + '분' : g === undefined ? null : g === null ? !then && f.gateThen != null ? '2031년 ' + f.gateThen + '분' : '30분 넘음' : g + '분'); }
    if (f.kind !== 'zero') { var z = then ? f.zeroThen : f.zero; add(f.tf >= 2 ? 48 : 30, 'zero', '안 갈아타고 가는 도심은?', hubs(z)); }
    if (f.card !== 'like' && f.like != null) add(60, 'like', '비슷한데 더 빨리 가는 단지는?', f.like + '분');
    if (f.card !== 'reach') add(50, 'reach', f.dest + '까지 30분 안 동네는?', f.reach === undefined ? null : f.reach.toLocaleString() + '단지');
    if (f.kind !== 'duel') add(f.card ? 66 : 52, 'duel', '다른 집과 견주면?', '맞대결'); else add(88, 'swap', '두 집을 바꿔 보면?', '자리 바꾸기');
    if (f.kind !== 'wave') add(f.card === 'reach' ? 78 : 46, 'wave', f.dest + '까지 30분 안 지도', '지도로 보기');
    if (f.kind !== 'gu') add(f.kind === 'wave' || f.card === 'reach' ? 74 : 44, 'gu', '구마다 견주면?', '평균 몇 분');
    if (f.seoul !== false && f.kind !== 'score') add(f.kind === 'land' ? 72 : 43, 'score', '교통 종합 점수는?', f.score == null ? null : f.score.toFixed(1) + '점');
    if (f.kind !== 'lines') add(f.bus ? 73 : f.walk > FAR_WALK || f.min == null ? 76 : 41, 'lines', '집 앞 버스는 어디로 가?', '노선 보기');
    if (f.seoul && f.kind !== 'insight' && !f.past) add(5, 'insight', '새 노선이 열릴 동네, 집값은?', '교통과 집값');
    if (f.kind !== 'land') add(f.card === 'info' ? 76 : time && !f.bus && !f.car ? 74 : 42, 'land', '집 둘레는 어떤 땅?', '용도지역·큰길·정비구역');
    if (f.card !== 'info' && f.apt) add(40, 'info', '이 단지는 어떤 곳?', f.info || null);
    var seen = f.seen || [];
    // 이미 본 질문은 뒤로. 답이 '그대로'·'없음'이면 셋 안에 먼저 넣을 까닭이 없다
    Q.forEach(function (q, i) { q.i = i; if (seen.indexOf(q.k) >= 0) q.w -= 60; if (/^(그대로|없음|30분 넘음|길 없음|걸어갈 역 없음)$/.test(q.a || '')) q.w -= 25; });
    Q.sort(function (a, b) { return b.w - a.w || a.i - b.i; });
    var out = Q.map(function (q) { return { k: q.k, q: q.q, a: q.a }; });
    var rest = out.slice(3);
    return { top: out.slice(0, 3), rest: rest, groups: GROUPS.map(function (g) { return { name: g[0], list: rest.filter(function (q) { return g[1].indexOf(q.k) >= 0; }) }; }).filter(function (g) { return g.list.length; }) };
  }

  // list = [{ a: 단지, y: 준공 연도 }], home = 그 가운데 하나, own = 우리 집의 분, time(a) = 그 단지의 분(없으면 null)
  function similar(list, home, own, time, max) {
    if (!home || own == null) return [];
    var n = home.a[4], y = home.y; if (!n || !y) return [];
    return list.filter(function (o) { return o !== home && o.a[4] >= n * SOME && o.a[4] <= n * MORE && Math.abs(o.y - y) <= AGE; })
      .map(function (o) { return { o: o, d: Math.hypot(o.a[6] - home.a[6], o.a[7] - home.a[7]) / 10 }; })   // km
      .sort(function (p, q) { return p.d - q.d || p.o.a[0] - q.o.a[0]; })
      .reduce(function (r, p) { if (r.length < (max || 5)) { p.min = time(p.o.a); if (p.min != null && p.min <= own - GAIN) r.push(p); } return r; }, []);
  }
  // 가는 곳까지 30분 안 단지를 동네로 묶는다. isSeoul(a) = 서울 단지인가
  function reach(list, time, isSeoul) {
    var by = new Map(), s = 0, g = 0;
    list.forEach(function (o) {
      var a = o.a, t = time(a); if (t == null || t > REACH) return; if (isSeoul(a)) s++; else g++;
      var k = a[2] + ' ' + a[3], r = by.get(k); if (!r) by.set(k, r = { name: k, n: 0, min: Infinity, a: null }); r.n++; if (t < r.min) { r.min = t; r.a = a; }
    });
    return { n: s + g, seoul: s, gg: g, towns: Array.from(by.values()).sort(function (p, q) { return q.n - p.n || p.min - q.min || (p.name < q.name ? -1 : 1); }) };
  }
  // 토지거래허가: 지금(day = 'YYYY-MM-DD') 이 구·시의 아파트가 허가 대상인가. 끝나는 날이 지났으면 null 이 아니라 old 로 알린다
  function permit(doc, sgg, day) {
    var hit = null; if (doc) doc.areas.forEach(function (r) { if (r.sgg === sgg && r.from <= day && (!hit || r.to > hit.to)) hit = r; });
    return hit ? { to: hit.to, old: hit.to < day } : null;
  }

  // 이름 고르게 펴기: 띄어쓰기·괄호·줄표를 떼고 영어 상표를 한글로 (현대I-PARK = 현대 아이파크, SK뷰 = 에스케이뷰)
  var BRAND = [[/i-?park/g, '아이파크'], [/view/g, '뷰'], [/^e(?=편한)|e(?=편한세상)/g, '이'], [/(the|더)샵|(the|더)sharp/g, '더샵'], [/sh-?ville?/g, '에스에이치빌'], [/kcc/g, '케이씨씨'], [/sk/g, '에스케이'], [/lg/g, '엘지'], [/lh/g, '엘에이치'], [/gs/g, '지에스'], [/ⅰ/g, '1'], [/ⅱ/g, '2'], [/ⅲ/g, '3']];
  function norm(x) { var t = String(x).toLowerCase().replace(/[\s()\[\]{}.,·・'"~_]/g, ''); BRAND.forEach(function (b) { t = t.replace(b[0], b[1]); }); return t.replace(/-/g, ''); }
  // 적은 말(raw)과 단지의 가까움: 0 이름 그대로 · 1 이름의 앞 · 2 동 이름의 앞 · 3 이어 쓴 말이 들어 있음 · 4 띄어 쓴 낱말이 다 들어 있음 · -1 아님. name·town·full = norm 한 것
  function match(raw, name, town, full) {
    var q = norm(raw), cut = q.length > 4 ? q.replace(/아파트$/, '') : q; if (!q) return -1;
    if (name === q || name === cut) return 0; if (name.indexOf(cut) === 0) return 1; if (town.indexOf(cut) === 0) return 2; if (full.indexOf(cut) >= 0) return 3;
    var w = String(raw).trim().split(/\s+/).map(norm).filter(function (x) { return x && x !== '아파트'; });
    return w.length > 1 && w.every(function (x) { return full.indexOf(x) >= 0; }) ? 4 : -1;
  }

  var api = { asks: asks, norm: norm, match: match, similar: similar, reach: reach, permit: permit, REACH: REACH };
  global.HomeAsks = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
