/* HomePrice — 단지 집값: 국토교통부에 신고된 값과, 옛날 값이 비슷했던 단지들로 셈한 예상 값·차례 (화면 home.html, 자료 data/apt-price.json, v401)
 *
 * 누를 때만 받는다 (「그때 이 집」 밑 「더 보기」, 「이 단지는 어떤 곳?」). 만드는 법 = data/build_pair.py
 * 「옛날」 = 2006~2016년 평균이다. 「그때 이 집」 그림의 2016년 한 해 값과 다르니 한 그림에 섞지 않고, 화면에도 기간을 적는다.
 * 예상 값만 계산한 값이다: 같은 크기 단지들의 옛날 값과 요즘 값(로그)에 곧은 선을 그은 것. 나이와 재건축은 맞추지 않았다.
 */
(function (global) {
  'use strict';
  function create(doc) {
    var by = new Map(), kinds = doc.kinds.map(function () { return []; }), row = function (v) { return { kind: v[0], area: v[1], old: v[2], olds: v[3], now: v[4], nows: v[5], exp: v[6], rank: v[7], ym: v[8], last: v[9], size: v[10], year: v[11] }; };
    Object.keys(doc.apts).forEach(function (id) { var L = doc.apts[id].map(row); by.set(+id, L); L.forEach(function (o) { if (o.rank) kinds[o.kind - 1].push({ id: +id, area: o.area, old: o.old, now: o.now, exp: o.exp, rank: o.rank }); }); });
    doc.rest.forEach(function (v) { kinds[v[0] - 1].push({ id: null, name: v[6], area: v[1], old: v[2], now: v[3], exp: v[4], rank: v[5] }); });
    kinds.forEach(function (L) { L.sort(function (a, b) { return a.rank - b.rank; }); });
    function of(id) { return by.get(doc.same && doc.same[id] || id) || []; }
    // 먼저 보일 크기: 차례가 있는 것 가운데 요즘 거래가 많은 것, 없으면 마지막 거래가 가장 새것
    function best(id) { return of(id).reduce(function (a, b) { var r = function (o) { return o.rank ? 1e6 + o.nows : o.ym; }; return !a || r(b) > r(a) ? b : a; }, null); }
    return { main: function (id) { return doc.same && doc.same[id] || id; }, of: of, best: best, kind: function (k) { return kinds[k - 1]; }, name: function (k) { return doc.kinds[k - 1]; } };
  }
  // 비슷했던 단지들만큼 올랐을 때의 값(계산)과 견주기: { won: 차이(백만 원), pct, say: '덜 오름' | '더 오름' | '' }. 「싸다」는 사라는 말로 읽혀 쓰지 않는다 (회장 결정 12-25 밤)
  function gap(o) { var d = o.now - o.exp, p = Math.round(Math.abs(d) / o.exp * 1000) / 10; return { won: Math.abs(d), pct: p, say: p < 0.5 ? '' : d < 0 ? '덜 오름' : '더 오름' }; }
  // 목록의 % : 부호만 적으면 값이 떨어진 줄 안다 (로컬 검사 v405). 무엇보다 낮은지를 숫자 바로 밑에 적는다
  function gapText(o) { var g = gap(o); return g.say ? [g.pct + '% ' + (o.now < o.exp ? '낮음' : '높음'), '비슷했던 단지들보다'] : ['비슷함', '비슷했던 단지들과']; }
  function month(ym) { return 2000 + Math.floor(ym / 100) + '년 ' + ym % 100 + '월'; }

  // o: { price: create() 한 것, id, kind, won(만원), nameOf(id), near: [단지번호], go(id), pick(kind) }
  function draw(box, o) {
    var P = o.price, L = P.of(o.id), r = L.find(function (x) { return x.kind === o.kind; }) || P.best(o.id), won = function (v) { return o.won(v * 100); }, me = P.main(o.id), near = o.near.map(P.main).filter(function (id, i, A) { return id !== me && A.indexOf(id) === i; }); box.textContent = ''; if (!r) return false;
    var el = function (to, tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; to.append(e); return e; };
    el(box, 'h3', '', '이 단지 집값'); var sz = el(box, 'p', 'pa-size', '전용 ');
    if (L.length < 2) sz.append(r.area + '㎡'); else L.forEach(function (x) { var b = el(sz, 'button', '', x.area + '㎡'); b.type = 'button'; b.dataset.kind = x.kind; b.setAttribute('aria-pressed', String(x === r)); b.addEventListener('click', function () { if (x === r) return; o.kind = x.kind; draw(box, o); var n = box.querySelector('[data-kind="' + x.kind + '"]'); if (n) n.focus({ preventScroll: true }); if (o.pick) o.pick(x.kind); }); });
    if (r.rank) {
      var g = gap(r), all = P.kind(r.kind), p = el(box, 'p', 'pr-big', g.say ? '비슷했던 단지들보다 ' : ''); el(p, 'b', '', g.say ? won(g.won) + ' ' + g.say : '비슷했던 단지들만큼 오름');
      el(box, 'p', 'pr-sub', '크기가 비슷한 서울 단지 ' + all.length.toLocaleString() + '곳 중 ' + r.rank.toLocaleString() + '번째 (비슷했던 단지들보다 더 오른 차례)');
    }
    if (r.now) {
      var top = Math.max(r.rank ? r.old : 0, r.now, r.exp), ul = el(box, 'ul', 'pr-bars'); [['2006~2016년 평균', r.rank ? r.old : 0, ''], ['비슷했던 단지들만큼 올랐다면 (계산)', r.exp, 'ex'], ['지금', r.now, 'me']].filter(function (b) { return b[1]; }).forEach(function (b) { var li = el(ul, 'li', b[2]); el(li, 'span', '', b[0]); el(li, 'b', '', won(b[1])); el(li, 'i').style.width = b[1] / top * 100 + '%'; });
    }
    line(box, r, won, el);
    el(box, 'p', 'pr-sub', '가장 최근 거래 ' + month(r.ym) + ', 전용 ' + r.size + '㎡, ' + won(r.last) + (r.rank ? '. 「지금」은 2026년 6~11월 거래 ' + r.nows + '건의 평균, 2006~2016년은 ' + r.olds + '건' : o.year >= 2014 ? '. 2014년 이후에 지은 단지라 옛날 값으로 견주지 않았습니다' : '. 2006~2016년이나 요즘 거래가 적어 견주지 않았습니다'));
    var list = function (to, head, rows) { if (!rows.length) return; if (head) el(to, 'h4', '', head); var u = el(to, 'ul', 'places'); rows.forEach(function (x) { var li = el(u, 'li'), own = x.id != null && P.main(x.id) === me, can = x.id != null && !own && o.nameOf(x.id), b = el(li, can ? 'button' : 'div', own ? 'row own' : 'row'), s = el(b, 'span', '', x.id != null && o.nameOf(x.id) || x.name); el(s, 'small', '', x.area + '㎡ · ' + won(x.old) + ' → ' + won(x.now)); var t = gapText(x); el(el(b, 'span', '', (own ? '이 단지 · ' : '') + t[0]), 'small', '', t[1]); if (can) { b.type = 'button'; b.addEventListener('click', function () { o.go(x.id); }); } }); };
    if (r.rank) {
      var K = P.kind(r.kind), fold = el(box, 'details', 'pr-fold'); list(box, '비슷했던 단지들보다 많이 오른 곳', K.slice(0, 3)); list(box, '덜 오른 곳', K.slice(-3).reverse()); box.append(fold);
      el(fold, 'summary', '', '옛날에 값이 같던 아파트 점 그림'); dots(fold, K, r, won, el);
    }
    var around = near.map(function (id) { var b = P.best(id); return b && b.rank ? { id: id, area: b.area, old: b.old, now: b.now, exp: b.exp } : null; }).filter(Boolean).sort(function (a, b) { return b.now / b.exp - a.now / a.exp; }); if (around.length) { var f2 = el(box, 'details', 'pr-fold'); el(f2, 'summary', '', '같은 동의 다른 단지 ' + around.length + '곳'); list(f2, '', around); }
    el(box, 'p', 'pa-note', '값은 모두 국토교통부에 신고된 실거래가의 평균입니다.' + (r.rank ? ' 「비슷했던 단지들만큼 올랐다면」과 %만 계산한 값으로, 2006~2016년 평균이 비슷했던 단지들이 지금 얼마가 됐는지로 셈했습니다(「그때 이 집」 그림은 2016년 한 해 값). 나이와 재건축은 맞추지 않았고, 2014년 이후에 지은 단지는 뺐습니다. 앞으로의 값이 아닙니다.' : around.length ? ' 같은 동 목록의 %만 계산한 값으로, 2006~2016년 평균이 비슷했던 단지들보다 더 오르거나 덜 오른 정도입니다.' : ''));
    return true;
  }
  var NS = 'http://www.w3.org/2000/svg';
  function pen(box, w, h, label, cls) { var s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 ' + w + ' ' + h); s.setAttribute('class', cls); s.setAttribute('role', 'img'); s.setAttribute('aria-label', label); box.append(s); return function (n, a, text) { var e = document.createElementNS(NS, n); Object.keys(a).forEach(function (k) { e.setAttribute(k, a[k]); }); if (text != null) e.textContent = text; s.append(e); return e; }; }
  // 해마다 값 (천만 원). 거래가 없던 해는 점 없이 잇는다
  function line(box, r, won, el) {
    var Y = r.year.map(function (v, i) { return [i, v]; }).filter(function (a) { return a[1]; }); if (Y.length < 5) return;
    el(box, 'h4', '', '해마다 팔린 값의 평균'); var hi = Math.max.apply(null, Y.map(function (a) { return a[1]; })), X = function (i) { return 22 + i * 15.3; }, H = function (v) { return 104 - v / hi * 78; }, put = pen(box, 350, 126, Y.map(function (a) { return 2006 + a[0] + '년 ' + won(a[1] * 10); }).join(', '), 'pr-svg'), uk = function (v) { return (v / 10).toFixed(1) + '억'; };
    put('line', { x1: 14, x2: 340, y1: 104, y2: 104, class: 'ax' }); put('path', { d: 'M' + Y.map(function (a) { return X(a[0]).toFixed(1) + ' ' + H(a[1]).toFixed(1); }).join('L'), class: 'ln' });
    Y.forEach(function (a) { put('circle', { cx: X(a[0]), cy: H(a[1]), r: 2.6, class: 'me' }); });
    var F = Y[0], E = Y[Y.length - 1], M = Y.reduce(function (a, b) { return b[1] > a[1] ? b : a; }); put('text', { x: X(F[0]) - 6, y: H(F[1]) - 10 }, uk(F[1])); put('text', { x: Math.max(150, Math.min(344, X(E[0]) + 16)), y: H(E[1]) - 10, 'text-anchor': 'end' }, 2006 + E[0] + '년 평균 ' + uk(E[1])); if (E[0] - M[0] > 3 && M[0] - F[0] > 3 && (E[0] - M[0] > 7 || H(E[1]) - H(M[1]) > 15)) put('text', { x: X(M[0]), y: H(M[1]) - 8, 'text-anchor': 'middle' }, uk(M[1]));
    [0, 5, 10, 15, 20].forEach(function (i) { put('text', { x: X(i), y: 121, 'text-anchor': 'middle', class: 'dim' }, 2006 + i); });
  }
  // 옛날 값(가로)과 요즘 값(세로), 둘 다 로그. 점선 = 예상
  function dots(box, K, r, won, el) {
    var l = Math.log, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; K.forEach(function (o) { x0 = Math.min(x0, l(o.old)); x1 = Math.max(x1, l(o.old)); y0 = Math.min(y0, l(o.now), l(o.exp)); y1 = Math.max(y1, l(o.now), l(o.exp)); });
    var X = function (v) { return 44 + (l(v) - x0) / (x1 - x0) * 294; }, Y = function (v) { return 262 - (l(v) - y0) / (y1 - y0) * 236; }, put = pen(box, 350, 300, '가로는 2006~2016년 평균, 세로는 요즘 평균. 점선보다 아래면 비슷했던 단지들보다 덜 오른 단지입니다.', 'pr-svg'), T = [100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000], last = 1e9;
    T.forEach(function (t) { if (l(t) > y0 && l(t) < y1 && last - Y(t) > 18) { last = Y(t); put('line', { x1: 44, x2: 340, y1: last, y2: last, class: 'ax' }); put('text', { x: 40, y: last + 4, 'text-anchor': 'end', class: 'dim' }, t / 100 + '억'); } }); last = -99;
    T.forEach(function (t) { if (l(t) > x0 && l(t) < x1 && X(t) - last > 34) { last = X(t); put('text', { x: last, y: 279, 'text-anchor': 'middle', class: 'dim' }, t / 100 + '억'); } });
    K.forEach(function (o) { put('circle', { cx: X(o.old).toFixed(1), cy: Y(o.now).toFixed(1), r: K.length > 400 ? 1.9 : 2.6, class: 'dot' }); });
    var a = K.reduce(function (p, o) { return o.old < p.old ? o : p; }), b = K.reduce(function (p, o) { return o.old > p.old ? o : p; }); put('line', { x1: X(a.old), y1: Y(a.exp), x2: X(b.old), y2: Y(b.exp), class: 'fit' });
    put('circle', { cx: X(r.old), cy: Y(r.now), r: 6.5, class: 'own' }); put('text', { x: 44, y: 12, class: 'dim' }, '↑ 요즘 평균'); put('text', { x: 340, y: 296, 'text-anchor': 'end', class: 'dim' }, '2006~2016년 평균 →');
    el(box, 'p', 'pr-sub', '점 하나가 단지 하나, 큰 점이 이 단지입니다. 같은 세로줄에 있으면 옛날 값이 같던 곳입니다. 점선(비슷했던 단지들)보다 위면 더 올랐고 아래면 덜 올랐습니다.');
  }
  var api = { create: create, gap: gap, gapText: gapText, month: month, draw: draw };
  global.HomePrice = api; if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
