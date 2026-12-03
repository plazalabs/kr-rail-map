/* StationAccess — 역에서 도심 업무지구까지 몇 분인가
 *
 * data/access.json (data/build_access.js 가 만든다) 을 읽어
 *   1) 역별 5개 거점 소요시간 — 지금 / 개통 후
 *   2) 순위 — data/rank-station.json (data/build_rank.js 가 js/rank.js 로 만든 값, 홈 카드·떡상 패널과 같은 기준)
 * 를 제공한다. 순위는 여기서 다시 세지 않는다.
 *
 * 왜 필요한가
 *   이 사이트는 시세는 보여주지만 '그 역이 어디로 얼마나 빨리 닿는가'는
 *   길찾기 탭에서 두 역을 직접 찍어야 알 수 있었다. 부동산에서 실제로
 *   비교하는 값은 "강남까지 몇 분"이고, 그 값이 개통으로 얼마나 줄어드는지다.
 *
 * 시간은 추정값이다. 실제 시각표가 아니므로 ±20~30% 를 전제로 읽어야 하고,
 * 화면에서도 그렇게 밝힌다. 순위와 단축폭은 같은 모델 안에서의 상대 비교라
 * 절대값보다 믿을 만하다.
 */
'use strict';

const StationAccess = (() => {
  let doc = null;
  let byId = null;
  let ranks = null;      // data/rank-station.json — { year, total:{c,n}, stations, unranked, by:{id:[순위,'c'|'n']} }
  let styleDone = false;

  // 3대 업무지구 — 순위를 매길 때 쓰는 축. 서울역·판교는 표시만 한다.
  const CORE = ['cbd', 'ybd', 'gbd'];
  // GBD 중시: 강남을 두 번 센다 → (CBD + YBD + 2×GBD) / 4. 일자리·소득이 가장 큰 축이라 따로 본다.
  const GBD_WEIGHT = { cbd: 1, ybd: 1, gbd: 2 };
  const SHORT_DEST = { cbd: '도심', ybd: '여의도', gbd: '강남권', seoul: '서울역', pangyo: '판교' };

  function baseYear() {
    if (doc && doc.default_year != null) return doc.default_year;
    if (ranks && ranks.year != null) return ranks.year;
    return null;
  }

  function fmt(min) {
    if (min == null) return '—';
    if (min < 60) return min + '분';
    const h = Math.floor(min / 60), m = min % 60;
    return m ? h + '시간 ' + m + '분' : h + '시간';
  }

  function idxOf(id) {
    if (!doc) return -1;
    for (let i = 0; i < doc.destinations.length; i++) {
      if (doc.destinations[i].id === id) return i;
    }
    return -1;
  }

  // 3대 업무지구 평균. 두 곳 이상 값이 있어야 순위를 매긴다.
  function scoreOf(rec, key, weight) {
    if (!rec) return null;
    let sum = 0, n = 0, wsum = 0;
    for (const c of CORE) {
      const i = idxOf(c);
      if (i < 0) continue;
      const v = rec[key][i];
      if (v == null) continue;
      const w = weight ? weight[c] : 1;
      sum += v * w; wsum += w; n++;
    }
    // GBD 중시는 GBD 값이 꼭 있어야 한다 (없으면 강남을 두 번 센다는 뜻이 사라진다)
    if (weight && rec[key][idxOf('gbd')] == null) return null;
    return n >= 2 ? sum / wsum : null;
  }

  function setDoc(d) {
    if (!d || !d.destinations || !d.stations) return false;
    doc = d; byId = d.stations;
    return true;
  }

  function load(url) {
    return fetch(url || 'data/access.json')
      .then(r => (r.ok ? r.json() : null))
      .then(d => setDoc(d))
      .catch(() => false);
  }

  function isReady() { return !!doc; }

  function setRanks(d) { ranks = (d && d.by && d.total) ? d : null; return !!ranks; }
  function loadRanks(url) {
    return fetch(url || 'data/rank-station.json')
      .then(r => (r.ok ? r.json() : null))
      .then(d => setRanks(d))
      .catch(() => false);
  }
  // 역 상세 순위 한 칸 — { rank, scope:'c'|'n', total, year }. 순위 밖이면 null
  function rankOf(stationId) {
    if (!ranks || !ranks.by[stationId]) return null;
    const [rank, scope] = ranks.by[stationId];
    return { rank, scope, total: ranks.total[scope], year: ranks.year };
  }

  /* 한 역의 접근성. 자료가 없으면 null.
   * 반환: { rows:[{id,label,now,after,afterAll,save,isNew,members,via}], year, afterAll, score:{now,after,gbd}, rank } */
  function of(stationId) {
    if (!doc || !stationId) return null;
    const rec = byId[stationId];
    if (!rec) return null;
    const hasA31 = Array.isArray(rec.a31);
    const aftKey = hasA31 ? 'a31' : 'after';
    const gbdVia = Array.isArray(rec.g31) ? rec.g31 : (rec.g || null);
    const rows = doc.destinations.map((d, i) => {
      const nw = rec.now[i], af = rec[aftKey][i], afAll = rec.after[i];
      return {
        id: d.id, label: d.label, name: d.name,
        now: nw, after: af, afterAll: afAll,
        // 단축폭. '지금 갈 수 없음' 이었다가 개통 후 갈 수 있게 되면 null 이
        // 아니라 '신규' 로 표시해야 한다 (0분 단축으로 보이면 안 된다).
        save: (nw == null || af == null) ? null : nw - af,
        isNew: nw == null && af != null,
        // 묶음(권역) 안 어느 역이 가장 빨랐나 — member_ids 번호 [지금, 개통 후]. GBD 만 자료에 있다
        members: d.member_ids, via: (d.id === 'gbd' && gbdVia) ? gbdVia : null,
      };
    });
    return {
      rows,
      year: hasA31 ? baseYear() : null,
      afterAll: rec.after.slice(),
      score: { now: scoreOf(rec, 'now'), after: scoreOf(rec, aftKey), gbd: scoreOf(rec, aftKey, GBD_WEIGHT) },
      rank: rankOf(stationId),
    };
  }

  // 단축폭이 가장 큰 거점. '개통하면 제일 좋아지는 방향' 을 한 줄로 말할 때 쓴다.
  function biggestGain(stationId) {
    const a = of(stationId);
    if (!a) return null;
    let best = null;
    for (const r of a.rows) {
      if (r.save == null || r.save <= 0) continue;
      if (!best || r.save > best.save) best = r;
    }
    return best;
  }

  function ensureStyle() {
    if (styleDone || typeof document === 'undefined') return;
    styleDone = true;
    const st = document.createElement('style');
    st.textContent =
      '.sa-tbl{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}' +
      '.sa-tbl td{padding:4px 0;border-bottom:1px solid var(--border,#f1f1f1);vertical-align:baseline}' +
      '.sa-tbl th{padding:0 0 6px;font-size:var(--fs-xs);font-weight:600;color:var(--muted,#5b6470);' +
      'text-align:right;vertical-align:bottom;line-height:1.25;border-bottom:1px solid var(--border,#e5e7eb);word-break:keep-all}' +
      '.sa-tbl th.sa-lab{text-align:left;padding-right:6px}' +
      '.sa-tbl th.sa-now,.sa-tbl td.sa-now{padding-left:8px}' +
      '.sa-tbl th.sa-aft,.sa-tbl td.sa-aft{padding-left:10px}' +
      '.sa-tbl th.sa-gain-h,.sa-tbl td:last-child{padding-left:8px;text-align:right}' +
      '.sa-tbl td:last-child{white-space:nowrap}' +
      '.sa-tbl tr:last-child td{border-bottom:0}' +
      '.sa-lab{color:var(--text-2,#374151)}' +   // --fg-2 는 없는 이름이라 다크에서도 짙은 회색(대비 1.7)이었다 (axe 11-15)
      '.sa-now{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}' +
      '.sa-aft{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;' +
      'color:var(--muted,#5b6470)}' +
      '.sa-gain{text-align:right;font-size:var(--fs-xs);font-weight:600;white-space:nowrap;' +
      'color:#0f7b3f}' +
      '.sa-gain.sa-new{color:#1a73e8}' +
      // 다크 테마(어두운 바탕)에서는 초록·파랑을 밝게 — 대비 4.5:1 (axe 11-15)
      'body[data-theme="dark"] .sa-gain,body[data-theme="eclipse"] .sa-gain,body[data-theme="neon"] .sa-gain{color:#5fd38d}' +
      'body[data-theme="win95"] .sa-gain{color:#0b592d}' +
      '.sa-gain.sa-slow{color:#b3261e}' +
      'body[data-theme="dark"] .sa-gain.sa-slow,body[data-theme="eclipse"] .sa-gain.sa-slow,body[data-theme="neon"] .sa-gain.sa-slow{color:#f28b82}' +
      'body[data-theme="win95"] .sa-gain.sa-slow{color:#7a1410}' +   // 회색 바탕 #c0c0c0 대비 4.5:1
      'body[data-theme="dark"] .sa-gain.sa-new,body[data-theme="eclipse"] .sa-gain.sa-new,body[data-theme="neon"] .sa-gain.sa-new{color:#8ab4f8}' +
      '.sa-none{color:var(--muted,#5b6470)}' +
      '.sa-sum{margin-top:8px;padding-top:8px;border-top:1px dashed var(--border,#e5e7eb);' +
      'font-size:var(--fs-xs);color:var(--text-2,#374151)}' +
      '.sa-sum b{font-variant-numeric:tabular-nums;white-space:nowrap}' +
      '.sa-sum span{white-space:nowrap}' +
      '.sa-rank{color:var(--muted,#5b6470)}' +
      '.sa-note{font-size:var(--fs-xs);color:var(--muted,#5b6470);margin-top:6px;line-height:1.5}' +
      '.sa-rocket{color:var(--accent,#1b64da);font-weight:700;text-decoration:none}.sa-rocket:hover{text-decoration:underline}';
    document.head.appendChild(st);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* 상세 패널에 넣을 HTML. 자료가 없으면 '없다'고 밝히는 문단을 준다.
   * 거짓으로 0분을 보여주는 것보다 낫다. */
  function sectionHtml(stationId) {
    ensureStyle();
    const a = of(stationId);
    if (!a) {
      return '<div class="sa-note sa-none">이 역은 선형 데이터가 없어 도심 접근성을 ' +
        '계산하지 못했습니다. (지방 일반철도 일부 구간이 여기 해당합니다.)</div>';
    }
    const yr = a.year;
    const aftHead = yr ? (esc(yr) + '년<br>개통 후') : '개통 후';
    let h = '<div class="sa-def">갈아탈 때 기다림까지 넣은 시간 — <b>출근(7~9시) 배차 기준</b>(처음 열차 기다림은 뺌)</div>' +
      '<table class="sa-tbl"><thead><tr>' +
      '<th class="sa-lab">업무지구</th>' +
      '<th class="sa-now">지금</th>' +
      '<th class="sa-aft">' + aftHead + '</th>' +
      '<th class="sa-gain-h">빨라지는 분</th></tr></thead><tbody>';
    for (const r of a.rows) {
      let gain = '';
      if (r.isNew) gain = '<span class="sa-gain sa-new">신규</span>';
      else if (r.save > 0) gain = '<span class="sa-gain">−' + r.save + '분</span>';
      else if (r.save < 0) gain = '<span class="sa-gain sa-slow">+' + (-r.save) + '분</span>';   // 개통 후 느려짐 (새 정차) — 이유는 표 아래
      const nowTxt = r.now == null
        ? '<span class="sa-none">지금은 없음</span>'
        : (r.now === 0 ? '여기' : fmt(r.now));
      h += '<tr><td class="sa-lab">' + esc(r.label) + '</td>' +
        '<td class="sa-now">' + nowTxt + '</td>' +
        '<td class="sa-aft">' + (r.after === 0 ? '여기' : fmt(r.after)) + '</td>' +
        '<td>' + gain + '</td></tr>';
    }
    h += '</tbody></table>';
    // 개통 후 느려지는 칸이 있으면 이유를 같이 (기본 연도 기준 slower_reasons31, 옛 자료는 slower_reasons)
    const hasA31 = Array.isArray(byId[stationId] && byId[stationId].a31);
    const reasonMap = hasA31 ? doc.slower_reasons31 : doc.slower_reasons;
    const why = reasonMap && reasonMap[stationId];
    if (why && a.rows.some(r => r.save != null && r.save < 0)) {
      h += '<div class="sa-note sa-slow-note">+N분 = ' + (yr ? esc(yr) + '년 ' : '') + '개통 후 더 걸림: ' + esc(why) + '</div>';
    }
    // 기준 연도 뒤 노선(계획·구상)까지 넣으면 달라지는 칸만 표 아래 작은 회색 한 줄로.
    // 노선 이름은 붙이지 않는다 — 어느 노선이 이 역을 빠르게 하는지 자료에 없어서, 전체 목록 이름을 붙이면 틀린 말이 될 수 있다 (11-29 클로드 검수)
    const diffs = a.rows.filter(r => r.afterAll != null && r.afterAll !== r.after);
    if (diffs.length && yr) {
      const parts = diffs.map(r => (SHORT_DEST[r.id] || r.label.split('(')[0].trim()) + ' ' + (r.afterAll === 0 ? '여기' : fmt(r.afterAll)));
      h += '<div class="sa-note sa-later">' + esc(yr) + '년 뒤에 생길 노선(구상 포함)까지 생기면: ' + esc(parts.join(' · ')) + '</div>';
    }

    // 요약 — 3대 업무지구 평균, 전국 순위, 개통 단축 순위.
    // 줄을 둘로 나눈다. 한 줄에 몰면 좁은 패널에서 숫자가 줄바꿈으로 쪼개진다.
    const lines = [];
    let gainMin = 0;
    if (a.score.after != null) {
      let s = '3대 업무지구(CBD·YBD·GBD) 평균 <b>' + fmt(Math.round(a.score.after)) + '</b>';
      if (a.score.now != null) {
        gainMin = Math.round(a.score.now) - Math.round(a.score.after);
        s += ' <span class="sa-rank">(지금 ' + fmt(Math.round(a.score.now)) +
          (gainMin > 0 ? ', −' + gainMin + '분' : gainMin < 0 ? ', +' + (-gainMin) + '분' : '') + ')</span>';
      }
      lines.push(s);
    }
    // 순위 — 홈 카드·떡상 패널과 같은 기준. 기준(연도·범위)은 숫자와 같은 줄에 (CLAUDE.md 3장)
    if (a.rank) {
      lines.push(a.rank.year + '년까지 개통 · ' + (a.rank.scope === 'c' ? '수도권 ' : '전국 ') +
        a.rank.total.toLocaleString() + '역 중 <b>' + a.rank.rank + '위</b>');
    } else if (ranks) {
      lines.push(ranks.year + '년까지 개통한 노선으로는 거점까지 이어지지 않아 순위 밖');
    }
    lines.forEach(t => { h += '<div class="sa-sum">' + t + '</div>'; });
    // 지도 안 떡상 패널에서 이 역 보기 (v109 — 예전엔 rank.html 로 나갔다). 패널이 없는 곳에선 주소로 연다
    h += '<div class="sa-sum"><a class="sa-rocket" href="./?rocket=1&st=' + encodeURIComponent(stationId) + '" data-rocket-st="' + stationId + '"><i data-ic="trend"></i> 축지법 랭킹에서 보기 →</a>' +
      // 수도권 역이면 RAIL MARKET MAP(역 타일)에서도 (2026-11-13) — 순위 자료가 수도권만이라 그 밖에선 안 보인다
      (a.rank && a.rank.scope === 'c' ? ' · <a class="sa-rocket" href="./?market=1&st=' + encodeURIComponent(stationId) + '" data-market-st="' + stationId + '"><i data-ic="chart"></i> 타일 지도에서 보기 →</a>' : '') + '</div>';

    // 역 수는 하나(stations.geojson 의 역 id 개수 — rank-station.json stations). 순위 범위·순위 밖 역 수도 그 파일 값 그대로
    const tot = ranks ? ranks.stations.toLocaleString() : '';
    const aftNote = yr
      ? '두 번째 숫자는 <b>' + esc(yr) + '년까지 개통한다고 본 값</b>(홈·축지법 랭킹·GTX 카드와 같은 기준)이고 −N분은 그 차이입니다. '
      : '두 번째 숫자가 <b>개통 후</b>이고 −N분은 그 차이입니다. ';
    h += '<div class="sa-note">※ 실제 시각표가 아니라 추정값입니다. 타고 가는 시간 + 갈아탈 때 걷는 시간 + <b>갈아탈 때 기다리는 시간</b>(공식 출근 시간 배차의 절반)을 ' +
      '더했습니다. 처음 열차를 기다리는 시간은 뺐습니다(역에 닿는 때에 따라 매번 달라서). 길찾기 기본(출근 시간대)과 같은 시간대입니다. ' + aftNote +
      (ranks ? '순위는 CBD(도심·서울역)·YBD(여의도)·GBD(강남) 세 곳 평균을 ' + ranks.year + '년까지 개통한다고 보고 매긴 것으로, 홈 카드·축지법 랭킹과 같은 기준입니다. ' +
        '전국 ' + tot + '역 가운데 수도권 역은 수도권 ' + ranks.total.c.toLocaleString() + '역 중, 그 밖은 전국 ' + ranks.total.n.toLocaleString() + '역 중 몇 번째인지이고' +
        (ranks.unranked ? ', ' + ranks.unranked + '역은 그해까지 개통한 노선으로 거점에 닿지 않아 순위 밖입니다.' : '.') : '') + '</div>';
    return h;
  }

  function asof() { return (doc && doc.updated) || ''; }   // 자료 기준일 (공유 카드 아래 띠)
  return { load, loadRanks, setRanks, rankOf, isReady, of, biggestGain, sectionHtml, fmt, setDoc, asof, year: baseYear };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = StationAccess;
