"""서울 아파트 계보(국평 80~86㎡) 데이터 빌드 스크립트.

원자료(읽기 전용):
  - data/_rtms_dev/{lawd}_{YYYYMM}.json  (국토부 상세 실거래 원본 항목 배열)
  - data/_kapt/basis_v2.json             (K-apt 기본정보 원본 dict)

출력:
  - data/ladder-index.json               (서울 등재 단지 요약·서울 시총 50 기준·현재값·역사 범위)
  - data/ladder-series-seoul.json        (분기별 기준·단지 시계열 [[중위, 건수/참여단지수] | null])
  - data/_ladder_report.md               (거르기·매칭률·표본 50건·N 민감도·서울 시총 50 보고서)

사용:
  python data/build_ladder.py --selftest
  python data/build_ladder.py
  python data/build_ladder.py --n 6 --from 201601 --to 202609
"""
import argparse
import collections
import datetime
import difflib
import fractions
import json
import pathlib
import re
import statistics
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
RTMS_DEV_DIR = DATA_DIR / "_rtms_dev"
BASIS_V2_PATH = DATA_DIR / "_kapt" / "basis_v2.json"
OUT_INDEX = DATA_DIR / "ladder-index.json"
OUT_SERIES = DATA_DIR / "ladder-series-seoul.json"
OUT_REPORT = DATA_DIR / "_ladder_report.md"

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import fetch_rtms as RTMS  # noqa: E402

SEOUL_LAWDS = sorted(RTMS.SGG.values())
SEOUL_LAWD_SET = set(SEOUL_LAWDS)

AREA_MIN = 80.0
AREA_MAX = 86.0
MIN_HOUSEHOLDS = 350
DEFAULT_MIN_DEALS_24M = 6
DEFAULT_STEP_PP = 5
RANGE_MIN_QUARTERS = 16
RANGE_MIN_SPAN_YEARS = 5.0
LEADER_SIZE = 50
LEADER_MIN_YEAR_DEALS = 3
LEADER_MIN_QUARTER_DEALS = 2
LEADER_MIN_PARTICIPANTS = 25
# 분기 기준값은 명단의 1/3(17곳) 이상 거래되면 계산 — 2021~22 거래 절벽 분기 대비(12-04 실측: 1/2 이면 2022 빈 분기 2, 1/3 이면 1)
LEADER_MIN_Q_PARTICIPANTS = 17
BASE_LABEL = "서울 시총 50"

GENERIC_APT_NAMES = (
    "한신", "현대", "대림", "벽산", "우성", "주공", "삼성", "쌍용", "대우", "동아",
    "신동아", "한양", "극동", "두산", "롯데캐슬", "래미안", "삼익", "미성", "청구",
    "건영", "경남", "라이프", "럭키", "코오롱", "동부", "풍림", "성원", "금호", "한진",
)

_RE_WS = re.compile(r"[\s\u00a0]+")
_RE_HYPHEN_DIGITS = re.compile(r"(\d)\s*-\s*(\d)")
_RE_STANDALONE_JIBUN = re.compile(r"^(산)?\s*(\d+)(?:-(\d*))?(?:번지)?$")
_RE_JIBUN_TOK = re.compile(r"^(산)?(\d+)(?:-(\d*))?(?:번지|외|,)?$")
_RE_DONG_GA = re.compile(r"^\d+가$")
_RE_BLDG_NO = re.compile(r"^(\d+)(?:-(\d+))?(?:,)?$")
_RE_PAREN_TAIL = re.compile(r"\([^)]*\)\s*$")
_RE_PAREN_JIBUN = re.compile(r"\(\s*(?:산\s*)?\d+(?:-\d*)?\s*\)")
_RE_PAREN_DANJI = re.compile(r"\((\d+(?:단지|차))\)")
_RE_E_PYEONHAN = re.compile(r"e-?편한", re.IGNORECASE)
_RE_RTMS_FILE = re.compile(r"^(\d{5})_(\d{6})\.json$")
_RE_TRAILING_APT = re.compile(r"\s*아파트$")
_RE_DONG_STEM_TAIL = re.compile(r"(?:동(?:\d+가)?|\d+가)$")
_DONG_ITEM = r"(?:\d+[a-z]?|[a-z가나다라마바사아자차카타파하])"
_RE_PAREN_DONG_LIST = re.compile(
    r"\(\s*(?:" + _DONG_ITEM + r"\s*동?\s*[~,\-·]\s*)+" + _DONG_ITEM + r"\s*동\s*\)"
)
_RE_BARE_DONG_LIST = re.compile(
    r"(?:^|(?<=[\s(\-·가-힣a-z]))"
    r"(?:(?:\d+\s*동\s*[~,\-·]\s*)+\d+\s*동|(?:\d+\s*[~,]\s*)+\d+\s*동)"
    r"(?=$|[\s()\-·])"
)
_RE_GENERIC_NAME = re.compile(
    r"^(?:" + "|".join(sorted(GENERIC_APT_NAMES, key=len, reverse=True)) + r")"
    r"(?:\s*[\(\[]?\s*\d+(?:[,.\-·]\d+)*\s*(?:차|단지)?\s*[\)\]]?)*$"
)


# ---------------------------------------------------------------- 입출력 유틸

def safe_load_json(path, retries=1, delay=0.5):
    """JSON 파일을 읽는다. 동시 쓰기로 깨진 경우 retries 회 다시 시도한다.

    반환: (data, err_code). err_code 는 None | "missing" | "read_error".
    """
    p = pathlib.Path(path)
    if not p.exists():
        return None, "missing"
    for attempt in range(retries + 1):
        try:
            text = p.read_text("utf-8")
            return json.loads(text), None
        except (json.JSONDecodeError, OSError, UnicodeDecodeError):
            if attempt < retries:
                time.sleep(delay)
                continue
            return None, "read_error"
    return None, "read_error"


def shift_ym(ym, delta_months):
    """YYYYMM 을 delta_months 개월 이동한다."""
    y, m = int(ym[:4]), int(ym[4:6])
    total = y * 12 + (m - 1) + delta_months
    return f"{total // 12:04d}{total % 12 + 1:02d}"


def ym_to_quarter(year, month):
    """(year, month) → 'YYYYQq'."""
    q = (int(month) - 1) // 3 + 1
    return f"{int(year):04d}Q{q}"


def quarter_to_index(q_label):
    """'YYYYQq' → 연속 정수 인덱스."""
    return int(q_label[:4]) * 4 + (int(q_label[5]) - 1)


def quarter_list(start_ym, end_ym):
    """start_ym 분기 ~ end_ym 분기까지 빠짐없이 나열한다."""
    sq = ym_to_quarter(int(start_ym[:4]), int(start_ym[4:6]))
    eq = ym_to_quarter(int(end_ym[:4]), int(end_ym[4:6]))
    si = quarter_to_index(sq)
    ei = quarter_to_index(eq)
    out = []
    for idx in range(si, ei + 1):
        y, q0 = divmod(idx, 4)
        out.append(f"{y:04d}Q{q0 + 1}")
    return out


# ---------------------------------------------------------------- 파싱·정규화

def is_gukpyeong(area):
    """국평 전용면적 구간: 80.0 <= area < 86.0."""
    if area is None:
        return False
    return AREA_MIN <= area < AREA_MAX


def parse_jibun(text):
    """지번 문자열 또는 kaptAddr 에서 (is_san, bonbun, bubun) 을 추출한다.

    지원 예:
      '73-' → (False, 73, 0)
      '73-1' → (False, 73, 1)
      '산 12-3' → (True, 12, 3)
      '서울특별시 종로구 내수동 73- 경희궁의아침4단지' → (False, 73, 0)
      '서울특별시 성북구 보문동1가 196-11 보문센트럴아이파크아파트' → (False, 196, 11)
      '서울특별시 중랑구 망우동  신내역 힐데스하임아파트' → None
    """
    if not text:
        return None
    s = _RE_HYPHEN_DIGITS.sub(r"\1-\2", str(text).strip())
    if not s:
        return None

    m = _RE_STANDALONE_JIBUN.match(s)
    if m:
        bon = int(m.group(2))
        if bon <= 0:
            return None
        bu = int(m.group(3)) if m.group(3) else 0
        return (bool(m.group(1)), bon, bu)

    tokens = s.split()
    if len(tokens) < 3:
        return None

    # 앞쪽 행정구역(시도 · 시군구 · 법정동/가/읍/면/리)을 건너뛴다.
    idx = 0
    if idx < len(tokens) and (
        tokens[idx].endswith(("시", "도")) or tokens[idx] in ("서울", "경기", "인천")
    ):
        idx += 1
    if idx < len(tokens) and tokens[idx].endswith(("구", "군", "시")):
        is_si = tokens[idx].endswith("시")
        idx += 1
        if is_si and idx < len(tokens) and tokens[idx].endswith("구"):
            idx += 1
    if idx < len(tokens) and tokens[idx].endswith(("동", "가", "읍", "면", "리")):
        idx += 1
        if idx < len(tokens) and (
            _RE_DONG_GA.match(tokens[idx]) or tokens[idx].endswith("리")
        ):
            idx += 1
    elif (
        idx + 1 < len(tokens)
        and tokens[idx].endswith("로")
        and _RE_DONG_GA.match(tokens[idx + 1])
    ):
        idx += 2

    if idx >= len(tokens):
        return None

    tok = tokens[idx]
    if tok == "산" and idx + 1 < len(tokens):
        m2 = _RE_JIBUN_TOK.match(tokens[idx + 1])
        if m2 and not m2.group(1):
            bon = int(m2.group(2))
            if bon <= 0:
                return None
            bu = int(m2.group(3)) if m2.group(3) else 0
            return (True, bon, bu)
        return None

    m2 = _RE_JIBUN_TOK.match(tok)
    if m2:
        bon = int(m2.group(2))
        if bon <= 0:
            return None
        bu = int(m2.group(3)) if m2.group(3) else 0
        return (bool(m2.group(1)), bon, bu)
    return None


def format_jibun(jibun_tuple):
    """(is_san, bon, bu) → 사람이 읽는 지번 문자열."""
    if not jibun_tuple:
        return ""
    is_san, bon, bu = jibun_tuple
    prefix = "산" if is_san else ""
    return f"{prefix}{bon}-{bu}" if bu else f"{prefix}{bon}"


def parse_doro(doro_juso):
    """K-apt 도로명주소에서 (도로명, 건물본번, 건물부번) 을 추출한다.

    '서울특별시 성북구 보문동1가 고려대로6길 8' 처럼 중간에 동/가가 끼어도 처리한다.
    """
    if not doro_juso:
        return None
    s = _RE_PAREN_TAIL.sub("", str(doro_juso).strip())
    s = _RE_HYPHEN_DIGITS.sub(r"\1-\2", s)
    tokens = s.split()
    if len(tokens) < 2:
        return None

    # 시도·시군구 뒤에서 도로명('로'/'길'/'거리') + 건물번호 쌍을 찾는다.
    start = 0
    if start < len(tokens) and (
        tokens[start].endswith(("시", "도")) or tokens[start] in ("서울", "경기", "인천")
    ):
        start += 1
    if start < len(tokens) and tokens[start].endswith(("구", "군", "시")):
        is_si = tokens[start].endswith("시")
        start += 1
        if is_si and start < len(tokens) and tokens[start].endswith("구"):
            start += 1

    for i in range(start, len(tokens) - 1):
        t = tokens[i]
        if not t.endswith(("로", "길", "거리")):
            continue
        # '새문안로 3길 23' 처럼 로/길이 띄어 적힌 예외 처리
        road = t
        nxt = i + 1
        if t.endswith("로") and nxt + 1 < len(tokens) and tokens[nxt].endswith("길"):
            road = t + tokens[nxt]
            nxt += 1
        if nxt < len(tokens) and tokens[nxt] == "지하" and nxt + 1 < len(tokens):
            nxt += 1
        if nxt >= len(tokens):
            continue
        m = _RE_BLDG_NO.match(tokens[nxt])
        if m:
            bon = int(m.group(1))
            if bon <= 0:
                continue
            bu = int(m.group(2)) if m.group(2) else 0
            return (_RE_WS.sub("", road), bon, bu)
    return None


def norm_name_ladder(name):
    """계보 매칭용 단지명 정규화.

    규칙: 공백 · '아파트' · 괄호 안 지번 · 'e-편한'='e편한'='이편한' 만 정리.
    '2단지' · '3차' 같은 단지·차수 숫자는 보존한다.
    """
    s = str(name or "").strip().lower()
    if not s:
        return ""
    stripped = _RE_PAREN_JIBUN.sub("", s)
    if stripped.strip():
        s = stripped
    s = _RE_WS.sub("", s)
    s = _RE_PAREN_DANJI.sub(r"\1", s)
    s = _RE_E_PYEONHAN.sub("이편한", s)
    s = s.replace("아파트", "")
    return s


def parse_dong_from_addr(addr):
    """kaptAddr 문자열에서 법정동/가 토큰을 추출한다."""
    if not addr:
        return ""
    tokens = str(addr).strip().split()
    idx = 0
    if idx < len(tokens) and (
        tokens[idx].endswith(("시", "도")) or tokens[idx] in ("서울", "경기", "인천")
    ):
        idx += 1
    if idx < len(tokens) and tokens[idx].endswith(("구", "군", "시")):
        is_si = tokens[idx].endswith("시")
        idx += 1
        if is_si and idx < len(tokens) and tokens[idx].endswith("구"):
            idx += 1
    if idx < len(tokens) and tokens[idx].endswith(("동", "가", "읍", "면", "리")):
        dong = tokens[idx]
        if idx + 1 < len(tokens) and _RE_DONG_GA.match(tokens[idx + 1]):
            dong += tokens[idx + 1]
        return dong
    if (
        idx + 1 < len(tokens)
        and tokens[idx].endswith("로")
        and _RE_DONG_GA.match(tokens[idx + 1])
    ):
        return tokens[idx] + tokens[idx + 1]
    return ""


def _strip_dong_prefix_3b(norm_str, dong_name):
    """3b 정규화용: 법정동 전체('신림동', '보문동1가', '목동') 또는 2글자↑ 어간 접두어를 제거한다."""
    if not norm_str or not dong_name:
        return norm_str
    d = _RE_WS.sub("", str(dong_name).strip()).lower()
    if not d:
        return norm_str
    stem = _RE_DONG_STEM_TAIL.sub("", d)
    prefixes = [d]
    if stem and len(stem) >= 2:
        if stem + "동" not in prefixes:
            prefixes.append(stem + "동")
        if stem not in prefixes:
            prefixes.append(stem)
    prefixes.sort(key=len, reverse=True)
    for pref in prefixes:
        if norm_str.startswith(pref) and len(norm_str) > len(pref):
            return norm_str[len(pref):]
    return norm_str


def norm_name_3b(name, dong_name=""):
    """3b(이름 포함) 및 같은 지번 보강용 정규화.

    괄호 안 지번 · '(…동~…동)' 같은 동 나열 괄호 · '아파트' · 'N동,N동' 나열 ·
    공백 · 동 접두어를 제거하고 'e-편한'='e편한'='이편한' 으로 통일한다.
    """
    s = str(name or "").strip().lower()
    if not s:
        return ""
    stripped = _RE_PAREN_JIBUN.sub("", s)
    if stripped.strip():
        s = stripped
    s = _RE_PAREN_DONG_LIST.sub("", s)
    s = s.replace("아파트", "")
    s = _RE_BARE_DONG_LIST.sub("", s)
    s = _RE_WS.sub("", s)
    s = _RE_PAREN_DANJI.sub(r"\1", s)
    s = _RE_E_PYEONHAN.sub("이편한", s)
    s = _strip_dong_prefix_3b(s, dong_name)
    return s


def _norm_mutually_contains(a, b):
    """두 정규화 문자열이 서로 포함 관계인지 확인한다(숫자 끝이 다른 숫자 접두어로 잘리는 오탐 방어)."""
    if not a or not b:
        return False
    short, long_s = (a, b) if len(a) <= len(b) else (b, a)
    if short[-1].isdigit():
        return bool(re.search(re.escape(short) + r"(?!\d)", long_s))
    return short in long_s


def format_match_tier(m):
    """매칭 단계 정수를 보고서 표기 문자열로 변환한다."""
    if m == 4:
        return "3b단"
    return f"{m}단"


def parse_year(val):
    """4자리 연도 문자열/숫자 → int (1950~2100). 아니면 None."""
    s = str(val or "").strip()
    if len(s) >= 4 and s[:4].isdigit():
        y = int(s[:4])
        if 1950 <= y <= 2100:
            return y
    return None


def rtms_jibun_tuple(raw):
    """상세 실거래 항목에서 (is_san, bon, bu) 를 만든다."""
    land_cd = str(raw.get("landCd") or "").strip()
    jibun_s = str(raw.get("jibun") or "").strip()
    bon_s = str(raw.get("bonbun") or "").strip()
    bu_s = str(raw.get("bubun") or "").strip()
    if bon_s.isdigit():
        bon = int(bon_s)
        if bon > 0:
            bu = int(bu_s) if bu_s.isdigit() else 0
            is_san = (land_cd == "2") or jibun_s.startswith("산")
            return (is_san, bon, bu)
    return parse_jibun(jibun_s)


def rtms_doro_tuple(raw):
    """상세 실거래 항목에서 (도로명, 건물본번, 건물부번) 을 만든다."""
    road = _RE_WS.sub("", str(raw.get("roadNm") or "").strip())
    if not road:
        return None
    bon_v = RTMS.num(raw.get("roadNmBonbun"))
    if bon_v is None or int(bon_v) <= 0:
        return None
    bu_v = RTMS.num(raw.get("roadNmBubun"))
    bu = int(bu_v) if (bu_v is not None and int(bu_v) > 0) else 0
    return (road, int(bon_v), bu)


def rtms_bjd10(raw, fallback_lawd=""):
    """상세 실거래 항목에서 10자리 법정동코드를 만든다."""
    sgg = str(raw.get("sggCd") or fallback_lawd or "").strip()
    umd = str(raw.get("umdCd") or "").strip()
    if len(sgg) == 5 and sgg.isdigit() and umd.isdigit():
        return sgg + umd.zfill(5)
    return ""


# ---------------------------------------------------------------- 1. 거래 거르기

def filter_deals(raw_items):
    """상세 실거래 원본 항목을 5단계 순서대로 거르고, 단계별 빠진 건수를 센다.

    순서:
      1. 해제 (cdealType == 'O' 또는 cdealDay 있음)
      2. 토지임대부 (landLeaseholdGbn == 'Y' 또는 이름에 '토지임대부')
      3. 직거래 (dealingGbn == '직거래', 빈칸 통과)
      4. 공공기관 매도·매수 (빈칸 통과)
      5. 같은 날·같은 단지 법인 3건↑ 일괄

    반환: (kept_records, stats_dict)
    """
    stats = {
        "total_raw": len(raw_items),
        "cancelled": 0,
        "land_leasehold": 0,
        "direct_deal": 0,
        "public_entity": 0,
        "corp_bulk": 0,
        "invalid": 0,
        "kept_all": 0,
        "kept_gukpyeong": 0,
    }

    stage4 = []
    corp_day_counts = collections.Counter()

    for raw in raw_items:
        # 1) 계약 해제
        cdeal_type = str(raw.get("cdealType") or "").strip().upper()
        cdeal_day = str(raw.get("cdealDay") or "").strip()
        if cdeal_type == "O" or bool(cdeal_day):
            stats["cancelled"] += 1
            continue

        # 2) 토지임대부
        apt_nm = str(raw.get("aptNm") or "").strip()
        land_lease = str(raw.get("landLeaseholdGbn") or "").strip().upper()
        if land_lease == "Y" or "토지임대부" in apt_nm:
            stats["land_leasehold"] += 1
            continue

        # 3) 직거래 (빈칸 통과)
        dealing_gbn = str(raw.get("dealingGbn") or "").strip()
        if dealing_gbn == "직거래":
            stats["direct_deal"] += 1
            continue

        # 4) 공공기관 매도·매수 (빈칸 통과)
        sler_gbn = str(raw.get("slerGbn") or "").strip()
        buyer_gbn = str(raw.get("buyerGbn") or "").strip()
        if sler_gbn == "공공기관" or buyer_gbn == "공공기관":
            stats["public_entity"] += 1
            continue

        price_v = RTMS.num(raw.get("dealAmount"))
        area_v = RTMS.num(raw.get("excluUseAr"))
        year_v = RTMS.num(raw.get("dealYear"))
        month_v = RTMS.num(raw.get("dealMonth"))
        day_v = RTMS.num(raw.get("dealDay"))
        if (
            price_v is None or price_v <= 0
            or area_v is None or area_v <= 0
            or year_v is None or month_v is None
        ):
            stats["invalid"] += 1
            continue

        y = int(year_v)
        m = int(month_v)
        d = int(day_v) if day_v is not None else 0
        sgg_cd = str(raw.get("sggCd") or raw.get("_lawd") or "").strip()
        bjd10 = rtms_bjd10(raw, fallback_lawd=sgg_cd)
        jibun_t = rtms_jibun_tuple(raw)
        doro_t = rtms_doro_tuple(raw)
        apt_seq = str(raw.get("aptSeq") or "").strip()
        if not apt_seq:
            apt_seq = f"{bjd10}:{format_jibun(jibun_t)}" if (bjd10 and jibun_t) else ""
        if not apt_seq:
            stats["invalid"] += 1
            continue

        is_corp = (sler_gbn == "법인") or (buyer_gbn == "법인")
        if is_corp:
            corp_day_counts[(apt_seq, y, m, d)] += 1

        stage4.append({
            "id": apt_seq,
            "name": apt_nm,
            "umd": str(raw.get("umdNm") or "").strip(),
            "sggCd": sgg_cd[:5],
            "bjd10": bjd10,
            "jibun": jibun_t,
            "doro": doro_t,
            "buildYear": parse_year(raw.get("buildYear")),
            "price": int(round(price_v)),
            "area": float(area_v),
            "year": y,
            "month": m,
            "day": d,
            "ym": f"{y:04d}{m:02d}",
            "dealingGbn": dealing_gbn,
            "is_corp": is_corp,
        })

    # 5) 같은 날·같은 단지 법인 3건↑ 일괄거래 제외
    kept = []
    for rec in stage4:
        if rec["is_corp"] and corp_day_counts[(rec["id"], rec["year"], rec["month"], rec["day"])] >= 3:
            stats["corp_bulk"] += 1
            continue
        kept.append(rec)

    stats["kept_all"] = len(kept)
    stats["kept_gukpyeong"] = sum(1 for r in kept if is_gukpyeong(r["area"]))
    return kept, stats


def count_extreme_outliers_diag(gukpyeong_recs):
    """참고 진단용: 단지×연도 5건↑ 중 중위값 대비 ±40% 벗어난 건수(제외하지 않음)."""
    by_cy = collections.defaultdict(list)
    for r in gukpyeong_recs:
        by_cy[(r["id"], r["year"])].append(r)
    total_extreme = 0
    blank_dealing_extreme = 0
    for recs in by_cy.values():
        if len(recs) < 5:
            continue
        med = statistics.median([r["price"] for r in recs])
        if med <= 0:
            continue
        lo = med * 0.60
        hi = med * 1.40
        for r in recs:
            if r["price"] < lo or r["price"] > hi:
                total_extreme += 1
                if not r["dealingGbn"]:
                    blank_dealing_extreme += 1
    return total_extreme, blank_dealing_extreme


# ---------------------------------------------------------------- 2. 단지 요약

def build_complex_meta(kept_recs):
    """단지(aptSeq)별 표시 정보를 가장 최근 거래 기준으로 모은다."""
    meta = {}
    doros_by_id = collections.defaultdict(set)
    for r in kept_recs:
        cid = r["id"]
        if r["doro"] and r["sggCd"]:
            doros_by_id[cid].add((r["sggCd"], r["doro"][0], r["doro"][1], r["doro"][2]))
        ymd = (r["year"], r["month"], r["day"])
        cur = meta.get(cid)
        if cur is None:
            meta[cid] = {
                "id": cid,
                "name": r["name"],
                "dong": r["umd"],
                "sggCd": r["sggCd"],
                "sgg": RTMS.SGG_NAME.get(r["sggCd"], ""),
                "bjd10": r["bjd10"],
                "jibun": r["jibun"],
                "doro": r["doro"],
                "buildYear": r["buildYear"],
                "_ymd": ymd,
            }
        elif ymd >= cur["_ymd"]:
            meta[cid] = {
                "id": cid,
                "name": r["name"] or cur["name"],
                "dong": r["umd"] or cur["dong"],
                "sggCd": r["sggCd"] or cur["sggCd"],
                "sgg": RTMS.SGG_NAME.get(r["sggCd"] or cur["sggCd"], ""),
                "bjd10": r["bjd10"] or cur["bjd10"],
                "jibun": r["jibun"] or cur["jibun"],
                "doro": r["doro"] or cur["doro"],
                "buildYear": r["buildYear"] or cur["buildYear"],
                "_ymd": ymd,
            }
        else:
            if not cur["bjd10"] and r["bjd10"]:
                cur["bjd10"] = r["bjd10"]
            if not cur["jibun"] and r["jibun"]:
                cur["jibun"] = r["jibun"]
            if not cur["doro"] and r["doro"]:
                cur["doro"] = r["doro"]
            if cur["buildYear"] is None and r["buildYear"] is not None:
                cur["buildYear"] = r["buildYear"]
    for cid, cx in meta.items():
        cx["all_doros"] = sorted(doros_by_id.get(cid, ()))
    return meta


# ---------------------------------------------------------------- 3. K-apt 매칭

def prepare_kapt_records(basis_v2):
    """basis_v2.json 원본 dict → 매칭용 K-apt 레코드 리스트."""
    out = []
    for code, row in basis_v2.items():
        if not isinstance(row, dict):
            continue
        kapt_code = str(row.get("kaptCode") or "").strip()
        if not kapt_code:
            continue
        kapt_name = str(row.get("kaptName") or "").strip()
        bjd10 = str(row.get("bjdCode") or "").strip()
        kapt_addr = str(row.get("kaptAddr") or "").strip()
        doro_juso = str(row.get("doroJuso") or "").strip()
        code_sale = str(row.get("codeSaleNm") or "").strip()
        dong = parse_dong_from_addr(kapt_addr)

        da = RTMS.num(row.get("kaptdaCnt"))
        ho = RTMS.num(row.get("hoCnt"))
        if da is not None and da > 0:
            households = int(round(da))
        elif ho is not None and ho > 0:
            households = int(round(ho))
        else:
            households = None

        out.append({
            "kaptCode": kapt_code,
            "kaptName": kapt_name,
            "normName": norm_name_ladder(kapt_name),
            "norm3b": norm_name_3b(kapt_name, dong),
            "dong": dong,
            "codeSaleNm": code_sale,
            "bjd10": bjd10 if len(bjd10) == 10 else "",
            "sgg5": bjd10[:5] if len(bjd10) >= 5 else "",
            "jibun": parse_jibun(kapt_addr),
            "doro": parse_doro(doro_juso),
            "useYear": parse_year(row.get("kaptUsedate")),
            "h": households,
            "kaptAddr": kapt_addr,
        })
    return out


def _strip_dong_prefix(norm_str, dong_name):
    """같은 지번 내 이름 유사도 비교 보조: 동 이름 접두사만 뗀 복사본."""
    stem = re.sub(r"(동\d*가?|\d*가)$", "", (dong_name or "").strip()).lower()
    if stem and len(stem) >= 2 and norm_str.startswith(stem) and len(norm_str) > len(stem) + 1:
        return norm_str[len(stem):]
    return norm_str


def _disambiguate_same_jibun(cx, cands):
    """1·2단 동일 지번/도로명 K-apt 가 2개↑일 때 단일 후보를 고른다.

    1) codeSaleNm 에 '임대' 가 들어간 후보를 빼고 1개 남으면 채택.
    2) 여전히 2개↑이면 준공연도 ±1 + 이름 일치/서로 포함(정규화)으로 1개면 채택.
    3) 못 고르면 None.
    """
    non_rental = [k for k in cands if "임대" not in (k.get("codeSaleNm") or "")]
    if len(non_rental) == 1:
        return non_rental[0]
    if not non_rental:
        return None
    pool = non_rental

    by = cx.get("buildYear")
    if by is None:
        return None
    year_ok = [
        k for k in pool
        if k["useYear"] is not None and abs(by - k["useYear"]) <= 1
    ]
    if not year_ok:
        return None

    cn = norm_name_ladder(cx["name"])
    exact = [k for k in year_ok if k["normName"] == cn]
    if len(exact) == 1:
        return exact[0]
    if len(exact) >= 2:
        return None

    cn_s = _strip_dong_prefix_3b(cn, cx.get("dong"))
    exact_s = [
        k for k in year_ok
        if _strip_dong_prefix_3b(k["normName"], k.get("dong") or cx.get("dong")) == cn_s
    ]
    if len(exact_s) == 1:
        return exact_s[0]
    if len(exact_s) >= 2:
        return None

    cn3 = norm_name_3b(cx["name"], cx.get("dong"))
    incl = []
    for k in year_ok:
        kn = k["normName"]
        kn3 = k.get("norm3b") if k.get("norm3b") is not None else norm_name_3b(
            k["kaptName"], k.get("dong") or cx.get("dong")
        )
        if not k.get("dong") and cx.get("dong"):
            kn3 = _strip_dong_prefix_3b(kn3, cx.get("dong"))
        if _norm_mutually_contains(cn, kn) or _norm_mutually_contains(cn3, kn3):
            incl.append(k)
    if len(incl) == 1:
        return incl[0]
    if len(incl) >= 2:
        return None

    scored = []
    for k in year_ok:
        kn = k["normName"]
        kn_s = _strip_dong_prefix(kn, cx.get("dong"))
        s1 = difflib.SequenceMatcher(None, cn, kn).ratio() if (cn and kn) else 0.0
        s2 = difflib.SequenceMatcher(None, cn_s, kn_s).ratio() if (cn_s and kn_s) else 0.0
        scored.append((max(s1, s2), k))
    scored.sort(key=lambda x: -x[0])

    if len(scored) == 1:
        return scored[0][1] if scored[0][0] >= 0.5 else None
    if scored[0][0] >= 0.6 and (scored[0][0] - scored[1][0]) >= 0.15:
        return scored[0][1]
    return None


def _year_compatible(by, uy, max_diff):
    """연도 차이가 max_diff 이내인지 확인한다(둘 중 하나 없으면 통과)."""
    if by is None or uy is None:
        return True
    return abs(by - uy) <= max_diff


def _can_merge_n1(cids, complexes, krec):
    """N:1 합치기 연도 조건: 모든 aptSeq 의 buildYear 가 서로 ±2 안이고 K-apt useYear 와 ±2 안."""
    uy = krec.get("useYear")
    if uy is None or not cids:
        return False
    bys = [complexes[c].get("buildYear") for c in cids]
    if any(by is None for by in bys):
        return False
    if any(abs(by - uy) > 2 for by in bys):
        return False
    return (max(bys) - min(bys)) <= 2


def _make_match_entry(kc, krec, m_tier, members, member_tiers):
    return {
        "kapt": kc,
        "kaptName": krec["kaptName"],
        "h": krec["h"],
        "m": m_tier,
        "members": list(members),
        "member_tiers": dict(member_tiers),
        "kaptUseYear": krec.get("useYear"),
        "kaptJibun": krec.get("jibun"),
        "kaptDong": krec.get("dong") or "",
        "kaptAddr": krec.get("kaptAddr") or "",
    }


def _commit_matches(
    proposals,
    complexes,
    kapt_by_code,
    tier,
    matched,
    matched_cids,
    kapt_to_canon,
    conflicted_kapts,
):
    """제안된 (aptSeq -> kaptCode) 을 1:1 확정 · N:1 합치기 · 재건축 분리 규칙으로 반영한다."""
    by_kapt = collections.defaultdict(list)
    for cid, kc in proposals.items():
        if kc in conflicted_kapts:
            continue
        by_kapt[kc].append(cid)

    for kc, new_cids in by_kapt.items():
        krec = kapt_by_code[kc]

        # 이미 이전 단계에서 채택된 K-apt 를 가리키는 경우: 교차 단계 N:1 합치기 검토
        if kc in kapt_to_canon:
            old_canon = kapt_to_canon[kc]
            old_mt = matched[old_canon]
            combined = sorted(set(old_mt["members"]) | set(new_cids))
            if _can_merge_n1(combined, complexes, krec):
                new_canon = combined[0]
                new_mtiers = dict(old_mt["member_tiers"])
                for cid in new_cids:
                    new_mtiers[cid] = tier
                new_m = min(new_mtiers.values())
                if new_canon != old_canon:
                    del matched[old_canon]
                matched[new_canon] = _make_match_entry(kc, krec, new_m, combined, new_mtiers)
                kapt_to_canon[kc] = new_canon
                matched_cids.update(new_cids)
            continue

        if len(new_cids) == 1:
            cid = new_cids[0]
            matched[cid] = _make_match_entry(kc, krec, tier, [cid], {cid: tier})
            kapt_to_canon[kc] = cid
            matched_cids.add(cid)
            continue

        # 같은 단계 N:1 합치기: 연도 조건(서로 ±2 · K-apt ±2) 충족 시 한 계보 단지로 합침
        if _can_merge_n1(new_cids, complexes, krec):
            sorted_cids = sorted(new_cids)
            canon = sorted_cids[0]
            matched[canon] = _make_match_entry(
                kc, krec, tier, sorted_cids, {c: tier for c in sorted_cids}
            )
            kapt_to_canon[kc] = canon
            matched_cids.update(sorted_cids)
            continue

        # 1·2단 재건축(구축 철거 + 신축 입주, 연도 차 > 5) 기존 규칙 유지
        if tier in (1, 2) and krec["useYear"] is not None:
            uy = krec["useYear"]
            near = []
            far = []
            other = []
            for cid in new_cids:
                by = complexes[cid].get("buildYear")
                if by is None:
                    other.append(cid)
                elif abs(by - uy) <= 3:
                    near.append(cid)
                elif abs(by - uy) > 5:
                    far.append(cid)
                else:
                    other.append(cid)
            if not other and len(far) == len(new_cids) - len(near):
                if len(near) == 1:
                    cid = near[0]
                    matched[cid] = _make_match_entry(kc, krec, tier, [cid], {cid: tier})
                    kapt_to_canon[kc] = cid
                    matched_cids.add(cid)
                    continue
                if len(near) >= 2 and _can_merge_n1(near, complexes, krec):
                    sorted_near = sorted(near)
                    canon = sorted_near[0]
                    matched[canon] = _make_match_entry(
                        kc, krec, tier, sorted_near, {c: tier for c in sorted_near}
                    )
                    kapt_to_canon[kc] = canon
                    matched_cids.update(sorted_near)
                    continue

        # 미해결 N:1 충돌은 하위 단계에서 한쪽만 빼가는 오탐을 막기 위해 잠금
        conflicted_kapts.add(kc)


def match_kapt_with_diag(complexes, basis_v2):
    """단지 메타 dict 와 basis_v2 를 1·2·3·3b단 + N:1 합치기 규칙으로 매칭하고 진단 보조정보를 반환한다."""
    k_recs = prepare_kapt_records(basis_v2)
    kapt_by_code = {k["kaptCode"]: k for k in k_recs}

    by_jibun = collections.defaultdict(list)
    by_doro = collections.defaultdict(list)
    by_name = collections.defaultdict(list)
    by_sgg5 = collections.defaultdict(list)

    for k in k_recs:
        if k["bjd10"] and k["jibun"]:
            j = k["jibun"]
            by_jibun[(k["bjd10"], j[0], j[1], j[2])].append(k)
        if k["sgg5"] and k["doro"]:
            d = k["doro"]
            by_doro[(k["sgg5"], d[0], d[1], d[2])].append(k)
        if k["bjd10"] and k["normName"]:
            by_name[(k["bjd10"], k["normName"])].append(k)
        if k["sgg5"]:
            by_sgg5[k["sgg5"]].append(k)

    matched = {}
    matched_cids = set()
    kapt_to_canon = {}
    conflicted_kapts = set()

    # 1단: (bjd10, 지번 본·부) — 같은 지번 K-apt 다수 시 2번 규칙(임대 제외 → 이름 포함+준공±1) 우선 적용
    p1 = {}
    for cid, cx in complexes.items():
        if not (cx["bjd10"] and cx["jibun"]):
            continue
        j = cx["jibun"]
        cands = [
            k for k in by_jibun.get((cx["bjd10"], j[0], j[1], j[2]), ())
            if _year_compatible(cx["buildYear"], k["useYear"], 5)
        ]
        if len(cands) == 1:
            p1[cid] = cands[0]["kaptCode"]
        elif len(cands) >= 2:
            chosen = _disambiguate_same_jibun(cx, cands)
            if chosen is not None:
                p1[cid] = chosen["kaptCode"]
    _commit_matches(
        p1, complexes, kapt_by_code, 1, matched, matched_cids, kapt_to_canon, conflicted_kapts
    )

    # 2단: (bjd10 앞 5자리, 도로명, 건물번호 본·부) — 다수 후보 시 2번 규칙 적용
    p2 = {}
    for cid, cx in complexes.items():
        if cid in matched_cids:
            continue
        keys = []
        if cx["sggCd"] and cx["doro"]:
            d = cx["doro"]
            keys.append((cx["sggCd"], d[0], d[1], d[2]))
        for dk in cx.get("all_doros") or ():
            if dk not in keys:
                keys.append(dk)
        if not keys:
            continue
        # 최근 거래 도로명을 먼저 보고, 없으면 단지의 다른 동 도로명 중 1개 유일 매칭만 채택
        found = None
        for idx, dk in enumerate(keys):
            all_cands = [
                k for k in by_doro.get(dk, ())
                if _year_compatible(cx["buildYear"], k["useYear"], 5)
            ]
            resolved = None
            ambig = False
            if len(all_cands) == 1:
                resolved = all_cands[0]["kaptCode"]
            elif len(all_cands) >= 2:
                chosen = _disambiguate_same_jibun(cx, all_cands)
                if chosen is not None:
                    resolved = chosen["kaptCode"]
                else:
                    unclaimed = [k for k in all_cands if k["kaptCode"] not in kapt_to_canon]
                    if len(unclaimed) == 1:
                        resolved = unclaimed[0]["kaptCode"]
                    elif len(unclaimed) >= 2:
                        chosen2 = _disambiguate_same_jibun(cx, unclaimed)
                        if chosen2 is not None:
                            resolved = chosen2["kaptCode"]
                        else:
                            ambig = True
                    else:
                        ambig = True

            if idx == 0:
                if resolved is not None:
                    found = resolved
                    break
                if ambig:
                    found = None
                    break
            else:
                if resolved is not None:
                    if found is None:
                        found = resolved
                    elif found != resolved:
                        found = None
                        break
                elif ambig:
                    found = None
                    break
        if found:
            p2[cid] = found
    _commit_matches(
        p2, complexes, kapt_by_code, 2, matched, matched_cids, kapt_to_canon, conflicted_kapts
    )

    # 3단: bjd10 같고 + 이름 정규화 같고 + |buildYear - useYear| <= 1
    p3 = {}
    for cid, cx in complexes.items():
        if cid in matched_cids:
            continue
        if not cx["bjd10"] or cx["buildYear"] is None:
            continue
        cn = norm_name_ladder(cx["name"])
        if not cn:
            continue
        cands = [
            k for k in by_name.get((cx["bjd10"], cn), ())
            if k["useYear"] is not None
            and abs(cx["buildYear"] - k["useYear"]) <= 1
        ]
        if len(cands) == 1:
            p3[cid] = cands[0]["kaptCode"]
        elif len(cands) >= 2:
            unclaimed = [k for k in cands if k["kaptCode"] not in kapt_to_canon]
            if len(unclaimed) == 1:
                p3[cid] = unclaimed[0]["kaptCode"]
    _commit_matches(
        p3, complexes, kapt_by_code, 3, matched, matched_cids, kapt_to_canon, conflicted_kapts
    )

    # 3b단: 같은 sgg5·같은 법정동(bjd10) + 3b 정규화 이름 서로 포함(짧은 쪽 5글자↑) + |연도| <= 1
    # 일반명 단독 제외, 후보 1개만 채택 (결과 m=4, N:1 은 1번 규칙 적용)
    p3b = {}
    for cid, cx in complexes.items():
        if cid in matched_cids:
            continue
        sgg5 = cx.get("sggCd") or (cx["bjd10"][:5] if len(cx.get("bjd10") or "") >= 5 else "")
        by = cx.get("buildYear")
        if not sgg5 or by is None:
            continue
        cn3 = norm_name_3b(cx["name"], cx.get("dong"))
        if len(cn3) < 5 or is_generic_apt_name(cn3):
            continue
        cands = []
        for k in by_sgg5.get(sgg5, ()):
            if k.get("bjd10") != cx.get("bjd10"):   # 같은 법정동만 — 같은 구로 하니 다른 동 같은 브랜드끼리 붙음(백운한비치 가산→시흥)
                continue
            uy = k["useYear"]
            if uy is None or abs(by - uy) > 1:
                continue
            kn3 = k["norm3b"]
            if not k["dong"] and cx.get("dong"):
                kn3 = _strip_dong_prefix_3b(kn3, cx["dong"])
            if len(kn3) < 5 or is_generic_apt_name(kn3):
                continue
            if _norm_mutually_contains(cn3, kn3):
                cands.append(k)
        if len(cands) == 1:
            p3b[cid] = cands[0]["kaptCode"]
    _commit_matches(
        p3b, complexes, kapt_by_code, 4, matched, matched_cids, kapt_to_canon, conflicted_kapts
    )

    aux = {
        "by_jibun": by_jibun,
        "by_doro": by_doro,
        "by_sgg5": by_sgg5,
        "kapt_to_canon": kapt_to_canon,
        "conflicted_kapts": conflicted_kapts,
    }
    return matched, aux


def match_kapt(complexes, basis_v2):
    """단지 메타 dict 와 basis_v2 를 1·2·3·3b단 + N:1 합치기 규칙으로 매칭한다."""
    matched, _ = match_kapt_with_diag(complexes, basis_v2)
    return matched


def classify_unmatched_reason(cid, cx, match_aux):
    """미매칭 후보 단지의 원인을 분류한다."""
    by_jibun = match_aux["by_jibun"]
    by_doro = match_aux["by_doro"]
    by_sgg5 = match_aux["by_sgg5"]
    kapt_to_canon = match_aux["kapt_to_canon"]
    conflicted_kapts = match_aux["conflicted_kapts"]

    if cx["bjd10"] and cx["jibun"]:
        j = cx["jibun"]
        j_all = by_jibun.get((cx["bjd10"], j[0], j[1], j[2]), ())
        if j_all:
            j_ok = [k for k in j_all if _year_compatible(cx["buildYear"], k["useYear"], 5)]
            if not j_ok:
                return "지번일치·연도초과(>5년)"
            if len(j_ok) == 1:
                kc = j_ok[0]["kaptCode"]
                if kc in conflicted_kapts:
                    return "N:1 연도불일치(>±2년)"
                if kc in kapt_to_canon:
                    return "N:1 기매칭·연도불일치"
                return "1단 기타"
            non_rental = [k for k in j_ok if "임대" not in (k.get("codeSaleNm") or "")]
            if not non_rental:
                return "같은지번 임대만"
            return "같은지번 K-apt 다수(구분불가)"

    keys = []
    if cx["sggCd"] and cx["doro"]:
        d = cx["doro"]
        keys.append((cx["sggCd"], d[0], d[1], d[2]))
    for dk in cx.get("all_doros") or ():
        if dk not in keys:
            keys.append(dk)
    d_any = []
    for dk in keys:
        d_any.extend(by_doro.get(dk, ()))
    if d_any:
        d_ok = [k for k in d_any if _year_compatible(cx["buildYear"], k["useYear"], 5)]
        if not d_ok:
            return "도로명일치·연도초과(>5년)"
        uniq_codes = {k["kaptCode"] for k in d_ok}
        if len(uniq_codes) == 1:
            kc = next(iter(uniq_codes))
            if kc in conflicted_kapts:
                return "N:1(도로명) 연도불일치"
            if kc in kapt_to_canon:
                return "N:1(도로명) 기매칭·연도불일치"
            return "2단 기타"
        return "같은도로명 K-apt 다수"

    sgg5 = cx.get("sggCd") or (cx["bjd10"][:5] if len(cx.get("bjd10") or "") >= 5 else "")
    by = cx.get("buildYear")
    cn3 = norm_name_3b(cx["name"], cx.get("dong"))
    if is_generic_apt_name(cn3):
        return "지번·도로명 미발견(일반명 3b제외)"
    if len(cn3) < 5:
        return "지번·도로명 미발견(이름<5자 3b제외)"
    if sgg5 and by is not None:
        cands3b = []
        for k in by_sgg5.get(sgg5, ()):
            if k.get("bjd10") != cx.get("bjd10"):   # 같은 법정동만 — 같은 구로 하니 다른 동 같은 브랜드끼리 붙음(백운한비치 가산→시흥)
                continue
            uy = k["useYear"]
            if uy is None or abs(by - uy) > 1:
                continue
            kn3 = k["norm3b"]
            if not k["dong"] and cx.get("dong"):
                kn3 = _strip_dong_prefix_3b(kn3, cx["dong"])
            if len(kn3) < 5 or is_generic_apt_name(kn3):
                continue
            if _norm_mutually_contains(cn3, kn3):
                cands3b.append(k)
        if len(cands3b) >= 2:
            return "3b 후보 다수(모호)"
        if len(cands3b) == 1:
            kc = cands3b[0]["kaptCode"]
            if kc in conflicted_kapts or kc in kapt_to_canon:
                return "3b N:1 연도불일치"
            return "3b 기타"
    return "지번·도로명·3b 미발견(K-apt 미등재/이름·연도 다름)"


# ---------------------------------------------------------------- 4. 분기 집계

def aggregate_quarters(gukpyeong_recs, quarters):
    """단지 × 분기 국평 거래 수·중위값(만원)을 집계한다.

    0건 = None (보간 금지).
    1~2건 = {"median": int, "count": int, "thin": True}.
    3건↑ = {"median": int, "count": int, "thin": False}.
    """
    q_index = {q: i for i, q in enumerate(quarters)}
    n_q = len(quarters)
    buckets = collections.defaultdict(lambda: [[] for _ in range(n_q)])

    for r in gukpyeong_recs:
        ql = ym_to_quarter(r["year"], r["month"])
        qi = q_index.get(ql)
        if qi is not None:
            buckets[r["id"]][qi].append(r["price"])

    series = {}
    for cid, q_prices in buckets.items():
        row = []
        for prices in q_prices:
            cnt = len(prices)
            if cnt == 0:
                row.append(None)
            else:
                row.append({
                    "median": int(round(statistics.median(prices))),
                    "count": cnt,
                    "thin": cnt < 3,
                })
        series[cid] = row
    return series


# ---------------------------------------------------------------- 5~7. 등재·바스켓·비율

def compute_recent_window_prices(gukpyeong_recs, end_ym):
    """단지별 최근 6개월·12개월·24개월 국평 거래가 목록을 모은다."""
    s6 = shift_ym(end_ym, -5)
    s12 = shift_ym(end_ym, -11)
    s24 = shift_ym(end_ym, -23)
    p6 = collections.defaultdict(list)
    p12 = collections.defaultdict(list)
    p24 = collections.defaultdict(list)

    for r in gukpyeong_recs:
        ym = r["ym"]
        if ym > end_ym or ym < s24:
            continue
        cid = r["id"]
        price = r["price"]
        p24[cid].append(price)
        if ym >= s12:
            p12[cid].append(price)
        if ym >= s6:
            p6[cid].append(price)
    return p6, p12, p24


def compute_now_price(prices_6m, prices_12m):
    """현재값 = 최근 6개월 중위(3건↑) → 모자라면 12개월 중위(5건↑) → 미달 시 None + 'few'."""
    if len(prices_6m) >= 3:
        return int(round(statistics.median(prices_6m))), len(prices_6m), "6m"
    if len(prices_12m) >= 5:
        return int(round(statistics.median(prices_12m))), len(prices_12m), "12m"
    return None, len(prices_12m), "few"


def select_leader50_base(
    candidate_ids,
    complexes,
    matched,
    merged_gukpyeong_recs,
    q_series,
    quarters,
    now_map,
    start_ym,
    end_ym,
):
    """기준(100%) '서울 시총 50'을 연도별 시가총액 상위 50으로 선정하고 분기 기준·현재값을 계산한다.

    규칙:
      1. 연도 Y(start_ym~end_ym 연도)마다 매칭되고 h >= 350(서울)인 모든 단지(등재 여부 무관) 중
         그해+전년(24개월) 국평 유효 거래 3건↑ 단지의 시총 = h * 그 24개월 국평 중위(만원).
         시총 내림차순 상위 50 (동점: 중위 높은 쪽 -> id 오름).
      2. 분기 기준값 P_base(t) = 해당 연도 명단 50곳 중 그 분기 국평 거래 2건↑ 단지의 분기 중위값들의 중앙값.
         참여 단지 < 17곳(명단의 1/3)이면 None. 형식: [값, 참여 단지 수] | None.
      3. 지금 기준값 base.now = 마감 연도 명단 50곳 중 now 보유 단지들의 now 중앙값
         (25곳 미만이면 직전 연도 명단으로 폴백, 그래도 25곳 미만이면 None).
    """
    cand_set = set(candidate_ids)
    start_year = int(start_ym[:4])
    end_year = int(end_ym[:4])
    years = [str(y) for y in range(start_year, end_year + 1)]

    # 연도별 단지 국평 거래가 수집 (start_ym ~ end_ym 구간만)
    yearly_prices = collections.defaultdict(lambda: collections.defaultdict(list))
    for r in merged_gukpyeong_recs:
        ym = r["ym"]
        if ym < start_ym or ym > end_ym:
            continue
        cid = r["id"]
        if cid not in cand_set:
            continue
        yearly_prices[str(r["year"])][cid].append(r["price"])

    year_entries = {}
    year_stats = []
    prev_id_set = None
    for y_str in years:
        # 명단 가격 = 그해 + 전년 24개월 국평 거래 중위 (12-04: 그해만 쓰면 거래 절벽 해에 명단이 16~20곳 뒤바뀜)
        per_cid = collections.defaultdict(list)
        for yy in (str(int(y_str) - 1), y_str):
            for cid, ps in yearly_prices.get(yy, {}).items():
                per_cid[cid].extend(ps)
        cands = []
        for cid, prices in per_cid.items():
            if len(prices) < LEADER_MIN_YEAR_DEALS:
                continue
            h_val = matched[cid]["h"]
            med = int(round(statistics.median(prices)))
            if not h_val or med <= 0:
                continue
            cap_man = h_val * med
            cap_eok = int(round(cap_man / 10000.0))
            cands.append({
                "id": cid,
                "h": h_val,
                "med": med,
                "cap_man": cap_man,
                "cap_eok": cap_eok,
                "deals_y": len(prices),
                "sgg": complexes[cid].get("sgg") or "",
            })
        cands.sort(key=lambda x: (-x["cap_man"], -x["med"], x["id"]))
        top_list = cands[:LEADER_SIZE]
        year_entries[y_str] = top_list

        cur_id_set = {x["id"] for x in top_list}
        if prev_id_set is None:
            added = None
            removed = None
        else:
            added = len(cur_id_set - prev_id_set)
            removed = len(prev_id_set - cur_id_set)
        year_stats.append({
            "year": y_str,
            "eligible_count": len(cands),
            "list_count": len(top_list),
            "added": added,
            "removed": removed,
        })
        prev_id_set = cur_id_set

    # 분기 기준값 P_base(t)
    n_q = len(quarters)
    base_series = []
    quarter_diag = []
    under25_quarters = []
    for qi, q_label in enumerate(quarters):
        y_str = q_label[:4]
        members = year_entries.get(y_str, ())
        meds = []
        for item in members:
            row = q_series.get(item["id"])
            cell = row[qi] if (row and qi < len(row)) else None
            if cell is not None and cell["count"] >= LEADER_MIN_QUARTER_DEALS and cell["median"] > 0:
                meds.append(cell["median"])
        n_part = len(meds)
        if n_part < LEADER_MIN_Q_PARTICIPANTS:
            base_series.append(None)
            under25_quarters.append({"quarter": q_label, "year": y_str, "n": n_part})
            quarter_diag.append({"quarter": q_label, "year": y_str, "value": None, "n": n_part})
        else:
            val = int(round(statistics.median(meds)))
            base_series.append([val, n_part])
            quarter_diag.append({"quarter": q_label, "year": y_str, "value": val, "n": n_part})

    # 지금 기준값 base.now
    end_y_str = str(end_year)
    prev_y_str = str(end_year - 1)
    end_list = year_entries.get(end_y_str, ())
    end_nows = [
        now_map[item["id"]][0]
        for item in end_list
        if now_map.get(item["id"]) and now_map[item["id"]][0] is not None
    ]

    used_prev_year = False
    if len(end_nows) >= LEADER_MIN_PARTICIPANTS:
        base_now = int(round(statistics.median(end_nows)))
        base_now_n = len(end_nows)
        base_now_year = end_y_str
        rule = "yearly_cap_top50"
    else:
        prev_list = year_entries.get(prev_y_str, ())
        prev_nows = [
            now_map[item["id"]][0]
            for item in prev_list
            if now_map.get(item["id"]) and now_map[item["id"]][0] is not None
        ]
        if len(prev_nows) >= LEADER_MIN_PARTICIPANTS:
            base_now = int(round(statistics.median(prev_nows)))
            base_now_n = len(prev_nows)
            base_now_year = prev_y_str
            used_prev_year = True
            rule = "yearly_cap_top50_prev_year_now"
        else:
            base_now = None
            base_now_n = len(end_nows)
            base_now_year = end_y_str
            rule = "yearly_cap_top50_insufficient_now"

    return {
        "label": BASE_LABEL,
        "rule": rule,
        "base_series": base_series,
        "base_now": base_now,
        "base_now_n": base_now_n,
        "base_now_year": base_now_year,
        "used_prev_year": used_prev_year,
        "end_year": end_y_str,
        "year_entries": year_entries,
        "year_stats": year_stats,
        "quarter_diag": quarter_diag,
        "under25_quarters": under25_quarters,
    }


def _legacy_top3_base_now(qualified_ids, q_series, quarters, now_map):
    """보고서 비교용: 기존 TOP-3 바스켓 기준 현재값(만원)을 계산한다."""
    n_q = len(quarters)
    recent_slice = slice(max(0, n_q - 4), n_q)
    cand_info = []
    for cid in qualified_ids:
        row = q_series.get(cid) or [None] * n_q
        miss_zero = sum(1 for c in row if c is None)
        miss_lt3 = sum(1 for c in row if c is None or c["count"] < 3)
        recent_meds = [c["median"] for c in row[recent_slice] if c is not None]
        recent_4q_med = int(round(statistics.median(recent_meds))) if recent_meds else 0
        cand_info.append({
            "id": cid,
            "recent_4q_med": recent_4q_med,
            "miss_zero": miss_zero,
            "miss_lt3": miss_lt3,
            "miss_ratio": (miss_zero / n_q) if n_q else 1.0,
        })
    strict_pool = [c for c in cand_info if c["miss_lt3"] == 0 and c["recent_4q_med"] > 0]
    strict_pool.sort(key=lambda x: (-x["recent_4q_med"], x["id"]))
    if len(strict_pool) >= 3:
        chosen = strict_pool[:3]
    else:
        relaxed = [c for c in cand_info if c["miss_ratio"] <= 0.10 and c["recent_4q_med"] > 0]
        relaxed.sort(key=lambda x: (-x["recent_4q_med"], x["miss_zero"], x["id"]))
        if len(relaxed) >= 3:
            chosen = relaxed[:3]
        else:
            fallback = [c for c in cand_info if c["recent_4q_med"] > 0]
            fallback.sort(key=lambda x: (x["miss_zero"], -x["recent_4q_med"], x["id"]))
            chosen = fallback[:3]
    chosen_ids = [c["id"] for c in chosen]
    member_nows = [now_map[cid][0] for cid in chosen_ids if now_map.get(cid) and now_map[cid][0] is not None]
    if not member_nows:
        return None, chosen_ids
    return int(round(statistics.median(member_nows))), chosen_ids


def compute_ratio_and_range(complex_q_row, base_series, quarters, now_price, base_now):
    """단지의 현재 비율·차액·역사 범위(최저·중앙·최고·경험 백분위)를 계산한다.

    - R(t) = P_i(t) / P_base(t) * 100 (둘 다 거래 >= 2건인 분기만)
    - minQ·maxQ 동점(소수 1자리 반올림 전 원값 기준)은 가장 최근 분기 선택.
    - 유효 분기 < 16 또는 관측 < 5년이면 span_years 만 적고 ok=False.
    """
    if now_price is not None and base_now is not None and base_now > 0:
        ratio_now = round(now_price / base_now * 100.0, 1)
        gap_to_base = base_now - now_price
    else:
        ratio_now = None
        gap_to_base = None

    valid_points = []
    for qi, q_label in enumerate(quarters):
        c = complex_q_row[qi] if qi < len(complex_q_row) else None
        b = base_series[qi] if qi < len(base_series) else None
        if c is None or b is None:
            continue
        if c["count"] < 2 or b[0] <= 0 or b[1] < 2:
            continue
        r_exact = fractions.Fraction(c["median"] * 100, b[0])
        r_val = round(c["median"] / b[0] * 100.0, 1)
        valid_points.append((q_label, r_exact, r_val))

    if valid_points:
        first_idx = quarter_to_index(valid_points[0][0])
        last_idx = quarter_to_index(valid_points[-1][0])
        span_years = round((last_idx - first_idx + 1) / 4.0, 1)
    else:
        span_years = 0.0

    q_count = len(valid_points)
    ok = (q_count >= RANGE_MIN_QUARTERS) and (span_years >= RANGE_MIN_SPAN_YEARS)

    if not ok:
        rng = {
            "min": None,
            "minQ": None,
            "med": None,
            "max": None,
            "maxQ": None,
            "pctl": None,
            "span_years": span_years,
            "q_count": q_count,
            "ok": False,
        }
        return ratio_now, gap_to_base, rng

    # 동점(반올림 전 원값 기준)이면 가장 최근 분기(가장 큰 인덱스)를 선택한다.
    _, (min_q, _, min_r) = min(enumerate(valid_points), key=lambda item: (item[1][1], -item[0]))
    _, (max_q, _, max_r) = max(enumerate(valid_points), key=lambda item: (item[1][1], item[0]))
    r_values = [r for _, _, r in valid_points]
    med_r = round(statistics.median(r_values), 1)
    if ratio_now is not None:
        pctl = round(sum(1 for r in r_values if r <= ratio_now) / q_count * 100.0, 1)
    else:
        pctl = None

    rng = {
        "min": min_r,
        "minQ": min_q,
        "med": med_r,
        "max": max_r,
        "maxQ": max_q,
        "pctl": pctl,
        "span_years": span_years,
        "q_count": q_count,
        "ok": True,
    }
    return ratio_now, gap_to_base, rng


# ---------------------------------------------------------------- 표시 이름·순위·한 칸 위

def extract_dong_stem(umd_nm):
    """법정동명에서 끝 '동'/'N가'를 뗀 어간 (예: 잠실동→잠실, 금호동1가→금호)."""
    s = str(umd_nm or "").strip()
    if not s:
        return ""
    stem = _RE_DONG_STEM_TAIL.sub("", s).strip()
    return stem or s


def clean_kapt_display_base(kapt_name, fallback_rtms=""):
    """K-apt 이름에서 앞뒤 공백과 끝 '아파트'만 제거한다."""
    s = str(kapt_name or "").strip()
    if not s:
        s = str(fallback_rtms or "").strip()
    return _RE_TRAILING_APT.sub("", s).strip()


def is_generic_apt_name(base_name):
    """이름 전체가 일반명 목록 + 숫자/차/단지 뿐인지 판정한다."""
    return bool(_RE_GENERIC_NAME.match(str(base_name or "").strip()))


def assign_display_names(items):
    """등재 단지 목록에 유일한 display_name 과 적용 규칙을 부여한다.

    items 각 원소: {id, name_rtms, kapt_name, sgg, dong, jibun_str}
    반환: {id: (display_name, rule)}
    """
    prepared = []
    for it in items:
        base = clean_kapt_display_base(it.get("kapt_name"), it.get("name_rtms"))
        stem = extract_dong_stem(it.get("dong"))
        prepared.append((it, base, stem))

    base_counts = collections.Counter(base for _, base, _ in prepared)

    step1 = {}
    for it, base, stem in prepared:
        is_dup = base_counts[base] >= 2
        is_gen = is_generic_apt_name(base)
        has_stem = bool(stem) and (stem in base)
        if (not has_stem) and (is_dup or is_gen) and stem:
            disp = f"{stem} {base}"
            if is_dup and is_gen:
                rule = "dup+generic->stem"
            elif is_dup:
                rule = "dup->stem"
            else:
                rule = "generic->stem"
        else:
            disp = base
            rule = "kapt"
        step1[it["id"]] = (it, base, stem, disp, rule)

    step1_counts = collections.Counter(v[3] for v in step1.values())
    step2 = {}
    for cid, (it, base, stem, disp, rule) in step1.items():
        if step1_counts[disp] >= 2:
            sgg = str(it.get("sgg") or "").strip()
            loc = f"{sgg} {stem}".strip() if (sgg or stem) else ""
            disp2 = f"{base}({loc})" if loc else base
            step2[cid] = (it, base, stem, disp2, "dup->sgg_stem")
        else:
            step2[cid] = (it, base, stem, disp, rule)

    step2_counts = collections.Counter(v[3] for v in step2.values())
    out = {}
    for cid, (it, base, stem, disp, rule) in step2.items():
        if step2_counts[disp] >= 2:
            sgg = str(it.get("sgg") or "").strip()
            jib = str(it.get("jibun_str") or "").strip()
            loc = " ".join(p for p in (sgg, stem, jib) if p)
            disp3 = f"{base}({loc})" if loc else f"{base}({cid})"
            out[cid] = (disp3, "dup->jibun")
        else:
            out[cid] = (disp, rule)
    return out


def assign_ranks(complexes):
    """now(만원 원값) 내림차순 표준 경쟁 순위(1, 2, 2, 4)를 부여한다.

    now 가 None 인 단지는 rank=None. 반환: (ranked_count, few_count).
    """
    complexes.sort(
        key=lambda x: (x["now"] is None, -(x["now"] or 0), -(x["ratio_now"] or 0.0), x["id"])
    )
    ranked_count = 0
    few_count = 0
    prev_now = None
    cur_rank = 0
    for idx, cx in enumerate(complexes, 1):
        if cx["now"] is None:
            cx["rank"] = None
            few_count += 1
            continue
        ranked_count += 1
        if prev_now is None or cx["now"] != prev_now:
            cur_rank = idx
            prev_now = cx["now"]
        cx["rank"] = cur_rank
    return ranked_count, few_count


def _empty_up(status):
    return {
        "status": status,
        "id": None,
        "display_name": None,
        "sgg": None,
        "dong": None,
        "scope": None,
        "now": None,
        "ratio_now": None,
        "now_window": None,
        "gap_man": None,
        "g_now": None,
        "narrow_k": None,
        "narrow_n": None,
        "narrow_span": None,
        "narrow_ok": False,
    }


def _up_candidate_key(c):
    """한 칸 위 동점 후보 6단계 정렬 키."""
    return (
        int(round(c["ratio_now"] * 10)),
        c["now"],
        0 if (c.get("range") and c["range"].get("ok")) else 1,
        -(c.get("now_n") or 0),
        -(c.get("h") or 0),
        c["id"],
    )


def compute_narrowness(me_q_row, up_q_row, quarters, g_now):
    """두 단지의 좁음 순위와 유효 분기 표를 계산한다.

    V = 두 단지 모두 분기 거래 2건↑인 분기.
    G(t) = round(P_up(t) / P_me(t), 2).
    narrow_k = 1 + |{t in V : G(t) < g_now}| (narrow_ok 참일 때만; 거짓이면 None).
    narrow_ok = (|V| >= 16 and narrow_span >= 5.0).
    """
    v_points = []
    for qi, q_label in enumerate(quarters):
        cm = me_q_row[qi] if qi < len(me_q_row) else None
        cu = up_q_row[qi] if qi < len(up_q_row) else None
        if cm is None or cu is None:
            continue
        if cm["count"] < 2 or cu["count"] < 2:
            continue
        if cm["median"] <= 0 or cu["median"] <= 0:
            continue
        g_t = round(cu["median"] / cm["median"], 2)
        v_points.append((q_label, cm["median"], cm["count"], cu["median"], cu["count"], g_t))

    narrow_n = len(v_points)
    if v_points:
        first_idx = quarter_to_index(v_points[0][0])
        last_idx = quarter_to_index(v_points[-1][0])
        narrow_span = round((last_idx - first_idx + 1) / 4.0, 1)
    else:
        narrow_span = 0.0

    narrow_ok = (narrow_n >= RANGE_MIN_QUARTERS) and (narrow_span >= RANGE_MIN_SPAN_YEARS)
    if narrow_ok and g_now is not None:
        narrow_k = 1 + sum(1 for pt in v_points if pt[5] < g_now)
    else:
        narrow_k = None
    return narrow_k, narrow_n, narrow_span, narrow_ok, v_points


def compute_up(me, candidates, q_series, quarters, step_pp=DEFAULT_STEP_PP):
    """한 단지의 '한 칸 위' 대상과 좁음 순위를 계산한다."""
    if me.get("now") is None or me.get("ratio_now") is None or me["now"] <= 0:
        return _empty_up("no_now")

    step_t = int(round(step_pp * 10))
    me_r_t = int(round(me["ratio_now"] * 10))
    me_id = me["id"]
    me_sgg_cd = me.get("sggCd") or ""
    me_sgg = me.get("sgg") or ""

    same_sgg = []
    all_seoul = []
    for c in candidates:
        if c["id"] == me_id:
            continue
        if c.get("ratio_now") is None or c.get("now") is None:
            continue
        if int(round(c["ratio_now"] * 10)) - me_r_t < step_t:
            continue
        all_seoul.append(c)
        c_sgg_cd = c.get("sggCd") or ""
        is_same = (c_sgg_cd == me_sgg_cd) if (me_sgg_cd and c_sgg_cd) else (c.get("sgg") == me_sgg)
        if is_same:
            same_sgg.append(c)

    if same_sgg:
        pool = same_sgg
        scope = "sgg"
    elif all_seoul:
        pool = all_seoul
        scope = "seoul"
    else:
        return _empty_up("no_upper")

    chosen = min(pool, key=_up_candidate_key)
    gap_man = chosen["now"] - me["now"]
    g_now = round(chosen["now"] / me["now"], 2)
    n_q = len(quarters)
    me_q = q_series.get(me_id) or [None] * n_q
    up_q = q_series.get(chosen["id"]) or [None] * n_q
    narrow_k, narrow_n, narrow_span, narrow_ok, _ = compute_narrowness(me_q, up_q, quarters, g_now)

    return {
        "status": "found",
        "id": chosen["id"],
        "display_name": chosen.get("display_name") or chosen.get("name"),
        "sgg": chosen.get("sgg"),
        "dong": chosen.get("dong"),
        "scope": scope,
        "now": chosen["now"],
        "ratio_now": chosen["ratio_now"],
        "now_window": chosen.get("now_window"),
        "gap_man": gap_man,
        "g_now": g_now,
        "narrow_k": narrow_k,
        "narrow_n": narrow_n,
        "narrow_span": narrow_span,
        "narrow_ok": narrow_ok,
    }


def summarize_up_for_step(index_complexes, q_series, quarters, step_pp):
    """특정 step_pp 에 대한 한 칸 위 분포 통계를 계산한다."""
    status_cnt = collections.Counter()
    scope_cnt = collections.Counter()
    narrow_ok_cnt = 0
    narrow_k1_cnt = 0
    narrow_wider_cnt = 0
    for cx in index_complexes:
        u = compute_up(cx, index_complexes, q_series, quarters, step_pp=step_pp)
        status_cnt[u["status"]] += 1
        if u["scope"]:
            scope_cnt[u["scope"]] += 1
        if u["narrow_ok"]:
            narrow_ok_cnt += 1
            if u["narrow_k"] == 1:
                narrow_k1_cnt += 1
            if u["narrow_k"] is not None and u["narrow_n"] is not None and u["narrow_k"] > u["narrow_n"]:
                narrow_wider_cnt += 1
    return {
        "step_pp": step_pp,
        "found": status_cnt["found"],
        "sgg": scope_cnt["sgg"],
        "seoul": scope_cnt["seoul"],
        "no_upper": status_cnt["no_upper"],
        "no_now": status_cnt["no_now"],
        "narrow_ok": narrow_ok_cnt,
        "narrow_k1": narrow_k1_cnt,
        "narrow_wider": narrow_wider_cnt,
    }


# ---------------------------------------------------------------- 8. 파이프라인·출력

def build_from_data(
    raw_items,
    basis_v2,
    start_ym,
    end_ym,
    min_deals_24m=DEFAULT_MIN_DEALS_24M,
    step_pp=DEFAULT_STEP_PP,
):
    """메모리 내 원자료로 인덱스·시계열·보고서용 통계를 모두 산출한다."""
    kept_recs, filter_stats = filter_deals(raw_items)
    gukpyeong_recs = [r for r in kept_recs if is_gukpyeong(r["area"])]
    ext_all, ext_blank = count_extreme_outliers_diag(gukpyeong_recs)

    complexes = build_complex_meta(kept_recs)
    matched, match_aux = match_kapt_with_diag(complexes, basis_v2)

    alias_to_canon = {}
    member_tier_map = {}
    for canon_id, mt in matched.items():
        members = mt.get("members") or [canon_id]
        mtiers = mt.get("member_tiers") or {canon_id: mt["m"]}
        for m_id in members:
            alias_to_canon[m_id] = canon_id
            member_tier_map[m_id] = mtiers.get(m_id, mt["m"])

    # 합치기 전 원본 aptSeq 기준 24개월 국평 건수 (후보 매칭률 전·후 비교 및 미매칭 상위 40용)
    _, _, p24_raw = compute_recent_window_prices(gukpyeong_recs, end_ym)

    # N:1 합친 단지의 거래를 대표 id 로 합쳐서 분기·최근 창 집계
    merged_gukpyeong_recs = [
        (
            dict(r, id=alias_to_canon[r["id"]])
            if alias_to_canon.get(r["id"], r["id"]) != r["id"]
            else r
        )
        for r in gukpyeong_recs
    ]

    quarters = quarter_list(start_ym, end_ym)
    q_series = aggregate_quarters(merged_gukpyeong_recs, quarters)
    p6, p12, p24 = compute_recent_window_prices(merged_gukpyeong_recs, end_ym)

    now_map = {}
    for cid in complexes:
        now_map[cid] = compute_now_price(p6.get(cid, ()), p12.get(cid, ()))

    # N 별 등재 단지 수 (h >= 350 & 최근 24개월 국평 >= k)
    n_counts = {}
    for k in (4, 6, 8, 10):
        n_counts[k] = sum(
            1 for cid in complexes
            if (matched.get(cid) and (matched[cid]["h"] or 0) >= MIN_HOUSEHOLDS)
            and len(p24.get(cid, ())) >= k
        )

    qualified_ids = [
        cid for cid in complexes
        if (matched.get(cid) and (matched[cid]["h"] or 0) >= MIN_HOUSEHOLDS)
        and len(p24.get(cid, ())) >= min_deals_24m
    ]

    # 등재 단지 전체에 유일한 display_name 부여
    disp_inputs = []
    for cid in qualified_ids:
        cx = complexes[cid]
        mt = matched[cid]
        disp_inputs.append({
            "id": cid,
            "name_rtms": cx["name"],
            "kapt_name": mt["kaptName"],
            "sgg": cx["sgg"],
            "dong": cx["dong"],
            "jibun_str": format_jibun(cx["jibun"]),
        })
    display_map = assign_display_names(disp_inputs)

    # 서울 시총 50 명단 후보: 매칭되고 h >= 350 인 서울 모든 단지 (등재 여부 무관)
    leader_candidate_ids = [
        cid for cid in matched
        if cid in complexes
        and (matched[cid]["h"] or 0) >= MIN_HOUSEHOLDS
        and (not complexes[cid].get("sggCd") or complexes[cid]["sggCd"] in SEOUL_LAWD_SET)
    ]
    leader = select_leader50_base(
        leader_candidate_ids,
        complexes,
        matched,
        merged_gukpyeong_recs,
        q_series,
        quarters,
        now_map,
        start_ym,
        end_ym,
    )
    base_series = leader["base_series"]
    base_now = leader["base_now"]

    # 과거/현재 시총 50 명단에 포함된 미등재 단지에도 display_name 부여
    all_display_map = dict(display_map)
    leader_all_ids = {
        item["id"]
        for y_list in leader["year_entries"].values()
        for item in y_list
    }
    extra_leader_ids = sorted(leader_all_ids - set(all_display_map))
    if extra_leader_ids:
        extra_inputs = []
        for cid in extra_leader_ids:
            cx = complexes[cid]
            mt = matched[cid]
            extra_inputs.append({
                "id": cid,
                "name_rtms": cx["name"],
                "kapt_name": mt["kaptName"],
                "sgg": cx["sgg"],
                "dong": cx["dong"],
                "jibun_str": format_jibun(cx["jibun"]),
            })
        extra_dm = assign_display_names(extra_inputs)
        used_names = {v[0] for v in all_display_map.values()}
        for cid in extra_leader_ids:
            dname, drule = extra_dm[cid]
            if dname in used_names:
                cx = complexes[cid]
                mt = matched[cid]
                base_n = clean_kapt_display_base(mt["kaptName"], cx["name"])
                stem = extract_dong_stem(cx["dong"])
                sgg = str(cx.get("sgg") or "").strip()
                jib = format_jibun(cx["jibun"])
                cands = [
                    f"{stem} {base_n}".strip() if (stem and stem not in base_n) else base_n,
                    f"{base_n}({sgg} {stem})".strip() if (sgg or stem) else base_n,
                    f"{base_n}({' '.join(p for p in (sgg, stem, jib) if p)})" if (sgg or stem or jib) else f"{base_n}({cid})",
                    f"{base_n}({cid})",
                ]
                for cand_n in cands:
                    if cand_n not in used_names:
                        dname = cand_n
                        drule = "extra->disambig"
                        break
            all_display_map[cid] = (dname, drule)
            used_names.add(dname)

    base_years = {}
    for y_str, y_list in leader["year_entries"].items():
        base_years[y_str] = [
            {"id": item["id"], "display_name": all_display_map[item["id"]][0]}
            for item in y_list
        ]
    current_entries = leader["year_entries"].get(leader["end_year"], [])
    base_current = [
        {
            "id": item["id"],
            "display_name": all_display_map[item["id"]][0],
            "sgg": item["sgg"],
            "cap_eok": item["cap_eok"],
        }
        for item in current_entries
    ]
    current_leader_id_set = {item["id"] for item in current_entries}

    index_complexes = []
    out_series_map = {}
    n_q = len(quarters)

    for cid in qualified_ids:
        cx = complexes[cid]
        mt = matched[cid]
        disp_name, _disp_rule = display_map[cid]
        q_row = q_series.get(cid) or [None] * n_q
        now_price, now_n, now_win = now_map[cid]
        ratio_now, gap_to_base, rng = compute_ratio_and_range(
            q_row, base_series, quarters, now_price, base_now
        )
        entry = {
            "id": cid,
            "name": disp_name,
            "display_name": disp_name,
            "name_rtms": cx["name"],
            "dong": cx["dong"],
            "sgg": cx["sgg"],
            "sggCd": cx["sggCd"],
            "bjd10": cx["bjd10"],
            "buildYear": cx["buildYear"],
            "h": mt["h"],
            "kapt": mt["kapt"],
            "m": mt["m"],
            "now": now_price,
            "now_n": now_n,
            "now_window": now_win,
            "ratio_now": ratio_now,
            "range": rng,
            "gap_to_base": gap_to_base,
            "rank": None,
            "leader50": cid in current_leader_id_set,
        }
        if len(mt.get("members") or ()) > 1:
            entry["members"] = list(mt["members"])
        index_complexes.append(entry)
        out_series_map[cid] = [
            ([c["median"], c["count"]] if c is not None else None)
            for c in q_row
        ]

    ranked_count, few_count = assign_ranks(index_complexes)

    # 보고서용: 기존 TOP-3 기준 대비 ratio_now 변화 요약
    legacy_top3_now, legacy_top3_ids = _legacy_top3_base_now(qualified_ids, q_series, quarters, now_map)
    legacy_ratio_cmp = None
    if legacy_top3_now and base_now:
        old_ratios = []
        new_ratios = []
        diffs = []
        for c in index_complexes:
            if c["now"] is None or c["ratio_now"] is None:
                continue
            old_r = round(c["now"] / legacy_top3_now * 100.0, 1)
            new_r = c["ratio_now"]
            old_ratios.append(old_r)
            new_ratios.append(new_r)
            diffs.append(round(new_r - old_r, 1))
        if diffs:
            legacy_ratio_cmp = {
                "legacy_ids": legacy_top3_ids,
                "legacy_names": [
                    all_display_map[cid][0] if cid in all_display_map else complexes[cid]["name"]
                    for cid in legacy_top3_ids
                ],
                "legacy_base_now": legacy_top3_now,
                "new_base_now": base_now,
                "count": len(diffs),
                "old_ratio_median": round(statistics.median(old_ratios), 1),
                "new_ratio_median": round(statistics.median(new_ratios), 1),
                "diff_pp_median": round(statistics.median(diffs), 1),
                "diff_pp_min": min(diffs),
                "diff_pp_max": max(diffs),
                "scale_factor": round(legacy_top3_now / base_now, 3),
            }

    for cx in index_complexes:
        cx["up"] = compute_up(cx, index_complexes, q_series, quarters, step_pp=step_pp)

    step_stats = [
        summarize_up_for_step(index_complexes, q_series, quarters, s)
        for s in (3, 5, 10)
    ]

    # 손계산 대조 표본 5쌍 선정 (narrow_ok 충족 단지 중 다양한 사례)
    cx_by_id = {c["id"]: c for c in index_complexes}
    ok_pairs = [c for c in index_complexes if c["up"]["status"] == "found" and c["up"]["narrow_ok"]]
    chosen_pair_cxs = []
    seen_pair_ids = set()

    def _pick_first(pred):
        for c in ok_pairs:
            if c["id"] not in seen_pair_ids and pred(c):
                chosen_pair_cxs.append(c)
                seen_pair_ids.add(c["id"])
                return

    _pick_first(lambda c: c["up"]["narrow_k"] == 1)
    _pick_first(lambda c: c["up"]["narrow_k"] is not None and c["up"]["narrow_k"] > c["up"]["narrow_n"])
    _pick_first(lambda c: c["up"]["scope"] == "seoul")
    if ok_pairs and len(chosen_pair_cxs) < 5:
        step_idx = max(1, len(ok_pairs) // 5)
        for pos in range(0, len(ok_pairs), step_idx):
            if len(chosen_pair_cxs) >= 5:
                break
            c = ok_pairs[pos]
            if c["id"] not in seen_pair_ids:
                chosen_pair_cxs.append(c)
                seen_pair_ids.add(c["id"])
    for c in ok_pairs:
        if len(chosen_pair_cxs) >= 5:
            break
        if c["id"] not in seen_pair_ids:
            chosen_pair_cxs.append(c)
            seen_pair_ids.add(c["id"])

    hand_calc_pairs = []
    for me_cx in chosen_pair_cxs:
        u = me_cx["up"]
        up_cx = cx_by_id[u["id"]]
        me_q = q_series.get(me_cx["id"]) or [None] * n_q
        up_q = q_series.get(up_cx["id"]) or [None] * n_q
        nk, nn, nspan, nok, v_pts = compute_narrowness(me_q, up_q, quarters, u["g_now"])
        hand_calc_pairs.append({
            "me": me_cx,
            "up": up_cx,
            "up_info": u,
            "narrow_k": nk,
            "narrow_n": nn,
            "narrow_span": nspan,
            "narrow_ok": nok,
            "v_points": v_pts,
        })

    # display_name 점검 통계
    disp_counts = collections.Counter(c["display_name"] for c in index_complexes)
    disp_dup_names = sorted(n for n, cnt in disp_counts.items() if cnt >= 2)
    disp_long_rows = [
        c for c in index_complexes if len(c["display_name"]) > 20
    ]
    disp_long_rows.sort(key=lambda c: (-len(c["display_name"]), c["id"]))

    disp_sample_rows = []
    for c in index_complexes:
        cid = c["id"]
        _dname, drule = display_map[cid]
        disp_sample_rows.append({
            "id": cid,
            "rank": c["rank"],
            "name_rtms": c["name_rtms"],
            "kapt_name": matched[cid]["kaptName"],
            "display_name": c["display_name"],
            "rule": drule,
            "changed": drule != "kapt" or c["name_rtms"] != c["display_name"],
        })
    disp_sample_rows.sort(
        key=lambda x: (
            0 if x["rule"] != "kapt" else 1,
            0 if x["changed"] else 1,
            x["rank"] is None,
            x["rank"] or 999999,
            x["id"],
        )
    )

    today_str = datetime.date.today().isoformat()
    index_doc = {
        "schema": "kr-rail-map/ladder-index/1",
        "updated": today_str,
        "basis": {
            "region": "서울특별시",
            "from": start_ym,
            "to": end_ym,
            "quarters": [quarters[0], quarters[-1]],
            "quarter_count": len(quarters),
            "min_households": MIN_HOUSEHOLDS,
            "min_deals_24m": min_deals_24m,
            "step_pp": step_pp,
            "area_range_m2": [AREA_MIN, AREA_MAX],
            "area_rule": "80.0 <= excluUseAr < 86.0 (타 평형 환산 금지)",
            "filters": [
                "계약 해제 제외 (cdealType=='O' 또는 cdealDay 존재)",
                "토지임대부 제외 (landLeaseholdGbn=='Y' 또는 이름 '토지임대부')",
                "직거래 제외 (dealingGbn=='직거래', 빈칸 통과)",
                "공공기관 매도·매수 제외 (빈칸 통과)",
                "법인 일괄거래 제외 (같은 날·같은 단지 법인 3건↑)",
            ],
            "now_rule": "최근 6개월 중위(3건↑) → 미달 시 12개월 중위(5건↑) → 미달 시 null('few')",
            "range_rule": "유효 분기(양쪽 거래≥2건) ≥16분기 및 관측 ≥5년 (동점은 최근 분기)",
            "rank_rule": "now(만원 원값) 내림차순 표준 경쟁 순위 (now null은 제외)",
            "up_rule": f"ratio_now +{step_pp}%p 이상(0.1%p 정수화 비교), 같은 구 우선 → 서울 전체, 6단계 동점 정렬",
        },
        "base": {
            "label": leader["label"],
            "rule": leader["rule"],
            "now": base_now,
            "now_n": leader["base_now_n"],
            "years": base_years,
            "current": base_current,
        },
        "count": len(index_complexes),
        "ranked_count": ranked_count,
        "few_count": few_count,
        "step_pp": step_pp,
        "complexes": index_complexes,
    }

    series_doc = {
        "schema": "kr-rail-map/ladder-series/1",
        "updated": today_str,
        "quarters": quarters,
        "base": base_series,
        "series": out_series_map,
    }

    # 등재 후보(원본 aptSeq 기준 최근 24개월 국평 6건↑ 단지) 매칭률 통계
    cand_cids = [cid for cid in complexes if len(p24_raw.get(cid, ())) >= DEFAULT_MIN_DEALS_24M]
    match_dist_cand = {
        1: 0,
        2: 0,
        3: 0,
        4: 0,
        "merged": 0,
        "merged_groups": 0,
        "unmatched": 0,
    }
    match_dist_cand_by_tier_all = {1: 0, 2: 0, 3: 0, 4: 0}
    merged_tier_cand = {1: 0, 2: 0, 3: 0, 4: 0}
    cand_merged_canons = set()
    for cid in cand_cids:
        canon = alias_to_canon.get(cid)
        if canon is None:
            match_dist_cand["unmatched"] += 1
        else:
            mt = matched[canon]
            t = member_tier_map.get(cid, mt["m"])
            match_dist_cand_by_tier_all[t] += 1
            if len(mt.get("members") or ()) > 1:
                match_dist_cand["merged"] += 1
                merged_tier_cand[t] += 1
                cand_merged_canons.add(canon)
            else:
                match_dist_cand[t] += 1
    match_dist_cand["merged_groups"] = len(cand_merged_canons)

    # N:1 합친 단지 전체 목록
    qualified_set = set(qualified_ids)
    merged_rows = []
    for canon_id, mt in matched.items():
        members = mt.get("members") or [canon_id]
        if len(members) <= 1:
            continue
        m_desc = [f"{mid} {complexes[mid]['name']}" for mid in members]
        tiers_used = sorted({mt["member_tiers"].get(mid, mt["m"]) for mid in members})
        merged_rows.append({
            "id": canon_id,
            "members": list(members),
            "member_desc": ", ".join(m_desc),
            "kapt_name": mt["kaptName"],
            "kapt": mt["kapt"],
            "h": mt["h"],
            "tiers": tiers_used,
            "n24": len(p24.get(canon_id, ())),
            "qualified": canon_id in qualified_set,
        })
    merged_rows.sort(key=lambda x: (-x["n24"], -(x["h"] or 0), x["id"]))

    # 3b 단계(m=4)로 새로 매칭된 aptSeq 전체 목록
    tier3b_rows = []
    for cid, t in member_tier_map.items():
        if t != 4:
            continue
        canon_id = alias_to_canon[cid]
        mt = matched[canon_id]
        cx = complexes[cid]
        rtms_jib = f"{cx['sgg']} {cx['dong']} {format_jibun(cx['jibun'])}".strip()
        kapt_jib = f"{mt.get('kaptDong') or ''} {format_jibun(mt.get('kaptJibun'))}".strip() or "-"
        tier3b_rows.append({
            "id": cid,
            "canon_id": canon_id,
            "merged": len(mt.get("members") or ()) > 1,
            "rtms_name": cx["name"],
            "kapt_name": mt["kaptName"],
            "rtms_jibun": rtms_jib,
            "kapt_jibun": kapt_jib,
            "rtms_year": cx["buildYear"],
            "kapt_year": mt.get("kaptUseYear"),
            "n24": len(p24_raw.get(cid, ())),
            "h": mt["h"],
        })
    tier3b_rows.sort(key=lambda x: (-x["n24"], -(x["h"] or 0), x["id"]))

    # 여전히 미매칭인 등재 후보 전체 (국평 건수순 + 원인 분류)
    unmatched_cand_rows = []
    unmatched_reason_counts = collections.Counter()
    for cid in cand_cids:
        if cid in alias_to_canon:
            continue
        cx = complexes[cid]
        reason = classify_unmatched_reason(cid, cx, match_aux)
        unmatched_reason_counts[reason] += 1
        unmatched_cand_rows.append({
            "id": cid,
            "name": cx["name"],
            "sgg": cx["sgg"],
            "dong": cx["dong"],
            "jibun": format_jibun(cx["jibun"]),
            "buildYear": cx["buildYear"],
            "n24": len(p24_raw.get(cid, ())),
            "reason": reason,
        })
    unmatched_cand_rows.sort(key=lambda x: (-x["n24"], x["id"]))

    # 이름 다른 매칭 표본 50건 (최근 24개월 국평 거래 많은 순)
    diff_samples = []
    for cid, mt in matched.items():
        cx = complexes[cid]
        if norm_name_ladder(cx["name"]) != norm_name_ladder(mt["kaptName"]):
            diff_samples.append({
                "id": cid,
                "rtms_name": cx["name"],
                "kapt_name": mt["kaptName"],
                "jibun": f"{cx['sgg']} {cx['dong']} {format_jibun(cx['jibun'])}".strip(),
                "m": mt["m"],
                "n24": len(p24.get(cid, ())),
                "h": mt["h"],
            })
    diff_samples.sort(key=lambda x: (-x["n24"], -(x["h"] or 0), x["id"]))

    diag = {
        "filter_stats": filter_stats,
        "extreme_outliers_40pct": {"all": ext_all, "blank_dealing": ext_blank},
        "total_complexes": len(complexes),
        "total_matched": len(matched),
        "total_matched_aptseq": len(alias_to_canon),
        "cand_24m6_total": len(cand_cids),
        "match_dist_cand": match_dist_cand,
        "match_dist_cand_by_tier_all": match_dist_cand_by_tier_all,
        "merged_tier_cand": merged_tier_cand,
        "merged_rows": merged_rows,
        "tier3b_rows": tier3b_rows,
        "unmatched_cand_rows": unmatched_cand_rows,
        "unmatched_reason_counts": dict(unmatched_reason_counts),
        "diff_samples": diff_samples[:50],
        "diff_total": len(diff_samples),
        "n_counts": n_counts,
        "leader": leader,
        "legacy_ratio_cmp": legacy_ratio_cmp,
        "complexes": complexes,
        "matched": matched,
        "display_map": display_map,
        "all_display_map": all_display_map,
        "qualified_set": qualified_set,
        "display_dup_names": disp_dup_names,
        "display_long_rows": disp_long_rows,
        "display_samples": disp_sample_rows[:50],
        "step_stats": step_stats,
        "hand_calc_pairs": hand_calc_pairs,
    }
    return index_doc, series_doc, diag


def _md_escape(text):
    return str(text or "").replace("|", "\\|").replace("\n", " ").strip()


def format_report_md(index_doc, series_doc, diag, index_size, series_size):
    """data/_ladder_report.md 마크다운 문자열을 생성한다."""
    fs = diag["filter_stats"]
    md = diag["match_dist_cand"]
    md_all = diag.get("match_dist_cand_by_tier_all") or {1: md[1], 2: md[2], 3: md[3], 4: md.get(4, 0)}
    mt_cand = diag.get("merged_tier_cand") or {1: 0, 2: 0, 3: 0, 4: 0}
    cand_n = diag["cand_24m6_total"]
    cand_matched = md[1] + md[2] + md[3] + md.get(4, 0) + md.get("merged", 0)
    cand_rate = (cand_matched / cand_n * 100.0) if cand_n else 0.0
    total_matched_aptseq = diag.get("total_matched_aptseq", diag["total_matched"])
    merged_rows = diag.get("merged_rows") or []
    tier3b_rows = diag.get("tier3b_rows") or []
    unmatched_cand_rows = diag.get("unmatched_cand_rows") or []
    unmatched_reason_counts = diag.get("unmatched_reason_counts") or {}

    basis = index_doc["basis"]
    base = index_doc["base"]
    leader = diag["leader"]
    legacy_cmp = diag.get("legacy_ratio_cmp")
    complexes_meta = diag["complexes"]
    matched_meta = diag["matched"]
    display_map = diag["display_map"]
    all_display_map = diag.get("all_display_map") or display_map
    qualified_set = diag.get("qualified_set") or {c["id"] for c in index_doc["complexes"]}
    cxs = index_doc["complexes"]

    win_counts = collections.Counter(c["now_window"] for c in cxs)
    range_ok_cnt = sum(1 for c in cxs if c["range"]["ok"])

    merged_aptseq_total = sum(len(r["members"]) for r in merged_rows)
    lines = [
        "# 서울 아파트 계보 빌드 보고서",
        "",
        f"- 생성일: {index_doc['updated']}",
        f"- 대상 기간: {basis['from']} ~ {basis['to']} ({basis['quarters'][0]} ~ {basis['quarters'][1]}, {basis['quarter_count']}분기)",
        f"- 국평 구간: 전용 {AREA_MIN}㎡ 이상 ~ {AREA_MAX}㎡ 미만 (환산 금지)",
        f"- 등재 조건: 세대수 {MIN_HOUSEHOLDS}↑ 및 최근 24개월 국평 유효 거래 {basis['min_deals_24m']}건↑ (step={index_doc['step_pp']}%p)",
        "",
        "## 1. 거래 거르기 단계별 건수",
        "",
        "| 단계 | 건수 |",
        "|---|---:|",
        f"| 원본 거래 전체 | {fs['total_raw']:,} |",
        f"| 1) 계약 해제 제외 | -{fs['cancelled']:,} |",
        f"| 2) 토지임대부 제외 | -{fs['land_leasehold']:,} |",
        f"| 3) 직거래 제외 (빈칸 통과) | -{fs['direct_deal']:,} |",
        f"| 4) 공공기관 매도·매수 제외 (빈칸 통과) | -{fs['public_entity']:,} |",
        f"| 5) 같은 날·같은 단지 법인 3건↑ 일괄 제외 | -{fs['corp_bulk']:,} |",
        f"| 필수값 누락/비정상 제외 | -{fs['invalid']:,} |",
        f"| **유효 거래 (전 평형)** | **{fs['kept_all']:,}** |",
        f"| **유효 거래 (국평 80~86㎡)** | **{fs['kept_gukpyeong']:,}** |",
        "",
        f"> 참고 진단(미제외): 단지×연도 5건↑ 중 중위값 대비 ±40% 벗어난 국평 거래 {diag['extreme_outliers_40pct']['all']:,}건 "
        f"(이 중 거래유형 빈칸 구간 {diag['extreme_outliers_40pct']['blank_dealing']:,}건).",
        "",
        "## 2. K-apt 매칭률",
        "",
        f"- 전체 실거래 단지(aptSeq): {diag['total_complexes']:,}곳 중 {total_matched_aptseq:,}곳 매칭 "
        f"({(total_matched_aptseq / diag['total_complexes'] * 100.0) if diag['total_complexes'] else 0.0:.1f}%) "
        f"→ 계보 단지 {diag['total_matched']:,}곳 (N:1 합침 {len(merged_rows):,}단지: {merged_aptseq_total:,} aptSeq → {len(merged_rows):,}곳)",
        f"- **등재 후보(최근 24개월 국평 {DEFAULT_MIN_DEALS_24M}건↑, 원본 aptSeq) 단지**: "
        f"**{cand_n:,}곳 중 {cand_matched:,}곳 매칭 ({cand_rate:.1f}%)**",
        f"  - 단계별 합계(1:1 + 합침 포함): 1단 {md_all[1]:,} · 2단 {md_all[2]:,} · 3단 {md_all[3]:,} · 3b단 {md_all[4]:,} "
        f"(합침 내역: 1단 {mt_cand[1]:,} · 2단 {mt_cand[2]:,} · 3단 {mt_cand[3]:,} · 3b단 {mt_cand[4]:,})",
        "",
        "| 매칭 단계 | 후보 aptSeq 수 | 비중 |",
        "|---|---:|---:|",
    ]
    for label, cnt in (
        ("1단 (지번, 1:1)", md[1]),
        ("2단 (도로명, 1:1)", md[2]),
        ("3단 (동+이름+준공±1, 1:1)", md[3]),
        ("3b단 (구+이름포함+준공±1, 1:1)", md.get(4, 0)),
        (f"N:1 합침 (합친 단지 {md.get('merged_groups', 0):,}곳)", md.get("merged", 0)),
        ("미매칭", md["unmatched"]),
    ):
        pct = (cnt / cand_n * 100.0) if cand_n else 0.0
        lines.append(f"| {label} | {cnt:,} | {pct:.1f}% |")

    lines.extend([
        "",
        f"### 2-1. N:1 합친 단지 전체 ({len(merged_rows):,}곳)",
        "",
    ])
    if merged_rows:
        lines.extend([
            "| id | members (aptSeq · 실거래 이름) | K-apt 이름 | 세대수 | 단계 | 24m 국평 | 등재 |",
            "|---|---|---|---:|---|---:|---|",
        ])
        for r in merged_rows:
            h_str = f"{r['h']:,}" if r["h"] is not None else "-"
            tier_str = "+".join(format_match_tier(t) for t in r["tiers"])
            q_str = "O" if r["qualified"] else ""
            lines.append(
                f"| {_md_escape(r['id'])} | {_md_escape(r['member_desc'])} | "
                f"{_md_escape(r['kapt_name'])} | {h_str} | {tier_str} | {r['n24']:,} | {q_str} |"
            )
    else:
        lines.append("- 없음 (0곳)")

    lines.extend([
        "",
        f"### 2-2. 3b 단계(이름 포함)로 새로 매칭된 단지 전체 ({len(tier3b_rows):,}건)",
        "",
    ])
    if tier3b_rows:
        lines.extend([
            "| 실거래 이름 | K-apt 이름 | 지번 (실거래 / K-apt) | 연도 (실거래 / K-apt) | 비고 |",
            "|---|---|---|---|---|",
        ])
        for r in tier3b_rows:
            ry = str(r["rtms_year"]) if r["rtms_year"] is not None else "-"
            ky = str(r["kapt_year"]) if r["kapt_year"] is not None else "-"
            note = f"합침({r['canon_id']})" if r["merged"] else "1:1"
            lines.append(
                f"| {_md_escape(r['rtms_name'])} | {_md_escape(r['kapt_name'])} | "
                f"{_md_escape(r['rtms_jibun'])} / {_md_escape(r['kapt_jibun'])} | "
                f"{ry} / {ky} | {note} |"
            )
    else:
        lines.append("- 없음 (0건)")

    top40_unmatched = unmatched_cand_rows[:40]
    lines.extend([
        "",
        f"### 2-3. 여전히 미매칭인 등재 후보 상위 {len(top40_unmatched)} (전체 {len(unmatched_cand_rows):,}곳, 24m 국평 건수순)",
        "",
    ])
    if unmatched_reason_counts:
        reason_parts = [
            f"{k} {v:,}" for k, v in sorted(unmatched_reason_counts.items(), key=lambda x: (-x[1], x[0]))
        ]
        lines.append(f"- 원인 분류 요약: {' · '.join(reason_parts)}")
        lines.append("")
    if top40_unmatched:
        lines.extend([
            "| 순위 | aptSeq | 실거래 이름 | 구·동 | 지번 | 준공 | 24m 국평 | 원인 분류 |",
            "|---:|---|---|---|---|---:|---:|---|",
        ])
        for idx_u, r in enumerate(top40_unmatched, 1):
            by_str = str(r["buildYear"]) if r["buildYear"] is not None else "-"
            lines.append(
                f"| {idx_u} | {_md_escape(r['id'])} | {_md_escape(r['name'])} | "
                f"{_md_escape(r['sgg'] + ' ' + r['dong'])} | {_md_escape(r['jibun'])} | "
                f"{by_str} | {r['n24']:,} | {_md_escape(r['reason'])} |"
            )
    else:
        lines.append("- 없음 (0곳)")

    lines.extend([
        "",
        f"## 3. 이름 다른 매칭 표본 (상위 {len(diag['diff_samples'])}건 / 전체 {diag['diff_total']:,}건)",
        "",
        "| 실거래 이름 | K-apt 이름 | 지번 | 단계 |",
        "|---|---|---|---:|",
    ])
    for s in diag["diff_samples"]:
        lines.append(
            f"| {_md_escape(s['rtms_name'])} | {_md_escape(s['kapt_name'])} | "
            f"{_md_escape(s['jibun'])} | {format_match_tier(s['m'])} |"
        )

    lines.extend([
        "",
        "## 4. N 기준별 등재 단지 수 (세대수 350↑)",
        "",
        "| 최근 24개월 국평 최소 건수 (N) | 등재 단지 수 |",
        "|---:|---:|",
    ])
    for k in (4, 6, 8, 10):
        lines.append(f"| {k}건↑ | {diag['n_counts'][k]:,} |")

    rule_desc = {
        "yearly_cap_top50": "마감 연도 명단 50곳 중 현재값 보유 단지 중앙값 (≥25곳)",
        "yearly_cap_top50_prev_year_now": "마감 연도 현재값 보유 25곳 미만 → 직전 연도 명단으로 폴백",
        "yearly_cap_top50_insufficient_now": "마감·직전 연도 모두 현재값 보유 25곳 미만 → base.now=null",
    }.get(base["rule"], base["rule"])

    base_now_str = f"{base['now']:,}만원" if base["now"] is not None else "없음"
    under25 = leader.get("under25_quarters") or []
    under25_str = (
        ", ".join(f"{u['quarter']}({u['n']}곳)" for u in under25) + f" (총 {len(under25)}분기)"
        if under25
        else "없음 (0분기)"
    )
    end_y = leader["end_year"]
    cur_entries = leader["year_entries"].get(end_y, [])
    cur_qual_cnt = sum(1 for item in cur_entries if item["id"] in qualified_set)

    lines.extend([
        "",
        f"## 5. 기준(100%) {base['label']} (시가총액 상위 50단지)",
        "",
        f"- 적용 규칙: **{rule_desc}** (기준 연도 `{leader['base_now_year']}`, `used_prev_year={leader['used_prev_year']}`)",
        f"- 지금 기준값 (`base.now`): **{base_now_str}** (참여 단지 `now_n={base['now_n']}`곳)",
        f"- 지금 명단({end_y}년): {len(cur_entries)}곳 (이 중 현행 등재 단지 {cur_qual_cnt}곳 · 미등재 {len(cur_entries) - cur_qual_cnt}곳)",
        f"- 17곳(명단 1/3) 미만 분기 목록 (P_base=null): {under25_str}",
        "",
        "### 5-1. 연도별 명단 수 · 전년 대비 바뀐 수",
        "",
        "| 연도 | 3건↑ 후보 수 | 명단 수 | 전년 대비 바뀐 수(신규) | 전년 대비 이탈 수 |",
        "|---|---:|---:|---:|---:|",
    ])
    for ys in leader.get("year_stats") or []:
        add_s = "-" if ys["added"] is None else f"{ys['added']:,}"
        rem_s = "-" if ys["removed"] is None else f"{ys['removed']:,}"
        lines.append(
            f"| {ys['year']} | {ys['eligible_count']:,} | {ys['list_count']:,} | {add_s} | {rem_s} |"
        )

    lines.extend([
        "",
        f"### 5-2. 지금 명단 50 ({end_y}년, 시가총액 순)",
        "",
        "| 순위 | 이름 | 구 | 세대수 | 국평 중위(만원) | 시총(억) | 등재 |",
        "|---:|---|---|---:|---:|---:|---|",
    ])
    for rank_i, item in enumerate(cur_entries, 1):
        cid = item["id"]
        dname = all_display_map[cid][0] if cid in all_display_map else complexes_meta[cid]["name"]
        q_mark = "O" if cid in qualified_set else ""
        lines.append(
            f"| {rank_i} | {_md_escape(dname)} | {_md_escape(item['sgg'])} | "
            f"{item['h']:,} | {item['med']:,} | {item['cap_eok']:,} | {q_mark} |"
        )

    lines.extend([
        "",
        "### 5-3. P_base 분기별 값과 참여 단지 수",
        "",
        "| 분기 | 명단 연도 | P_base(만원) | 참여 단지 수(2건↑) | 비고 |",
        "|---|---|---:|---:|---|",
    ])
    for qd in leader.get("quarter_diag") or []:
        val_s = f"{qd['value']:,}" if qd["value"] is not None else "null"
        note_s = "17곳 미만" if qd["value"] is None else ""
        lines.append(
            f"| {qd['quarter']} | {qd['year']} | {val_s} | {qd['n']:,} | {note_s} |"
        )

    lines.extend([
        "",
        "### 5-4. 기존 3단지 기준 대비 ratio_now 변화 요약",
        "",
    ])
    if legacy_cmp:
        l_names = "·".join(legacy_cmp["legacy_names"])
        lines.extend([
            f"- 기존 3단지 기준({l_names}): `base.now = {legacy_cmp['legacy_base_now']:,}만원`",
            f"- 새 기준({base['label']}): `base.now = {legacy_cmp['new_base_now']:,}만원` (배수 {legacy_cmp['scale_factor']:.3f}배)",
            f"- 현재값 보유 {legacy_cmp['count']:,}단지 `ratio_now` 중앙값: "
            f"**{legacy_cmp['old_ratio_median']:.1f}% → {legacy_cmp['new_ratio_median']:.1f}%**",
            f"- 단지별 변화량(`새 ratio_now - 기존 ratio_now`) 중앙값: "
            f"**{legacy_cmp['diff_pp_median']:+.1f}%p** (최소 {legacy_cmp['diff_pp_min']:+.1f}%p ~ 최대 {legacy_cmp['diff_pp_max']:+.1f}%p)",
        ])
    else:
        lines.append("- 비교 불가 (기준 현재값 없음)")

    lines.extend([
        "",
        "## 6. 등재 요약 및 출력 파일 크기",
        "",
        f"- 등재 단지 수 (N={basis['min_deals_24m']}): **{len(cxs):,}곳** (순위 부여 `ranked_count`={index_doc['ranked_count']:,} · 거래적음 `few_count`={index_doc['few_count']:,})",
        f"  - 현재값 창 분포: 6개월 {win_counts.get('6m', 0):,}곳 · 12개월 {win_counts.get('12m', 0):,}곳 · 거래적음(few) {win_counts.get('few', 0):,}곳",
        f"  - 역사 범위 자격 충족(≥16분기 & ≥5년): {range_ok_cnt:,}곳 / 미달 {len(cxs) - range_ok_cnt:,}곳",
        f"- `data/ladder-index.json`: {index_size:,} bytes ({index_size / 1024:.1f} KB)",
        f"- `data/ladder-series-seoul.json`: {series_size:,} bytes ({series_size / 1024:.1f} KB)",
        "",
        "## 7. 한 칸 위(`up`) 및 좁음 순위 분포 (step 3 / 5 / 10)",
        "",
        "| step (%p) | found | 같은 구 (sgg) | 서울 전체 (seoul) | no_upper | no_now | narrow_ok | narrow_k=1 | 역대최대초과 (k>n) |",
        "|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ])
    for st in diag["step_stats"]:
        lines.append(
            f"| {st['step_pp']} | {st['found']:,} | {st['sgg']:,} | {st['seoul']:,} | "
            f"{st['no_upper']:,} | {st['no_now']:,} | {st['narrow_ok']:,} | "
            f"{st['narrow_k1']:,} | {st['narrow_wider']:,} |"
        )

    active_up_found = sum(1 for c in cxs if c["up"]["status"] == "found")
    active_narrow_ok = sum(1 for c in cxs if c["up"]["narrow_ok"])
    active_narrow_k1 = sum(1 for c in cxs if c["up"]["narrow_ok"] and c["up"]["narrow_k"] == 1)
    lines.extend([
        "",
        f"- 현재 설정(`--step {index_doc['step_pp']}`) 요약: found {active_up_found:,}곳 · "
        f"narrow_ok {active_narrow_ok:,}곳 · narrow_k=1(역대 가장 좁음) {active_narrow_k1:,}곳",
        "",
        f"## 8. 좁음 순위 손계산 대조 표본 ({len(diag['hand_calc_pairs'])}쌍)",
        "",
    ])
    for p_idx, pair in enumerate(diag["hand_calc_pairs"], 1):
        me_cx = pair["me"]
        up_cx = pair["up"]
        u = pair["up_info"]
        v_pts = pair["v_points"]
        less_cnt = sum(1 for pt in v_pts if pt[5] < u["g_now"])
        lines.extend([
            f"### 표본 {p_idx}: {_md_escape(me_cx['display_name'])} ({me_cx['sgg']} {me_cx['dong']}, {me_cx['id']}) "
            f"→ {_md_escape(up_cx['display_name'])} ({up_cx['sgg']} {up_cx['dong']}, {up_cx['id']})",
            "",
            f"- 현재값: 내 단지 {me_cx['now']:,}만원({me_cx['now_window']}, {me_cx['ratio_now']}%) → "
            f"한 칸 위 {up_cx['now']:,}만원({up_cx['now_window']}, {up_cx['ratio_now']}%, scope={u['scope']})",
            f"- 차이: gap_man = {u['gap_man']:,}만원 · g_now = round({up_cx['now']} / {me_cx['now']}, 2) = **{u['g_now']:.2f}**",
            f"- 유효 분기 V: {pair['narrow_n']}분기 (관측 {pair['narrow_span']}년, narrow_ok={pair['narrow_ok']})",
            f"- k 세기: `G(t) < {u['g_now']:.2f}` 분기 {less_cnt}개 → **narrow_k = 1 + {less_cnt} = {pair['narrow_k']} / {pair['narrow_n']}**",
            "",
            "| 분기 | P_me(만원) | 건수_me | P_up(만원) | 건수_up | G(t)=round(P_up/P_me,2) | G(t)<g_now |",
            "|---|---:|---:|---:|---:|---:|---|",
        ])
        for q_lbl, pm, cm, pu, cu, gt in v_pts:
            flag = "Y" if gt < u["g_now"] else ""
            lines.append(f"| {q_lbl} | {pm:,} | {cm} | {pu:,} | {cu} | {gt:.2f} | {flag} |")
        lines.append("")

    dup_cnt = len(diag["display_dup_names"])
    long_rows = diag["display_long_rows"]
    lines.extend([
        "## 9. 표시 이름(`display_name`) 점검",
        "",
        f"- 등재 단지 중 같은 `display_name` 남은 것: **{dup_cnt}건**"
        + (f" ({', '.join(diag['display_dup_names'][:10])})" if dup_cnt else " (중복 0 확인)"),
        f"- 20자 초과 긴 이름: **{len(long_rows)}건**",
        "",
        f"### 표시 이름 표본 ({len(diag['display_samples'])}건)",
        "",
        "| name_rtms | kaptName | display_name | 규칙 |",
        "|---|---|---|---|",
    ])
    for row in diag["display_samples"]:
        lines.append(
            f"| {_md_escape(row['name_rtms'])} | {_md_escape(row['kapt_name'])} | "
            f"{_md_escape(row['display_name'])} | {row['rule']} |"
        )

    lines.extend([
        "",
        f"### 20자 초과 긴 이름 표 ({len(long_rows)}건)",
        "",
    ])
    if long_rows:
        lines.extend([
            "| display_name | 글자수 | 구·동 | name_rtms |",
            "|---|---:|---|---|",
        ])
        for c in long_rows:
            lines.append(
                f"| {_md_escape(c['display_name'])} | {len(c['display_name'])} | "
                f"{_md_escape(c['sgg'] + ' ' + c['dong'])} | {_md_escape(c['name_rtms'])} |"
            )
    else:
        lines.append("- 없음 (0건)")

    ranked_cxs = [c for c in cxs if c["rank"] is not None]
    top10_rank = ranked_cxs[:10]
    bot5_rank = ranked_cxs[-5:] if len(ranked_cxs) > 10 else ranked_cxs[len(top10_rank):]

    def _rank_row(c):
        u = c["up"]
        up_lbl = f"{u['display_name']} (+{u['gap_man']:,}만)" if u["status"] == "found" else u["status"]
        r_str = f"{c['ratio_now']:.1f}%" if c["ratio_now"] is not None else "-"
        return (
            f"| {c['rank']} | {_md_escape(c['display_name'])} | {_md_escape(c['sgg'] + ' ' + c['dong'])} | "
            f"{c['h']:,} | {c['now']:,} | {r_str} | {c['now_window']} | {_md_escape(up_lbl)} |"
        )

    lines.extend([
        "",
        f"## 10. 순위 상위 10 · 하위 5 (ranked_count={index_doc['ranked_count']:,} · few_count={index_doc['few_count']:,})",
        "",
        "### 상위 10",
        "",
        "| 순위 | 표시 이름 | 구·동 | 세대수 | 현재값(만원) | 비율 | 창 | 한 칸 위 |",
        "|---:|---|---|---:|---:|---:|---|---|",
    ])
    for c in top10_rank:
        lines.append(_rank_row(c))

    lines.extend([
        "",
        "### 하위 5",
        "",
        "| 순위 | 표시 이름 | 구·동 | 세대수 | 현재값(만원) | 비율 | 창 | 한 칸 위 |",
        "|---:|---|---|---:|---:|---:|---|---|",
    ])
    for c in bot5_rank:
        lines.append(_rank_row(c))
    lines.append("")

    return "\n".join(lines)


def load_seoul_raw_files(start_ym, end_ym=None):
    """data/_rtms_dev/ 에서 서울 25구 원자료 파일을 읽는다.

    반환: (raw_items, actual_end_ym, err_code)
    err_code: None | "missing" | "read_error"
    """
    if not RTMS_DEV_DIR.exists():
        return None, None, "missing"

    matched_files = []
    for p in sorted(RTMS_DEV_DIR.iterdir()):
        if not p.is_file():
            continue
        m = _RE_RTMS_FILE.match(p.name)
        if not m:
            continue
        lawd, ym = m.group(1), m.group(2)
        if lawd not in SEOUL_LAWD_SET:
            continue
        if ym < start_ym:
            continue
        if end_ym and ym > end_ym:
            continue
        matched_files.append((lawd, ym, p))

    if not matched_files:
        return None, None, "missing"

    actual_end = end_ym or max(ym for _, ym, _ in matched_files)
    all_items = []
    for lawd, ym, p in matched_files:
        if ym > actual_end:
            continue
        rows, err = safe_load_json(p, retries=1, delay=0.5)
        if err is not None or not isinstance(rows, list):
            return None, None, "read_error"
        for r in rows:
            if isinstance(r, dict):
                if not r.get("sggCd"):
                    r = dict(r)
                    r["_lawd"] = lawd
                all_items.append(r)
    return all_items, actual_end, None


# ---------------------------------------------------------------- 9. 자가검증

def selftest():
    """키·원자료 없이 가짜 자료로 전체 핵심 규칙을 검증한다."""
    ok = 0
    bad = 0

    def ck(name, cond, detail=""):
        nonlocal ok, bad
        if cond:
            ok += 1
            print(f"  OK  {name}" + (f" [{detail}]" if detail else ""))
        else:
            bad += 1
            print(f"  NG  {name}" + (f" [{detail}]" if detail else ""))

    def make_trade(**kw):
        base = {
            "aptNm": "테스트아파트",
            "aptSeq": "11110-1000",
            "sggCd": "11110",
            "umdCd": "11800",
            "umdNm": "내수동",
            "bonbun": "0073",
            "bubun": "0000",
            "jibun": "73",
            "landCd": "1",
            "roadNm": "새문안로3길",
            "roadNmBonbun": "00023",
            "roadNmBubun": "00000",
            "buildYear": "2010",
            "dealAmount": "100,000",
            "excluUseAr": "84.95",
            "floor": "10",
            "dealYear": "2026",
            "dealMonth": "9",
            "dealDay": "10",
            "cdealType": "",
            "cdealDay": "",
            "landLeaseholdGbn": "N",
            "dealingGbn": "중개거래",
            "slerGbn": "개인",
            "buyerGbn": "개인",
        }
        base.update(kw)
        return base

    print("[1. 거래 거르기 5종]")
    sample_raw = [
        make_trade(),                                               # 정상
        make_trade(cdealType="O"),                                  # 1a 해제 cdealType
        make_trade(cdealDay="26.10.01"),                            # 1b 해제 cdealDay
        make_trade(landLeaseholdGbn="Y"),                           # 2a 토지임대부 Y
        make_trade(aptNm="서초(토지임대부)"),                       # 2b 토지임대부 이름
        make_trade(dealingGbn="직거래"),                            # 3a 직거래 제외
        make_trade(dealingGbn="", dealYear="2018"),                 # 3b 빈칸 통과
        make_trade(slerGbn="공공기관"),                             # 4a 공공기관 매도
        make_trade(buyerGbn="공공기관"),                            # 4b 공공기관 매수
        make_trade(slerGbn="", buyerGbn="", dealYear="2019"),       # 4c 빈칸 통과
        # 5) 같은 날·같은 단지 법인 3건 일괄(모두 제외) + 같은 날 개인 1건(통과)
        make_trade(aptSeq="11110-2000", dealDay="15", slerGbn="법인"),
        make_trade(aptSeq="11110-2000", dealDay="15", buyerGbn="법인"),
        make_trade(aptSeq="11110-2000", dealDay="15", slerGbn="법인"),
        make_trade(aptSeq="11110-2000", dealDay="15", slerGbn="개인", buyerGbn="개인"),
        # 같은 날 법인 2건은 통과
        make_trade(aptSeq="11110-2000", dealDay="16", slerGbn="법인"),
        make_trade(aptSeq="11110-2000", dealDay="16", buyerGbn="법인"),
    ]
    kept, st = filter_deals(sample_raw)
    ck("해제 2건 제외", st["cancelled"] == 2, f"{st['cancelled']}")
    ck("토지임대부 2건 제외", st["land_leasehold"] == 2, f"{st['land_leasehold']}")
    ck("직거래 1건 제외 (빈칸 통과)", st["direct_deal"] == 1, f"{st['direct_deal']}")
    ck("공공기관 2건 제외 (빈칸 통과)", st["public_entity"] == 2, f"{st['public_entity']}")
    ck("법인 3건↑ 일괄 3건 제외 (개인·2건 통과)", st["corp_bulk"] == 3, f"{st['corp_bulk']}")
    ck("총 통과 6건", len(kept) == 6, f"{len(kept)}")

    print("\n[2. 국평 전용면적 경계]")
    ck("79.99 제외", is_gukpyeong(79.99) is False)
    ck("80.0 포함", is_gukpyeong(80.0) is True)
    ck("85.99 포함", is_gukpyeong(85.99) is True)
    ck("86.0 제외", is_gukpyeong(86.0) is False)
    ck("None 제외", is_gukpyeong(None) is False)

    print("\n[3. 지번·도로명 파싱]")
    ck("지번 '73-'", parse_jibun("73-") == (False, 73, 0))
    ck("지번 '73-1'", parse_jibun("73-1") == (False, 73, 1))
    ck("지번 '산 12-3'", parse_jibun("산 12-3") == (True, 12, 3))
    ck("kaptAddr '73-' 추출",
       parse_jibun("서울특별시 종로구 내수동 73- 경희궁의아침4단지") == (False, 73, 0))
    ck("kaptAddr 동이름 숫자('보문동1가') 무시",
       parse_jibun("서울특별시 성북구 보문동1가 196-11 보문센트럴아이파크아파트") == (False, 196, 11))
    ck("kaptAddr 지번 없음 → None",
       parse_jibun("서울특별시 중랑구 망우동  신내역 힐데스하임아파트") is None)
    ck("도로명 일반",
       parse_doro("서울특별시 종로구 새문안로3길 23") == ("새문안로3길", 23, 0))
    ck("도로명 중간 동/가 포함",
       parse_doro("서울특별시 성북구 보문동1가 고려대로6길 8") == ("고려대로6길", 8, 0))
    ck("도로명 본·부번",
       parse_doro("서울특별시 관악구 조원로 5-12") == ("조원로", 5, 12))

    print("\n[4. 이름 정규화]")
    ck("'2단지' 보존", norm_name_ladder("구의현대 2단지 아파트") == "구의현대2단지")
    ck("2단지 != 6단지", norm_name_ladder("구의현대2단지") != norm_name_ladder("구의현대6단지"))
    ck("'3차' 보존", norm_name_ladder("래미안 3차 아파트") == "래미안3차")
    ck("괄호 안 단지번호 통일", norm_name_ladder("경희궁자이(2단지)") == norm_name_ladder("경희궁자이 2단지"))
    ck("괄호 안 지번 제거", norm_name_ladder("용산푸르지오써밋(420)") == "용산푸르지오써밋")
    ck("e-편한 = e편한 = 이편한",
       norm_name_ladder("용산파크 e-편한세상")
       == norm_name_ladder("용산파크e편한세상아파트")
       == norm_name_ladder("용산파크 이편한세상"))

    print("\n[5. K-apt 1·2·3단 매칭 및 1:1 유일 검증]")
    fake_complexes = {
        "C1": {"id": "C1", "name": "가나다", "dong": "내수동", "sggCd": "11110", "sgg": "종로구",
               "bjd10": "1111011800", "jibun": (False, 73, 0), "doro": None, "all_doros": [], "buildYear": 2004},
        "C2": {"id": "C2", "name": "청솔우성", "dong": "답십리동", "sggCd": "11230", "sgg": "동대문구",
               "bjd10": "1123010500", "jibun": (False, 80, 0), "doro": None, "all_doros": [], "buildYear": 2000},
        "C_AMBIG_1N": {"id": "C_AMBIG_1N", "name": "현대", "dong": "구의동", "sggCd": "11215", "sgg": "광진구",
                       "bjd10": "1121510300", "jibun": (False, 600, 0), "doro": None, "all_doros": [], "buildYear": 1998},
        "C_TIER2": {"id": "C_TIER2", "name": "신축테스트", "dong": "평동", "sggCd": "11110", "sgg": "종로구",
                    "bjd10": "1111017700", "jibun": (False, 999, 0), "doro": ("경교장길", 35, 0),
                    "all_doros": [("11110", "경교장길", 35, 0)], "buildYear": 2017},
        "C_TIER3": {"id": "C_TIER3", "name": "e-편한세상 2단지(12)", "dong": "창신동", "sggCd": "11110", "sgg": "종로구",
                    "bjd10": "1111017400", "jibun": (False, 888, 0), "doro": None, "all_doros": [], "buildYear": 2015},
        "C_TIER3_BADYR": {"id": "C_TIER3_BADYR", "name": "연도틀림", "dong": "창신동", "sggCd": "11110", "sgg": "종로구",
                          "bjd10": "1111017400", "jibun": (False, 777, 0), "doro": None, "all_doros": [], "buildYear": 2010},
        # N:1 충돌 테스트 (서로 다른 2개 aptSeq 가 동일 지번·동일 연도 K-apt 1개를 가리킴)
        "C_N1_A": {"id": "C_N1_A", "name": "분할A", "dong": "옥수동", "sggCd": "11200", "sgg": "성동구",
                   "bjd10": "1120011300", "jibun": (False, 500, 0), "doro": None, "all_doros": [], "buildYear": 2016},
        "C_N1_B": {"id": "C_N1_B", "name": "분할B", "dong": "옥수동", "sggCd": "11200", "sgg": "성동구",
                   "bjd10": "1120011300", "jibun": (False, 500, 0), "doro": None, "all_doros": [], "buildYear": 2016},
    }
    fake_basis = {
        "K1": {"kaptCode": "K1", "kaptName": "경희궁의아침4단지", "bjdCode": "1111011800",
               "kaptAddr": "서울특별시 종로구 내수동 73- 경희궁의아침4단지", "doroJuso": "",
               "kaptdaCnt": 0.0, "hoCnt": 410, "kaptUsedate": "20040517"},
        "K2_A": {"kaptCode": "K2_A", "kaptName": "답십리청솔우성", "bjdCode": "1123010500",
                 "kaptAddr": "서울특별시 동대문구 답십리동 80 답십리청솔우성", "doroJuso": "",
                 "kaptdaCnt": 1110.0, "hoCnt": 1110, "kaptUsedate": "20000318"},
        "K2_B": {"kaptCode": "K2_B", "kaptName": "답십리청솔우성제2", "bjdCode": "1123010500",
                 "kaptAddr": "서울특별시 동대문구 답십리동 80 답십리청솔우성제2", "doroJuso": "",
                 "kaptdaCnt": 432.0, "hoCnt": 432, "kaptUsedate": "20000318"},
        "K_AMB1": {"kaptCode": "K_AMB1", "kaptName": "구의현대1단지", "bjdCode": "1121510300",
                   "kaptAddr": "서울특별시 광진구 구의동 600 구의현대1단지", "doroJuso": "",
                   "kaptdaCnt": 500.0, "hoCnt": 500, "kaptUsedate": "19980501"},
        "K_AMB2": {"kaptCode": "K_AMB2", "kaptName": "구의현대2단지", "bjdCode": "1121510300",
                   "kaptAddr": "서울특별시 광진구 구의동 600 구의현대2단지", "doroJuso": "",
                   "kaptdaCnt": 600.0, "hoCnt": 600, "kaptUsedate": "19980501"},
        "K_T2": {"kaptCode": "K_T2", "kaptName": "경희궁자이3단지", "bjdCode": "1111017700",
                 "kaptAddr": "서울특별시 종로구 평동 233 경희궁자이3단지",
                 "doroJuso": "서울특별시 종로구 경교장길 35",
                 "kaptdaCnt": 589.0, "hoCnt": 589, "kaptUsedate": "20170228"},
        "K_T3": {"kaptCode": "K_T3", "kaptName": "이편한세상 2단지 아파트", "bjdCode": "1111017400",
                 "kaptAddr": "서울특별시 종로구 창신동  이편한세상 2단지 아파트", "doroJuso": "",
                 "kaptdaCnt": 450.0, "hoCnt": 450, "kaptUsedate": "20160301"},
        "K_T3_BAD": {"kaptCode": "K_T3_BAD", "kaptName": "연도틀림아파트", "bjdCode": "1111017400",
                     "kaptAddr": "서울특별시 종로구 창신동  연도틀림아파트", "doroJuso": "",
                     "kaptdaCnt": 400.0, "hoCnt": 400, "kaptUsedate": "20120301"},
        "K_N1": {"kaptCode": "K_N1", "kaptName": "옥수파크힐스", "bjdCode": "1120011300",
                 "kaptAddr": "서울특별시 성동구 옥수동 500 옥수파크힐스", "doroJuso": "",
                 "kaptdaCnt": 1976.0, "hoCnt": 1976, "kaptUsedate": "20161201"},
        "K_NULL": None,
    }
    mt = match_kapt(fake_complexes, fake_basis)
    ck("1단 지번 매칭 + kaptdaCnt=0 → hoCnt 폴백",
       mt.get("C1") and mt["C1"]["kapt"] == "K1" and mt["C1"]["m"] == 1 and mt["C1"]["h"] == 410)
    ck("1단 동일 지번 2개 → 이름+준공(±1) 1개 특정",
       mt.get("C2") and mt["C2"]["kapt"] == "K2_A" and mt["C2"]["m"] == 1)
    ck("1:N 모호(동일 지번·동일 연도·구분 불가) → 미매칭", "C_AMBIG_1N" not in mt)
    ck("2단 도로명 매칭", mt.get("C_TIER2") and mt["C_TIER2"]["kapt"] == "K_T2" and mt["C_TIER2"]["m"] == 2)
    ck("3단 동+이름정규화+준공±1 매칭",
       mt.get("C_TIER3") and mt["C_TIER3"]["kapt"] == "K_T3" and mt["C_TIER3"]["m"] == 3)
    ck("3단 준공연도 차이 2년 → 미매칭", "C_TIER3_BADYR" not in mt)
    ck("N:1 동일 연도(2개 aptSeq → 1개 K-apt) → 1개 계보 단지로 합침",
       mt.get("C_N1_A") and mt["C_N1_A"]["kapt"] == "K_N1"
       and mt["C_N1_A"]["members"] == ["C_N1_A", "C_N1_B"]
       and "C_N1_B" not in mt)

    print("\n[6. 분기 집계 null · thin]")
    qs = ["2025Q1", "2025Q2", "2025Q3", "2025Q4"]
    q_recs = [
        {"id": "X", "year": 2025, "month": 4, "price": 100000},  # Q2: 1건
        {"id": "X", "year": 2025, "month": 7, "price": 100000},  # Q3: 2건
        {"id": "X", "year": 2025, "month": 8, "price": 110000},
        {"id": "X", "year": 2025, "month": 10, "price": 100000}, # Q4: 3건
        {"id": "X", "year": 2025, "month": 11, "price": 120000},
        {"id": "X", "year": 2025, "month": 12, "price": 140000},
    ]
    ag = aggregate_quarters(q_recs, qs)["X"]
    ck("0건 분기 = None (보간 금지)", ag[0] is None)
    ck("1건 분기 = thin: True", ag[1] == {"median": 100000, "count": 1, "thin": True})
    ck("2건 분기 = thin: True", ag[2] == {"median": 105000, "count": 2, "thin": True})
    ck("3건 분기 = thin: False", ag[3] == {"median": 120000, "count": 3, "thin": False})

    print("\n[7. 비율·범위·백분위 손계산 및 현재값 창]")
    qs20 = quarter_list("202101", "202512")  # 20분기 (5.0년)
    c_row = [
        {"median": 40000, "count": 3, "thin": False},  # 2021Q1 -> 40.0
        {"median": 45000, "count": 2, "thin": True},   # 2021Q2 -> 45.0
        {"median": 10000, "count": 1, "thin": True},   # 2021Q3 -> 제외(1건)
        None,                                          # 2021Q4 -> 제외(0건)
    ] + [{"median": 50000, "count": 3, "thin": False}] * 12 + [
        {"median": 55000, "count": 3, "thin": False},  # 2025Q1 -> 55.0
        {"median": 60000, "count": 3, "thin": False},  # 2025Q2 -> 60.0
        {"median": 90000, "count": 3, "thin": False},  # 2025Q3 -> 제외(기준 1건)
        {"median": 50000, "count": 2, "thin": True},   # 2025Q4 -> 50.0
    ]
    b_row = [[100000, 10]] * 18 + [[100000, 1], [100000, 2]]
    r_now, gap, rng = compute_ratio_and_range(c_row, b_row, qs20, 55000, 100000)
    ck("현재 비율 55.0%", r_now == 55.0, str(r_now))
    ck("기준 차액 45,000만원", gap == 45000, str(gap))
    ck("범위 자격 ok=True (17분기·5.0년)", rng["ok"] is True and rng["q_count"] == 17 and rng["span_years"] == 5.0)
    ck("최저 40.0 (2021Q1) — 1건 분기 10.0 제외", rng["min"] == 40.0 and rng["minQ"] == "2021Q1")
    ck("최고 60.0 (2025Q2) — 기준 1건 분기 90.0 제외", rng["max"] == 60.0 and rng["maxQ"] == "2025Q2")
    ck("중앙 50.0", rng["med"] == 50.0)
    ck("경험 백분위 16/17 = 94.1%", rng["pctl"] == 94.1, str(rng["pctl"]))

    # 유효 분기 15개(5년) → ok=False
    c_row_15 = list(c_row)
    c_row_15[4] = None
    c_row_15[5] = None
    _, _, rng15 = compute_ratio_and_range(c_row_15, b_row, qs20, 55000, 100000)
    ck("유효 분기 15개 → ok=False, span_years=5.0",
       rng15["ok"] is False and rng15["span_years"] == 5.0 and rng15["min"] is None)

    # 유효 분기 16개지만 관측 4.0년 → ok=False
    qs16 = quarter_list("202201", "202512")
    c_row_4y = [{"median": 50000, "count": 3, "thin": False}] * 16
    b_row_4y = [[100000, 10]] * 16
    _, _, rng4y = compute_ratio_and_range(c_row_4y, b_row_4y, qs16, 50000, 100000)
    ck("관측 4.0년(16분기) → ok=False, span_years=4.0",
       rng4y["ok"] is False and rng4y["span_years"] == 4.0 and rng4y["min"] is None)

    ck("현재값 6개월 3건 → 6m", compute_now_price([100, 110, 120], [100, 110, 120]) == (110, 3, "6m"))
    ck("현재값 6개월 2건 + 12개월 5건 → 12m",
       compute_now_price([100, 120], [90, 100, 110, 120, 130]) == (110, 5, "12m"))
    ck("현재값 12개월 4건 → None + few",
       compute_now_price([100, 120], [90, 100, 120, 130]) == (None, 4, "few"))

    print("\n[8. 등재 N 경계 및 서울 시총 50 규칙]")
    # 8-1) 등재 N 경계 (h=350·6건 포함, h=350·5건 제외, h=349·10건 제외)
    synth_raw = []
    synth_basis = {}
    bound_specs = [
        ("11650-4", "경계통과", 4, 350, 100000, 6),
        ("11650-5", "경계미달건수", 5, 350, 100000, 5),
        ("11650-6", "경계미달세대", 6, 349, 100000, 10),
    ]
    yms_3y = RTMS.months("202401", "202609")
    for cid, nm, bon, h_cnt, price, cnt_cfg in bound_specs:
        synth_basis["K_" + cid] = {
            "kaptCode": "K_" + cid,
            "kaptName": nm,
            "bjdCode": "1165010700",
            "kaptAddr": f"서울특별시 서초구 반포동 {bon} {nm}",
            "doroJuso": "",
            "kaptdaCnt": float(h_cnt),
            "hoCnt": h_cnt,
            "kaptUsedate": "20150101",
        }
        for k_i in range(cnt_cfg):
            ym = yms_3y[-(k_i + 1)]
            synth_raw.append(make_trade(
                aptNm=nm, aptSeq=cid, sggCd="11650", umdCd="10700", umdNm="반포동",
                bonbun=f"{bon:04d}", bubun="0000", jibun=str(bon), buildYear="2015",
                dealAmount=f"{price:,}", dealYear=ym[:4], dealMonth=str(int(ym[4:])), dealDay="5",
            ))

    idx_n6, _, _ = build_from_data(synth_raw, synth_basis, "202401", "202609", min_deals_24m=6)
    ids_n6 = {c["id"] for c in idx_n6["complexes"]}
    ck("N=6 등재 경계: h=350·6건 포함", "11650-4" in ids_n6)
    ck("N=6 등재 경계: h=350·5건 제외", "11650-5" not in ids_n6)
    ck("N=6 등재 경계: h=349·10건 제외", "11650-6" not in ids_n6)

    idx_n5, _, _ = build_from_data(synth_raw, synth_basis, "202401", "202609", min_deals_24m=5)
    ids_n5 = {c["id"] for c in idx_n5["complexes"]}
    ck("N=5 로 낮추면 h=350·5건 등재", "11650-5" in ids_n5)

    # 8-2) 서울 시총 50 규칙: 시총 순위·동점, 3건 미만 제외, 미등재 후보 포함, 25곳 미만 null, base.now 중앙값, 연도별 명단 변경
    l50_raw = []
    l50_basis = {}

    def _add_l50_cx(cid, nm, bon, h_cnt, trades_ym_price):
        l50_basis["K_" + cid] = {
            "kaptCode": "K_" + cid,
            "kaptName": nm,
            "bjdCode": "1165010700",
            "kaptAddr": f"서울특별시 서초구 반포동 {bon} {nm}",
            "doroJuso": "",
            "kaptdaCnt": float(h_cnt),
            "hoCnt": h_cnt,
            "kaptUsedate": "20150101",
        }
        for idx_t, (ym, pr) in enumerate(trades_ym_price):
            l50_raw.append(make_trade(
                aptNm=nm, aptSeq=cid, sggCd="11650", umdCd="10700", umdNm="반포동",
                bonbun=f"{bon:04d}", bubun="0000", jibun=str(bon), buildYear="2015",
                dealAmount=f"{pr:,}", dealYear=ym[:4], dealMonth=str(int(ym[4:])),
                dealDay=str((idx_t % 25) + 1),
            ))

    # 동점 테스트 3단지 (모두 시총 = 400,000,000 만원 = 40,000억):
    #   T_MED: h=1000, price=400,000 (중위 높음 -> 1등)
    #   T_IDA: h=2000, price=200,000, id="11650-0010" (id 작음 -> 2등)
    #   T_IDB: h=2000, price=200,000, id="11650-0011" (id 큼 -> 3등)
    # 2024년·2025년·2026년 거래 구성:
    #   - 2024Q1: 참여 24곳 (<25 -> null)
    #   - 2024Q2: 참여 25곳 (>=25 -> [중위, 25])
    #   - 2026년: 30곳만 now 보유(6m 3건) + 22곳은 2026년 3건 있지만 now 없음(202601~03만) -> 52곳 후보 중 상위 50 선정
    #   - 2024년 미등재 후보(L_OLD): 2024년만 초대형 시총(h=5000, p=300,000, 3건), 최근 24m(202410~202609) 0건 -> 등재 X, 2024 명단 1위!
    #   - 2026년 2건뿐(L_LT3): h=9000, p=500,000, 2026년 2건 -> 3건 미만으로 2026 명단 제외!
    #   - 2026년 신규 진입(L_NEW): 2024년 거래 없음, 2026년 초대형 시총(h=4000, p=300,000) -> 2026 명단 1위!
    _add_l50_cx("11650-0001", "과거미등재대장", 101, 5000, [
        ("202401", 300000), ("202402", 300000), ("202404", 300000), ("202405", 300000),
    ])
    _add_l50_cx("11650-0002", "올해2건제외", 102, 9000, [
        ("202607", 500000), ("202608", 500000),
    ])
    _add_l50_cx("11650-0003", "올해신규대장", 103, 4000, [
        ("202604", 300000), ("202605", 300000), ("202606", 300000),
        ("202607", 300000), ("202608", 300000), ("202609", 300000),
    ])
    _add_l50_cx("11650-0009", "동점중위높음", 109, 1000, [
        ("202604", 400000), ("202605", 400000), ("202606", 400000),
        ("202607", 400000), ("202608", 400000), ("202609", 400000),
    ])
    _add_l50_cx("11650-0010", "동점아이디앞", 110, 2000, [
        ("202604", 200000), ("202605", 200000), ("202606", 200000),
        ("202607", 200000), ("202608", 200000), ("202609", 200000),
    ])
    _add_l50_cx("11650-0011", "동점아이디뒤", 111, 2000, [
        ("202604", 200000), ("202605", 200000), ("202606", 200000),
        ("202607", 200000), ("202608", 200000), ("202609", 200000),
    ])

    # 일반 단지 50개 (idx 1..50):
    # - 2024년: idx 1..23 은 2024Q1 2건 + 2024Q2 2건 (11650-0001 과 합쳐 2024Q1=24곳, 2024Q2는 idx 24 포함 25곳!)
    # - idx 24 는 2024Q1 1건 + 2024Q2 2건 (총 3건 -> 2024 명단 포함, 2024Q1 미참여, 2024Q2 참여!)
    # - idx 25..49 은 2024년 3건(Q3에 1건, Q4에 2건)
    # - 2026년: idx 1..25 은 2026Q2~Q3 6건(now 보유, 가격 = 100,000 + idx*1,000),
    #           idx 26..50 은 2026Q1 3건만(now 없음, 2026 명단엔 포함)
    for i in range(1, 51):
        cid = f"11650-{1000 + i:04d}"
        h_cnt = 1000 + i * 10
        p24 = 100000 + i * 1000
        p26 = 100000 + i * 1000
        tr_list = []
        if i <= 23:
            tr_list.extend([("202401", p24), ("202402", p24), ("202404", p24), ("202405", p24)])
        elif i == 24:
            tr_list.extend([("202401", p24), ("202404", p24), ("202405", p24)])
        elif i < 50:
            tr_list.extend([("202407", p24), ("202410", p24), ("202411", p24)])
        else:
            # i=50 은 2024년 2건뿐 -> 2024 후보 = 과거미등재대장 + i=1..49 = 50곳 (i=1 이 밀려나지 않게)
            tr_list.extend([("202410", p24), ("202411", p24)])
        if i <= 25:
            tr_list.extend([
                ("202604", p26), ("202605", p26), ("202606", p26),
                ("202607", p26), ("202608", p26), ("202609", p26),
            ])
        else:
            tr_list.extend([("202601", p26), ("202602", p26), ("202603", p26)])
        _add_l50_cx(cid, f"테스트대장{i:02d}", 200 + i, h_cnt, tr_list)

    idx_l50, ser_l50, _ = build_from_data(l50_raw, l50_basis, "202401", "202609", min_deals_24m=6)
    b50 = idx_l50["base"]
    y24_ids = [x["id"] for x in b50["years"]["2024"]]
    y26_ids = [x["id"] for x in b50["years"]["2026"]]
    cur_ids = [x["id"] for x in b50["current"]]
    q24_idx = ser_l50["quarters"].index("2024Q1")
    q24_2_idx = ser_l50["quarters"].index("2024Q2")

    ck("base 출력 스키마: label='서울 시총 50' · 구 필드(names/display_names/kaptCodes/ids) 제거",
       b50["label"] == "서울 시총 50"
       and all(k not in b50 for k in ("names", "display_names", "kaptCodes", "ids"))
       and len(b50["current"]) == 50)
    ck("시총 순위·동점: 올해신규대장 1위 → 동점 3곳(중위↑ → id 오름)",
       y26_ids[:4] == ["11650-0003", "11650-0009", "11650-0010", "11650-0011"],
       str(y26_ids[:4]))
    ck("그해 3건 미만 제외: 올해2건제외(h=9000·50만·2건) 명단 미포함",
       "11650-0002" not in y26_ids)
    ck("등재 아님도 명단 후보: 과거미등재대장(24m 0건) 등재 X · 2024 명단 1위",
       "11650-0001" not in {c["id"] for c in idx_l50["complexes"]}
       and y24_ids[0] == "11650-0001",
       f"y24[0]={y24_ids[0]}")
    ck("연도 바뀌면 명단 바뀜: 2024 != 2026 (과거미등재대장↔올해신규대장)",
       y24_ids != y26_ids and "11650-0001" not in y26_ids and "11650-0003" not in y24_ids)
    q24_3_idx = ser_l50["quarters"].index("2024Q3")
    ck("분기 17곳(1/3) 이상이면 계산 (2024Q1=24곳 → [112500, 24])",
       ser_l50["base"][q24_idx] == [112500, 24], str(ser_l50["base"][q24_idx]))
    ck("분기 17곳 미만 null (2024Q3=2건↑ 단지 0곳 → None)",
       ser_l50["base"][q24_3_idx] is None, str(ser_l50["base"][q24_3_idx]))
    # 2024Q2 참여 25곳: 11650-0001(300,000) + i=1..24 (101,000..124,000) → 정렬 13번째 = 113,000
    ck("분기 25곳 이상 계산 (2024Q2=25곳 → [113000, 25])",
       ser_l50["base"][q24_2_idx] == [113000, 25], str(ser_l50["base"][q24_2_idx]))
    # 2026년 명단 50곳 중 now 보유: 0003(300k), 0009(400k), 0010(200k), 0011(200k) + i=5..25 중 명단 진입분 계산
    # 명단 50곳: 0003,0009,0010,0011 (4개) + i=50..5 (46개) → now 보유는 4개 + i=5..25(21개) = 25개!
    # 정렬값: 105k..125k (21개) + 200k, 200k, 300k, 400k → 25개 중 13번째 = 117,000
    ck("지금 기준값 중앙값 (2026 명단 now 25곳 중앙=117,000)",
       b50["now"] == 117000 and b50["now_n"] == 25 and b50["rule"] == "yearly_cap_top50",
       f"now={b50['now']} n={b50['now_n']} rule={b50['rule']}")
    ck("complexes[].leader50 가 지금 연도 명단과 일치",
       all(c["leader50"] == (c["id"] in set(cur_ids)) for c in idx_l50["complexes"]))

    # 직전 연도 폴백 시험: 2026년 now 보유가 25곳 미만(<25)이면 2025년 명단으로 폴백
    fb_raw = []
    fb_basis = {}
    for i in range(1, 31):
        cid = f"11680-{2000 + i:04d}"
        fb_basis["K_" + cid] = {
            "kaptCode": "K_" + cid, "kaptName": f"폴백단지{i:02d}",
            "bjdCode": "1168010100", "kaptAddr": f"서울특별시 강남구 역삼동 {i} 폴백단지{i:02d}",
            "doroJuso": "", "kaptdaCnt": 1000.0, "hoCnt": 1000, "kaptUsedate": "20150101",
        }
        pr = 200000 + i * 1000
        # 2025년 3건 + 최근 12개월(202510~202609) 5건으로 now 보유(12m) — 단 2026년 거래는 2건만이라 2026 명단 제외!
        for ym in ("202510", "202511", "202512", "202601", "202602"):
            fb_raw.append(make_trade(
                aptNm=f"폴백단지{i:02d}", aptSeq=cid, sggCd="11680", umdCd="10100", umdNm="역삼동",
                bonbun=f"{i:04d}", bubun="0000", jibun=str(i), buildYear="2015",
                dealAmount=f"{pr:,}", dealYear=ym[:4], dealMonth=str(int(ym[4:])), dealDay="5",
            ))
    # 24개월 명단 규칙(12-04) 뒤: 2026 명단을 '현재값 없는 큰 단지 50곳'(2026Q1 3건뿐)이 채우게 함
    # -> 2026 명단 now 보유 0곳 -> 2025 명단(큰 단지는 2024·2025 거래 없음 → 폴백단지 30곳)으로 폴백
    for i in range(1, 51):
        cid = f"11680-{3000 + i:04d}"
        fb_basis["K_" + cid] = {
            "kaptCode": "K_" + cid, "kaptName": f"큰단지{i:02d}",
            "bjdCode": "1168010100", "kaptAddr": f"서울특별시 강남구 역삼동 {100 + i} 큰단지{i:02d}",
            "doroJuso": "", "kaptdaCnt": 5000.0, "hoCnt": 5000, "kaptUsedate": "20150101",
        }
        for ym in ("202601", "202602", "202603"):
            fb_raw.append(make_trade(
                aptNm=f"큰단지{i:02d}", aptSeq=cid, sggCd="11680", umdCd="10100", umdNm="역삼동",
                bonbun=f"{100 + i:04d}", bubun="0000", jibun=str(100 + i), buildYear="2015",
                dealAmount="300,000", dealYear=ym[:4], dealMonth=str(int(ym[4:])), dealDay="5",
            ))
    idx_fb, _, _ = build_from_data(fb_raw, fb_basis, "202501", "202609", min_deals_24m=4)
    # 2025년 30곳 중앙값 = (215000 + 216000) / 2 = 215500
    ck("base.now 마감 연도 25곳 미만 → 직전 연도(2025) 명단으로 폴백",
       idx_fb["base"]["rule"] == "yearly_cap_top50_prev_year_now"
       and idx_fb["base"]["now"] == 215500
       and idx_fb["base"]["now_n"] == 30,
       f"rule={idx_fb['base']['rule']} now={idx_fb['base']['now']} n={idx_fb['base']['now_n']}")

    print("\n[9. 동점 분기 최근 분기 우선 (원값 기준)]")
    c_tie = [{"median": 50000, "count": 3, "thin": False}] * 20
    b_tie = [[100000, 10]] * 20
    c_tie[0] = {"median": 40000, "count": 3, "thin": False}    # 2021Q1: 40.0%
    c_tie[4] = {"median": 80000, "count": 3, "thin": False}    # 2022Q1: 40.0% (동점 → 최근)
    b_tie[4] = [200000, 10]
    c_tie[8] = {"median": 60000, "count": 3, "thin": False}    # 2023Q1: 60.0%
    c_tie[17] = {"median": 120000, "count": 3, "thin": False}  # 2025Q2: 60.0% (동점 → 최근)
    b_tie[17] = [200000, 10]
    _, _, rng_tie = compute_ratio_and_range(c_tie, b_tie, qs20, 50000, 100000)
    ck("minQ 동점 → 가장 최근 분기(2022Q1)", rng_tie["minQ"] == "2022Q1", str(rng_tie["minQ"]))
    ck("maxQ 동점 → 가장 최근 분기(2025Q2)", rng_tie["maxQ"] == "2025Q2", str(rng_tie["maxQ"]))

    c_raw = [{"median": 50000, "count": 3, "thin": False}] * 20
    b_raw = [[100000, 10]] * 20
    c_raw[0] = {"median": 49960, "count": 3, "thin": False}    # 49.96% → 반올림 50.0, 원값 최저
    c_raw[19] = {"median": 50040, "count": 3, "thin": False}   # 50.04% → 반올림 50.0, 원값 최고
    _, _, rng_raw = compute_ratio_and_range(c_raw, b_raw, qs20, 50000, 100000)
    ck("반올림 전 원값 기준 minQ/maxQ 구분",
       rng_raw["minQ"] == "2021Q1" and rng_raw["maxQ"] == "2025Q4",
       f"{rng_raw['minQ']}/{rng_raw['maxQ']}")

    print("\n[10. display_name 규칙]")
    disp_pool = [
        {"id": "D1", "name_rtms": "현대", "kapt_name": "현대아파트", "sgg": "광진구", "dong": "구의동", "jibun_str": "1"},
        {"id": "D2", "name_rtms": "현대2", "kapt_name": "현대2단지아파트", "sgg": "광진구", "dong": "구의동", "jibun_str": "2"},
        {"id": "D3", "name_rtms": "한신", "kapt_name": "도봉한신아파트", "sgg": "도봉구", "dong": "도봉동", "jibun_str": "3"},
        {"id": "D4", "name_rtms": "파크뷰", "kapt_name": "파크뷰아파트", "sgg": "강남구", "dong": "역삼동", "jibun_str": "4"},
        {"id": "D5", "name_rtms": "파크뷰", "kapt_name": "파크뷰아파트", "sgg": "송파구", "dong": "잠실동", "jibun_str": "5"},
        {"id": "D6", "name_rtms": "현대", "kapt_name": "현대아파트", "sgg": "강남구", "dong": "신사동", "jibun_str": "6"},
        {"id": "D7", "name_rtms": "현대", "kapt_name": "현대아파트", "sgg": "은평구", "dong": "신사동", "jibun_str": "7"},
    ]
    dm = assign_display_names(disp_pool)
    ck("일반명 어간 붙음 + 끝 '아파트' 제거", dm["D1"][0] == "구의 현대", dm["D1"][0])
    ck("일반명 '2단지' 보존 + 어간 붙음", dm["D2"][0] == "구의 현대2단지", dm["D2"][0])
    ck("어간 이미 포함 → 중복 어간 안 붙음", dm["D3"][0] == "도봉한신", dm["D3"][0])
    ck("동명 2개 다른 동 → 각각 어간 붙음",
       dm["D4"][0] == "역삼 파크뷰" and dm["D5"][0] == "잠실 파크뷰",
       f"{dm['D4'][0]} / {dm['D5'][0]}")
    ck("같은 어간·다른 구 동명 2개 → '(구 어간)' 부여",
       dm["D6"][0] == "현대(강남구 신사)" and dm["D7"][0] == "현대(은평구 신사)",
       f"{dm['D6'][0]} / {dm['D7'][0]}")
    ck("최종 display_name 중복 0건", len({v[0] for v in dm.values()}) == len(dm))

    print("\n[11. rank 표준 경쟁 순위 (1, 2, 2, 4)]")
    rk_list = [
        {"id": "R1", "now": 120000, "ratio_now": 40.0},
        {"id": "R2", "now": 150000, "ratio_now": 50.0},
        {"id": "R3", "now": None, "ratio_now": None},
        {"id": "R4", "now": 200000, "ratio_now": 66.7},
        {"id": "R5", "now": 150000, "ratio_now": 50.0},
    ]
    rc, fc = assign_ranks(rk_list)
    ck("표준 경쟁 순위 1,2,2,4,None",
       [x["rank"] for x in rk_list] == [1, 2, 2, 4, None],
       str([x["rank"] for x in rk_list]))
    ck("ranked_count=4, few_count=1", rc == 4 and fc == 1, f"{rc}/{fc}")

    print("\n[12. 한 칸 위(up) 선정 및 narrow_k · narrow_ok 손계산]")
    def _mk_cx(cid, sgg_cd, sgg, ratio, now_v, ok_flag=True, now_n=5, h_v=500):
        return {
            "id": cid, "display_name": cid, "name": cid,
            "sggCd": sgg_cd, "sgg": sgg, "dong": "테스트동",
            "ratio_now": ratio, "now": now_v, "now_n": now_n,
            "now_window": "6m" if now_v is not None else "few",
            "h": h_v, "range": {"ok": ok_flag},
        }

    me_b = _mk_cx("U_ME", "11110", "종로구", 27.3, 27300)
    c_49 = _mk_cx("U_49", "11110", "종로구", 32.2, 32200)   # 32.2 - 27.3 = 4.9 제외
    c_50 = _mk_cx("U_50", "11110", "종로구", 32.3, 32300)   # 32.3 - 27.3 = 5.0 포함 (부동소수점 방어)
    u_bd = compute_up(me_b, [me_b, c_49, c_50], {}, qs20, step_pp=5)
    ck("정수화 경계: 32.3-27.3=5.0 포함, 4.9 제외",
       u_bd["status"] == "found" and u_bd["id"] == "U_50" and u_bd["scope"] == "sgg"
       and u_bd["gap_man"] == 5000 and u_bd["g_now"] == 1.18,
       f"{u_bd['id']} gap={u_bd['gap_man']} g={u_bd['g_now']}")

    c_seoul = _mk_cx("U_SEOUL", "11680", "강남구", 35.0, 35000)
    u_seoul = compute_up(me_b, [me_b, c_49, c_seoul], {}, qs20, step_pp=5)
    ck("같은 구 없을 때 서울 전체로 폴백",
       u_seoul["status"] == "found" and u_seoul["id"] == "U_SEOUL" and u_seoul["scope"] == "seoul")

    me_top = _mk_cx("U_TOP", "11680", "강남구", 100.0, 100000)
    u_top = compute_up(me_top, [me_top, c_seoul], {}, qs20, step_pp=5)
    ck("위 단지 없음 → status=no_upper",
       u_top["status"] == "no_upper" and u_top["id"] is None and u_top["scope"] is None)

    me_few = _mk_cx("U_FEW", "11110", "종로구", None, None)
    u_few = compute_up(me_few, [me_few, c_50], {}, qs20, step_pp=5)
    ck("현재값 없음 → status=no_now",
       u_few["status"] == "no_now" and u_few["id"] is None and u_few["scope"] is None)

    # 동점 후보 6단계 순서: ratio↑ → now↑ → range.ok 참 → now_n↓ → h↓ → id↑
    t_now_a = _mk_cx("T_A", "11110", "종로구", 40.0, 40000, ok_flag=False, now_n=3, h_v=400)
    t_now_b = _mk_cx("T_B", "11110", "종로구", 40.0, 40050, ok_flag=True, now_n=20, h_v=2000)
    ck("동점 2단계(now 오름)", compute_up(me_b, [me_b, t_now_b, t_now_a], {}, qs20, 5)["id"] == "T_A")

    t_ok_a = _mk_cx("T_OK", "11110", "종로구", 40.0, 40000, ok_flag=True, now_n=3, h_v=400)
    t_ok_b = _mk_cx("T_NO", "11110", "종로구", 40.0, 40000, ok_flag=False, now_n=20, h_v=2000)
    ck("동점 3단계(range.ok 참 우선)", compute_up(me_b, [me_b, t_ok_b, t_ok_a], {}, qs20, 5)["id"] == "T_OK")

    t_n_a = _mk_cx("T_N10", "11110", "종로구", 40.0, 40000, ok_flag=True, now_n=10, h_v=400)
    t_n_b = _mk_cx("T_N05", "11110", "종로구", 40.0, 40000, ok_flag=True, now_n=5, h_v=2000)
    ck("동점 4단계(now_n 내림)", compute_up(me_b, [me_b, t_n_b, t_n_a], {}, qs20, 5)["id"] == "T_N10")

    t_h_a = _mk_cx("T_H1000", "11110", "종로구", 40.0, 40000, ok_flag=True, now_n=10, h_v=1000)
    t_h_b = _mk_cx("T_H0500", "11110", "종로구", 40.0, 40000, ok_flag=True, now_n=10, h_v=500)
    ck("동점 5단계(h 내림)", compute_up(me_b, [me_b, t_h_b, t_h_a], {}, qs20, 5)["id"] == "T_H1000")

    t_id_a = _mk_cx("11110-001", "11110", "종로구", 40.0, 40000, ok_flag=True, now_n=10, h_v=1000)
    t_id_b = _mk_cx("11110-002", "11110", "종로구", 40.0, 40000, ok_flag=True, now_n=10, h_v=1000)
    ck("동점 6단계(id 오름)", compute_up(me_b, [me_b, t_id_b, t_id_a], {}, qs20, 5)["id"] == "11110-001")

    # narrow_k 손계산 (유효 16분기, 2021Q1~2025Q4 = 5.0년)
    # G(t) = [1.10, 1.15, 1.15, 1.20×10, 1.30, 1.35, 1.40]
    me_nq = [{"median": 100000, "count": 3, "thin": False}] * 20
    up_nq = [{"median": 120000, "count": 3, "thin": False}] * 20
    up_nq[0] = {"median": 110000, "count": 2, "thin": True}   # 1.10
    up_nq[1] = {"median": 115000, "count": 3, "thin": False}  # 1.15
    up_nq[2] = {"median": 115000, "count": 3, "thin": False}  # 1.15
    me_nq[3] = {"median": 100000, "count": 1, "thin": True}   # 제외 (me 1건)
    up_nq[14] = {"median": 130000, "count": 3, "thin": False} # 1.30
    up_nq[15] = {"median": 135000, "count": 3, "thin": False} # 1.35
    up_nq[16] = {"median": 190000, "count": 1, "thin": True}  # 제외 (up 1건)
    me_nq[17] = None                                          # 제외 (me None)
    up_nq[18] = None                                          # 제외 (up None)
    up_nq[19] = {"median": 140000, "count": 2, "thin": True}  # 1.40

    k1, n1, sp1, ok1, _ = compute_narrowness(me_nq, up_nq, qs20, 1.10)
    ck("narrow_k 손계산 k=1 (16분기·5.0년·ok=True)",
       k1 == 1 and n1 == 16 and sp1 == 5.0 and ok1 is True, f"k={k1} n={n1} sp={sp1}")

    k_mid, _, _, _, _ = compute_narrowness(me_nq, up_nq, qs20, 1.20)
    ck("narrow_k 손계산 중간 (G<1.20 3개 → k=4)", k_mid == 4, str(k_mid))

    k_wide, _, _, _, _ = compute_narrowness(me_nq, up_nq, qs20, 1.45)
    ck("narrow_k 손계산 역대최대초과 (|V|+1=17 유지)", k_wide == 17, str(k_wide))

    # narrow_ok 경계: 15분기 거짓, 16분기·span 4.8(<5.0) 거짓
    me_15 = list(me_nq)
    me_15[15] = None
    k15, n15, sp15, ok15, _ = compute_narrowness(me_15, up_nq, qs20, 1.20)
    ck("narrow_ok 경계: 15분기(5.0년) → False",
       ok15 is False and n15 == 15 and sp15 == 5.0 and k15 is None)

    qs19 = quarter_list("202101", "202509")  # 19분기 = 4.8년 (< 5.0)
    me_48 = [{"median": 100000, "count": 3, "thin": False}] * 19
    up_48 = [{"median": 120000, "count": 3, "thin": False}] * 19
    k48, n48, sp48, ok48, _ = compute_narrowness(me_48, up_48, qs19, 1.20)
    ck("narrow_ok 경계: 19분기(span 4.8<5.0) → False",
       ok48 is False and n48 == 19 and sp48 == 4.8 and k48 is None)

    print("\n[13. 1a-3 K-apt 매칭 보강 (N:1 합침 · 임대 제외 · 3b)]")
    # 13-1) N:1 합침: 거래를 합쳐 분기 중위값·최근 24개월 건수 계산, id=가장 작은 aptSeq, h/display_name=K-apt
    n1_basis = {
        "K_M1": {
            "kaptCode": "K_M1",
            "kaptName": "마포래미안푸르지오",
            "bjdCode": "1144010100",
            "kaptAddr": "서울특별시 마포구 아현동 767 마포래미안푸르지오",
            "doroJuso": "서울특별시 마포구 마포대로 195",
            "codeSaleNm": "분양",
            "kaptdaCnt": 3885.0,
            "hoCnt": 3885,
            "kaptUsedate": "20140929",
        },
    }
    n1_raw = [
        # 2단지(11440-2002): 2026Q3 3건(100k, 110k, 120k) + 2025Q4 1건(95k)
        make_trade(aptNm="마포래미안푸르지오2단지", aptSeq="11440-2002", sggCd="11440", umdCd="10100", umdNm="아현동",
                   bonbun="0777", bubun="0000", jibun="777", roadNm="마포대로", roadNmBonbun="00195", roadNmBubun="00000",
                   buildYear="2014", dealAmount="100,000", dealYear="2026", dealMonth="7", dealDay="5"),
        make_trade(aptNm="마포래미안푸르지오2단지", aptSeq="11440-2002", sggCd="11440", umdCd="10100", umdNm="아현동",
                   bonbun="0777", bubun="0000", jibun="777", roadNm="마포대로", roadNmBonbun="00195", roadNmBubun="00000",
                   buildYear="2014", dealAmount="110,000", dealYear="2026", dealMonth="8", dealDay="5"),
        make_trade(aptNm="마포래미안푸르지오2단지", aptSeq="11440-2002", sggCd="11440", umdCd="10100", umdNm="아현동",
                   bonbun="0777", bubun="0000", jibun="777", roadNm="마포대로", roadNmBonbun="00195", roadNmBubun="00000",
                   buildYear="2014", dealAmount="120,000", dealYear="2026", dealMonth="9", dealDay="5"),
        make_trade(aptNm="마포래미안푸르지오2단지", aptSeq="11440-2002", sggCd="11440", umdCd="10100", umdNm="아현동",
                   bonbun="0777", bubun="0000", jibun="777", roadNm="마포대로", roadNmBonbun="00195", roadNmBubun="00000",
                   buildYear="2014", dealAmount="95,000", dealYear="2025", dealMonth="10", dealDay="5"),
        # 1단지(11440-2001): 2026Q3 2건(140k, 150k) → 합쳐서 2026Q3 5건 중위=120,000
        make_trade(aptNm="마포래미안푸르지오1단지", aptSeq="11440-2001", sggCd="11440", umdCd="10100", umdNm="아현동",
                   bonbun="0777", bubun="0000", jibun="777", roadNm="마포대로", roadNmBonbun="00195", roadNmBubun="00000",
                   buildYear="2015", dealAmount="140,000", dealYear="2026", dealMonth="7", dealDay="10"),
        make_trade(aptNm="마포래미안푸르지오1단지", aptSeq="11440-2001", sggCd="11440", umdCd="10100", umdNm="아현동",
                   bonbun="0777", bubun="0000", jibun="777", roadNm="마포대로", roadNmBonbun="00195", roadNmBubun="00000",
                   buildYear="2015", dealAmount="150,000", dealYear="2026", dealMonth="8", dealDay="10"),
    ]
    idx_n1, ser_n1, _ = build_from_data(n1_raw, n1_basis, "202501", "202609", min_deals_24m=6)
    ck("N:1 합침: 1개 계보 단지로 통합 + id=가장 작은 aptSeq + members/h/display_name",
       len(idx_n1["complexes"]) == 1
       and idx_n1["complexes"][0]["id"] == "11440-2001"
       and idx_n1["complexes"][0].get("members") == ["11440-2001", "11440-2002"]
       and idx_n1["complexes"][0]["h"] == 3885
       and idx_n1["complexes"][0]["display_name"] == "마포래미안푸르지오")
    ck("N:1 합침: 거래 합쳐 분기 중위값(120,000) · 건수(5) 산출",
       ser_n1["series"]["11440-2001"][-1] == [120000, 5],
       str(ser_n1["series"].get("11440-2001", [None])[-1]))

    # 13-2~6) 연도 어긋난 N:1 · 임대 빼고 하나 · 3b 포함 · 일반명 3b 제외 · 3b 후보 2개 미매칭
    cxs_13 = {
        "E_YR_A": {"id": "E_YR_A", "name": "연도차A", "dong": "역삼동", "sggCd": "11680", "sgg": "강남구",
                   "bjd10": "1168010100", "jibun": (False, 10, 0), "doro": None, "all_doros": [], "buildYear": 2014},
        "E_YR_B": {"id": "E_YR_B", "name": "연도차B", "dong": "역삼동", "sggCd": "11680", "sgg": "강남구",
                   "bjd10": "1168010100", "jibun": (False, 10, 0), "doro": None, "all_doros": [], "buildYear": 2017},
        "E_YR_C": {"id": "E_YR_C", "name": "사용승인차A", "dong": "역삼동", "sggCd": "11680", "sgg": "강남구",
                   "bjd10": "1168010100", "jibun": (False, 11, 0), "doro": None, "all_doros": [], "buildYear": 2018},
        "E_YR_D": {"id": "E_YR_D", "name": "사용승인차B", "dong": "역삼동", "sggCd": "11680", "sgg": "강남구",
                   "bjd10": "1168010100", "jibun": (False, 11, 0), "doro": None, "all_doros": [], "buildYear": 2018},
        "E_RENT1": {"id": "E_RENT1", "name": "남산타운", "dong": "신당동", "sggCd": "11140", "sgg": "중구",
                    "bjd10": "1114016200", "jibun": (False, 844, 0), "doro": None, "all_doros": [], "buildYear": 2002},
        "E_RENT2": {"id": "E_RENT2", "name": "행당대림", "dong": "행당동", "sggCd": "11200", "sgg": "성동구",
                    "bjd10": "1120010700", "jibun": (False, 999, 0), "doro": ("행당로", 79, 0),
                    "all_doros": [("11200", "행당로", 79, 0)], "buildYear": 2000},
        "E_3B_PAREN": {"id": "E_3B_PAREN", "name": "래미안목동아델리체(101동~118동)", "dong": "신정동", "sggCd": "11470",
                       "sgg": "양천구", "bjd10": "1147010100", "jibun": (False, 111, 0), "doro": None,
                       "all_doros": [], "buildYear": 2021},
        "E_3B_BARE": {"id": "E_3B_BARE", "name": "염리동 마포자이더센트리지 102동,112동", "dong": "염리동", "sggCd": "11440",
                      "sgg": "마포구", "bjd10": "1144010900", "jibun": (False, 111, 0), "doro": None,
                      "all_doros": [], "buildYear": 2020},
        "E_3B_M2": {"id": "E_3B_M2", "name": "목동센트럴아이파크위브3단지", "dong": "신월동", "sggCd": "11470",
                    "sgg": "양천구", "bjd10": "1147010300", "jibun": (False, 301, 0), "doro": None,
                    "all_doros": [], "buildYear": 2020},
        "E_3B_M1": {"id": "E_3B_M1", "name": "목동센트럴아이파크위브1단지", "dong": "신월동", "sggCd": "11470",
                    "sgg": "양천구", "bjd10": "1147010300", "jibun": (False, 302, 0), "doro": None,
                    "all_doros": [], "buildYear": 2020},
        "E_3B_GEN": {"id": "E_3B_GEN", "name": "롯데캐슬1단지", "dong": "암사동", "sggCd": "11740", "sgg": "강동구",
                     "bjd10": "1174010700", "jibun": (False, 501, 0), "doro": None, "all_doros": [], "buildYear": 2018},
        "E_3B_GEN2": {"id": "E_3B_GEN2", "name": "방학동 래미안2단지", "dong": "방학동", "sggCd": "11320", "sgg": "도봉구",
                      "bjd10": "1132010600", "jibun": (False, 502, 0), "doro": None, "all_doros": [], "buildYear": 2018},
        "E_3B_AMB": {"id": "E_3B_AMB", "name": "서울숲트리마제", "dong": "성수동1가", "sggCd": "11200", "sgg": "성동구",
                     "bjd10": "1120011400", "jibun": (False, 601, 0), "doro": None, "all_doros": [], "buildYear": 2017},
    }
    basis_13 = {
        "K_YR_MUT": {"kaptCode": "K_YR_MUT", "kaptName": "연도어긋남테스트", "bjdCode": "1168010100",
                     "kaptAddr": "서울특별시 강남구 역삼동 10 연도어긋남테스트", "doroJuso": "", "codeSaleNm": "분양",
                     "kaptdaCnt": 500.0, "hoCnt": 500, "kaptUsedate": "20150501"},
        "K_YR_KAPT": {"kaptCode": "K_YR_KAPT", "kaptName": "연도초과테스트", "bjdCode": "1168010100",
                      "kaptAddr": "서울특별시 강남구 역삼동 11 연도초과테스트", "doroJuso": "", "codeSaleNm": "분양",
                      "kaptdaCnt": 500.0, "hoCnt": 500, "kaptUsedate": "20150501"},
        "K_R1_SALE": {"kaptCode": "K_R1_SALE", "kaptName": "남산타운", "bjdCode": "1114016200",
                      "kaptAddr": "서울특별시 중구 신당동 844 남산타운", "doroJuso": "", "codeSaleNm": "분양",
                      "kaptdaCnt": 3116.0, "hoCnt": 3116, "kaptUsedate": "20020501"},
        "K_R1_RENT": {"kaptCode": "K_R1_RENT", "kaptName": "남산타운임대", "bjdCode": "1114016200",
                      "kaptAddr": "서울특별시 중구 신당동 844 남산타운임대", "doroJuso": "", "codeSaleNm": "임대",
                      "kaptdaCnt": 2034.0, "hoCnt": 2034, "kaptUsedate": "20020501"},
        "K_R2_SALE": {"kaptCode": "K_R2_SALE", "kaptName": "행당대림", "bjdCode": "1120010700",
                      "kaptAddr": "서울특별시 성동구 행당동 346 행당대림", "doroJuso": "서울특별시 성동구 행당로 79",
                      "codeSaleNm": "분양", "kaptdaCnt": 3404.0, "hoCnt": 3404, "kaptUsedate": "20001001"},
        "K_R2_RENT": {"kaptCode": "K_R2_RENT", "kaptName": "행당대림임대", "bjdCode": "1120010700",
                      "kaptAddr": "서울특별시 성동구 행당동 346 행당대림임대", "doroJuso": "서울특별시 성동구 행당로 79",
                      "codeSaleNm": "임대", "kaptdaCnt": 500.0, "hoCnt": 500, "kaptUsedate": "20001001"},
        "K_3B_PAREN": {"kaptCode": "K_3B_PAREN", "kaptName": "래미안목동아델리체", "bjdCode": "1147010100",
                       "kaptAddr": "서울특별시 양천구 신정동 222 래미안목동아델리체", "doroJuso": "", "codeSaleNm": "분양",
                       "kaptdaCnt": 1497.0, "hoCnt": 1497, "kaptUsedate": "20210128"},
        "K_3B_BARE": {"kaptCode": "K_3B_BARE", "kaptName": "마포자이더센트리지아파트", "bjdCode": "1144010900",
                      "kaptAddr": "서울특별시 마포구 염리동 222 마포자이더센트리지아파트", "doroJuso": "", "codeSaleNm": "분양",
                      "kaptdaCnt": 927.0, "hoCnt": 927, "kaptUsedate": "20200301"},
        "K_3B_M": {"kaptCode": "K_3B_M", "kaptName": "목동 센트럴 아이파크위브 아파트", "bjdCode": "1147010300",
                   "kaptAddr": "서울특별시 양천구 신월동 999 목동 센트럴 아이파크위브 아파트", "doroJuso": "", "codeSaleNm": "분양",
                   "kaptdaCnt": 3045.0, "hoCnt": 3045, "kaptUsedate": "20200331"},
        "K_3B_GEN": {"kaptCode": "K_3B_GEN", "kaptName": "강동롯데캐슬1단지", "bjdCode": "1174010700",
                     "kaptAddr": "서울특별시 강동구 암사동 999 강동롯데캐슬1단지", "doroJuso": "", "codeSaleNm": "분양",
                     "kaptdaCnt": 800.0, "hoCnt": 800, "kaptUsedate": "20180501"},
        "K_3B_GEN2": {"kaptCode": "K_3B_GEN2", "kaptName": "도봉래미안2단지", "bjdCode": "1132010600",
                      "kaptAddr": "서울특별시 도봉구 방학동 999 도봉래미안2단지", "doroJuso": "", "codeSaleNm": "분양",
                      "kaptdaCnt": 800.0, "hoCnt": 800, "kaptUsedate": "20180501"},
        "K_3B_AMB1": {"kaptCode": "K_3B_AMB1", "kaptName": "서울숲트리마제1단지", "bjdCode": "1120011400",
                      "kaptAddr": "서울특별시 성동구 성수동1가 701 서울숲트리마제1단지", "doroJuso": "", "codeSaleNm": "분양",
                      "kaptdaCnt": 500.0, "hoCnt": 500, "kaptUsedate": "20170501"},
        "K_3B_AMB2": {"kaptCode": "K_3B_AMB2", "kaptName": "서울숲트리마제2단지", "bjdCode": "1120011400",
                      "kaptAddr": "서울특별시 성동구 성수동1가 702 서울숲트리마제2단지", "doroJuso": "", "codeSaleNm": "분양",
                      "kaptdaCnt": 500.0, "hoCnt": 500, "kaptUsedate": "20170501"},
    }
    mt13 = match_kapt(cxs_13, basis_13)
    ck("연도 어긋난 N:1(서로 3년 차) → 합치지 않음", "E_YR_A" not in mt13 and "E_YR_B" not in mt13)
    ck("연도 어긋난 N:1(K-apt 와 3년 차) → 합치지 않음", "E_YR_C" not in mt13 and "E_YR_D" not in mt13)
    ck("같은 지번 임대 빼고 하나 남으면 채택 (1단)",
       mt13.get("E_RENT1") and mt13["E_RENT1"]["kapt"] == "K_R1_SALE" and mt13["E_RENT1"]["m"] == 1)
    ck("같은 도로명 임대 빼고 하나 남으면 채택 (2단)",
       mt13.get("E_RENT2") and mt13["E_RENT2"]["kapt"] == "K_R2_SALE" and mt13["E_RENT2"]["m"] == 2)
    ck("3b 포함 매칭: 동 나열 괄호 '(101동~118동)' 제거 + m=4",
       mt13.get("E_3B_PAREN") and mt13["E_3B_PAREN"]["kapt"] == "K_3B_PAREN" and mt13["E_3B_PAREN"]["m"] == 4)
    ck("3b 포함 매칭: 동 접두어 + 'N동,N동' 나열 제거 + m=4",
       mt13.get("E_3B_BARE") and mt13["E_3B_BARE"]["kapt"] == "K_3B_BARE" and mt13["E_3B_BARE"]["m"] == 4)
    ck("3b 포함 매칭 N:1 합침 (m=4, id=E_3B_M1, members 2개)",
       mt13.get("E_3B_M1") and mt13["E_3B_M1"]["kapt"] == "K_3B_M" and mt13["E_3B_M1"]["m"] == 4
       and mt13["E_3B_M1"]["members"] == ["E_3B_M1", "E_3B_M2"] and "E_3B_M2" not in mt13)
    ck("일반명 단독(롯데캐슬1단지 · 동접두어 뗀 래미안2단지) → 3b 제외",
       "E_3B_GEN" not in mt13 and "E_3B_GEN2" not in mt13)
    ck("3b 후보 2개면 미매칭", "E_3B_AMB" not in mt13)

    print(f"\n결과: {ok} 통과 / {bad} 실패")
    return 1 if bad else 0


# ---------------------------------------------------------------- 실행 진입점

def main():
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    ap = argparse.ArgumentParser(description="서울 아파트 계보(국평) 데이터 빌드")
    ap.add_argument("--selftest", action="store_true", help="원자료·키 없이 자가검증 실행")
    ap.add_argument("--n", type=int, default=DEFAULT_MIN_DEALS_24M,
                    help="등재 기준: 최근 24개월 국평 최소 거래 건수 (기본 6)")
    ap.add_argument("--step", type=float, default=DEFAULT_STEP_PP,
                    help="한 칸 위 최소 비율 간격(%p, 기본 5)")
    ap.add_argument("--from", dest="start_ym", default="201601", help="시작 계약년월 YYYYMM")
    ap.add_argument("--to", dest="end_ym", default=None, help="끝 계약년월 YYYYMM (생략 시 원자료 최신월)")
    args = ap.parse_args()

    if args.selftest:
        return selftest()

    step_pp = int(args.step) if args.step == int(args.step) else args.step

    basis_v2, basis_err = safe_load_json(BASIS_V2_PATH, retries=1, delay=0.5)
    if basis_err == "missing":
        print("원자료 없음 (data/_kapt/basis_v2.json 없음)")
        return 0
    if basis_err is not None or not isinstance(basis_v2, dict):
        print("원자료 읽기 실패 (data/_kapt/basis_v2.json)")
        return 0

    raw_items, end_ym, rtms_err = load_seoul_raw_files(args.start_ym, args.end_ym)
    if rtms_err == "missing":
        print("원자료 없음 (data/_rtms_dev 서울 파일 없음)")
        return 0
    if rtms_err is not None:
        print("원자료 읽기 실패 (data/_rtms_dev)")
        return 0

    index_doc, series_doc, diag = build_from_data(
        raw_items, basis_v2, args.start_ym, end_ym, min_deals_24m=args.n, step_pp=step_pp
    )

    index_text = json.dumps(index_doc, ensure_ascii=False, separators=(",", ":"))
    series_text = json.dumps(series_doc, ensure_ascii=False, separators=(",", ":"))
    OUT_INDEX.write_text(index_text, "utf-8")
    OUT_SERIES.write_text(series_text, "utf-8")

    index_size = OUT_INDEX.stat().st_size
    series_size = OUT_SERIES.stat().st_size
    report_text = format_report_md(index_doc, series_doc, diag, index_size, series_size)
    OUT_REPORT.write_text(report_text, "utf-8")

    md = diag["match_dist_cand"]
    cand_n = diag["cand_24m6_total"]
    cand_m = md[1] + md[2] + md[3] + md.get(4, 0) + md.get("merged", 0)
    rate = (cand_m / cand_n * 100.0) if cand_n else 0.0
    st_cnt = collections.Counter(c["up"]["status"] for c in index_doc["complexes"])
    nok_cnt = sum(1 for c in index_doc["complexes"] if c["up"]["narrow_ok"])
    merged_cnt = len(diag.get("merged_rows") or [])
    t3b_cnt = len(diag.get("tier3b_rows") or [])
    print(
        f"완료: 기간 {args.start_ym}~{end_ym} · 등재 {index_doc['count']}단지"
        f"(ranked={index_doc['ranked_count']}, few={index_doc['few_count']}, N={args.n}) · "
        f"후보 매칭률 {cand_m}/{cand_n} ({rate:.1f}%, 합침 {merged_cnt}단지, 3b {t3b_cnt}건) · "
        f"up(step={step_pp}): found={st_cnt['found']}/no_upper={st_cnt['no_upper']}/no_now={st_cnt['no_now']}, "
        f"narrow_ok={nok_cnt} · 기준 {index_doc['base']['label']} "
        f"now={index_doc['base']['now']} (n={index_doc['base']['now_n']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
