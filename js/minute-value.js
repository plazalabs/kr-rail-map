/* MinuteValue — 역 상세 [교통] 탭 맨 위 '1분의 값' 상자
 *
 * 시간 숫자는 StationAccess.of(sid) 의 강남권(gbd) 줄(now·after·year)을 그대로 쓴다.
 * 시장 금액 숫자는 data/minute-value.json 만 읽는다(화면에서 회귀·시간을 다시 계산하지 않음).
 */
'use strict';

const MinuteValue = (() => {
  const WORK_DAYS = 250;
  const GBD_TITLE = '강남·역삼·선릉·삼성·신논현·언주·선정릉 중 가장 빠른 역';

  let doc = null;
  let loadP = null;
  let failed = false;
  let styleDone = false;
  let expandedSid = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function setDoc(d) {
    if (!d || typeof d.headline !== 'number' || !d.dong || !d.dong_trim) return false;
    doc = d;
    failed = false;
    return true;
  }

  function load(url) {
    if (doc) return Promise.resolve(true);
    if (loadP) return loadP;
    loadP = fetch(url || 'data/minute-value.json')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        const ok = setDoc(d);
        if (!ok) { failed = true; loadP = null; }
        return ok;
      })
      .catch(() => {
        failed = true;
        loadP = null;
        return false;
      });
    return loadP;
  }

  function isReady() { return !!doc; }
  function isFailed() { return failed && !doc; }
  function get() { return doc; }

  // 10 미만은 소수 1자리(끝 .0 제거), 10 이상은 정수
  function fmtDays(d) {
    return d < 10
      ? (Math.round(d * 10) / 10).toFixed(1).replace(/\.0$/, '')
      : String(Math.round(d));
  }

  function calcYear(min) {
    const roundTrip = 2 * min;
    const hours = Math.round((roundTrip * WORK_DAYS) / 60);
    const days = fmtDays((roundTrip * WORK_DAYS) / 60 / 24);
    return {
      roundTrip,
      hours,
      hoursText: hours.toLocaleString('ko-KR'),
      days,
    };
  }

  function stationLabel(nameKo) {
    const s = String(nameKo || '').trim();
    if (!s) return '이 역';
    return s.endsWith('역') ? s : s + '역';
  }

  function ensureStyle() {
    if (styleDone || typeof document === 'undefined') return;
    styleDone = true;
    const st = document.createElement('style');
    st.id = 'mv-style';
    st.textContent =
      '.mv-box{margin:12px 0 0;padding:10px 12px;border:1px solid var(--border);border-radius:10px;' +
      'background:var(--surface);color:var(--text);word-break:keep-all;overflow-wrap:anywhere}' +
      '.mv-head{display:flex;align-items:center;justify-content:space-between;min-height:24px;margin-bottom:4px;gap:6px}' +
      '.mv-title{display:inline-flex;align-items:center;gap:5px;font-size:var(--fs-xs);font-weight:700;color:var(--text-2)}' +
      '.mv-q{flex:none;display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;' +
      'margin:-10px -10px -10px 4px;padding:0;border:0;border-radius:8px;background:transparent;' +
      'color:var(--muted);cursor:pointer;font-size:var(--fs-sm);font-weight:700}' +
      '.mv-q:hover{background:var(--hover);color:var(--text)}' +
      '.mv-q[aria-expanded="true"]{color:var(--accent)}' +
      '.mv-q:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}' +
      '.mv-main{margin:0;font-size:var(--fs-sm);line-height:1.45;color:var(--text)}' +
      '.mv-gain{margin:4px 0 0;font-size:var(--fs-sm);line-height:1.45;color:var(--text-2)}' +
      '.mv-gbd{text-decoration:underline dotted;text-underline-offset:2px}' +
      '.mv-num{font-variant-numeric:tabular-nums}' +
      '.mv-big{font-size:var(--fs-md);font-weight:700;font-variant-numeric:tabular-nums;color:var(--text)}' +
      '.mv-gain .mv-big{color:var(--accent)}' +
      '.mv-note{margin:5px 0 0;font-size:var(--fs-xs);line-height:1.4;color:var(--muted)}' +
      '.mv-share{display:inline-flex;align-items:center;min-height:44px;margin-top:8px;padding:0 12px;' +
      'border:1px solid var(--border);border-radius:8px;background:var(--btn-bg);color:var(--accent);' +
      'font:inherit;font-size:var(--fs-sm);font-weight:600;cursor:pointer}' +
      '.mv-share:hover{background:var(--hover)}' +
      '.mv-share:focus-visible{outline:2px solid var(--accent);outline-offset:2px}' +
      '.mv-detail{margin-top:8px;padding-top:8px;border-top:1px dashed var(--border);' +
      'font-size:var(--fs-xs);line-height:1.5;color:var(--text-2)}' +
      '.mv-detail[hidden]{display:none}' +
      '.mv-detail p{margin:0}' +
      '.mv-detail p+p{margin-top:4px}' +
      '.mv-d-main{color:var(--text)}' +
      '.mv-d-meta,.mv-d-caveat,.mv-d-load{color:var(--muted)}';
    document.head.appendChild(st);
  }

  // 문장이 '서울에서 …'로 시작해 서울 밖 역에도 그대로 맞다 — 역마다 서울 여부를 가리지 않는다(근사 경계는 틀릴 수 있어 뺌, v340 클로드)
  function detailHtml() {
    if (!doc) {
      return '<p class="mv-d-load">' + (failed ? '근거 자료를 불러오지 못했습니다.' : '불러오는 중…') + '</p>';
    }
    const headline = doc.headline;
    const high = Math.round(-doc.dong.slope);
    const n = doc.dong_trim.n;
    const r = doc.dong_trim.r;
    const updated = (doc.price_basis && doc.price_basis.updated) || '';
    return '<p class="mv-d-main">' +
      '시장이 매긴 1분: 서울에서 강남권까지 1분 가까운 동네는 평당 평균 약 <b class="mv-num">' + esc(headline) + '만원</b> 더 비쌉니다.</p>' +
      '<p class="mv-d-meta">서울 법정동 <span class="mv-num">' + esc(n) + '곳</span> 관측 · ' + esc(updated) +
      ' 실거래 기준 · 계산 방법에 따라 약 <span class="mv-num">' + esc(headline) + '~' + esc(high) + '만원</span> · 상관 <span class="mv-num">' + esc(r) + '</span></p>' +
      '<p class="mv-d-caveat">관측된 평균이며, 이 역 값이 오른다는 뜻이 아닙니다. 학군·한강·연식 같은 다른 이유도 섞여 있습니다.</p>';
  }

  function sectionHtml(sid, nameKo, feature) {
    if (typeof StationAccess === 'undefined' || !StationAccess.isReady || !StationAccess.isReady()) return '';
    const acc = StationAccess.of(sid);
    if (!acc || !Array.isArray(acc.rows)) return '';
    const gbd = acc.rows.find(r => r.id === 'gbd');
    if (!gbd || (gbd.now == null && gbd.after == null)) return '';

    ensureStyle();

    const N = gbd.now;
    const A = gbd.after;
    const Y = acc.year;
    const stName = stationLabel(nameKo);
    const gbdSpan = '<span class="mv-gbd" title="' + esc(GBD_TITLE) + '">강남권</span>';
    const safeId = 'mv-detail-' + String(sid || 'st').replace(/[^a-zA-Z0-9_-]/g, '');
    const isOpen = expandedSid !== null && expandedSid === sid;

    const clockIcon = typeof Icons !== 'undefined' && Icons.svg ? Icons.svg('clock') : '';
    const helpIcon = typeof Icons !== 'undefined' && Icons.svg ? Icons.svg('help') : '?';

    let bodyHtml = '';
    if (N === 0) {
      bodyHtml = '<p class="mv-main">' + esc(stName) + '은 ' + gbdSpan + ' 안 역이에요.</p>';
    } else if (N == null && A != null) {
      const yrPart = Y ? esc(Y) + '년까지 개통 가정 시 ' : '개통 가정 시 ';
      if (A === 0) {
        bodyHtml = '<p class="mv-main">지금은 철도로 ' + gbdSpan + '에 못 가요 · ' + yrPart + '강남권 안 역이에요.</p>';
      } else {
        const cA = calcYear(A);
        bodyHtml = '<p class="mv-main">지금은 철도로 ' + gbdSpan + '에 못 가요 · ' + yrPart +
          '<span class="mv-num">' + esc(A) + '분</span>.</p>' +
          '<p class="mv-gain">개통 뒤 하루 왕복 <span class="mv-num">' + esc(cA.roundTrip) + '분</span> = 1년(출근 ' + WORK_DAYS + '일) ' +
          '<span class="mv-num">' + esc(cA.hoursText) + '시간</span> = <strong class="mv-big">' + esc(cA.days) + '일</strong>을 지하철에서.</p>' +
          '<p class="mv-note">역~역 추정 · 처음 열차 기다림·걷는 시간 제외 · 출근 ' + WORK_DAYS + '일 기준</p>';
      }
    } else {
      const cN = calcYear(N);
      bodyHtml = '<p class="mv-main">' + esc(stName) + ' → ' + gbdSpan + ' <span class="mv-num">' + esc(N) + '분</span>. ' +
        '하루 왕복 <span class="mv-num">' + esc(cN.roundTrip) + '분</span> = 1년(출근 ' + WORK_DAYS + '일) ' +
        '<span class="mv-num">' + esc(cN.hoursText) + '시간</span> = <strong class="mv-big">' + esc(cN.days) + '일</strong>을 지하철에서.</p>';
      if (A != null && A < N) {
        const saved = fmtDays(((N - A) * 2 * WORK_DAYS) / 60 / 24);
        const yrPart = Y ? esc(Y) + '년까지 개통 가정 시 ' : '개통 가정 시 ';
        bodyHtml += '<p class="mv-gain">' + yrPart + '<span class="mv-num">' + esc(A) + '분</span> → 1년 ' +
          '<strong class="mv-big">' + esc(saved) + '일</strong> 되찾음.</p>';
      }
      bodyHtml += '<p class="mv-note">역~역 추정 · 처음 열차 기다림·걷는 시간 제외 · 출근 ' + WORK_DAYS + '일 기준</p>';
      if (typeof N === 'number' && N > 0 && typeof StationShareImage !== 'undefined' && StationShareImage.saveMinute) {
        bodyHtml += '<button type="button" class="mv-share" data-mv-name="' + esc(nameKo || '') + '">1분의 값 카드로 공유 →</button>';
      }
    }

    return '<section class="mv-box" data-minute-value aria-label="1분의 값">' +
      '<div class="mv-head">' +
      '<div class="mv-title">' + clockIcon + '<span>1분의 값</span></div>' +
      '<button type="button" class="mv-q" aria-expanded="' + (isOpen ? 'true' : 'false') + '"' +
      ' aria-controls="' + esc(safeId) + '" aria-label="1분의 값 근거" title="1분의 값 근거">' + helpIcon + '</button>' +
      '</div>' +
      bodyHtml +
      '<div class="mv-detail" id="' + esc(safeId) + '"' + (isOpen ? '' : ' hidden') + '>' +
      detailHtml() +
      '</div></section>';
  }

  function cardInfo(sid, nameKo) {
    if (!sid || !doc) return null;
    if (typeof StationAccess === 'undefined' || !StationAccess.isReady || !StationAccess.isReady()) return null;
    const acc = StationAccess.of(sid);
    if (!acc || !Array.isArray(acc.rows)) return null;
    const gbd = acc.rows.find(r => r.id === 'gbd');
    if (!gbd || typeof gbd.now !== 'number' || gbd.now <= 0) return null;
    return {
      name: String(nameKo || '').trim(),
      now: gbd.now,
      after: gbd.after != null ? gbd.after : null,
      year: acc.year != null ? acc.year : null,
      headline: doc.headline,
      n: doc.dong_trim.n,
      basis: (doc.price_basis && doc.price_basis.updated) || '',
      asof: StationAccess.asof ? StationAccess.asof() : '',
      q: 'st=' + encodeURIComponent(sid),
    };
  }

  function bind(root, sid, nameKo) {
    if (!root) return;
    if (expandedSid !== sid) expandedSid = null;
    const btn = root.querySelector('[data-minute-value] .mv-q');
    if (btn) {
      const ctrlId = btn.getAttribute('aria-controls');
      const detail = ctrlId ? root.querySelector('#' + ctrlId) : root.querySelector('[data-minute-value] .mv-detail');
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', next ? 'true' : 'false');
        if (detail) detail.hidden = !next;
        expandedSid = next ? sid : null;
      });
    }
    const shareBtn = root.querySelector('[data-minute-value] .mv-share');
    if (shareBtn) {
      shareBtn.addEventListener('click', () => {
        if (typeof StationShareImage === 'undefined' || !StationShareImage.saveMinute) return;
        const stName = nameKo || shareBtn.getAttribute('data-mv-name') || '';
        const run = () => {
          const info = cardInfo(sid, stName);
          if (!info) {
            if (typeof UI !== 'undefined' && UI.setStatus) UI.setStatus('1분의 값 자료를 불러오지 못했습니다.');
            return;
          }
          StationShareImage.saveMinute(info).then(msg => {
            if (!msg) return;
            if (typeof UI !== 'undefined' && UI.setStatus) UI.setStatus(msg);
            shareBtn.textContent = msg + ' — 다시 공유 →';
          });
        };
        if (!doc) load().then(run);
        else run();
      });
    }
  }

  function resetOpen() {
    expandedSid = null;
  }

  return {
    load,
    setDoc,
    isReady,
    isFailed,
    get,
    fmtDays,
    calcYear,
    cardInfo,
    sectionHtml,
    bind,
    resetOpen,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MinuteValue;
