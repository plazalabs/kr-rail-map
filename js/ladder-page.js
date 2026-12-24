/* 아파트 계보(서울 국평) 화면 제어 (ladder.html)
 *
 * - 처음 1번만 data/ladder-index.json 을 받는다.
 * - data/ladder-series-seoul.json 은 [다른 위 단지 고르기]를 눌렀을 때만 지연 로딩한다.
 * - 계산·문구·금지어 규칙은 모두 js/ladder-core.js (LadderCore) 에 위임한다.
 */
(function () {
  'use strict';

  var LC = window.LadderCore;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var tr = function (name, data) {
    try { if (window.KRTrack) window.KRTrack(name, data); } catch (e) { /* 무시 */ }
  };

  var indexDoc = null;
  var byId = {};
  var capEstCur = {};
  var seriesDoc = null;
  var seriesPromise = null;
  var selected = null;
  var customUp = null;
  var selectedY55 = null;
  var listOpen = false;
  var upPickerOpen = false;

  function asofLabel() {
    if (!indexDoc || !indexDoc.basis) return '';
    return LC.fmtYm(indexDoc.basis.to);
  }

  function syncUrl(patch) {
    try {
      var u = new URL(location.href);
      if (typeof patch === 'string') patch = { apt: patch };
      patch = patch || {};
      ['apt', 'gu', 'dong', 'y55'].forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(patch, k)) {
          if (patch[k]) u.searchParams.set(k, patch[k]);
          else u.searchParams.delete(k);
        }
      });
      history.replaceState(null, '', u.pathname + (u.search === '?' ? '' : u.search) + u.hash);
    } catch (e) { /* 무시 */ }
  }

  var CAP_EST_TITLE = '면적대 자료가 없어 전체 전용면적×㎡당 가격으로 추정';
  function estTagHtml(flag) {
    return flag ? ' <span class="y55-tag" title="' + CAP_EST_TITLE + '">추정</span>' : '';
  }

  function renderHeaderMeta() {
    var base = indexDoc.base || {};
    var baseTxt = LC.baseLabel(base) + ' = 100%';
    $('base-text').innerHTML = '기준 = <strong>' + esc(baseTxt) + '</strong>';
    var cur = Array.isArray(base.current) ? base.current : [];
    var sumEl = $('leader55-summary');
    var listEl = $('leader55-list');
    if (sumEl && listEl) {
      var curYear = base.apply_year ? String(base.apply_year) : (indexDoc.basis && indexDoc.basis.to ? String(indexDoc.basis.to).slice(0, 4) : '');
      sumEl.textContent = (curYear ? curYear + '년 ' : '지금 ') + '명단 ' + cur.length + '곳 보기';
      listEl.innerHTML = cur.map(function (it, idx) {
        return '<li><span class="l-name">' + (it.rank || (idx + 1)) + '. ' + esc(it.display_name || '') + estTagHtml(it.cap_est) +
          '</span><span class="l-sgg">' + esc(it.sgg || '') + '</span></li>';
      }).join('');
    }
    var toLbl = asofLabel();
    var cnt = indexDoc.count != null ? indexDoc.count.toLocaleString('ko-KR') + '단지 등재' : '';
    $('asof-text').textContent = [toLbl ? toLbl + ' 마감' : '', cnt].filter(Boolean).join(' · ');
  }

  function changeYearsDesc() {
    var ch = indexDoc && indexDoc.base && indexDoc.base.changes;
    if (!ch || typeof ch !== 'object') return [];
    return Object.keys(ch).filter(function (y) { return /^\d{4}$/.test(y); }).sort(function (a, b) {
      return Number(b) - Number(a);
    });
  }

  function renderY55(yearStr, opts) {
    var sec = $('sec-y55');
    if (!sec || !indexDoc || !indexDoc.base || !indexDoc.base.changes) return;
    var years = changeYearsDesc();
    if (!years.length) {
      sec.hidden = true;
      return;
    }
    var y = years.indexOf(String(yearStr || '')) >= 0 ? String(yearStr) : years[0];
    selectedY55 = y;
    sec.hidden = false;

    if (opts && opts.syncUrl) syncUrl({ y55: y });

    $('y55-pills').innerHTML = years.map(function (yr) {
      var active = yr === y;
      return '<button type="button" class="y55-pill" data-y55="' + esc(yr) + '" aria-pressed="' + active + '">' + esc(yr) + '년</button>';
    }).join('');

    var ch = indexDoc.base.changes[y] || { in: [], out: [] };
    var inList = Array.isArray(ch.in) ? ch.in : [];
    var outList = Array.isArray(ch.out) ? ch.out : [];
    var asofTxt = ch.as_of ? ch.as_of + ' 말 시총 기준' : '';
    $('y55-sub').textContent = [y + '년 적용 명단', asofTxt, '들어온 ' + inList.length + '곳 · 빠진 ' + outList.length + '곳'].filter(Boolean).join(' · ');
    $('y55-share-msg').textContent = '';

    $('y55-in-title').textContent = '들어온 곳 (' + inList.length + ')';
    $('y55-out-title').textContent = '빠진 곳 (' + outList.length + ')';

    function renderChangeRow(it, kind) {
      var rkTxt = kind === 'in'
        ? (it.rank != null ? it.rank + '위' : '')
        : (it.prev_rank != null ? '전년 ' + it.prev_rank + '위' : '');
      var locTxt = [rkTxt, it.sgg, it.cap_eok != null ? LC.fmtCapEok(it.cap_eok) : ''].filter(Boolean).join(' · ');
      var canSelect = !!(it.qualified && byId[it.id]);
      var nameHtml = canSelect
        ? '<button type="button" class="y55-link" data-jump-apt="' + esc(it.id) + '"><span>' + esc(it.display_name || '') + '</span></button>'
        : '<span class="y55-name">' + esc(it.display_name || '') + '</span>';
      var tagTxt = LC.changeReasonLabel(it.reason);
      return '<li class="y55-row"><div class="y55-main">' + nameHtml +
        '<span class="y55-loc">' + esc(locTxt) + estTagHtml(it.cap_est) + '</span></div>' +
        (tagTxt ? '<span class="y55-tag">' + esc(tagTxt) + '</span>' : '') + '</li>';
    }

    $('y55-in-list').innerHTML = inList.length
      ? inList.map(function (it) { return renderChangeRow(it, 'in'); }).join('')
      : '<li class="y55-empty">들어온 단지가 없습니다.</li>';
    $('y55-out-list').innerHTML = outList.length
      ? outList.map(function (it) { return renderChangeRow(it, 'out'); }).join('')
      : '<li class="y55-empty">빠진 단지가 없습니다.</li>';

    var fullList = (indexDoc.base.years && Array.isArray(indexDoc.base.years[y])) ? indexDoc.base.years[y] : [];
    $('y55-all-summary').textContent = y + '년 전체 ' + fullList.length + '곳 펼치기';
    $('y55-all-list').innerHTML = fullList.map(function (it, idx) {
      var rk = it.rank != null ? it.rank : (idx + 1);
      var capTxt = it.cap_eok != null ? ' · ' + LC.fmtCapEok(it.cap_eok) : '';
      return '<li><span class="l-name">' + rk + '. ' + esc(it.display_name || '') + estTagHtml(it.cap_est) +
        '</span><span class="l-sgg">' + esc((it.sgg || '') + capTxt) + '</span></li>';
    }).join('');
  }

  function renderRangeBar(c) {
    var wrap = $('r-range-wrap');
    var pos = LC.rangeBarPos(c);
    if (!pos) {
      wrap.innerHTML = '<p class="range-short">' + esc(LC.shortRangeMsg(c.range)) + '</p>';
      return;
    }
    var posTxt = c.ratio_now != null
      ? LC.positionText(c)
      : (LC.periodLabel(c.range.span_years) + ' 관측 범위 (최근 거래 적음)');
    var dotHtml = pos.nowPct != null
      ? '<span class="range-dot" style="left:' + pos.nowPct + '%" title="지금 ' + esc(LC.fmtPct1(c.ratio_now)) + '%"></span>'
      : '';
    wrap.innerHTML =
      '<p class="range-pos">' + esc(posTxt) + '</p>' +
      '<div class="range-track" role="img" aria-label="' + esc('최저 ' + LC.fmtPct1(pos.min) + '%, 중앙 ' + LC.fmtPct1(pos.med) + '%, 최고 ' + LC.fmtPct1(pos.max) + '%' + (c.ratio_now != null ? ', 지금 ' + LC.fmtPct1(c.ratio_now) + '%' : '')) + '">' +
        '<span class="range-med" style="left:' + pos.medPct + '%" title="중앙 ' + esc(LC.fmtPct1(pos.med)) + '%"></span>' +
        dotHtml +
      '</div>' +
      '<div class="range-ticks">' +
        '<span class="t-min">최저 (' + esc(pos.minQ) + ')<b>' + esc(LC.fmtPct1(pos.min)) + '%</b></span>' +
        '<span class="t-med">중앙<b>' + esc(LC.fmtPct1(pos.med)) + '%</b></span>' +
        '<span class="t-max">최고 (' + esc(pos.maxQ) + ')<b>' + esc(LC.fmtPct1(pos.max)) + '%</b></span>' +
      '</div>';
  }

  function renderRankCard(c) {
    $('card-rank').hidden = false;
    $('r-name').innerHTML = esc(c.display_name || c.name || '') +
      (c.leader55 ? '<span class="leader-badge">몇분컷 55</span>' : '') +
      estTagHtml(c.cap_est || capEstCur[c.id]);
    var metaParts = [
      [c.sgg, c.dong].filter(Boolean).join(' '),
      c.buildYear ? c.buildYear + '년' : '',
      c.h ? Number(c.h).toLocaleString('ko-KR') + '세대' : ''
    ].filter(Boolean);
    $('r-meta').textContent = metaParts.join(' · ');

    if (c.now != null && c.ratio_now != null && c.now_window !== 'few') {
      $('r-ratio').textContent = LC.fmtPct1(c.ratio_now) + '%';
      var winTxt = LC.windowLabel(c.now_window);
      var baseName = (indexDoc.base && indexDoc.base.label) || '몇분컷 55';
      $('r-ratio-sub').textContent = baseName + ' 대비 · 국평 중위 ' + LC.won(c.now) +
        (winTxt ? ' (' + winTxt + ', ' + c.now_n + '건)' : '');
    } else {
      $('r-ratio').textContent = '최근 거래 적음';
      $('r-ratio-sub').textContent = '순위 없음 (최근 12개월 ' + (c.now_n || 0) + '건)';
    }

    $('r-summary').textContent = LC.summaryLine(c, indexDoc.base, indexDoc);
    renderRangeBar(c);

    if (c.rank != null) {
      $('r-rank-line').innerHTML =
        '현재값 있는 서울 <strong>' + Number(indexDoc.ranked_count || 0).toLocaleString('ko-KR') + '단지 중 ' +
        Number(c.rank).toLocaleString('ko-KR') + '위</strong> (최근 거래 적은 ' +
        Number(indexDoc.few_count || 0).toLocaleString('ko-KR') + '곳 제외)';
    } else {
      $('r-rank-line').textContent = LC.rankLine(c, indexDoc);
    }
    $('btn-card').hidden = c.rank == null;   // 최근 거래 적은 단지는 카드 없음(비율·순위가 없어서)
    $('share-msg').textContent = '';
  }

  function renderUpCard(c) {
    $('card-up').hidden = false;
    var u = customUp || c.up;
    var isCustom = !!customUp;
    $('up-title').textContent = isCustom ? '비교 중인 위 단지' : '사다리 한 칸 위';
    $('btn-up-reset').hidden = !isCustom;

    var hasCandidates = c.now != null && LC.upperCandidates(c, indexDoc.complexes).length > 0;
    $('btn-pick-up').hidden = !hasCandidates;
    if (!hasCandidates) closeUpPicker();

    var body = $('up-body');
    if (!u || u.status === 'no_now' || c.now == null) {
      body.innerHTML = '<p class="up-empty">최근 거래 적음 — 한 칸 위 비교 없음</p>';
      return;
    }
    if (u.status === 'no_upper') {
      var stepPp = indexDoc.step_pp != null ? indexDoc.step_pp : LC.DEFAULT_STEP_PP;
      body.innerHTML = '<p class="up-empty">' + esc('서울 등재 단지 중 +' + stepPp + '%p 이상 높은 단지 없음') + '</p>';
      return;
    }
    if (u.status !== 'found') {
      body.innerHTML = '<p class="up-empty">비교할 위 단지를 고르세요.</p>';
      return;
    }

    var upCx = u.id ? byId[u.id] : null;
    var leaderBadge = (upCx && upCx.leader55) ? '<span class="leader-badge">몇분컷 55</span>' : '';
    var upEstBadge = upCx ? estTagHtml(upCx.cap_est || capEstCur[upCx.id]) : '';
    var scopeBadge = (!isCustom && u.scope === 'seoul')
      ? '<span class="up-scope">(같은 구에 없어 서울 전체에서)</span>'
      : '';
    var loc = [u.sgg, u.dong].filter(Boolean).join(' ');
    var upPrice = u.now != null ? LC.won(u.now) + ' (' + LC.fmtPct1(u.ratio_now) + '%)' : '';
    var wNote = LC.windowDiffNote(c.now_window, u.now_window);
    var narrowTxt = LC.narrowText(u);

    body.innerHTML =
      '<p class="up-target">' + esc(u.display_name || '') + leaderBadge + upEstBadge + scopeBadge + '</p>' +
      '<p class="up-loc">' + esc([loc, upPrice].filter(Boolean).join(' · ')) + '</p>' +
      '<div class="up-grid">' +
        '<div class="up-stat">' +
          '<span class="k">지금 차이 금액</span>' +
          '<span class="v">' + esc(LC.won(u.gap_man)) + '</span>' +
          '<span class="s">' + esc(LC.GAP_CAVEAT + wNote) + '</span>' +
        '</div>' +
        '<div class="up-stat">' +
          '<span class="k">두 단지 값 비율</span>' +
          '<span class="v">' + esc(Number(u.g_now).toFixed(2) + '배') + '</span>' +
          '<span class="s">' + esc(narrowTxt) + '</span>' +
        '</div>' +
      '</div>';
  }

  function selectComplex(c, opts) {
    if (!c) return;
    selected = c;
    customUp = null;
    closeUpPicker();
    closeAptList();
    $('apt-q').value = '';
    if (!opts || opts.syncUrl !== false) syncUrl(c.id);
    renderRankCard(c);
    renderUpCard(c);
  }

  function renderAptList(query) {
    if (!indexDoc) return;
    var items = LC.searchComplexes(indexDoc.complexes, query, 40);
    var ul = $('apt-pick');
    if (!items.length) {
      ul.innerHTML = '<li class="pick-empty">일치하는 등재 단지가 없습니다.</li>';
      return;
    }
    ul.innerHTML = items.map(function (c) {
      var isSel = selected && selected.id === c.id;
      var valMain = c.ratio_now != null ? LC.fmtPct1(c.ratio_now) + '%' : '거래 적음';
      var valSub = c.rank != null ? c.rank + '위' : '순위 없음';
      var lBadge = c.leader55 ? '<span class="leader-badge">몇분컷 55</span>' : '';
      var eBadge = estTagHtml(c.cap_est || capEstCur[c.id]);
      return '<li><button type="button" class="pick-item" role="option" aria-selected="' + isSel + '" data-apt-id="' + esc(c.id) + '">' +
        '<span><span class="pick-name">' + esc(c.display_name) + '</span>' + lBadge + eBadge +
        '<span class="pick-loc">' + esc([c.sgg, c.dong].filter(Boolean).join(' ')) + '</span></span>' +
        '<span class="pick-val">' + esc(valMain) + '<small>' + esc(valSub) + '</small></span>' +
        '</button></li>';
    }).join('');
  }

  function openAptList(query) {
    listOpen = true;
    $('apt-pick').hidden = false;
    $('apt-list-btn').setAttribute('aria-expanded', 'true');
    renderAptList(query != null ? query : $('apt-q').value);
  }

  function closeAptList() {
    listOpen = false;
    $('apt-pick').hidden = true;
    $('apt-list-btn').setAttribute('aria-expanded', 'false');
  }

  function ensureSeries() {
    if (seriesDoc) return Promise.resolve(seriesDoc);
    if (seriesPromise) return seriesPromise;
    seriesPromise = fetch('data/ladder-series-seoul.json')
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        seriesDoc = d;
        return d;
      })
      .catch(function (err) {
        seriesPromise = null;
        throw err;
      });
    return seriesPromise;
  }

  function renderUpCandidates(query) {
    if (!indexDoc || !selected) return;
    var pool = LC.upperCandidates(selected, indexDoc.complexes);
    // 검색어 없으면 내 단지 바로 위부터 가까운 순(현재값 오름) — 비싼 순 40곳만 보이면 한 칸 위 근처가 빠짐 (로컬 검사 v343 작은 것 1)
    var noQuery = !String(query || '').trim();
    var items = noQuery
      ? pool.slice().sort(function (a, b) { return (a.now - b.now) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }).slice(0, 40)
      : LC.searchComplexes(pool, query, 40);
    var ul = $('up-pick');
    if (!items.length) {
      ul.innerHTML = '<li class="pick-empty">조건에 맞는 위 단지가 없습니다.</li>';
      return;
    }
    ul.innerHTML = items.map(function (c) {
      var gap = c.now - selected.now;
      var lBadge = c.leader55 ? '<span class="leader-badge">몇분컷 55</span>' : '';
      var eBadge = estTagHtml(c.cap_est || capEstCur[c.id]);
      return '<li><button type="button" class="pick-item" role="option" data-up-id="' + esc(c.id) + '">' +
        '<span><span class="pick-name">' + esc(c.display_name) + '</span>' + lBadge + eBadge +
        '<span class="pick-loc">' + esc([c.sgg, c.dong].filter(Boolean).join(' ')) + '</span></span>' +
        '<span class="pick-val">+' + esc(LC.won(gap)) + '<small>' + esc(LC.fmtPct1(c.ratio_now) + '%') + '</small></span>' +
        '</button></li>';
    }).join('') + (noQuery && pool.length > items.length
      ? '<li class="pick-empty">가까운 순 ' + items.length + '곳 · 위 단지 전체 ' + pool.length + '곳 — 위 칸에서 이름·구로 찾기</li>'
      : '');
  }

  function openUpPicker() {
    upPickerOpen = true;
    $('up-picker').hidden = false;
    $('btn-pick-up').setAttribute('aria-expanded', 'true');
    var msg = $('up-series-msg');
    var inner = $('up-picker-inner');
    if (seriesDoc) {
      msg.className = 'status-msg';
      msg.textContent = '';
      inner.hidden = false;
      renderUpCandidates($('up-q').value);
      return;
    }
    inner.hidden = true;
    msg.className = 'status-msg';
    msg.textContent = '시계열 자료를 불러오는 중...';
    ensureSeries().then(function () {
      if (!upPickerOpen) return;
      msg.textContent = '';
      inner.hidden = false;
      $('up-q').value = '';
      renderUpCandidates('');
    }).catch(function () {
      if (!upPickerOpen) return;
      inner.hidden = true;
      msg.className = 'status-msg err';
      msg.textContent = '시계열 자료를 불러오지 못했습니다';
    });
  }

  function closeUpPicker() {
    upPickerOpen = false;
    $('up-picker').hidden = true;
    $('btn-pick-up').setAttribute('aria-expanded', 'false');
  }

  function buildCardInfo() {
    if (!selected || !indexDoc) return null;
    var base = indexDoc.base || {};
    return {
      id: selected.id,
      display_name: selected.display_name || selected.name,
      sgg: selected.sgg,
      dong: selected.dong,
      now: selected.now,
      now_window: selected.now_window,
      ratio_now: selected.ratio_now,
      range: selected.range,
      rank: selected.rank,
      ranked_count: indexDoc.ranked_count,
      few_count: indexDoc.few_count,
      base_label: base.label || '몇분컷 55',
      leader55: !!selected.leader55,
      asof: asofLabel()
    };
  }

  function onSaveY55Card() {
    if (!selectedY55 || !indexDoc || !indexDoc.base || !indexDoc.base.changes) return;
    if (!window.StationShareImage || typeof StationShareImage.saveLadder55Changes !== 'function') return;
    var ch = indexDoc.base.changes[selectedY55];
    if (!ch) return;
    var msg = $('y55-share-msg');
    msg.textContent = '변동 카드를 만드는 중...';
    StationShareImage.saveLadder55Changes({
      year: selectedY55,
      as_of: ch.as_of || '',
      in: ch.in || [],
      out: ch.out || [],
      asof: asofLabel()
    }).then(function (txt) {
      msg.textContent = txt || '';
    }).catch(function () {
      msg.textContent = '변동 카드를 저장하지 못했습니다.';
    });
  }

  function onSaveCard() {
    if (!selected || !window.StationShareImage || typeof StationShareImage.saveLadder !== 'function') return;
    var info = buildCardInfo();
    var msg = $('share-msg');
    msg.textContent = '카드를 만드는 중...';
    StationShareImage.saveLadder(info).then(function (txt) {
      msg.textContent = txt || '';
    }).catch(function () {
      msg.textContent = '카드를 저장하지 못했습니다.';
    });
  }

  function onShareLink() {
    if (!selected) return;
    var u = new URL(location.href);
    u.searchParams.set('apt', selected.id);
    u.searchParams.delete('ref');
    u.searchParams.delete('y55');
    var url = u.toString();
    var msg = $('share-msg');
    var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.share) {
      navigator.share({
        title: (selected.display_name || '') + ' 아파트 계보(서울 국평)',
        text: LC.summaryLine(selected, indexDoc.base, indexDoc),
        url: url
      }).then(function () {
        tr('share_result', { 종류: 'link-ladder', 결과: '공유함' });
        msg.textContent = '공유했어요.';
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return;
        copyText(url, msg);
      });
      return;
    }
    copyText(url, msg);
  }

  function copyText(url, msg) {
    var done = function (ok) {
      msg.textContent = ok ? '링크를 복사했어요.' : '복사하지 못했어요: ' + url;
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { done(true); }, function () { fallbackCopy(url, done); });
    } else {
      fallbackCopy(url, done);
    }
  }

  function fallbackCopy(url, done) {
    var ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    done(ok);
  }

  // 이벤트 바인딩
  $('base-help-btn').addEventListener('click', function () {
    var box = $('base-help');
    var open = box.hidden;
    box.hidden = !open;
    $('base-help-btn').setAttribute('aria-expanded', String(open));
  });

  $('apt-list-btn').addEventListener('click', function () {
    if (listOpen) closeAptList();
    else openAptList($('apt-q').value);
  });

  var qTimer = null;
  $('apt-q').addEventListener('input', function (e) {
    clearTimeout(qTimer);
    var v = e.target.value;
    qTimer = setTimeout(function () {
      if (v.trim() || listOpen) openAptList(v);
    }, 100);
  });
  $('apt-q').addEventListener('focus', function () {
    if ($('apt-q').value.trim()) openAptList($('apt-q').value);
  });
  $('apt-q').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && indexDoc) {
      var hits = LC.searchComplexes(indexDoc.complexes, $('apt-q').value, 1);
      if (hits.length) {
        e.preventDefault();
        selectComplex(hits[0]);
      }
    }
  });

  $('apt-pick').addEventListener('click', function (e) {
    var btn = e.target.closest('[data-apt-id]');
    if (!btn) return;
    var c = byId[btn.getAttribute('data-apt-id')];
    if (c) selectComplex(c);
  });

  $('btn-card').addEventListener('click', onSaveCard);
  $('btn-share-link').addEventListener('click', onShareLink);

  if ($('btn-y55-card')) $('btn-y55-card').addEventListener('click', onSaveY55Card);
  if ($('y55-pills')) {
    $('y55-pills').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-y55]');
      if (!btn) return;
      renderY55(btn.getAttribute('data-y55'), { syncUrl: true });
    });
  }
  if ($('sec-y55')) {
    $('sec-y55').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-jump-apt]');
      if (!btn) return;
      var c = byId[btn.getAttribute('data-jump-apt')];
      if (c) {
        selectComplex(c);
        try { $('card-rank').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (err) { /* 무시 */ }
      }
    });
  }

  $('btn-pick-up').addEventListener('click', function () {
    if (upPickerOpen) closeUpPicker();
    else openUpPicker();
  });

  $('btn-up-reset').addEventListener('click', function () {
    customUp = null;
    if (selected) renderUpCard(selected);
  });

  var upTimer = null;
  $('up-q').addEventListener('input', function (e) {
    clearTimeout(upTimer);
    var v = e.target.value;
    upTimer = setTimeout(function () { renderUpCandidates(v); }, 100);
  });

  $('up-pick').addEventListener('click', function (e) {
    var btn = e.target.closest('[data-up-id]');
    if (!btn || !selected || !seriesDoc) return;
    var target = byId[btn.getAttribute('data-up-id')];
    if (!target) return;
    customUp = LC.pickOther(selected, target, seriesDoc);
    closeUpPicker();
    renderUpCard(selected);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (listOpen) { closeAptList(); e.preventDefault(); return; }
    if (upPickerOpen) { closeUpPicker(); e.preventDefault(); return; }
    if (!$('base-help').hidden) {
      $('base-help').hidden = true;
      $('base-help-btn').setAttribute('aria-expanded', 'false');
      e.preventDefault();
    }
  });

  // 초기 1회 index.json 로딩
  $('load-msg').textContent = '서울 아파트 계보 자료를 불러오는 중...';
  fetch('data/ladder-index.json')
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (d) {
      indexDoc = d;
      byId = {};
      capEstCur = {};
      (d.complexes || []).forEach(function (c) { byId[c.id] = c; });
      ((d.base && d.base.current) || []).forEach(function (it) {
        if (it && it.cap_est) capEstCur[it.id] = true;
      });
      renderHeaderMeta();
      var qs = new URLSearchParams(location.search);
      var reqId = qs.get('apt');
      var reqGu = qs.get('gu'), reqDong = qs.get('dong');
      var reqY55 = qs.get('y55');
      var chObj = d.base && d.base.changes;
      var validY55 = !!(reqY55 && chObj && Object.prototype.hasOwnProperty.call(chObj, reqY55));
      renderY55(validY55 ? reqY55 : null, { syncUrl: false });
      var area = !reqId && reqGu ? LC.pickInArea(d.complexes, reqGu, reqDong) : null;
      var initial = reqId && byId[reqId] ? byId[reqId] : (area ? area.c : LC.pickDefault(d.complexes));
      $('load-msg').className = 'status-msg';
      if (reqId && !byId[reqId]) {
        $('load-msg').textContent = '요청한 단지를 찾지 못해 기본 단지를 보여 드립니다.';
      } else if (reqGu && !reqId) {
        // 역 상세에서 온 사람: 그 동네 등재 단지 중 세대수 최대
        var place = [reqGu, reqDong].filter(Boolean).join(' ');
        $('load-msg').textContent = !area ? place + '에 등재 단지가 없어 기본 단지를 보여 드립니다.'
          : area.level === 'dong' ? place + ' 등재 단지 중 세대수가 가장 많은 단지입니다. 다른 단지는 아래에서 고르세요.'
          : (reqDong ? reqDong + '에 등재 단지가 없어 ' + reqGu + '에서 세대수가 가장 많은 단지를 보여 드립니다.' : reqGu + ' 등재 단지 중 세대수가 가장 많은 단지입니다.');
      } else {
        $('load-msg').textContent = '';
      }
      if (initial) {
        selectComplex(initial, { syncUrl: !!reqId && !!byId[reqId] });
      } else {
        $('load-msg').className = 'status-msg err';
        $('load-msg').textContent = '표시할 등재 단지가 없습니다.';
      }
      if (validY55 && $('sec-y55')) {
        try { $('sec-y55').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (err) { /* 무시 */ }
      }
      document.body.dataset.ready = '1';
    })
    .catch(function () {
      $('load-msg').className = 'status-msg err';
      $('load-msg').textContent = '계보 자료를 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.';
    });
})();
