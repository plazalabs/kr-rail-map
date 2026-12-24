/* 교차 검증 F2 회귀 시험:
 *   - A1: 디에이치퍼스티어아이파크(11680-5268) 오탐 제외 해결 · 오염 가드 유지
 *   - A11: privArea > kaptMarea * 1.02 역전 오류 → avgarea 폴백
 *   - A6: 3b 자동 매칭 차수/단지 숫자 충돌(1차↔2차, 2차↔12차, 1단지↔2단지) 차단
 *   - Q1: 준공 2년 이내 신축 1~2건 예외(few_deals_new: true) · 미래 자료 금지
 *   - Q4: 거래유형 빈칸 구간(2021-11 이전) ㎡당가 ±40% 초과 이상치 제외
 *   - Q2·Q3: 화면 문구 · 추정 표식 · 기존 sw-register / y55 공유 유지
 *
 * 실행: node tests/data/regression/xreview-f2.test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..', '..');
const readJson = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const readText = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let pass = 0;
let fail = 0;
function check(name, ok, info) {
  if (ok) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (info != null ? ' — ' + info : ''));
  }
}

function runPyJson(code) {
  const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const script = [
    'import json, sys',
    `sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'data'))})`,
    'import build_ladder as BL',
    code,
  ].join('\n');
  const out = execFileSync(py, ['-c', script], { encoding: 'utf8', cwd: ROOT });
  return JSON.parse(out.trim());
}

console.log('\n[1. Python 단위 회귀: A1 · A11 · A6 · Q1 · Q4]');
{
  const res = runPyJson(`
out = {}

# A1: 디에이치퍼스티어 패턴 통과 + 오염(marea_copy, marea=0) 여전히 차단
p_firstier = BL.resolve_household_profile({
    "codeSaleNm": "혼합", "h": 6702, "h_source": "hoCnt",
    "mp4": (0, 0, 0, 0), "privArea": 570729.0, "kaptMarea": 748764.0,
}, deals_avg_area=42.9)
p_copy = BL.resolve_household_profile({
    "codeSaleNm": "혼합", "h": 3000, "h_source": "kaptdaCnt",
    "mp4": (0, 0, 0, 0), "privArea": 342031.67, "kaptMarea": 342031.66,
}, deals_avg_area=84.0)
p_nomarea = BL.resolve_household_profile({
    "codeSaleNm": "분양", "h": 1000, "h_source": "kaptdaCnt",
    "mp4": (0, 0, 0, 0), "privArea": 85000.0, "kaptMarea": 0.0,
}, deals_avg_area=40.0)
out["a1_firstier"] = {"ok": p_firstier["ok"], "source": p_firstier["source"], "flags": p_firstier["flags"]}
out["a1_copy"] = {"ok": p_copy["ok"], "source": p_copy["source"], "flags": p_copy["flags"]}
out["a1_nomarea"] = {"ok": p_nomarea["ok"], "reason": p_nomarea.get("exclude_reason")}

# A11: privArea > kaptMarea * 1.02 역전 → avgarea 폴백
p_sinbanpo = BL.resolve_household_profile({
    "codeSaleNm": "분양", "h": 843, "h_source": "hoCnt",
    "mp4": (0, 0, 0, 0), "privArea": 157718.0, "kaptMarea": 104374.0,
}, deals_avg_area=97.6)
p_songpa = BL.resolve_household_profile({
    "codeSaleNm": "혼합", "h": 1945, "h_source": "hoCnt",
    "mp4": (0, 0, 0, 0), "privArea": 273304.0, "kaptMarea": 185905.0,
}, deals_avg_area=74.5)
out["a11_sinbanpo"] = {"ok": p_sinbanpo["ok"], "source": p_sinbanpo["source"], "flags": p_sinbanpo["flags"]}
out["a11_songpa"] = {"ok": p_songpa["ok"], "source": p_songpa["source"], "flags": p_songpa["flags"]}

# A6: 3b 차수/단지 충돌 (1차↔2차, 2차↔12차, 1단지↔2단지 차단 / 한쪽만 있으면 유지)
cxs = {
    "C_1CHA": {"id": "C_1CHA", "name": "가나다래미안1차", "dong": "대치동", "sggCd": "11680", "sgg": "강남구",
               "bjd10": "1168010600", "jibun": (False, 101, 0), "doro": None, "all_doros": [], "buildYear": 2010},
    "C_2CHA": {"id": "C_2CHA", "name": "가나다래미안2차", "dong": "대치동", "sggCd": "11680", "sgg": "강남구",
               "bjd10": "1168010600", "jibun": (False, 102, 0), "doro": None, "all_doros": [], "buildYear": 2010},
    "C_ONE":  {"id": "C_ONE", "name": "목동센트럴아이파크위브1단지", "dong": "신월동", "sggCd": "11470", "sgg": "양천구",
               "bjd10": "1147010300", "jibun": (False, 301, 0), "doro": None, "all_doros": [], "buildYear": 2020},
}
basis = {
    "K_2CHA": {"kaptCode": "K_2CHA", "kaptName": "가나다래미안2차아파트", "bjdCode": "1168010600",
               "kaptAddr": "서울특별시 강남구 대치동 999 가나다래미안2차아파트", "doroJuso": "", "codeSaleNm": "분양",
               "kaptdaCnt": 500.0, "hoCnt": 500, "kaptUsedate": "20100501"},
    "K_12CHA": {"kaptCode": "K_12CHA", "kaptName": "가나다래미안12차아파트", "bjdCode": "1168010600",
                "kaptAddr": "서울특별시 강남구 대치동 998 가나다래미안12차아파트", "doroJuso": "", "codeSaleNm": "분양",
                "kaptdaCnt": 500.0, "hoCnt": 500, "kaptUsedate": "20100501"},
    "K_MOK": {"kaptCode": "K_MOK", "kaptName": "목동 센트럴 아이파크위브 아파트", "bjdCode": "1147010300",
              "kaptAddr": "서울특별시 양천구 신월동 999 목동 센트럴 아이파크위브 아파트", "doroJuso": "", "codeSaleNm": "분양",
              "kaptdaCnt": 3045.0, "hoCnt": 3045, "kaptUsedate": "20200331"},
}
mt = BL.match_kapt(cxs, basis)
out["a6"] = {
    "c1_matched": "C_1CHA" in mt,
    "c2_kapt": mt["C_2CHA"]["kapt"] if "C_2CHA" in mt else None,
    "cone_kapt": mt["C_ONE"]["kapt"] if "C_ONE" in mt else None,
    "mut_1_2": BL._norm_mutually_contains("개포래미안1차", "개포래미안2차"),
    "mut_2_12": BL._norm_mutually_contains("개포래미안2차", "개포래미안12차"),
    "mut_d1_d2": BL._norm_mutually_contains("신반포자이1단지", "신반포자이2단지"),
}

# Q1: 준공 2년 이내 신축 1건 통과(few_deals_new=True), 2년 초과 1건 제외, as_of 이후 미래 거래 제외
def mk(aptSeq, nm, bon, yr, ym, amt, gbn="중개거래"):
    return {
        "aptNm": nm, "aptSeq": aptSeq, "sggCd": "11740", "umdCd": "10600", "umdNm": "둔촌동",
        "bonbun": f"{bon:04d}", "bubun": "0000", "jibun": str(bon), "landCd": "1",
        "roadNm": "", "roadNmBonbun": "", "roadNmBubun": "", "buildYear": str(yr),
        "dealAmount": f"{amt:,}", "excluUseAr": "84.95", "floor": "10",
        "dealYear": ym[:4], "dealMonth": str(int(ym[4:])), "dealDay": "10",
        "cdealType": "", "cdealDay": "", "landLeaseholdGbn": "N",
        "dealingGbn": gbn, "slerGbn": "개인", "buyerGbn": "개인",
    }

q1_basis = {
    "K_N1": {"kaptCode": "K_N1", "kaptName": "신축1건", "bjdCode": "1174010600",
             "kaptAddr": "서울특별시 강동구 둔촌동 1 신축1건", "doroJuso": "", "codeSaleNm": "분양",
             "kaptdaCnt": 0.0, "hoCnt": 12000, "kaptMparea60": 0.0, "kaptMparea85": 0.0,
             "kaptMparea135": 0.0, "kaptMparea136": 0.0, "privArea": "960000", "kaptMarea": 1250000.0,
             "kaptUsedate": "20241127"},
    "K_OLD": {"kaptCode": "K_OLD", "kaptName": "구축2건", "bjdCode": "1174010600",
              "kaptAddr": "서울특별시 강동구 둔촌동 2 구축2건", "doroJuso": "", "codeSaleNm": "분양",
              "kaptdaCnt": 5000.0, "hoCnt": 5000, "kaptMparea60": 0.0, "kaptMparea85": 5000.0,
              "kaptMparea135": 0.0, "kaptMparea136": 0.0, "privArea": "420000", "kaptMarea": 550000.0,
              "kaptUsedate": "20230228"},
    "K_FUT": {"kaptCode": "K_FUT", "kaptName": "미래신축", "bjdCode": "1174010600",
              "kaptAddr": "서울특별시 강동구 둔촌동 3 미래신축", "doroJuso": "", "codeSaleNm": "분양",
              "kaptdaCnt": 5000.0, "hoCnt": 5000, "kaptMparea60": 0.0, "kaptMparea85": 5000.0,
              "kaptMparea135": 0.0, "kaptMparea136": 0.0, "privArea": "420000", "kaptMarea": 550000.0,
              "kaptUsedate": "20250601"},
}
q1_raw = [
    mk("11740-901", "신축1건", 1, 2024, "202511", 250000),
    mk("11740-902", "구축2건", 2, 2023, "202510", 250000),
    mk("11740-902", "구축2건", 2, 2023, "202511", 250000),
    mk("11740-903", "미래신축", 3, 2025, "202601", 300000),
]
idx_q1, _, _ = BL.build_from_data(q1_raw, q1_basis, "202501", "202609", min_deals_24m=6)
out["q1_current"] = idx_q1["base"]["current"]

# Q4: 빈칸(2021-11 이전) ±40% 초과 제외, 2021-11 이후 미제외
q4_raw = [
    mk("11740-801", "이상치테스트", 10, 2015, "202003", 100000, gbn=""),
    mk("11740-801", "이상치테스트", 10, 2015, "202004", 100000, gbn=""),
    mk("11740-801", "이상치테스트", 10, 2015, "202005", 100000, gbn=""),
    mk("11740-801", "이상치테스트", 10, 2015, "202006", 55000, gbn=""),
    mk("11740-801", "이상치테스트", 10, 2015, "202007", 145000, gbn=""),
    mk("11740-801", "이상치테스트", 10, 2015, "202203", 100000, gbn="중개거래"),
    mk("11740-801", "이상치테스트", 10, 2015, "202204", 100000, gbn="중개거래"),
    mk("11740-801", "이상치테스트", 10, 2015, "202205", 40000, gbn="중개거래"),
]
q4_kept, q4_st = BL.filter_deals(q4_raw)
out["q4"] = {
    "dropped": q4_st["blank_outlier_40pct"],
    "by_year": q4_st["blank_outlier_by_year"],
    "kept": len(q4_kept),
}

print(json.dumps(out, ensure_ascii=False))
`);

  check('A1: 디에이치퍼스티어 패턴 → privArea 폴백 통과 + priv_deal_relaxed 플래그',
    res.a1_firstier.ok && res.a1_firstier.source === 'privArea' && res.a1_firstier.flags.includes('priv_deal_relaxed'),
    JSON.stringify(res.a1_firstier));
  check('A1 안전장치: marea_copy 는 여전히 avgarea, kaptMarea=0 괴리는 여전히 제외',
    res.a1_copy.ok && res.a1_copy.source === 'avgarea' && res.a1_copy.flags.includes('privArea_marea_copy_suspect')
    && !res.a1_nomarea.ok,
    JSON.stringify({ copy: res.a1_copy, nomarea: res.a1_nomarea }));

  check('A11: privArea > kaptMarea*1.02 역전(신반포팰리스·송파시그니처 패턴) → avgarea 폴백',
    res.a11_sinbanpo.ok && res.a11_sinbanpo.source === 'avgarea' && res.a11_sinbanpo.flags.includes('privArea_marea_inverted')
    && res.a11_songpa.ok && res.a11_songpa.source === 'avgarea' && res.a11_songpa.flags.includes('privArea_marea_inverted'),
    JSON.stringify({ sinbanpo: res.a11_sinbanpo, songpa: res.a11_songpa }));

  check('A6: 3b 차수/단지 충돌 차단(1차↔2차, 2차↔12차, 1단지↔2단지) · 한쪽만 있으면 유지',
    !res.a6.c1_matched && res.a6.c2_kapt === 'K_2CHA' && res.a6.cone_kapt === 'K_MOK'
    && !res.a6.mut_1_2 && !res.a6.mut_2_12 && !res.a6.mut_d1_d2,
    JSON.stringify(res.a6));

  check('Q1: 준공 2년 이내 1건 신축 통과(few_deals_new=true) · 2년 초과·미래 거래 제외',
    Array.isArray(res.q1_current) && res.q1_current.length === 1
    && res.q1_current[0].id === '11740-901'
    && res.q1_current[0].few_deals_new === true
    && res.q1_current[0].cap_est === true,
    JSON.stringify(res.q1_current));

  check('Q4: 2021-11 이전 빈칸 ±40% 초과 2건 제외 · 2021-11 이후 미제외',
    res.q4.dropped === 2 && res.q4.by_year['2020'] === 2 && res.q4.kept === 6,
    JSON.stringify(res.q4));
}

console.log('\n[2. 빌드 산출물(data/ladder-index.json) 확인]');
{
  const idx = readJson('data/ladder-index.json');
  const cur = (idx.base && idx.base.current) || [];
  const firstierCur = cur.find(x => x.id === '11680-5268');
  const firstierCx = (idx.complexes || []).find(x => x.id === '11680-5268');
  check('디에이치퍼스티어아이파크(11680-5268)가 현재 몇분컷 55 명단에 등재되고 cap_est=true',
    !!firstierCur && firstierCur.cap_est === true
    && (!firstierCx || (firstierCx.leader55 === true && firstierCx.cap_est === true)),
    JSON.stringify({ cur: firstierCur, cx: firstierCx && { id: firstierCx.id, leader55: firstierCx.leader55, cap_est: firstierCx.cap_est } }));

  const fewNewCur = cur.filter(x => x.few_deals_new === true);
  check('Q1 신축 예외 단지(올림픽파크포레온·메이플자이) few_deals_new=true 로 현재 55에 포함',
    fewNewCur.some(x => (x.display_name || '').includes('올림픽파크포레온'))
    && fewNewCur.some(x => (x.display_name || '').includes('메이플자이')),
    JSON.stringify(fewNewCur.map(x => ({ id: x.id, name: x.display_name, rank: x.rank }))));

  const rule = (idx.basis && idx.basis.leader_rule) || '';
  check('basis.leader_rule 문구: 면적대별 세대수×실거래가 + 추정 설명 포함',
    rule.includes('면적대별 세대수×실거래가')
    && rule.includes('면적대 자료가 없는 일부 단지는 전체 전용면적×㎡당 가격으로 추정했습니다.'),
    rule);
}

console.log('\n[3. 화면 문구 · 추정 표식 · 기존 보호 항목 확인]');
{
  const html = readText('ladder.html');
  const pageJs = readText('js/ladder-page.js');

  check('ladder.html: 면적대별 세대수×실거래가 + 추정 설명 문구',
    html.includes('서울 아파트 시가총액(면적대별 세대수×실거래가) 상위 55곳')
    && html.includes('면적대 자료가 없는 일부 단지는 전체 전용면적×㎡당 가격으로 추정했습니다.'));
  check('ladder.html: 해마다 바뀐 몇분컷 55 철거 단지 안내 문구',
    html.includes('지금 남아 있는 단지 기준이에요 — 철거된 옛 재건축 단지(예: 반포주공1단지)는 빠져 있어요.'));
  check('ladder.html: sw-register.js 유지',
    html.includes('<script src="js/sw-register.js"></script>'));
  check('js/ladder-page.js: 추정 표식(cap_est) 렌더 및 y55 공유 정리 유지',
    pageJs.includes('cap_est')
    && pageJs.includes('>추정</span>')
    && pageJs.includes("u.searchParams.delete('y55')"));
}

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
