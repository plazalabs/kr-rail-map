"""서울 아파트 계보(국평 80~86㎡) 데이터 빌드 스크립트.

원자료(읽기 전용):
  - data/_rtms_dev/{lawd}_{YYYYMM}.json  (국토부 상세 실거래 원본 항목 배열)
  - data/_kapt/basis_v2.json             (K-apt 기본정보 원본 dict)
  - data/_ladder_manual_match.json       (선택: K-apt 미매칭 고가 단지 수동 매칭)
  - data/_br_area/                       (선택: 2단계 건축물대장 평형별 세대수, 현재 미사용)
  - data/_historical_rebuilt.json        (선택: 과거 재건축 철거 단지 스키마)

출력:
  - data/ladder-index.json               (서울 등재 단지 요약·몇분컷 55 기준·현재값·역사 범위)
  - data/ladder-series-seoul.json        (분기별 기준·단지 시계열 [[중위, 건수/참여단지수] | null])
  - data/_ladder_report.md               (거르기·매칭률·몇분컷 55 시총·오염 가드·구제·철거·하한 보고서)

사용:
  python data/build_ladder.py --selftest
  python data/build_ladder.py
  python data/build_ladder.py --n 6 --from 201601 --to 202609
"""
import argparse
import collections
import csv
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
MANUAL_MATCH_PATH = DATA_DIR / "_ladder_manual_match.json"
HISTORICAL_REBUILT_PATH = DATA_DIR / "_historical_rebuilt.json"
BR_AREA_DIR = DATA_DIR / "_br_area"
KB_COMPARE_CSV = ROOT / "scratch" / "kb50_2026.csv"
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
LEADER_SIZE = 55
LEADER_MIN_YEAR_DEALS = 3
LEADER_MIN_QUARTER_DEALS = 2
LEADER_MIN_PARTICIPANTS = 28
LEADER_MIN_Q_PARTICIPANTS = 19
LEADER_MIN_DIRECT_COVERAGE = 0.50
BASE_LABEL = "몇분컷 55"

BAND_LABELS = ("<=60", "60~85", "85~135", ">135")
BAND_REP_AREAS = (50.0, 75.0, 105.0, 150.0)
BAND_LOWER_AREAS = (20.0, 60.0, 85.0, 135.0)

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


_RE_CHA_NUMS = re.compile(r"(\d+(?:[,.\-·~]\d+)*)\s*차")
_RE_DANJI_NUMS = re.compile(r"(\d+(?:[,.\-·~]\d+)*)\s*단지")


def _extract_unit_nums(s, pattern):
    """문자열에서 'N차' 또는 'N단지' 숫자 집합을 추출한다('1,2차' → {1, 2})."""
    nums = set()
    for grp in pattern.findall(s or ""):
        for tok in re.findall(r"\d+", grp):
            nums.add(int(tok))
    return nums


def _has_phase_danji_conflict(a, b):
    """두 이름에서 'N차'·'N단지' 숫자를 뽑아 둘 다 숫자가 있고 서로 다르면 충돌(True)."""
    cha_a = _extract_unit_nums(a, _RE_CHA_NUMS)
    cha_b = _extract_unit_nums(b, _RE_CHA_NUMS)
    if cha_a and cha_b and not (cha_a & cha_b):
        return True
    dj_a = _extract_unit_nums(a, _RE_DANJI_NUMS)
    dj_b = _extract_unit_nums(b, _RE_DANJI_NUMS)
    if dj_a and dj_b and not (dj_a & dj_b):
        return True
    all_a = cha_a | dj_a
    all_b = cha_b | dj_b
    if all_a and all_b and not (all_a & all_b):
        return True
    return False


def _one_side_phase_lot_mismatch(a, b, ja, jb):
    """한쪽 이름에만 'N차' 가 있고 두 지번 본번이 다르면 True (12-13 교차 검증 A6 2차).

    예: 한일유앤아이2차(남현동 1077-1) ↔ 남현동한일유앤아이(1136), 신부파스카(313-7) ↔ 신부파스카 5차(563).
    같은 본번(고척LIG리가2차 340-1 ↔ 고척LIG리가 340)은 그대로 붙인다. 'N단지' 는 한 단지 안 동 묶음이 많아 보지 않는다.
    """
    cha_a = _extract_unit_nums(a, _RE_CHA_NUMS)
    cha_b = _extract_unit_nums(b, _RE_CHA_NUMS)
    if bool(cha_a) == bool(cha_b):
        return False
    if not ja or not jb:
        return False
    return ja[0] != jb[0] or ja[1] != jb[1]


def _norm_mutually_contains(a, b):
    """두 정규화 문자열이 서로 포함 관계인지 확인한다(숫자 경계·차수/단지 충돌 방어)."""
    if not a or not b:
        return False
    if _has_phase_danji_conflict(a, b):
        return False
    short, long_s = (a, b) if len(a) <= len(b) else (b, a)
    pat = re.escape(short)
    if short[0].isdigit():
        pat = r"(?<!\d)" + pat
    if short[-1].isdigit():
        pat = pat + r"(?!\d)"
    if short[0].isdigit() or short[-1].isdigit():
        return bool(re.search(pat, long_s))
    return short in long_s


def format_match_tier(m):
    """매칭 단계 정수를 보고서 표기 문자열로 변환한다."""
    if m == 4:
        return "3b단"
    if m == 5:
        return "수동"
    return f"{m}단"


def parse_year(val):
    """4자리 연도 문자열/숫자 → int (1950~2100). 아니면 None."""
    s = str(val or "").strip()
    if len(s) >= 4 and s[:4].isdigit():
        y = int(s[:4])
        if 1950 <= y <= 2100:
            return y
    return None


def parse_ym(val):
    """YYYYMM(DD) 문자열 → 'YYYYMM'. 유효하지 않으면 ''."""
    s = re.sub(r"\D", "", str(val or "").strip())
    if len(s) >= 6:
        y = int(s[:4])
        m = int(s[4:6])
        if 1950 <= y <= 2100 and 1 <= m <= 12:
            return f"{y:04d}{m:02d}"
    return ""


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
    """상세 실거래 원본 항목을 6단계 순서대로 거르고, 단계별 빠진 건수를 센다.

    순서:
      1. 해제 (cdealType == 'O' 또는 cdealDay 있음)
      2. 토지임대부 (landLeaseholdGbn == 'Y' 또는 이름에 '토지임대부')
      3. 직거래 (dealingGbn == '직거래', 빈칸 통과)
      4. 공공기관 매도·매수 (빈칸 통과)
      5. 같은 날·같은 단지 법인 3건↑ 일괄
      6. 거래유형 빈칸 구간(2021-11 이전) 같은 단지·같은 면적대·같은 해 중위 ㎡당가 ±40% 초과 이상치 제외

    반환: (kept_records, stats_dict)
    """
    stats = {
        "total_raw": len(raw_items),
        "cancelled": 0,
        "land_leasehold": 0,
        "direct_deal": 0,
        "public_entity": 0,
        "corp_bulk": 0,
        "blank_outlier_40pct": 0,
        "blank_outlier_by_year": {},
        "blank_outlier_complexes": [],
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
    stage5 = []
    for rec in stage4:
        if rec["is_corp"] and corp_day_counts[(rec["id"], rec["year"], rec["month"], rec["day"])] >= 3:
            stats["corp_bulk"] += 1
            continue
        stage5.append(rec)

    # 6) 거래유형(dealingGbn) 빈칸 구간(2021-11 이전) ㎡당 가격 중위 ±40% 초과 이상치 제외
    #    같은 단지(aptSeq) · 같은 면적 구간(area_to_band) · 같은 해 기준 (3건↑ 그룹만)
    grp_units = collections.defaultdict(list)
    for rec in stage5:
        grp_units[(rec["id"], area_to_band(rec["area"]), rec["year"])].append(
            rec["price"] / rec["area"]
        )
    grp_med = {}
    for gkey, units in grp_units.items():
        if len(units) >= 3:
            med = statistics.median(units)
            if med > 0:
                grp_med[gkey] = med

    kept = []
    out_by_year = collections.Counter()
    out_by_cx = {}
    for rec in stage5:
        if (not rec["dealingGbn"]) and rec["ym"] < "202111":
            med = grp_med.get((rec["id"], area_to_band(rec["area"]), rec["year"]))
            if med is not None:
                unit = rec["price"] / rec["area"]
                if unit < med * 0.60 - 1e-9 or unit > med * 1.40 + 1e-9:
                    stats["blank_outlier_40pct"] += 1
                    out_by_year[rec["year"]] += 1
                    cid = rec["id"]
                    info = out_by_cx.get(cid)
                    if info is None:
                        info = {
                            "id": cid,
                            "name": rec["name"],
                            "sgg": RTMS.SGG_NAME.get(rec["sggCd"], ""),
                            "count": 0,
                            "years": set(),
                        }
                        out_by_cx[cid] = info
                    info["count"] += 1
                    info["years"].add(rec["year"])
                    continue
        kept.append(rec)

    stats["blank_outlier_by_year"] = {
        str(y): out_by_year[y] for y in sorted(out_by_year)
    }
    stats["blank_outlier_complexes"] = sorted(
        (
            {
                "id": v["id"],
                "name": v["name"],
                "sgg": v["sgg"],
                "count": v["count"],
                "years": sorted(v["years"]),
            }
            for v in out_by_cx.values()
        ),
        key=lambda x: (-x["count"], x["id"]),
    )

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
            h_source = "kaptdaCnt"
        elif ho is not None and ho > 0:
            households = int(round(ho))
            h_source = "hoCnt"
        else:
            households = None
            h_source = None

        mp_vals = []
        for mk in ("kaptMparea60", "kaptMparea85", "kaptMparea135", "kaptMparea136"):
            mv = RTMS.num(row.get(mk))
            mp_vals.append(int(round(mv)) if (mv is not None and mv > 0) else 0)
        priv_area = RTMS.num(row.get("privArea"))
        kapt_marea = RTMS.num(row.get("kaptMarea"))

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
            "useYm": parse_ym(row.get("kaptUsedate")),
            "h": households,
            "h_source": h_source,
            "kaptdaCnt": da,
            "hoCnt": ho,
            "mp4": tuple(mp_vals),
            "privArea": priv_area,
            "kaptMarea": kapt_marea,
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
        "h_source": krec.get("h_source"),
        "kaptdaCnt": krec.get("kaptdaCnt"),
        "hoCnt": krec.get("hoCnt"),
        "codeSaleNm": krec.get("codeSaleNm") or "",
        "mp4": krec.get("mp4") or (0, 0, 0, 0),
        "privArea": krec.get("privArea"),
        "kaptMarea": krec.get("kaptMarea"),
        "m": m_tier,
        "members": list(members),
        "member_tiers": dict(member_tiers),
        "kaptUseYear": krec.get("useYear"),
        "kaptUseYm": krec.get("useYm") or "",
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


def match_kapt_with_diag(complexes, basis_v2, manual_match=None):
    """단지 메타 dict 와 basis_v2 를 1·2·3·3b단 + N:1 합치기 + 수동 매칭 규칙으로 매칭하고 진단 보조정보를 반환한다."""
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
            if _norm_mutually_contains(cn3, kn3) and not _one_side_phase_lot_mismatch(cn3, kn3, cx.get("jibun"), k.get("jibun")):
                cands.append(k)
        if len(cands) == 1:
            p3b[cid] = cands[0]["kaptCode"]
    _commit_matches(
        p3b, complexes, kapt_by_code, 4, matched, matched_cids, kapt_to_canon, conflicted_kapts
    )

    # 수동 매칭(data/_ladder_manual_match.json): 1:1 또는 n:1_merge (같은 kaptCode 묶음 = 한 단지, 세대 중복 금지)
    manual_applied = []
    if isinstance(manual_match, dict) and manual_match:
        merge_groups = collections.defaultdict(list)
        for cid, spec in sorted(manual_match.items()):
            if not isinstance(spec, dict):
                continue
            if cid not in complexes or cid in matched_cids:
                continue
            kc = str(spec.get("kaptCode") or "").strip()
            if not kc or kc not in kapt_by_code:
                continue
            mode = str(spec.get("mode") or "1:1").strip()
            ev = str(spec.get("evidence") or "").strip()
            if mode == "1:1":
                if kc in kapt_to_canon:
                    continue
                krec = kapt_by_code[kc]
                matched[cid] = _make_match_entry(kc, krec, 5, [cid], {cid: 5})
                kapt_to_canon[kc] = cid
                matched_cids.add(cid)
                manual_applied.append({
                    "aptSeq": cid, "kaptCode": kc, "kaptName": krec["kaptName"],
                    "mode": "1:1", "canon_id": cid, "evidence": ev,
                })
            elif mode == "n:1_merge":
                merge_groups[kc].append((cid, ev))
        for kc, pairs in sorted(merge_groups.items()):
            krec = kapt_by_code[kc]
            new_cids = [cid for cid, _ in pairs]
            if kc in kapt_to_canon:
                old_canon = kapt_to_canon[kc]
                old_mt = matched[old_canon]
                combined = sorted(set(old_mt["members"]) | set(new_cids))
                new_canon = combined[0]
                new_mtiers = dict(old_mt["member_tiers"])
                for cid in new_cids:
                    new_mtiers[cid] = 5
                new_m = min(new_mtiers.values())
                if new_canon != old_canon:
                    del matched[old_canon]
                matched[new_canon] = _make_match_entry(kc, krec, new_m, combined, new_mtiers)
                kapt_to_canon[kc] = new_canon
                matched_cids.update(new_cids)
                for cid, ev in pairs:
                    manual_applied.append({
                        "aptSeq": cid, "kaptCode": kc, "kaptName": krec["kaptName"],
                        "mode": "n:1_merge", "canon_id": new_canon, "evidence": ev,
                    })
            else:
                sorted_cids = sorted(new_cids)
                canon = sorted_cids[0]
                matched[canon] = _make_match_entry(
                    kc, krec, 5, sorted_cids, {c: 5 for c in sorted_cids}
                )
                kapt_to_canon[kc] = canon
                matched_cids.update(sorted_cids)
                for cid, ev in pairs:
                    manual_applied.append({
                        "aptSeq": cid, "kaptCode": kc, "kaptName": krec["kaptName"],
                        "mode": "n:1_merge", "canon_id": canon, "evidence": ev,
                    })

    aux = {
        "by_jibun": by_jibun,
        "by_doro": by_doro,
        "by_sgg5": by_sgg5,
        "kapt_by_code": kapt_by_code,
        "kapt_to_canon": kapt_to_canon,
        "conflicted_kapts": conflicted_kapts,
        "manual_applied": manual_applied,
    }
    return matched, aux


def match_kapt(complexes, basis_v2, manual_match=None):
    """단지 메타 dict 와 basis_v2 를 1·2·3·3b단 + N:1 합치기 + 수동 매칭 규칙으로 매칭한다."""
    matched, _ = match_kapt_with_diag(complexes, basis_v2, manual_match=manual_match)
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
            if _norm_mutually_contains(cn3, kn3) and not _one_side_phase_lot_mismatch(cn3, kn3, cx.get("jibun"), k.get("jibun")):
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


def area_to_band(area):
    """전용면적(㎡) → K-apt 4구간 인덱스 (0: <=60, 1: 60~85, 2: 85~135, 3: >135)."""
    if area <= 60.0:
        return 0
    if area <= 85.0:
        return 1
    if area <= 135.0:
        return 2
    return 3


def load_manual_match(path=MANUAL_MATCH_PATH):
    """data/_ladder_manual_match.json 수동 매칭 테이블을 읽는다(없으면 빈 dict)."""
    data, err = safe_load_json(path, retries=0)
    if err is not None or not isinstance(data, dict):
        return {}
    return data


def load_br_area_map(br_dir=BR_AREA_DIR):
    """2단계 건축물대장 평형별 세대수 폴더(data/_br_area/) 로더 자리(없으면 빈 dict)."""
    p = pathlib.Path(br_dir)
    if not p.exists() or not p.is_dir():
        return {}
    out = {}
    for f in sorted(p.glob("*.json")):
        data, err = safe_load_json(f, retries=0)
        if err is None and isinstance(data, dict):
            out.update(data)
    return out


def load_kb_compare_csv(path=KB_COMPARE_CSV):
    """보고서 내부 대조용 scratch/kb50_2026.csv 를 읽는다(화면·공개 JSON 금지)."""
    p = pathlib.Path(path)
    if not p.exists():
        return []
    rows = []
    try:
        with p.open("r", encoding="utf-8-sig", newline="") as fp:
            for row in csv.DictReader(fp):
                name = str(row.get("KB표기이름") or "").strip()
                if not name:
                    continue
                rows.append({
                    "rank": str(row.get("순번") or "").strip(),
                    "name": name,
                    "sgg": str(row.get("구") or "").strip(),
                    "dong": str(row.get("동") or "").strip(),
                    "h": str(row.get("세대수") or "").strip(),
                })
    except OSError:
        return []
    return rows


def resolve_household_profile(mt, deals_avg_area=None, br_entry=None):
    """단지 매칭 정보에서 시가총액용 세대수 출처(br/kapt4/privArea/avgarea)와 오염 플래그를 판정한다.

    규칙:
      - codeSaleNm == '임대' 는 단독 조건으로 제외 ('혼합'·'분양' 등은 통과)
      - 총세대 h = kaptdaCnt>0 이면 kaptdaCnt, 0이면 hoCnt
      - 1순위: data/_br_area/ (있으면 br)
      - 2순위: K-apt 4구간 (합이 h와 10% 이하 차이 AND 전용 하한 추정이 유효 privArea 를 5% 넘지 않을 때만;
               넘으면 공급면적 기준 의심 플래그 후 3순위로 내림)
      - 3순위: privArea (privArea>0, privArea/h 10~400㎡, 실거래 평균 전용의 0.5~1.5배,
               |kaptMarea - privArea|/privArea >= 0.02)
      - 4순위: 관리비부과면적 복사 의심(|kaptMarea - privArea|/privArea < 0.02) 단지는
               실거래 평균 전용 × h ('avgarea') + 플래그
      - 그 외 제외 (사유 기록)
    """
    flags = []
    code_sale = str(mt.get("codeSaleNm") or "").strip()
    if code_sale == "임대":
        return {
            "ok": False,
            "source": None,
            "h": mt.get("h"),
            "h_source": mt.get("h_source"),
            "bands": None,
            "priv_area": mt.get("privArea"),
            "avg_area": deals_avg_area,
            "flags": ["rental_excluded"],
            "exclude_reason": "임대 단독 제외",
        }

    h = mt.get("h")
    if not h or h <= 0:
        return {
            "ok": False,
            "source": None,
            "h": h,
            "h_source": mt.get("h_source"),
            "bands": None,
            "priv_area": mt.get("privArea"),
            "avg_area": deals_avg_area,
            "flags": flags,
            "exclude_reason": "세대수 없음",
        }

    if mt.get("h_source") == "hoCnt":
        flags.append("kaptdaCnt0_hoCnt")

    # 1순위: 건축물대장 평형별 세대수 (2단계 자리)
    if br_entry and isinstance(br_entry, list):
        br_total = sum(int(x.get("count") or 0) for x in br_entry if isinstance(x, dict))
        if br_total > 0:
            return {
                "ok": True,
                "source": "br",
                "h": h,
                "h_source": mt.get("h_source"),
                "br_types": br_entry,
                "bands": None,
                "priv_area": mt.get("privArea"),
                "avg_area": deals_avg_area,
                "flags": flags,
                "exclude_reason": None,
            }

    priv_area = mt.get("privArea")
    marea = mt.get("kaptMarea")
    priv_pos = priv_area is not None and priv_area > 0
    priv_per_h = (priv_area / h) if priv_pos else None
    priv_range_ok = priv_per_h is not None and (10.0 <= priv_per_h <= 400.0)
    marea_copy = (
        priv_pos
        and marea is not None
        and marea > 0
        and (abs(marea - priv_area) / priv_area < 0.02)
    )
    priv_marea_inverted = (
        priv_pos
        and marea is not None
        and marea > 0
        and (priv_area > marea * 1.02)
    )
    priv_lt_marea = (
        priv_pos
        and marea is not None
        and marea > 0
        and (priv_area < marea)
        and (not marea_copy)
    )
    priv_deal_raw_ok = (
        deals_avg_area is None
        or deals_avg_area <= 0
        or (priv_per_h is not None and 0.5 <= (priv_per_h / deals_avg_area) <= 1.5)
    )
    priv_deal_bypass = priv_range_ok and priv_lt_marea and (not priv_deal_raw_ok)
    priv_deal_ok = priv_deal_raw_ok or priv_deal_bypass
    priv_valid = (
        priv_pos
        and priv_range_ok
        and priv_deal_ok
        and (not marea_copy)
        and (not priv_marea_inverted)
    )

    # 2순위: K-apt 4구간
    mp4 = mt.get("mp4") or (0, 0, 0, 0)
    n60, n85, n135, n136 = (int(mp4[0]), int(mp4[1]), int(mp4[2]), int(mp4[3]))
    s4 = n60 + n85 + n135 + n136
    sum_ok = s4 > 0 and (abs(s4 - h) / h <= 0.10)
    lower_est = (
        n60 * BAND_LOWER_AREAS[0]
        + n85 * BAND_LOWER_AREAS[1]
        + n135 * BAND_LOWER_AREAS[2]
        + n136 * BAND_LOWER_AREAS[3]
    )

    if sum_ok:
        if priv_valid and lower_est > priv_area * 1.05:
            flags.append("kapt4_supply_suspect")
        else:
            return {
                "ok": True,
                "source": "kapt4",
                "h": h,
                "h_source": mt.get("h_source"),
                "bands": (n60, n85, n135, n136),
                "priv_area": priv_area,
                "avg_area": deals_avg_area,
                "lower_est": lower_est,
                "flags": flags,
                "exclude_reason": None,
            }

    # 3순위: privArea (관리비부과면적 복사 의심 차단 → 4순위 avgarea)
    if not priv_pos:
        return {
            "ok": False,
            "source": None,
            "h": h,
            "h_source": mt.get("h_source"),
            "bands": None,
            "priv_area": priv_area,
            "avg_area": deals_avg_area,
            "flags": flags,
            "exclude_reason": "4구간 미충족·privArea 없음",
        }

    if marea_copy or priv_marea_inverted:
        if marea_copy:
            flags.append("privArea_marea_copy_suspect")
        if priv_marea_inverted:
            flags.append("privArea_marea_inverted")
        if deals_avg_area is not None and deals_avg_area > 0:
            return {
                "ok": True,
                "source": "avgarea",
                "h": h,
                "h_source": mt.get("h_source"),
                "bands": None,
                "priv_area": priv_area,
                "avg_area": deals_avg_area,
                "flags": flags,
                "exclude_reason": None,
            }
        return {
            "ok": False,
            "source": None,
            "h": h,
            "h_source": mt.get("h_source"),
            "bands": None,
            "priv_area": priv_area,
            "avg_area": deals_avg_area,
            "flags": flags,
            "exclude_reason": (
                "privArea>kaptMarea 역전·실거래 없음"
                if priv_marea_inverted and not marea_copy
                else "privArea 복사 의심·실거래 없음"
            ),
        }

    if not priv_range_ok:
        return {
            "ok": False,
            "source": None,
            "h": h,
            "h_source": mt.get("h_source"),
            "bands": None,
            "priv_area": priv_area,
            "avg_area": deals_avg_area,
            "flags": flags,
            "exclude_reason": "privArea/h 범위초과(10~400㎡)",
        }

    if not priv_deal_ok:
        return {
            "ok": False,
            "source": None,
            "h": h,
            "h_source": mt.get("h_source"),
            "bands": None,
            "priv_area": priv_area,
            "avg_area": deals_avg_area,
            "flags": flags,
            "exclude_reason": "privArea 실거래 괴리(0.5~1.5배 외)",
        }

    priv_deal_before = None
    if priv_deal_bypass:
        flags.append("priv_deal_relaxed")
        priv_deal_before = "kapt4" if sum_ok else "제외(실거래괴리)"

    return {
        "ok": True,
        "source": "privArea",
        "h": h,
        "h_source": mt.get("h_source"),
        "bands": None,
        "priv_area": priv_area,
        "avg_area": deals_avg_area,
        "flags": flags,
        "exclude_reason": None,
        "priv_deal_before": priv_deal_before,
    }


def _pick_cap_window(deals, s6, s12, min_24m=2):
    """창 우선순위: 6m(3건↑) → 12m(3건↑) → 24m(min_24m건↑)."""
    d6 = [d for d in deals if d["ym"] >= s6]
    if len(d6) >= 3:
        return d6, "6m"
    d12 = [d for d in deals if d["ym"] >= s12]
    if len(d12) >= 3:
        return d12, "12m"
    if len(deals) >= min_24m:
        return deals, "24m"
    return None, None


def _is_new_build_within_2y(cx, mt, as_of_ym):
    """as_of_ym(YYYYMM) 기준 준공(입주) 2년(24개월) 이내 신축인지 판정한다."""
    min_ym = shift_ym(as_of_ym, -24)
    as_of_y = int(as_of_ym[:4])
    use_ym = (mt or {}).get("kaptUseYm") or ""
    if use_ym and len(use_ym) == 6 and use_ym.isdigit():
        return min_ym <= use_ym <= as_of_ym   # 기준월 뒤 준공은 그때 아직 없던 단지 — 미래 자료 금지 (12-13 클로드 검수)
    yr = (mt or {}).get("kaptUseYear") or ((cx or {}).get("buildYear"))
    if yr is not None:
        return (as_of_y - 1) <= yr <= as_of_y
    return False


def compute_complex_cap(profile, deals_24m, as_of_ym, allow_few_new=False):
    """단지의 기준월(as_of_ym) 기준 전 평형 시가총액(만원·억)과 직접 커버리지를 계산한다."""
    if not profile or not profile.get("ok"):
        return None
    min_deals = 1 if allow_few_new else LEADER_MIN_YEAR_DEALS
    if len(deals_24m) < min_deals:
        return None

    min_24m = 1 if allow_few_new else 2
    s6 = shift_ym(as_of_ym, -5)
    s12 = shift_ym(as_of_ym, -11)
    src = profile["source"]

    if src == "kapt4":
        bands = profile["bands"]
        b_deals = [[], [], [], []]
        for d in deals_24m:
            b_deals[area_to_band(d["area"])].append(d)

        band_info = []
        direct_bands = []
        for b in range(4):
            win_d, win_lbl = _pick_cap_window(b_deals[b], s6, s12, min_24m=min_24m)
            if win_d is not None:
                unit_med = statistics.median([d["price"] / d["area"] for d in win_d])
                area_med = statistics.median([d["area"] for d in win_d])
                band_info.append({
                    "band": BAND_LABELS[b],
                    "n_hh": bands[b],
                    "direct": True,
                    "win": win_lbl,
                    "n_deals": len(win_d),
                    "n_deals_24m": len(b_deals[b]),
                    "unit": unit_med,
                    "area": area_med,
                    "price_man": unit_med * area_med,
                    "sub_from": None,
                })
                direct_bands.append(b)
            else:
                if len(b_deals[b]) == 1:
                    rep_area = b_deals[b][0]["area"]
                    area_note = "1건면적"
                else:
                    rep_area = BAND_REP_AREAS[b]
                    area_note = "대표면적"
                band_info.append({
                    "band": BAND_LABELS[b],
                    "n_hh": bands[b],
                    "direct": False,
                    "win": "sub",
                    "n_deals": len(b_deals[b]),
                    "n_deals_24m": len(b_deals[b]),
                    "unit": None,
                    "area": rep_area,
                    "area_note": area_note,
                    "price_man": None,
                    "sub_from": None,
                })

        if not direct_bands:
            return {
                "ok": False,
                "reason": "직접 가격 구간 없음",
                "direct_cov": 0.0,
                "source": "kapt4",
            }

        for b in range(4):
            bi = band_info[b]
            if bi["n_hh"] > 0 and not bi["direct"]:
                min_dist = min(abs(j - b) for j in direct_bands)
                nearest = [j for j in direct_bands if abs(j - b) == min_dist]
                sub_unit = sum(band_info[j]["unit"] for j in nearest) / len(nearest)
                bi["unit"] = sub_unit
                bi["sub_from"] = "+".join(BAND_LABELS[j] for j in nearest)
                bi["price_man"] = sub_unit * bi["area"]

        total_hh_4 = sum(bands)
        direct_hh = sum(bands[b] for b in range(4) if band_info[b]["direct"])
        direct_cov = (direct_hh / total_hh_4) if total_hh_4 > 0 else 0.0
        cap_man = sum(bands[b] * (band_info[b]["price_man"] or 0.0) for b in range(4))
        return {
            "ok": True,
            "cap_man": int(round(cap_man)),
            "cap_eok": int(round(cap_man / 10000.0)),
            "direct_cov": round(direct_cov, 6),
            "source": "kapt4",
            "band_info": band_info,
            "deals_24m": len(deals_24m),
        }

    if src in ("privArea", "avgarea"):
        win_d, win_lbl = _pick_cap_window(deals_24m, s6, s12, min_24m=min_24m)
        if win_d is None:
            return {"ok": False, "reason": "거래 창 부족", "direct_cov": 0.0, "source": src}
        unit_med = statistics.median([d["price"] / d["area"] for d in win_d])
        total_area = profile["priv_area"] if src == "privArea" else (profile["avg_area"] * profile["h"])
        cap_man = total_area * unit_med
        return {
            "ok": True,
            "cap_man": int(round(cap_man)),
            "cap_eok": int(round(cap_man / 10000.0)),
            "direct_cov": 0.0,
            "source": src,
            "win": win_lbl,
            "n_deals_win": len(win_d),
            "unit": unit_med,
            "total_area": total_area,
            "deals_24m": len(deals_24m),
        }

    return None


def _evaluate_cap_pool(
    candidate_ids,
    complexes,
    matched,
    deals_by_cid_24m,
    as_of_ym,
    br_map=None,
    strict_cov_for_fallback=False,
):
    """특정 기준월(as_of_ym)에 대한 후보 단지 시총 전체를 계산한다."""
    br_map = br_map or {}
    cands = []
    excluded_reasons = collections.Counter()
    source_counts = collections.Counter()
    flag_rows = []

    for cid in candidate_ids:
        deals_24m = deals_by_cid_24m.get(cid) or []
        mt = matched[cid]
        few_deals_new = False
        if len(deals_24m) < LEADER_MIN_YEAR_DEALS:
            if len(deals_24m) >= 1 and _is_new_build_within_2y(complexes[cid], mt, as_of_ym):
                few_deals_new = True
            else:
                continue
        avg_area = sum(d["area"] for d in deals_24m) / len(deals_24m)
        prof = resolve_household_profile(mt, deals_avg_area=avg_area, br_entry=br_map.get(cid))
        row_flags = list(prof.get("flags") or ())
        if few_deals_new:
            row_flags.append("few_deals_new")
        if row_flags:
            flag_rows.append({
                "id": cid,
                "name": mt["kaptName"] or complexes[cid]["name"],
                "sgg": complexes[cid].get("sgg") or "",
                "h": prof.get("h"),
                "source": prof.get("source"),
                "flags": row_flags,
                "exclude_reason": prof.get("exclude_reason"),
                "priv_deal_before": prof.get("priv_deal_before"),
                "mp4": mt.get("mp4"),
                "privArea": mt.get("privArea"),
                "kaptMarea": mt.get("kaptMarea"),
                "avg_area": round(avg_area, 1),
                "deals_24m": len(deals_24m),
                "buildYear": complexes[cid].get("buildYear"),
                "kaptUseYm": mt.get("kaptUseYm") or "",
            })
        if not prof["ok"]:
            excluded_reasons[prof["exclude_reason"] or "기타"] += 1
            continue
        cap_res = compute_complex_cap(prof, deals_24m, as_of_ym, allow_few_new=few_deals_new)
        if not cap_res or not cap_res.get("ok"):
            excluded_reasons[(cap_res or {}).get("reason") or "시총 계산 불가"] += 1
            continue

        src = cap_res["source"]
        cov = cap_res["direct_cov"]
        if src in ("br", "kapt4"):
            if (not few_deals_new) and cov < LEADER_MIN_DIRECT_COVERAGE:
                excluded_reasons["직접 커버리지 <50%"] += 1
                continue
        elif strict_cov_for_fallback and cov < LEADER_MIN_DIRECT_COVERAGE:
            excluded_reasons["폴백 50% 컷 엄격 제외"] += 1
            continue

        source_counts[src] += 1
        cands.append({
            "id": cid,
            "h": prof["h"],
            "h_source": prof.get("h_source"),
            "cap_man": cap_res["cap_man"],
            "cap_eok": cap_res["cap_eok"],
            "direct_cov": cov,
            "cap_source": src,
            "cap_detail": cap_res,
            "flags": row_flags,
            "few_deals_new": few_deals_new,
            "deals_24m": len(deals_24m),
            "sgg": complexes[cid].get("sgg") or "",
            "buildYear": complexes[cid].get("buildYear"),
        })

    cands.sort(key=lambda x: (-x["cap_man"], -x["direct_cov"], -(x["h"] or 0), x["id"]))
    return cands, excluded_reasons, source_counts, flag_rows


def select_leader55_base(
    seoul_matched_ids,
    complexes,
    matched,
    merged_all_recs,
    q_series,
    quarters,
    now_map,
    p24_gukpyeong,
    start_ym,
    end_ym,
    br_map=None,
    leader_min_households=None,
):
    """기준(100%) '몇분컷 55'를 연도별(Y-1년 12월 말 기준) 전 평형 시가총액 상위 55로 선정한다.

    규칙:
      1. 적용 연도 Y(start_ym~end_ym 연도)마다 기준월 as_of = (Y-1)년 12월 말.
         전 평형 24m(s24..as_of) 유효 거래 3건↑ + 오염 가드 통과 + 직접 커버리지 ≥50% (3·4순위는 0.0 기록·예외).
         정렬 (-cap, -direct_cov, -h, id) 상위 55 → Y년 Q1~Q4 고정(미래 누수 없음).
      2. 세대 하한: 먼저 150~349세대가 55위권에 드는지 전수 스캔 → 들면 55 후보 하한 없음, 안 들면 350 유지.
      3. 분기 기준값 P_base(t) = 해당 연도 명단 55곳 중 그 분기 국평 거래 2건↑ 단지의 분기 중위값 중앙값.
         참여 단지 < 19곳이면 None.
      4. 지금 기준값 base.now = 마감 연도(apply_year) 명단 55곳 중 국평 now 보유 단지들의 중앙값
         (28곳 미만이면 직전 연도 명단 폴백, 그래도 28곳 미만이면 None).
    """
    br_map = br_map or {}
    start_year = int(start_ym[:4])
    end_year = int(end_ym[:4])
    years = [str(y) for y in range(start_year, end_year + 1)]
    all_id_set = set(seoul_matched_ids)

    # 연도별 as_of = (Y-1)12 기준 24m 전 평형 거래 인덱스 구축
    recs_by_ym = collections.defaultdict(list)
    for r in merged_all_recs:
        if r["id"] in all_id_set:
            recs_by_ym[r["ym"]].append(r)

    deals_24m_by_year = {}
    for y_str in years:
        as_of_ym = f"{int(y_str) - 1:04d}12"
        s24 = shift_ym(as_of_ym, -23)
        per_cid = collections.defaultdict(list)
        for ym, rlist in recs_by_ym.items():
            if s24 <= ym <= as_of_ym:
                for r in rlist:
                    per_cid[r["id"]].append(r)
        deals_24m_by_year[y_str] = per_cid

    # 150~349세대(및 <350세대) 55위권 진입 여부 전수 스캔
    under350_scan = []
    any_150_349_in_top55 = False
    if leader_min_households is None:
        best_rank_u350 = {}
        end_y_str_tmp = str(end_year)
        for y_str in years:
            as_of_ym = f"{int(y_str) - 1:04d}12"
            cands_all, _, _, _ = _evaluate_cap_pool(
                seoul_matched_ids, complexes, matched, deals_24m_by_year[y_str], as_of_ym, br_map=br_map
            )
            for rk, item in enumerate(cands_all[:100], 1):
                hv = item["h"] or 0
                if hv < MIN_HOUSEHOLDS:
                    if 150 <= hv < MIN_HOUSEHOLDS and rk <= LEADER_SIZE:
                        any_150_349_in_top55 = True
                    rec = best_rank_u350.get(item["id"])
                    if rec is None:
                        rec = {
                            "id": item["id"],
                            "name": matched[item["id"]]["kaptName"] or complexes[item["id"]]["name"],
                            "sgg": item["sgg"],
                            "h": hv,
                            "best_rank": rk,
                            "best_year": y_str,
                            "best_cap_eok": item["cap_eok"],
                            "end_rank": None,
                            "end_cap_eok": None,
                            "top55_years": [],
                        }
                        best_rank_u350[item["id"]] = rec
                    if rk < rec["best_rank"]:
                        rec["best_rank"] = rk
                        rec["best_year"] = y_str
                        rec["best_cap_eok"] = item["cap_eok"]
                    if y_str == end_y_str_tmp:
                        rec["end_rank"] = rk
                        rec["end_cap_eok"] = item["cap_eok"]
                    if rk <= LEADER_SIZE:
                        rec["top55_years"].append(f"{y_str}(#{rk})")
        under350_scan = sorted(
            best_rank_u350.values(),
            key=lambda x: (x["best_rank"], -x["best_cap_eok"], x["id"]),
        )
        effective_min_h = 1 if any_150_349_in_top55 else MIN_HOUSEHOLDS
    else:
        effective_min_h = leader_min_households

    cand_ids = [
        cid for cid in seoul_matched_ids
        if (matched[cid]["h"] or 0) >= effective_min_h
    ]

    year_entries = {}
    year_all_cands = {}
    year_stats = []
    year_source_counts = {}
    year_excluded_reasons = {}
    year_flag_rows = {}
    prev_id_set = None

    for y_str in years:
        as_of_ym = f"{int(y_str) - 1:04d}12"
        cands, excl, src_cnt, flg_rows = _evaluate_cap_pool(
            cand_ids, complexes, matched, deals_24m_by_year[y_str], as_of_ym, br_map=br_map
        )
        top_list = cands[:LEADER_SIZE]
        year_entries[y_str] = top_list
        year_all_cands[y_str] = cands
        year_source_counts[y_str] = dict(src_cnt)
        year_excluded_reasons[y_str] = dict(excl)
        year_flag_rows[y_str] = flg_rows

        cur_id_set = {x["id"] for x in top_list}
        if prev_id_set is None:
            added = None
            removed = None
        else:
            added = len(cur_id_set - prev_id_set)
            removed = len(prev_id_set - cur_id_set)
        year_stats.append({
            "year": y_str,
            "as_of": f"{int(y_str) - 1:04d}-12",
            "eligible_count": len(cands),
            "list_count": len(top_list),
            "added": added,
            "removed": removed,
        })
        prev_id_set = cur_id_set

    # 마감 연도 50% 컷 엄격 적용 비교(3·4순위 예외 여부 보고용)
    end_y_str = str(end_year)
    strict_cands_end, _, _, _ = _evaluate_cap_pool(
        cand_ids,
        complexes,
        matched,
        deals_24m_by_year[end_y_str],
        f"{end_year - 1:04d}12",
        br_map=br_map,
        strict_cov_for_fallback=True,
    )
    strict_top55_end = strict_cands_end[:LEADER_SIZE]

    # 분기 기준값 P_base(t) + 2022 임계치(15·17·19) 비교
    base_series = []
    quarter_diag = []
    under_q_quarters = []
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
            under_q_quarters.append({"quarter": q_label, "year": y_str, "n": n_part})
            quarter_diag.append({"quarter": q_label, "year": y_str, "value": None, "n": n_part})
        else:
            val = int(round(statistics.median(meds)))
            base_series.append([val, n_part])
            quarter_diag.append({"quarter": q_label, "year": y_str, "value": val, "n": n_part})

    thresh_cmp_2022 = {}
    for th in (15, 17, 19):
        null_all = [qd for qd in quarter_diag if qd["n"] < th]
        null_2022 = [qd for qd in null_all if qd["year"] == "2022"]
        thresh_cmp_2022[th] = {
            "total_nulls": len(null_all),
            "nulls_2022": len(null_2022),
            "quarters_2022": [f"{q['quarter']}({q['n']})" for q in null_2022],
            "quarters_all": [f"{q['quarter']}({q['n']})" for q in null_all],
        }

    # 지금 기준값 base.now (국평 원값만, 최소 참여 28곳)
    prev_y_str = str(end_year - 1)
    end_list = year_entries.get(end_y_str, ())
    gukpyeong_n = sum(1 for item in end_list if len(p24_gukpyeong.get(item["id"], ())) > 0)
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
        rule = "yearly_cap_top55"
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
            rule = "yearly_cap_top55_prev_year_now"
        else:
            base_now = None
            base_now_n = len(end_nows)
            base_now_year = end_y_str
            rule = "yearly_cap_top55_insufficient_now"

    return {
        "label": BASE_LABEL,
        "size": LEADER_SIZE,
        "rule": rule,
        "base_series": base_series,
        "base_now": base_now,
        "base_now_n": base_now_n,
        "base_now_year": base_now_year,
        "used_prev_year": used_prev_year,
        "apply_year": end_year,
        "as_of": f"{end_year - 1:04d}-12",
        "gukpyeong_n": gukpyeong_n,
        "end_year": end_y_str,
        "effective_min_h": effective_min_h,
        "any_150_349_in_top55": any_150_349_in_top55,
        "under350_scan": under350_scan,
        "year_entries": year_entries,
        "year_all_cands": year_all_cands,
        "year_stats": year_stats,
        "year_source_counts": year_source_counts,
        "year_excluded_reasons": year_excluded_reasons,
        "year_flag_rows": year_flag_rows,
        "strict_top55_end": strict_top55_end,
        "quarter_diag": quarter_diag,
        "under_q_quarters": under_q_quarters,
        "thresh_cmp_2022": thresh_cmp_2022,
    }


def _legacy_leader50_2026(seoul_matched_ids, complexes, matched, merged_gukpyeong_recs, now_map, end_ym):
    """보고서 비교용: 옛 '서울 시총 50' (h × 최근 24개월 국평 중위, Y-1+Y) 상위 50 및 base.now."""
    end_year = int(end_ym[:4])
    prev_year = end_year - 1
    cand_set = {
        cid for cid in seoul_matched_ids
        if (matched[cid]["h"] or 0) >= MIN_HOUSEHOLDS
    }
    per_cid = collections.defaultdict(list)
    for r in merged_gukpyeong_recs:
        if r["id"] in cand_set and r["year"] in (prev_year, end_year) and r["ym"] <= end_ym:
            per_cid[r["id"]].append(r["price"])
    cands = []
    for cid, prices in per_cid.items():
        if len(prices) < LEADER_MIN_YEAR_DEALS:
            continue
        h_val = matched[cid]["h"]
        med = int(round(statistics.median(prices)))
        if not h_val or med <= 0:
            continue
        cands.append({
            "id": cid,
            "h": h_val,
            "med": med,
            "cap_man": h_val * med,
            "cap_eok": int(round(h_val * med / 10000.0)),
            "sgg": complexes[cid].get("sgg") or "",
        })
    cands.sort(key=lambda x: (-x["cap_man"], -x["med"], x["id"]))
    top50 = cands[:50]
    nows = [
        now_map[x["id"]][0] for x in top50
        if now_map.get(x["id"]) and now_map[x["id"]][0] is not None
    ]
    base_now = int(round(statistics.median(nows))) if len(nows) >= 25 else None
    return top50, base_now, len(nows)


def scan_unmatched_high_value(kept_recs, complexes, alias_to_canon, matched, basis_v2, end_ym, top_n=30):
    """최근 24m 전 평형 거래액 합 상위 top_n 미매칭 aptSeq 와 같은 법정동 K-apt 후보를 찾는다."""
    s24 = shift_ym(end_ym, -23)
    vol = collections.Counter()
    cnt = collections.Counter()
    for r in kept_recs:
        if s24 <= r["ym"] <= end_ym:
            cid = r["id"]
            if cid not in alias_to_canon:
                vol[cid] += r["price"]
                cnt[cid] += 1

    k_recs = prepare_kapt_records(basis_v2)
    by_bjd = collections.defaultdict(list)
    for k in k_recs:
        if k["bjd10"]:
            by_bjd[k["bjd10"]].append(k)

    kapt_claimed = {}
    for canon_id, mt in matched.items():
        kapt_claimed[mt["kapt"]] = f"{canon_id}({len(mt.get('members') or ())}개)"

    rows = []
    for cid, total_man in vol.most_common(top_n):
        cx = complexes[cid]
        bjd_cands = by_bjd.get(cx.get("bjd10") or "", ())
        hints = []
        cx_j = cx.get("jibun")
        cx_n = norm_name_ladder(cx.get("name") or "")
        cx_prefix = re.sub(r"[^가-힣a-z].*$", "", cx_n)
        for k in bjd_cands:
            same_j = bool(cx_j and k["jibun"] and cx_j == k["jibun"])
            same_bon = bool(cx_j and k["jibun"] and cx_j[1] == k["jibun"][1])
            kn = k["normName"]
            name_sim = difflib.SequenceMatcher(None, cx_n, kn).ratio() if (cx_n and kn) else 0.0
            pref_hit = bool(cx_prefix and len(cx_prefix) >= 2 and cx_prefix in kn)
            if same_j or same_bon or name_sim >= 0.40 or pref_hit or (cx_n and kn and (cx_n in kn or kn in cx_n)):
                cl = kapt_claimed.get(k["kaptCode"])
                cl_s = f", 기매칭:{cl}" if cl else ", 미매칭"
                hints.append((
                    0 if same_j else (1 if same_bon else 2),
                    0 if pref_hit else 1,
                    -name_sim,
                    f"{k['kaptCode']} {k['kaptName']}({format_jibun(k['jibun'])}, {k['useYear'] or '-'}, h={k['h'] or '-'}, {k['codeSaleNm'] or '-'}{cl_s})",
                ))
        hints.sort(key=lambda x: (x[0], x[1], x[2]))
        rows.append({
            "id": cid,
            "name": cx["name"],
            "sgg": cx["sgg"],
            "dong": cx["dong"],
            "bjd10": cx["bjd10"],
            "jibun": format_jibun(cx["jibun"]),
            "buildYear": cx["buildYear"],
            "deals_24m": cnt[cid],
            "vol_eok": int(round(total_man / 10000.0)),
            "kapt_hints": "; ".join(h[3] for h in hints[:4]) or "-",
        })
    return rows


def scan_rebuilt_suspects(kept_recs, complexes, alias_to_canon, end_ym, start_year=2015):
    """연도별 전 평형 실거래 총액 상위 80 안 미매칭 철거 의심 단지를 추출한다."""
    end_year = int(end_ym[:4])
    recent_cut_ym = shift_ym(end_ym, -23)

    yearly_vol = collections.defaultdict(collections.Counter)
    last_ym_by_cid = {}
    for r in kept_recs:
        raw_id = r["id"]
        y = r["year"]
        if y < start_year or y > end_year:
            continue
        grp_id = alias_to_canon.get(raw_id, raw_id)
        yearly_vol[y][grp_id] += r["price"]
        if raw_id not in last_ym_by_cid or r["ym"] > last_ym_by_cid[raw_id]:
            last_ym_by_cid[raw_id] = r["ym"]

    # 같은 (bjd10, jibun)에 더 최근 건축연도의 매칭 단지가 있는지 확인
    matched_by_jibun = collections.defaultdict(list)
    for raw_id, canon_id in alias_to_canon.items():
        cx = complexes.get(raw_id)
        if cx and cx.get("bjd10") and cx.get("jibun") and cx.get("buildYear"):
            matched_by_jibun[(cx["bjd10"], cx["jibun"])].append((cx["buildYear"], cx["name"], canon_id))

    appearances = collections.defaultdict(list)
    for y in range(start_year, end_year):
        top80 = yearly_vol[y].most_common(80)
        for rk, (gid, vol_man) in enumerate(top80, 1):
            if gid in alias_to_canon:
                continue
            appearances[gid].append((y, rk, int(round(vol_man / 10000.0))))

    suspects = []
    for cid, apps in appearances.items():
        last_ym = last_ym_by_cid.get(cid, "")
        cx = complexes[cid]
        newer_same_jibun = []
        if cx.get("bjd10") and cx.get("jibun"):
            for mby, mname, mcanon in matched_by_jibun.get((cx["bjd10"], cx["jibun"]), ()):
                if cx.get("buildYear") is None or mby >= cx["buildYear"] + 10:
                    newer_same_jibun.append(f"{mname}({mby})")
        is_no_recent = bool(last_ym and last_ym < recent_cut_ym)
        if not is_no_recent and not newer_same_jibun:
            continue
        reason_parts = []
        if is_no_recent:
            reason_parts.append(f"최근 24m 무거래(마지막 {last_ym})")
        if newer_same_jibun:
            uniq_new = sorted(set(newer_same_jibun))
            reason_parts.append("동일지번 신축: " + ", ".join(uniq_new[:2]))
        suspects.append({
            "id": cid,
            "name": cx["name"],
            "sgg": cx["sgg"],
            "dong": cx["dong"],
            "jibun": format_jibun(cx["jibun"]),
            "buildYear": cx["buildYear"],
            "last_ym": last_ym,
            "best_rank": min(rk for _, rk, _ in apps),
            "year_ranks": ", ".join(f"{y}(#{rk})" for y, rk, _ in apps),
            "reason": " · ".join(reason_parts),
        })
    suspects.sort(key=lambda x: (x["best_rank"], x["last_ym"], x["id"]))
    return suspects


def _build_base_changes(year_entries, year_all_cands, complexes, all_display_map, qualified_set, start_year, end_year):
    """2017년부터 연도별 몇분컷 55 들어온 곳·빠진 곳(base.changes)을 생성한다(changes['2016'] 안 만듦)."""
    changes = {}
    seen_before_prev = set()

    for y in range(start_year + 1, end_year + 1):
        y_str = str(y)
        prev_str = str(y - 1)
        prev_list = year_entries.get(prev_str, [])
        cur_list = year_entries.get(y_str, [])

        prev_by_id = {it["id"]: (idx, it) for idx, it in enumerate(prev_list, 1)}
        cur_by_id = {it["id"]: (idx, it) for idx, it in enumerate(cur_list, 1)}
        elig_rank_map = {it["id"]: idx for idx, it in enumerate(year_all_cands.get(y_str, []), 1)}

        if y >= start_year + 2:
            y_minus_2 = str(y - 2)
            for it in year_entries.get(y_minus_2, []):
                seen_before_prev.add(it["id"])

        in_rows = []
        for rk, it in enumerate(cur_list, 1):
            cid = it["id"]
            if cid in prev_by_id:
                continue
            by = complexes[cid].get("buildYear") if cid in complexes else it.get("buildYear")
            if by is not None and by >= y - 2:
                reason = "new_build"
            elif cid in seen_before_prev:
                reason = "re_entry"
            else:
                reason = "rank_up"
            in_row = {
                "id": cid,
                "display_name": all_display_map[cid][0],
                "sgg": it["sgg"],
                "rank": rk,
                "prev_rank": None,
                "cap_eok": it["cap_eok"],
                "qualified": cid in qualified_set,
                "reason": reason,
            }
            if it.get("few_deals_new"):
                in_row["few_deals_new"] = True
            if it.get("cap_source") in ("privArea", "avgarea"):
                in_row["cap_est"] = True
            in_rows.append(in_row)

        out_rows = []
        for prev_rk, it in enumerate(prev_list, 1):
            cid = it["id"]
            if cid in cur_by_id:
                continue
            if cid in elig_rank_map:
                reason = "rank_out"
                next_rk = elig_rank_map[cid]
            else:
                reason = "low_trades"
                next_rk = None
            out_row = {
                "id": cid,
                "display_name": all_display_map[cid][0],
                "sgg": it["sgg"],
                "prev_rank": prev_rk,
                "next_rank": next_rk,
                "cap_eok": it["cap_eok"],
                "qualified": cid in qualified_set,
                "reason": reason,
            }
            if it.get("few_deals_new"):
                out_row["few_deals_new"] = True
            if it.get("cap_source") in ("privArea", "avgarea"):
                out_row["cap_est"] = True
            out_rows.append(out_row)

        changes[y_str] = {
            "as_of": f"{y - 1:04d}-12",
            "prev_year": prev_str,
            "in": in_rows,
            "out": out_rows,
        }
    return changes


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

def _pick_cap_hand_samples(leader, complexes, matched, all_display_map, p24_gukpyeong):
    """몇분컷 55 시총 손계산 표본 5곳 선정: 상위 · 중위 · 경계(53~57위) · 국평 없는 대형 · 폴백 단지."""
    end_y = leader["end_year"]
    all_cands = leader["year_all_cands"].get(end_y, [])
    top55 = leader["year_entries"].get(end_y, [])
    if not all_cands:
        return []
    rank_by_id = {it["id"]: rk for rk, it in enumerate(all_cands, 1)}
    chosen = []
    seen = set()

    def _add(role, item):
        if item and item["id"] not in seen:
            seen.add(item["id"])
            cid = item["id"]
            dname = all_display_map[cid][0] if cid in all_display_map else (matched[cid]["kaptName"] or complexes[cid]["name"])
            chosen.append({
                "role": role,
                "rank": rank_by_id[cid],
                "item": item,
                "display_name": dname,
                "gp_24m": len(p24_gukpyeong.get(cid, ())),
            })

    # 1) 상위 (1~5위 중 첫 kapt4)
    _add("상위", next((x for x in top55[:5] if x["cap_source"] == "kapt4"), top55[0] if top55 else None))
    # 2) 중위 (25~32위)
    mid_pool = top55[24:32] if len(top55) >= 25 else top55
    _add("중위", next((x for x in mid_pool if x["id"] not in seen and x["cap_source"] == "kapt4"), mid_pool[0] if mid_pool else None))
    # 3) 경계 53~57위
    bd_pool = all_cands[52:57] if len(all_cands) >= 53 else all_cands[-3:]
    _add("경계(53~57위)", next((x for x in bd_pool if x["id"] not in seen), None))
    # 4) 국평 없는 대형 (상위 55 중 국평 24m 0건)
    no_gp = next((x for x in top55 if x["id"] not in seen and len(p24_gukpyeong.get(x["id"], ())) == 0), None)
    if no_gp is None:
        no_gp = next((x for x in all_cands[:120] if x["id"] not in seen and len(p24_gukpyeong.get(x["id"], ())) == 0), None)
    _add("국평 없는 대형", no_gp)
    # 5) 폴백 단지 (privArea/avgarea 또는 빈 구간 대체 포함 kapt4)
    fb = next((x for x in top55 if x["id"] not in seen and x["cap_source"] in ("privArea", "avgarea")), None)
    if fb is None:
        fb = next((
            x for x in top55
            if x["id"] not in seen
            and x["cap_source"] == "kapt4"
            and any((not bi["direct"]) and bi["n_hh"] > 0 for bi in x["cap_detail"].get("band_info", ()))
        ), None)
    if fb is None:
        fb = next((x for x in all_cands[:150] if x["id"] not in seen and x["cap_source"] in ("privArea", "avgarea")), None)
    _add("폴백 단지", fb)
    return chosen


def _compute_kb_overlap(kb_rows, current_entries, all_display_map, complexes, matched):
    """보고서 내부용: scratch/kb50_2026.csv 14곳과 새 몇분컷 55 겹침 수만 대조한다."""
    if not kb_rows or not current_entries:
        return None

    def _norm_kb(s):
        t = norm_name_ladder(s)
        t = re.sub(r"[(),.\-·]", "", t)
        return t

    cur_info = []
    for rk, it in enumerate(current_entries, 1):
        cid = it["id"]
        dname = all_display_map[cid][0] if cid in all_display_map else complexes[cid]["name"]
        kname = matched[cid]["kaptName"] if cid in matched else ""
        rname = complexes[cid]["name"] if cid in complexes else ""
        sgg = it["sgg"]
        dong = complexes[cid].get("dong") or ""
        norms = {_norm_kb(dname), _norm_kb(kname), _norm_kb(rname)}
        # 멤버들의 이름도 포함 (예: 압구정 현대1차,2차 / 대치 선경1,2차)
        for mid in (matched[cid].get("members") or ()):
            if mid in complexes:
                norms.add(_norm_kb(complexes[mid]["name"]))
        cur_info.append({
            "rank": rk, "id": cid, "display_name": dname, "sgg": sgg, "dong": dong,
            "norms": {n for n in norms if n},
        })

    matched_cnt = 0
    details = []
    for kr in kb_rows:
        kn = _norm_kb(kr["name"])
        kn_no_num = re.sub(r"\d+차?$", "", kn)
        hit = None
        for ci in cur_info:
            if kr["sgg"] and ci["sgg"] and kr["sgg"] != ci["sgg"]:
                continue
            if kr["dong"] and ci["dong"] and kr["dong"] != ci["dong"]:
                continue
            if any(kn == cn or (len(kn) >= 3 and (kn in cn or cn in kn)) for cn in ci["norms"]):
                hit = ci
                break
            if kn_no_num and len(kn_no_num) >= 2 and any(kn_no_num in cn for cn in ci["norms"]):
                hit = ci
                break
        if hit is not None:
            matched_cnt += 1
        details.append({"kb_name": kr["name"], "kb_sgg": kr["sgg"], "hit": hit is not None, "hit_rank": hit["rank"] if hit else None, "hit_name": hit["display_name"] if hit else None})
    return {"total": len(kb_rows), "matched": matched_cnt, "details": details}


def build_from_data(
    raw_items,
    basis_v2,
    start_ym,
    end_ym,
    min_deals_24m=DEFAULT_MIN_DEALS_24M,
    step_pp=DEFAULT_STEP_PP,
    manual_match=None,
    br_map=None,
    load_meta=None,
    kb_rows=None,
    leader_min_households=None,
):
    """메모리 내 원자료로 인덱스·시계열·보고서용 통계를 모두 산출한다."""
    kept_recs, filter_stats = filter_deals(raw_items)
    gukpyeong_recs = [r for r in kept_recs if is_gukpyeong(r["area"])]
    gukpyeong_out_recs = [r for r in gukpyeong_recs if start_ym <= r["ym"] <= end_ym]
    ext_all, ext_blank = count_extreme_outliers_diag(gukpyeong_out_recs)

    complexes = build_complex_meta(kept_recs)
    matched, match_aux = match_kapt_with_diag(complexes, basis_v2, manual_match=manual_match)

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

    # N:1 합친 단지의 거래를 대표 id 로 합쳐서 전 평형 시총 및 국평 분기·최근 창 집계
    merged_all_recs = [
        (
            dict(r, id=alias_to_canon[r["id"]])
            if alias_to_canon.get(r["id"], r["id"]) != r["id"]
            else r
        )
        for r in kept_recs
    ]
    merged_gukpyeong_recs = [r for r in merged_all_recs if is_gukpyeong(r["area"])]

    quarters = quarter_list(start_ym, end_ym)
    q_series = aggregate_quarters(merged_gukpyeong_recs, quarters)
    p6, p12, p24 = compute_recent_window_prices(merged_gukpyeong_recs, end_ym)

    now_map = {}
    for cid in complexes:
        now_map[cid] = compute_now_price(p6.get(cid, ()), p12.get(cid, ()))

    # N 별 등재 단지 수 (h >= 350 & 비임대 & 최근 24개월 국평 >= k)
    def _is_not_rental_only(cid):
        mt = matched.get(cid)
        return bool(mt) and (mt.get("codeSaleNm") or "").strip() != "임대"

    n_counts = {}
    for k in (4, 6, 8, 10):
        n_counts[k] = sum(
            1 for cid in complexes
            if _is_not_rental_only(cid)
            and (matched[cid]["h"] or 0) >= MIN_HOUSEHOLDS
            and len(p24.get(cid, ())) >= k
        )

    qualified_ids = [
        cid for cid in complexes
        if _is_not_rental_only(cid)
        and (matched[cid]["h"] or 0) >= MIN_HOUSEHOLDS
        and len(p24.get(cid, ())) >= min_deals_24m
    ]
    qualified_set = set(qualified_ids)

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

    # 몇분컷 55 후보: 서울 매칭 전체 (세대 하한은 select_leader55_base 가 150~349 스캔 후 결정)
    seoul_matched_ids = [
        cid for cid in matched
        if cid in complexes
        and (not complexes[cid].get("sggCd") or complexes[cid]["sggCd"] in SEOUL_LAWD_SET)
    ]
    leader = select_leader55_base(
        seoul_matched_ids,
        complexes,
        matched,
        merged_all_recs,
        q_series,
        quarters,
        now_map,
        p24,
        start_ym,
        end_ym,
        br_map=br_map,
        leader_min_households=leader_min_households,
    )
    base_series = leader["base_series"]
    base_now = leader["base_now"]

    # 과거/현재 몇분컷 55 명단(및 비교 대상)에 포함된 미등재 단지에도 display_name 부여
    all_display_map = dict(display_map)
    leader_all_ids = {
        item["id"]
        for y_list in leader["year_entries"].values()
        for item in y_list
    }
    legacy50_top, legacy50_now, legacy50_now_n = _legacy_leader50_2026(
        seoul_matched_ids, complexes, matched, merged_gukpyeong_recs, now_map, end_ym
    )
    for item in legacy50_top:
        leader_all_ids.add(item["id"])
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
        y_rows = []
        for rk, item in enumerate(y_list, 1):
            row = {
                "id": item["id"],
                "display_name": all_display_map[item["id"]][0],
                "sgg": item["sgg"],
                "rank": rk,
                "cap_eok": item["cap_eok"],
                "qualified": item["id"] in qualified_set,
            }
            if item.get("few_deals_new"):
                row["few_deals_new"] = True
            if item.get("cap_source") in ("privArea", "avgarea"):
                row["cap_est"] = True
            y_rows.append(row)
        base_years[y_str] = y_rows
    current_entries = leader["year_entries"].get(leader["end_year"], [])
    base_current = list(base_years.get(leader["end_year"], []))
    current_leader_id_set = {item["id"] for item in current_entries}
    current_few_new_id_set = {item["id"] for item in current_entries if item.get("few_deals_new")}
    current_cap_est_id_set = {
        item["id"] for item in current_entries
        if item.get("cap_source") in ("privArea", "avgarea")
    }

    start_year = int(start_ym[:4])
    end_year = int(end_ym[:4])
    base_changes = _build_base_changes(
        leader["year_entries"],
        leader["year_all_cands"],
        complexes,
        all_display_map,
        qualified_set,
        start_year,
        end_year,
    )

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
            "leader55": cid in current_leader_id_set,
        }
        if cid in current_few_new_id_set:
            entry["few_deals_new"] = True
        if cid in current_cap_est_id_set:
            entry["cap_est"] = True
        if len(mt.get("members") or ()) > 1:
            entry["members"] = list(mt["members"])
        index_complexes.append(entry)
        out_series_map[cid] = [
            ([c["median"], c["count"]] if c is not None else None)
            for c in q_row
        ]

    ranked_count, few_count = assign_ranks(index_complexes)

    # 보고서용: 옛 50(h×국평 중위) vs 새 몇분컷 55 비교 및 ratio_now 변화 요약
    old50_ids = [x["id"] for x in legacy50_top]
    new55_ids = [x["id"] for x in current_entries]
    old50_set = set(old50_ids)
    new55_set = set(new55_ids)
    old50_rank = {x["id"]: rk for rk, x in enumerate(legacy50_top, 1)}
    new55_rank = {x["id"]: rk for rk, x in enumerate(current_entries, 1)}

    legacy50_ratio_cmp = None
    if legacy50_now and base_now:
        old_ratios = []
        new_ratios = []
        diffs = []
        for c in index_complexes:
            if c["now"] is None or c["ratio_now"] is None:
                continue
            old_r = round(c["now"] / legacy50_now * 100.0, 1)
            new_r = c["ratio_now"]
            old_ratios.append(old_r)
            new_ratios.append(new_r)
            diffs.append(round(new_r - old_r, 1))
        if diffs:
            legacy50_ratio_cmp = {
                "old_base_now": legacy50_now,
                "old_base_now_n": legacy50_now_n,
                "new_base_now": base_now,
                "new_base_now_n": leader["base_now_n"],
                "count": len(diffs),
                "old_ratio_median": round(statistics.median(old_ratios), 1),
                "new_ratio_median": round(statistics.median(new_ratios), 1),
                "diff_pp_median": round(statistics.median(diffs), 1),
                "diff_pp_min": min(diffs),
                "diff_pp_max": max(diffs),
                "scale_factor": round(legacy50_now / base_now, 3),
            }

    end_all_rank = {x["id"]: rk for rk, x in enumerate(leader["year_all_cands"].get(leader["end_year"], []), 1)}
    end_all_cap = {x["id"]: x["cap_eok"] for x in leader["year_all_cands"].get(leader["end_year"], [])}
    end_as_of_s24 = shift_ym(f"{end_year - 1:04d}12", -23)
    end_as_of_ym = f"{end_year - 1:04d}12"
    end_deals_cnt = collections.Counter(
        r["id"] for r in merged_all_recs if end_as_of_s24 <= r["ym"] <= end_as_of_ym
    )

    def _removed_reason(cid):
        if cid in end_all_rank:
            return f"순위 밀림(#{end_all_rank[cid]}, {end_all_cap[cid]:,}억)"
        dc = end_deals_cnt.get(cid, 0)
        if dc < LEADER_MIN_YEAR_DEALS:
            return f"as_of {leader['as_of']} 전평형 거래 부족({dc}건<3)"
        return "오염 가드·커버리지 미달"

    old50_vs_new55 = {
        "overlap_count": len(old50_set & new55_set),
        "old_count": len(old50_ids),
        "new_count": len(new55_ids),
        "added": [
            {
                "id": it["id"],
                "display_name": all_display_map[it["id"]][0],
                "sgg": it["sgg"],
                "new_rank": new55_rank[it["id"]],
                "cap_eok": it["cap_eok"],
                "cap_source": it["cap_source"],
                "gp_24m": len(p24.get(it["id"], ())),
                "h": it["h"],
                "flags": it.get("flags") or [],
            }
            for it in current_entries
            if it["id"] not in old50_set
        ],
        "removed": [
            {
                "id": it["id"],
                "display_name": all_display_map[it["id"]][0],
                "sgg": it["sgg"],
                "old_rank": old50_rank[it["id"]],
                "old_cap_eok": it["cap_eok"],
                "h": it["h"],
                "reason": _removed_reason(it["id"]),
            }
            for it in legacy50_top
            if it["id"] not in new55_set
        ],
        "ratio_cmp": legacy50_ratio_cmp,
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

    actual_load_from = (load_meta or {}).get("actual_load_from") or (
        min((r["ym"] for r in kept_recs), default=start_ym)
    )

    today_str = datetime.date.today().isoformat()
    index_doc = {
        "schema": "kr-rail-map/ladder-index/1",
        "updated": today_str,
        "basis": {
            "region": "서울특별시",
            "from": start_ym,
            "to": end_ym,
            "load_from": actual_load_from,
            "quarters": [quarters[0], quarters[-1]],
            "quarter_count": len(quarters),
            "min_households": MIN_HOUSEHOLDS,
            "leader_min_households": leader["effective_min_h"],
            "min_deals_24m": min_deals_24m,
            "step_pp": step_pp,
            "area_range_m2": [AREA_MIN, AREA_MAX],
            "area_rule": "80.0 <= excluUseAr < 86.0 (타 평형 환산 금지)",
            "leader_rule": (
                "Y-1년 12월 말 기준 서울 전 평형 시가총액(면적대별 세대수×실거래가 합) 상위 55곳 → Y년 1~4분기 고정 "
                "(2016년은 as_of 2015-12 가용 12개월 창). 면적대 자료가 없는 일부 단지는 전체 전용면적×㎡당 가격으로 추정했습니다."
            ),
            "filters": [
                "계약 해제 제외 (cdealType=='O' 또는 cdealDay 존재)",
                "토지임대부 제외 (landLeaseholdGbn=='Y' 또는 이름 '토지임대부')",
                "직거래 제외 (dealingGbn=='직거래', 빈칸 통과)",
                "공공기관 매도·매수 제외 (빈칸 통과)",
                "법인 일괄거래 제외 (같은 날·같은 단지 법인 3건↑)",
                "거래유형 빈칸 구간(2021-11 이전) 같은 단지·면적대·연도 중위 ㎡당 가격 ±40% 초과 제외",
            ],
            "now_rule": "최근 6개월 중위(3건↑) → 미달 시 12개월 중위(5건↑) → 미달 시 null('few')",
            "range_rule": "유효 분기(양쪽 거래≥2건) ≥16분기 및 관측 ≥5년 (동점은 최근 분기)",
            "rank_rule": "now(만원 원값) 내림차순 표준 경쟁 순위 (now null은 제외)",
            "up_rule": f"ratio_now +{step_pp}%p 이상(0.1%p 정수화 비교), 같은 구 우선 → 서울 전체, 6단계 동점 정렬",
        },
        "base": {
            "label": leader["label"],
            "size": leader["size"],
            "rule": leader["rule"],
            "as_of": leader["as_of"],
            "apply_year": leader["apply_year"],
            "now": base_now,
            "now_n": leader["base_now_n"],
            "gukpyeong_n": leader["gukpyeong_n"],
            "years": base_years,
            "current": base_current,
            "changes": base_changes,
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
        5: 0,
        "merged": 0,
        "merged_groups": 0,
        "unmatched": 0,
    }
    match_dist_cand_by_tier_all = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}
    merged_tier_cand = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}
    cand_merged_canons = set()
    for cid in cand_cids:
        canon = alias_to_canon.get(cid)
        if canon is None:
            match_dist_cand["unmatched"] += 1
        else:
            mt = matched[canon]
            t = member_tier_map.get(cid, mt["m"])
            match_dist_cand_by_tier_all[t] = match_dist_cand_by_tier_all.get(t, 0) + 1
            if len(mt.get("members") or ()) > 1:
                match_dist_cand["merged"] += 1
                merged_tier_cand[t] = merged_tier_cand.get(t, 0) + 1
                cand_merged_canons.add(canon)
            else:
                match_dist_cand[t] = match_dist_cand.get(t, 0) + 1
    match_dist_cand["merged_groups"] = len(cand_merged_canons)

    # N:1 합친 단지 전체 목록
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

    # 1단계 진단: 미매칭 고가 상위 30, 철거 의심, 시총 손계산 5곳, 내부 KB 대조
    unmatched_hv_top30 = scan_unmatched_high_value(kept_recs, complexes, alias_to_canon, matched, basis_v2, end_ym, top_n=30)
    rebuilt_suspects = scan_rebuilt_suspects(kept_recs, complexes, alias_to_canon, end_ym, start_year=min(2015, start_year))
    cap_hand_samples = _pick_cap_hand_samples(leader, complexes, matched, all_display_map, p24)
    kb_cmp = _compute_kb_overlap(kb_rows, current_entries, all_display_map, complexes, matched)

    diag = {
        "filter_stats": filter_stats,
        "load_meta": load_meta or {},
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
        "manual_applied": match_aux.get("manual_applied") or [],
        "unmatched_cand_rows": unmatched_cand_rows,
        "unmatched_reason_counts": dict(unmatched_reason_counts),
        "unmatched_hv_top30": unmatched_hv_top30,
        "rebuilt_suspects": rebuilt_suspects,
        "diff_samples": diff_samples[:50],
        "diff_total": len(diff_samples),
        "n_counts": n_counts,
        "leader": leader,
        "base_changes": base_changes,
        "old50_vs_new55": old50_vs_new55,
        "cap_hand_samples": cap_hand_samples,
        "kb_cmp": kb_cmp,
        "complexes": complexes,
        "matched": matched,
        "display_map": display_map,
        "all_display_map": all_display_map,
        "qualified_set": qualified_set,
        "p24_gukpyeong": p24,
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
    md_all = diag.get("match_dist_cand_by_tier_all") or {1: md[1], 2: md[2], 3: md[3], 4: md.get(4, 0), 5: md.get(5, 0)}
    mt_cand = diag.get("merged_tier_cand") or {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}
    cand_n = diag["cand_24m6_total"]
    cand_matched = md[1] + md[2] + md[3] + md.get(4, 0) + md.get(5, 0) + md.get("merged", 0)
    cand_rate = (cand_matched / cand_n * 100.0) if cand_n else 0.0
    total_matched_aptseq = diag.get("total_matched_aptseq", diag["total_matched"])
    merged_rows = diag.get("merged_rows") or []
    tier3b_rows = diag.get("tier3b_rows") or []
    unmatched_cand_rows = diag.get("unmatched_cand_rows") or []
    unmatched_reason_counts = diag.get("unmatched_reason_counts") or {}

    basis = index_doc["basis"]
    base = index_doc["base"]
    leader = diag["leader"]
    old50_cmp = diag.get("old50_vs_new55")
    load_meta = diag.get("load_meta") or {}
    complexes_meta = diag["complexes"]
    matched_meta = diag["matched"]
    display_map = diag["display_map"]
    all_display_map = diag.get("all_display_map") or display_map
    qualified_set = diag.get("qualified_set") or {c["id"] for c in index_doc["complexes"]}
    p24_gp = diag.get("p24_gukpyeong") or {}
    cxs = index_doc["complexes"]

    win_counts = collections.Counter(c["now_window"] for c in cxs)
    range_ok_cnt = sum(1 for c in cxs if c["range"]["ok"])

    merged_aptseq_total = sum(len(r["members"]) for r in merged_rows)
    missing_2015 = load_meta.get("missing_2015") or []
    y2015_note = (
        f"2015년 25구×12개월 전체 300파일 확인 (누락 0건)"
        if (load_meta.get("checked_2015") and not missing_2015)
        else (
            f"2015년 누락 {len(missing_2015)}건: {', '.join(missing_2015[:12])}"
            + (" ..." if len(missing_2015) > 12 else "")
            if load_meta.get("checked_2015")
            else "미점검(메모리 실행)"
        )
    )
    lines = [
        "# 서울 아파트 계보 빌드 보고서",
        "",
        f"- 생성일: {index_doc['updated']}",
        f"- 출력 시계열 기간: {basis['from']} ~ {basis['to']} ({basis['quarters'][0]} ~ {basis['quarters'][1]}, {basis['quarter_count']}분기)",
        f"- 원자료 로드 기간: {basis.get('load_from', basis['from'])} ~ {basis['to']} ({y2015_note})",
        f"- 2016년 명단 기준: `as_of 2015-12` (2015-01~2015-12 가용 12개월 창)",
        f"- 국평 구간: 전용 {AREA_MIN}㎡ 이상 ~ {AREA_MAX}㎡ 미만 (환산 금지)",
        f"- 등재 조건: 세대수 {MIN_HOUSEHOLDS}↑ 및 최근 24개월 국평 유효 거래 {basis['min_deals_24m']}건↑ (step={index_doc['step_pp']}%p)",
        f"- 몇분컷 55 후보 세대 하한: {basis.get('leader_min_households', MIN_HOUSEHOLDS)}세대 (150~349 스캔 반영)",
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
        f"| 6) 거래유형 빈칸 구간(2021-11 이전) ±40% 초과 이상치 제외 | -{fs.get('blank_outlier_40pct', 0):,} |",
        f"| 필수값 누락/비정상 제외 | -{fs['invalid']:,} |",
        f"| **유효 거래 (전 평형)** | **{fs['kept_all']:,}** |",
        f"| **유효 거래 (국평 80~86㎡)** | **{fs['kept_gukpyeong']:,}** |",
        "",
        f"> 참고 진단(미제외): 단지×연도 5건↑ 중 중위값 대비 ±40% 벗어난 국평 거래 {diag['extreme_outliers_40pct']['all']:,}건 "
        f"(이 중 거래유형 빈칸 구간 {diag['extreme_outliers_40pct']['blank_dealing']:,}건).",
    ]
    out_by_y = fs.get("blank_outlier_by_year") or {}
    out_cxs = fs.get("blank_outlier_complexes") or []
    lines.extend([
        "",
        f"### 1-1. 거래유형 빈칸 구간(2021-11 이전) ±40% 초과 이상치 제외 내역 (총 {fs.get('blank_outlier_40pct', 0):,}건 · {len(out_cxs):,}단지)",
        "",
    ])
    if out_by_y:
        lines.extend([
            "| 연도 | 제외 건수 |",
            "|---|---:|",
        ])
        for yk in sorted(out_by_y):
            lines.append(f"| {yk} | {out_by_y[yk]:,} |")
        lines.append("")
    if out_cxs:
        lines.extend([
            f"#### 영향 받은 단지 목록 (상위 {min(80, len(out_cxs))}곳 / 전체 {len(out_cxs)}곳, 제외 건수순)",
            "",
            "| aptSeq | 단지명 | 구 | 제외 건수 | 연도 |",
            "|---|---|---|---:|---|",
        ])
        for oc in out_cxs[:80]:
            yrs_s = ", ".join(str(y) for y in (oc.get("years") or ()))
            lines.append(
                f"| {_md_escape(oc['id'])} | {_md_escape(oc['name'])} | {_md_escape(oc['sgg'])} | "
                f"{oc['count']:,} | {yrs_s} |"
            )
    else:
        lines.append("- 제외 건수 없음 (0건)")
    lines.extend([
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
    ])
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
        "yearly_cap_top55": "적용 연도 명단 55곳 중 국평 현재값 보유 단지 중앙값 (≥28곳)",
        "yearly_cap_top55_prev_year_now": "적용 연도 국평 현재값 보유 28곳 미만 → 직전 연도 명단으로 폴백",
        "yearly_cap_top55_insufficient_now": "적용·직전 연도 모두 국평 현재값 보유 28곳 미만 → base.now=null",
    }.get(base["rule"], base["rule"])

    base_now_str = f"{base['now']:,}만원" if base["now"] is not None else "없음"
    under_q = leader.get("under_q_quarters") or []
    under_q_str = (
        ", ".join(f"{u['quarter']}({u['n']}곳)" for u in under_q) + f" (총 {len(under_q)}분기)"
        if under_q
        else "없음 (0분기)"
    )
    end_y = leader["end_year"]
    cur_entries = leader["year_entries"].get(end_y, [])
    cur_qual_cnt = sum(1 for item in cur_entries if item["id"] in qualified_set)

    lines.extend([
        "",
        f"## 5. 기준(100%) {base['label']} (시가총액 상위 {base.get('size', LEADER_SIZE)}단지 · Y-1년 12월 기준)",
        "",
        f"- 적용 규칙: **{rule_desc}** (적용 연도 `{base['apply_year']}`, 기준월 `{base['as_of']}`, `used_prev_year={leader['used_prev_year']}`)",
        f"- 지금 기준값 (`base.now`): **{base_now_str}** (국평 참여 `now_n={base['now_n']}`곳 · 24m 국평 보유 `gukpyeong_n={base['gukpyeong_n']}`곳)",
        f"- 지금 명단({end_y}년 적용, `as_of={base['as_of']}`): {len(cur_entries)}곳 (현행 등재 {cur_qual_cnt}곳 · 미등재 {len(cur_entries) - cur_qual_cnt}곳)",
        f"- 19곳 미만 분기 목록 (P_base=null): {under_q_str}",
        "",
        "### 5-1. 연도별 명단 수 · 교체 수(2017~) 및 사유 요약",
        "",
        "| 적용 연도 | 기준월(as_of) | 후보 수 | 명단 수 | 들어온 수 | 빠진 수 | 들어온 사유(신축/상승/재진입) | 빠진 사유(순위/거래부족) |",
        "|---|---|---:|---:|---:|---:|---|---|",
    ])
    base_changes = diag.get("base_changes") or {}
    for ys in leader.get("year_stats") or []:
        y_k = ys["year"]
        ch = base_changes.get(y_k)
        if ch is None:
            add_s, rem_s, in_r, out_r = "-", "-", "-", "-"
        else:
            in_cnt = collections.Counter(x["reason"] for x in ch["in"])
            out_cnt = collections.Counter(x["reason"] for x in ch["out"])
            add_s = f"{len(ch['in']):,}"
            rem_s = f"{len(ch['out']):,}"
            in_r = f"{in_cnt['new_build']}/{in_cnt['rank_up']}/{in_cnt['re_entry']}"
            out_r = f"{out_cnt['rank_out']}/{out_cnt['low_trades']}"
        lines.append(
            f"| {y_k} | {ys['as_of']} | {ys['eligible_count']:,} | {ys['list_count']:,} | {add_s} | {rem_s} | {in_r} | {out_r} |"
        )

    lines.extend([
        "",
        f"### 5-2. 지금 명단 55 ({end_y}년 적용 · as_of {base['as_of']}, 시가총액 순)",
        "",
        "| 순위 | 이름 | 구 | 세대수 | 출처 | 직접커버리지 | 시총(억) | 24m 국평 | 등재 | 플래그 |",
        "|---:|---|---|---:|---|---:|---:|---:|---|---|",
    ])
    for rank_i, item in enumerate(cur_entries, 1):
        cid = item["id"]
        dname = all_display_map[cid][0] if cid in all_display_map else complexes_meta[cid]["name"]
        q_mark = "O" if cid in qualified_set else ""
        cov_s = f"{item['direct_cov'] * 100.0:.1f}%"
        flg_s = ",".join(item.get("flags") or ()) or "-"
        lines.append(
            f"| {rank_i} | {_md_escape(dname)} | {_md_escape(item['sgg'])} | "
            f"{item['h']:,} | {item['cap_source']} | {cov_s} | {item['cap_eok']:,} | "
            f"{len(p24_gp.get(cid, ())):,} | {q_mark} | {_md_escape(flg_s)} |"
        )

    lines.extend([
        "",
        "### 5-3. P_base 분기별 값과 참여 단지 수 · 2022 임계치(15·17·19) 비교",
        "",
    ])
    tcmp = leader.get("thresh_cmp_2022") or {}
    if tcmp:
        lines.extend([
            "| 분기 최소 참여 기준 | 전체 null 분기 수 | 2022 null 분기 수 | 2022 null 목록 | 전체 null 목록 |",
            "|---:|---:|---:|---|---|",
        ])
        for th in (15, 17, 19):
            tc = tcmp[th]
            q22 = ", ".join(tc["quarters_2022"]) or "없음"
            qall = ", ".join(tc["quarters_all"]) or "없음"
            lines.append(f"| {th}곳 | {tc['total_nulls']} | {tc['nulls_2022']} | {q22} | {qall} |")
        if tcmp[19]["nulls_2022"] >= 2:
            lines.append("")
            lines.append("> **회장님 결정 항목**: 19곳 기준에서 2022년 분기 null이 2개 이상입니다. 28/19 유지 여부(또는 15·17 조정) 확인 필요.")
        lines.append("")

    lines.extend([
        "| 분기 | 명단 연도 | P_base(만원) | 참여 단지 수(2건↑) | 비고 |",
        "|---|---|---:|---:|---|",
    ])
    for qd in leader.get("quarter_diag") or []:
        val_s = f"{qd['value']:,}" if qd["value"] is not None else "null"
        note_s = f"{LEADER_MIN_Q_PARTICIPANTS}곳 미만" if qd["value"] is None else ""
        lines.append(
            f"| {qd['quarter']} | {qd['year']} | {val_s} | {qd['n']:,} | {note_s} |"
        )

    lines.extend([
        "",
        "### 5-4. 옛 시총 50(h×국평 중위) vs 새 몇분컷 55 비교 및 ratio_now 변화",
        "",
    ])
    if old50_cmp:
        rcmp = old50_cmp.get("ratio_cmp")
        lines.append(
            f"- 명단 겹침: 옛 {old50_cmp['old_count']}곳 vs 새 {old50_cmp['new_count']}곳 → "
            f"**{old50_cmp['overlap_count']}곳 겹침** (신규 진입 {len(old50_cmp['added'])}곳 · 이탈 {len(old50_cmp['removed'])}곳)"
        )
        if rcmp:
            lines.extend([
                f"- `base.now` 변화: 옛 50 `{rcmp['old_base_now']:,}만원`(n={rcmp['old_base_now_n']}) → "
                f"새 몇분컷 55 `{rcmp['new_base_now']:,}만원`(n={rcmp['new_base_now_n']}, 배수 {rcmp['scale_factor']:.3f}배)",
                f"- 현재값 보유 {rcmp['count']:,}단지 `ratio_now` 중앙값: "
                f"**{rcmp['old_ratio_median']:.1f}% → {rcmp['new_ratio_median']:.1f}%**",
                f"- 단지별 변화량(`새 - 옛`) 중앙값: "
                f"**{rcmp['diff_pp_median']:+.1f}%p** (최소 {rcmp['diff_pp_min']:+.1f}%p ~ 최대 {rcmp['diff_pp_max']:+.1f}%p)",
            ])
        if old50_cmp["added"]:
            lines.extend([
                "",
                f"#### 새 몇분컷 55 진입 ({len(old50_cmp['added'])}곳)",
                "",
                "| 새 순위 | 이름 | 구 | 세대수 | 출처 | 시총(억) | 24m 국평 | 비고 |",
                "|---:|---|---|---:|---|---:|---:|---|",
            ])
            for it in old50_cmp["added"]:
                why = []
                if it["gp_24m"] == 0:
                    why.append("국평 없음(전 평형 반영)")
                elif it["gp_24m"] < 3:
                    why.append("국평 소수(전 평형 반영)")
                if it["new_rank"] > 50:
                    why.append("55 확대")
                if "kaptdaCnt0_hoCnt" in (it.get("flags") or ()):
                    why.append("hoCnt 구제")
                if not why:
                    why.append("전 평형 시총/시점(2025-12)")
                lines.append(
                    f"| {it['new_rank']} | {_md_escape(it['display_name'])} | {_md_escape(it['sgg'])} | "
                    f"{it['h']:,} | {it['cap_source']} | {it['cap_eok']:,} | {it['gp_24m']} | {', '.join(why)} |"
                )
        if old50_cmp["removed"]:
            lines.extend([
                "",
                f"#### 옛 50에서 빠진 단지 ({len(old50_cmp['removed'])}곳)",
                "",
                "| 옛 순위 | 이름 | 구 | 세대수 | 옛 시총(억) | 이유 |",
                "|---:|---|---|---:|---:|---|",
            ])
            for it in old50_cmp["removed"]:
                lines.append(
                    f"| {it['old_rank']} | {_md_escape(it['display_name'])} | {_md_escape(it['sgg'])} | "
                    f"{it['h']:,} | {it['old_cap_eok']:,} | {_md_escape(it.get('reason') or '-')} |"
                )
    else:
        lines.append("- 비교 불가")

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

    # ------------------------------------------------------------ 11. 몇분컷 55 1단계 검증 (v368)
    lines.extend([
        "",
        "## 11. 몇분컷 55 1단계 상세 검증 (v368)",
        "",
        "### 11-1. 시가총액 손계산 표본 5곳 (상위 · 중위 · 경계 53~57위 · 국평 없는 대형 · 폴백)",
        "",
    ])
    cap_samples = diag.get("cap_hand_samples") or []
    for s_idx, sp in enumerate(cap_samples, 1):
        it = sp["item"]
        det = it["cap_detail"]
        lines.extend([
            f"#### 표본 {s_idx} [{sp['role']}]: #{sp['rank']} {_md_escape(sp['display_name'])} ({it['sgg']}, {it['id']})",
            "",
            f"- 총세대 `h={it['h']:,}` ({it.get('h_source') or '-'}), 세대수 출처=`{it['cap_source']}`, "
            f"직접 커버리지=`{it['direct_cov'] * 100.0:.1f}%`, 24m 전 평형={it['deals_24m']}건, 24m 국평={sp['gp_24m']}건, "
            f"**산출 시총 = {it['cap_man']:,}만원 ({it['cap_eok']:,}억)**",
            "",
        ])
        if det.get("source") == "kapt4":
            lines.extend([
                "| 구간 | 세대수 | 창 | 건수 | ㎡당 단가(만원) | 면적(㎡) | 구간 단가(만원) | 구간 시총(억) | 비고 |",
                "|---|---:|---|---:|---:|---:|---:|---:|---|",
            ])
            for bi in det.get("band_info") or ():
                if bi["n_hh"] == 0 and bi["n_deals_24m"] == 0:
                    continue
                u_s = f"{bi['unit']:,.1f}" if bi["unit"] is not None else "-"
                a_s = f"{bi['area']:.1f}" if bi["area"] is not None else "-"
                p_s = f"{int(round(bi['price_man'])):,}" if bi["price_man"] is not None else "-"
                c_s = f"{int(round(bi['n_hh'] * (bi['price_man'] or 0) / 10000.0)):,}"
                note = "직접" if bi["direct"] else f"대체({bi.get('area_note') or ''}, 인접 {bi.get('sub_from') or '-'})"
                lines.append(
                    f"| {bi['band']} | {bi['n_hh']:,} | {bi['win']} | {bi['n_deals']} | {u_s} | {a_s} | {p_s} | {c_s} | {note} |"
                )
        else:
            lines.append(
                f"- 폴백 계산: 출처 `{det['source']}` · 창 `{det.get('win')}`({det.get('n_deals_win')}건) · "
                f"단지 ㎡당 중위 `{det.get('unit', 0):,.1f}만원/㎡` × 적용 면적 `{det.get('total_area', 0):,.1f}㎡` "
                f"= `{it['cap_man']:,}만원` (`{it['cap_eok']:,}억`)"
            )
        lines.append("")

    # 11-2. 세대수 출처별 단지 수 + 오염 플래그 표 + 50% 컷 예외 비교
    end_src = leader.get("year_source_counts", {}).get(end_y, {})
    end_excl = leader.get("year_excluded_reasons", {}).get(end_y, {})
    end_flags = leader.get("year_flag_rows", {}).get(end_y, [])
    lines.extend([
        f"### 11-2. 세대수 출처별 단지 수 · 오염 플래그 · 50% 컷 예외 비교 ({end_y}년 적용 · as_of {base['as_of']})",
        "",
        "| 세대수 출처 | 후보 통과 단지 수 |",
        "|---|---:|",
    ])
    for sk in ("br", "kapt4", "privArea", "avgarea"):
        lines.append(f"| `{sk}` | {end_src.get(sk, 0):,} |")
    if end_excl:
        lines.extend([
            "",
            "| 제외 사유 | 단지 수 |",
            "|---|---:|",
        ])
        for rk, rv in sorted(end_excl.items(), key=lambda x: (-x[1], x[0])):
            lines.append(f"| {_md_escape(rk)} | {rv:,} |")

    # 50% 컷 예외 비교 (3·4순위)
    fb_in_top55 = [
        (rk, it) for rk, it in enumerate(cur_entries, 1)
        if it["cap_source"] in ("privArea", "avgarea")
    ]
    strict_top55 = leader.get("strict_top55_end") or []
    strict_ids = {x["id"] for x in strict_top55}
    cur_ids_set = {x["id"] for x in cur_entries}
    replaced_by = [
        (rk, it) for rk, it in enumerate(strict_top55, 1)
        if it["id"] not in cur_ids_set
    ]
    lines.extend([
        "",
        f"- **3순위·4순위 50% 직접 커버리지 컷 예외**: 현재 3·4순위 단지는 `direct_cov=0.0` 기록 후 50% 컷 예외 적용 → "
        f"{end_y}년 상위 55 중 3·4순위 **{len(fb_in_top55)}곳** 포함.",
    ])
    if fb_in_top55:
        fb_desc = ", ".join(
            f"#{rk} {all_display_map[it['id']][0] if it['id'] in all_display_map else complexes_meta[it['id']]['name']}({it['cap_source']}, {it['cap_eok']:,}억)"
            for rk, it in fb_in_top55
        )
        lines.append(f"  - 포함 단지: {fb_desc}")
    if replaced_by:
        rep_desc = ", ".join(
            f"#{rk} {all_display_map[it['id']][0] if it['id'] in all_display_map else complexes_meta[it['id']]['name']}({it['cap_eok']:,}억)"
            for rk, it in replaced_by
        )
        lines.append(f"  - 엄격 50% 컷(3·4순위 제외) 시 대신 들어올 단지: {rep_desc}")

    # 오염 플래그 표
    flg_supply = [r for r in end_flags if "kapt4_supply_suspect" in r["flags"]]
    flg_marea = [r for r in end_flags if "privArea_marea_copy_suspect" in r["flags"]]
    flg_inv = [r for r in end_flags if "privArea_marea_inverted" in r["flags"]]
    flg_relaxed = [r for r in end_flags if "priv_deal_relaxed" in r["flags"]]
    flg_few_new = [r for r in end_flags if "few_deals_new" in r["flags"]]
    flg_rental = [r for r in end_flags if "rental_excluded" in r["flags"]]
    flg_hocnt = [r for r in end_flags if "kaptdaCnt0_hoCnt" in r["flags"]]
    lines.extend([
        "",
        f"- 오염·구제 플래그 요약({end_y}년 후보 풀): 공급면적 4구간 의심 **{len(flg_supply)}곳** · "
        f"관리비부과면적 복사 의심 **{len(flg_marea)}곳** · privArea>kaptMarea 역전 **{len(flg_inv)}곳** · "
        f"privArea 실거래괴리 완화 통과 **{len(flg_relaxed)}곳** · 신축 2년 이내 1~2건 예외 **{len(flg_few_new)}곳** · "
        f"임대 단독 제외 **{len(flg_rental)}곳** · `kaptdaCnt=0→hoCnt` 구제 **{len(flg_hocnt)}곳**",
        "",
    ])
    if flg_relaxed:
        rel_sorted = sorted(flg_relaxed, key=lambda r: (-(r["h"] or 0), r["id"]))
        lines.extend([
            f"#### A1 가드 완화(privArea < kaptMarea) 신규 통과 단지 전체 ({len(rel_sorted)}곳 · {end_y}년 적용)",
            "",
            "| id | 이름 | 구 | 세대수 | 전 출처 | 후 출처 | privArea/h | 실거래평균㎡ | privArea | kaptMarea |",
            "|---|---|---|---:|---|---|---:|---:|---:|---:|",
        ])
        for r in rel_sorted:
            pph = (r["privArea"] / r["h"]) if (r.get("privArea") and r.get("h")) else 0.0
            pa_s = f"{r['privArea']:,.0f}" if r.get("privArea") else "-"
            ma_s = f"{r['kaptMarea']:,.0f}" if r.get("kaptMarea") else "-"
            lines.append(
                f"| {r['id']} | {_md_escape(r['name'])} | {_md_escape(r['sgg'])} | {r['h'] or 0:,} | "
                f"{_md_escape(r.get('priv_deal_before') or '제외(실거래괴리)')} | {r['source'] or '제외'} | "
                f"{pph:.1f} | {r['avg_area']:.1f} | {pa_s} | {ma_s} |"
            )
        lines.append("")
    if flg_inv:
        inv_sorted = sorted(flg_inv, key=lambda r: (-(r["h"] or 0), r["id"]))
        lines.extend([
            f"#### A11 privArea > kaptMarea 역전 오류 → avgarea 폴백 단지 전체 ({len(inv_sorted)}곳 · {end_y}년 적용)",
            "",
            "| id | 이름 | 구 | 세대수 | 최종 출처 | privArea | kaptMarea | 실거래평균㎡ |",
            "|---|---|---|---:|---|---:|---:|---:|",
        ])
        for r in inv_sorted:
            pa_s = f"{r['privArea']:,.0f}" if r.get("privArea") else "-"
            ma_s = f"{r['kaptMarea']:,.0f}" if r.get("kaptMarea") else "-"
            lines.append(
                f"| {r['id']} | {_md_escape(r['name'])} | {_md_escape(r['sgg'])} | {r['h'] or 0:,} | "
                f"{r['source'] or '제외'} | {pa_s} | {ma_s} | {r['avg_area']:.1f} |"
            )
        lines.append("")
    all_few_new_rows = []
    for yk in sorted(leader.get("year_all_cands") or ()):
        ycands = leader["year_all_cands"][yk]
        for rk_i, it in enumerate(ycands, 1):
            if it.get("few_deals_new"):
                cid = it["id"]
                dname = all_display_map[cid][0] if cid in all_display_map else (
                    matched_meta[cid]["kaptName"] if cid in matched_meta else complexes_meta[cid]["name"]
                )
                all_few_new_rows.append({
                    "year": yk,
                    "rank": rk_i,
                    "in_top55": rk_i <= LEADER_SIZE,
                    "id": cid,
                    "name": dname,
                    "sgg": it["sgg"],
                    "h": it["h"],
                    "buildYear": it.get("buildYear"),
                    "deals_24m": it["deals_24m"],
                    "cap_source": it["cap_source"],
                    "cap_eok": it["cap_eok"],
                })
    if all_few_new_rows:
        top55_fn = [r for r in all_few_new_rows if r["in_top55"]]
        lines.extend([
            f"#### Q1 준공 2년 이내 신축 예외(1~2건) 진입 단지 (전체 연도 {len(all_few_new_rows)}건 · 55위권 {len(top55_fn)}건)",
            "",
            "| 적용 연도 | 순위 | 55위권 | id | 이름 | 구 | 세대수 | 준공 | 24m건수 | 출처 | 시총(억) |",
            "|---|---:|---|---|---|---|---:|---:|---:|---|---:|",
        ])
        for r in all_few_new_rows:
            lines.append(
                f"| {r['year']} | #{r['rank']} | {'O' if r['in_top55'] else ''} | {r['id']} | "
                f"{_md_escape(r['name'])} | {_md_escape(r['sgg'])} | {r['h'] or 0:,} | "
                f"{r['buildYear'] or '-'} | {r['deals_24m']} | {r['cap_source']} | {r['cap_eok']:,} |"
            )
        lines.append("")
    flagged_important = sorted(
        [
            r for r in end_flags
            if any(
                f in r["flags"]
                for f in (
                    "kapt4_supply_suspect",
                    "privArea_marea_copy_suspect",
                    "privArea_marea_inverted",
                    "priv_deal_relaxed",
                    "few_deals_new",
                    "kaptdaCnt0_hoCnt",
                )
            )
        ],
        key=lambda r: (-(r["h"] or 0), -r["deals_24m"], r["id"]),
    )
    if flagged_important:
        lines.extend([
            f"#### 오염·hoCnt 플래그 단지 표 (상위 {min(40, len(flagged_important))}곳 / 전체 {len(flagged_important)}곳, 세대수순)",
            "",
            "| id | 이름 | 구 | 세대수 | 최종 출처 | 플래그 | 4구간 | privArea | kaptMarea | 실거래평균㎡ |",
            "|---|---|---|---:|---|---|---|---|---|---:|",
        ])
        for r in flagged_important[:40]:
            pa_s = f"{r['privArea']:,.0f}" if r["privArea"] else "-"
            ma_s = f"{r['kaptMarea']:,.0f}" if r["kaptMarea"] else "-"
            mp_s = "/".join(str(x) for x in (r["mp4"] or (0, 0, 0, 0)))
            lines.append(
                f"| {r['id']} | {_md_escape(r['name'])} | {_md_escape(r['sgg'])} | {r['h'] or 0:,} | "
                f"{r['source'] or '제외'} | {','.join(r['flags'])} | {mp_s} | {pa_s} | {ma_s} | {r['avg_area']:.1f} |"
            )

    # 11-3. K-apt 미매칭 고가 단지 구제 (수동 매칭 적용 내역 + 잔여 상위 30)
    manual_applied = diag.get("manual_applied") or []
    unmatched_hv = diag.get("unmatched_hv_top30") or []
    lines.extend([
        "",
        f"### 11-3. K-apt 미매칭 고가 단지 구제 (수동 매칭 {len(manual_applied)}건 · 잔여 미매칭 거래액 상위 {len(unmatched_hv)})",
        "",
    ])
    if manual_applied:
        lines.extend([
            "#### 적용된 수동 매칭 (`data/_ladder_manual_match.json`)",
            "",
            "| aptSeq | 실거래 이름 | kaptCode | K-apt 이름 | mode | 대표 id | 근거 |",
            "|---|---|---|---|---|---|---|",
        ])
        for m in manual_applied:
            rnm = complexes_meta[m["aptSeq"]]["name"] if m["aptSeq"] in complexes_meta else ""
            lines.append(
                f"| {m['aptSeq']} | {_md_escape(rnm)} | {m['kaptCode']} | {_md_escape(m['kaptName'])} | "
                f"{m['mode']} | {m['canon_id']} | {_md_escape(m['evidence'])} |"
            )
        lines.append("")
    if unmatched_hv:
        lines.extend([
            "#### 최근 24m 전 평형 거래액 합 상위 30 미매칭 aptSeq",
            "",
            "| 순위 | aptSeq | 이름 | 구·동 | 지번 | 준공 | 24m 건수 | 거래액(억) | 같은 법정동 K-apt 후보 |",
            "|---:|---|---|---|---|---:|---:|---:|---|",
        ])
        for u_i, u in enumerate(unmatched_hv, 1):
            lines.append(
                f"| {u_i} | {u['id']} | {_md_escape(u['name'])} | {_md_escape(u['sgg'] + ' ' + u['dong'])} | "
                f"{_md_escape(u['jibun'])} | {u['buildYear'] or '-'} | {u['deals_24m']:,} | {u['vol_eok']:,} | "
                f"{_md_escape(u['kapt_hints'])} |"
            )

    # 11-4. 과거 재건축 철거 의심 단지 표 (회장님 결정 항목)
    rebuilt_rows = diag.get("rebuilt_suspects") or []
    lines.extend([
        "",
        f"### 11-4. 과거 연도별 전 평형 거래액 상위 80 안 미매칭 철거 의심 단지 ({len(rebuilt_rows)}곳 · 회장님 결정)",
        "",
        "- `data/_historical_rebuilt.json` 은 스키마만 빈 파일(`{}`)로 두고, 신축 세대 소급 없이 아래 표를 보고 확정합니다.",
        "",
    ])
    if rebuilt_rows:
        lines.extend([
            "| aptSeq | 이름 | 구·동 | 지번 | 준공 | 마지막 거래월 | 연도별 거래액 순위(근사) | 의심 사유 |",
            "|---|---|---|---|---:|---|---|---|",
        ])
        for rb in rebuilt_rows[:40]:
            lines.append(
                f"| {rb['id']} | {_md_escape(rb['name'])} | {_md_escape(rb['sgg'] + ' ' + rb['dong'])} | "
                f"{_md_escape(rb['jibun'])} | {rb['buildYear'] or '-'} | {rb['last_ym']} | "
                f"{_md_escape(rb['year_ranks'])} | {_md_escape(rb['reason'])} |"
            )
    else:
        lines.append("- 없음 (0곳)")

    # 11-5. 150~349세대(및 350 미만) 55위권 진입 전수 스캔 (하한 판단 표)
    u350 = leader.get("under350_scan") or []
    lines.extend([
        "",
        f"### 11-5. 55 후보 세대 하한 판단 — 350세대 미만 전수 스캔 (적용 하한: {leader.get('effective_min_h')}세대)",
        "",
        f"- 150~349세대 55위권 진입 여부: **{'있음 → 55 후보 하한 해제(1세대)' if leader.get('any_150_349_in_top55') else '없음 → 350세대 유지'}** (계보 등재 하한 350은 그대로)",
        "",
    ])
    if u350:
        lines.extend([
            "| id | 이름 | 구 | 세대수 | 최고 순위(연도) | 최고 시총(억) | 최신 연도 순위 | 55위권 진입 연도 |",
            "|---|---|---|---:|---|---:|---:|---|",
        ])
        for row in u350[:25]:
            er = str(row["end_rank"]) if row["end_rank"] is not None else "-"
            t55 = ", ".join(row["top55_years"]) or "-"
            lines.append(
                f"| {row['id']} | {_md_escape(row['name'])} | {_md_escape(row['sgg'])} | {row['h']:,} | "
                f"#{row['best_rank']} ({row['best_year']}) | {row['best_cap_eok']:,} | {er} | {t55} |"
            )
    else:
        lines.append("- 상위 100위권에 든 350세대 미만 단지 없음")

    # 11-6. 내부 검증용 KB 대조 (겹침 수만 — 화면·공개 JSON 금지)
    kb_cmp = diag.get("kb_cmp")
    lines.extend([
        "",
        "### 11-6. 내부 검증 대조 (scratch/kb50_2026.csv · 보고서 전용, 화면·JSON 비노출)",
        "",
    ])
    if kb_cmp:
        lines.append(
            f"- 외부 표본 {kb_cmp['total']}곳 중 새 몇분컷 55({end_y}년 적용) 겹침 수: **{kb_cmp['matched']} / {kb_cmp['total']}곳**"
        )
    else:
        lines.append("- 대조 파일 없음")
    lines.append("")

    return "\n".join(lines)


def load_seoul_raw_files(load_start_ym, end_ym=None):
    """data/_rtms_dev/ 에서 서울 25구 원자료 파일을 읽는다.

    반환: (raw_items, actual_end_ym, load_meta, err_code)
    err_code: None | "missing" | "read_error"
    """
    if not RTMS_DEV_DIR.exists():
        return None, None, None, "missing"

    matched_files = []
    seen_lawd_ym = set()
    for p in sorted(RTMS_DEV_DIR.iterdir()):
        if not p.is_file():
            continue
        m = _RE_RTMS_FILE.match(p.name)
        if not m:
            continue
        lawd, ym = m.group(1), m.group(2)
        if lawd not in SEOUL_LAWD_SET:
            continue
        if ym < load_start_ym:
            continue
        if end_ym and ym > end_ym:
            continue
        matched_files.append((lawd, ym, p))
        seen_lawd_ym.add((lawd, ym))

    if not matched_files:
        return None, None, None, "missing"

    actual_end = end_ym or max(ym for _, ym, _ in matched_files)
    actual_load_from = min(ym for _, ym, _ in matched_files)
    missing_2015 = []
    if load_start_ym <= "201512":
        for m_i in range(1, 13):
            ym15 = f"2015{m_i:02d}"
            for lawd in SEOUL_LAWDS:
                if (lawd, ym15) not in seen_lawd_ym:
                    missing_2015.append(f"{lawd}_{ym15}")

    all_items = []
    for lawd, ym, p in matched_files:
        if ym > actual_end:
            continue
        rows, err = safe_load_json(p, retries=1, delay=0.5)
        if err is not None or not isinstance(rows, list):
            return None, None, None, "read_error"
        for r in rows:
            if isinstance(r, dict):
                if not r.get("sggCd"):
                    r = dict(r)
                    r["_lawd"] = lawd
                all_items.append(r)
    load_meta = {
        "requested_load_from": load_start_ym,
        "actual_load_from": actual_load_from,
        "checked_2015": load_start_ym <= "201512",
        "missing_2015": missing_2015,
    }
    return all_items, actual_end, load_meta, None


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

    print("\n[8. 등재 N 경계 및 몇분컷 55 규칙]")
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
            "kaptMparea60": 0.0,
            "kaptMparea85": float(h_cnt),
            "kaptMparea135": 0.0,
            "kaptMparea136": 0.0,
            "privArea": str(h_cnt * 84.0),
            "kaptMarea": h_cnt * 110.0,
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

    # 8-2) 몇분컷 55 규칙: Y-1년 12월 말 고정(미래 누수 없음), 55곳 선정·동점, 분기 19곳, base.now 28곳, changes(2017+)
    l55_raw = []
    l55_basis = {}

    def _add_l55_cx(cid, nm, bon, h_cnt, trades_ym_price, build_year="2015", mp4=None):
        n60, n85, n135, n136 = mp4 or (0, h_cnt, 0, 0)
        l55_basis["K_" + cid] = {
            "kaptCode": "K_" + cid,
            "kaptName": nm,
            "bjdCode": "1165010700",
            "kaptAddr": f"서울특별시 서초구 반포동 {bon} {nm}",
            "doroJuso": "",
            "codeSaleNm": "분양",
            "kaptdaCnt": float(h_cnt),
            "hoCnt": h_cnt,
            "kaptMparea60": float(n60),
            "kaptMparea85": float(n85),
            "kaptMparea135": float(n135),
            "kaptMparea136": float(n136),
            "privArea": str(h_cnt * 84.0),
            "kaptMarea": h_cnt * 110.0,
            "kaptUsedate": f"{build_year}0101",
        }
        for idx_t, item_t in enumerate(trades_ym_price):
            ym, pr = item_t[0], item_t[1]
            ar = item_t[2] if len(item_t) >= 3 else 84.0
            l55_raw.append(make_trade(
                aptNm=nm, aptSeq=cid, sggCd="11650", umdCd="10700", umdNm="반포동",
                bonbun=f"{bon:04d}", bubun="0000", jibun=str(bon), buildYear=str(build_year),
                dealAmount=f"{pr:,}", excluUseAr=f"{ar:.2f}",
                dealYear=ym[:4], dealMonth=str(int(ym[4:])),
                dealDay=str((idx_t % 25) + 1),
            ))

    # 미래 누수 검증: 2026년만 초대형 거래가 있는 단지는 2026 명단(as_of 2025-12)에 절대 들어가면 안 됨!
    _add_l55_cx("11650-0001", "미래누수차단", 101, 9000, [
        ("202601", 600000), ("202602", 600000), ("202603", 600000),
        ("202607", 600000), ("202608", 600000), ("202609", 600000),
    ])
    # 2025년 신축(buildYear=2025): 2025년 거래로 2026 명단 진입 → changes['2026'] reason='new_build'
    _add_l55_cx("11650-0002", "신축대장", 102, 5000, [
        ("202507", 300000), ("202508", 300000), ("202509", 300000),
        ("202607", 300000), ("202608", 300000), ("202609", 300000),
    ], build_year="2025")
    # 동점 테스트 3단지 (모두 시총 = 400,000,000 만원, 2025-12 기준):
    #   0009: direct_cov=1.0, h=1000
    #   0010: direct_cov=1.0, h=2000, id 앞 → 1등!
    #   0011: direct_cov=1.0, h=2000, id 뒤 → 2등!
    #   0009: h=1000 → 3등!
    _add_l55_cx("11650-0009", "동점세대작음", 109, 1000, [
        ("202507", 400000), ("202508", 400000), ("202509", 400000),
        ("202607", 400000), ("202608", 400000), ("202609", 400000),
    ])
    _add_l55_cx("11650-0010", "동점아이디앞", 110, 2000, [
        ("202507", 200000), ("202508", 200000), ("202509", 200000),
        ("202607", 200000), ("202608", 200000), ("202609", 200000),
    ])
    _add_l55_cx("11650-0011", "동점아이디뒤", 111, 2000, [
        ("202507", 200000), ("202508", 200000), ("202509", 200000),
        ("202607", 200000), ("202608", 200000), ("202609", 200000),
    ])
    # 재진입(re_entry) 테스트: 2024 명단(2023 거래) O, 2025 명단(2024 무거래+2023 2건뿐 -> low_trades) X, 2026 명단(2025 거래) O!
    _add_l55_cx("11650-0012", "재진입테스트", 112, 3500, [
        ("202210", 280000), ("202305", 280000), ("202306", 280000),
        ("202510", 280000), ("202511", 280000), ("202512", 280000),
    ], build_year="2010")
    # 2025년 거래 2건뿐(3건 미만) → 2026 명단 제외
    _add_l55_cx("11650-0013", "작년2건제외", 113, 8000, [
        ("202510", 500000), ("202511", 500000),
    ])

    # 일반 단지 55개 (idx 1..55):
    # - 2023년 3건 → 2024 명단 진입 (as_of 2023-12)
    # - 2024Q1: idx 1..18 만 2건 → 참여 18곳 (<19 → null!)
    # - 2024Q2: idx 1..19 2건 → 참여 19곳 (>=19 → 계산!)
    # - 2025년 3건 → 2026 명단 후보
    # - 2026년 6m(07~09) 3건: idx 1..28 + 0002,0009,0010,0011 → now 보유 ≥ 28곳
    for i in range(1, 56):
        cid = f"11650-{1000 + i:04d}"
        h_cnt = 1000 + i * 10
        pr = 100000 + i * 1000
        tr = [
            ("202307", pr), ("202308", pr), ("202309", pr),
            ("202410", pr), ("202411", pr), ("202412", pr),
            ("202507", pr), ("202508", pr), ("202509", pr),
        ]
        if 2 <= i <= 19:
            tr.extend([("202401", pr), ("202402", pr), ("202404", pr), ("202405", pr)])
        elif i == 20:
            tr.extend([("202404", pr), ("202405", pr)])
        if i <= 30:
            tr.extend([("202607", pr), ("202608", pr), ("202609", pr)])
        _add_l55_cx(cid, f"테스트대장{i:02d}", 200 + i, h_cnt, tr)

    idx_l55, ser_l55, _ = build_from_data(l55_raw, l55_basis, "202401", "202609", min_deals_24m=6)
    b55 = idx_l55["base"]
    y24_ids = [x["id"] for x in b55["years"]["2024"]]
    y25_ids = [x["id"] for x in b55["years"]["2025"]]
    y26_ids = [x["id"] for x in b55["years"]["2026"]]
    cur_ids = [x["id"] for x in b55["current"]]

    ck("base 스키마: label='몇분컷 55' · size=55 · as_of='2025-12' · apply_year=2026 · gukpyeong_n 존재",
       b55["label"] == "몇분컷 55" and b55["size"] == 55 and b55["as_of"] == "2025-12"
       and b55["apply_year"] == 2026 and isinstance(b55["gukpyeong_n"], int)
       and len(b55["current"]) == 55
       and all(set(it.keys()) == {"id", "display_name", "sgg", "rank", "cap_eok", "qualified"} for it in b55["current"]),
       f"keys={list(b55.keys())}")
    ck("미래 누수 차단: 2026 거래만 있는 단지(11650-0001)는 2026 명단(as_of 2025-12) 미포함",
       "11650-0001" not in y26_ids)
    ck("전년 2건 미만 제외: 11650-0013 미포함",
       "11650-0013" not in y26_ids)
    ck("시총 순위·동점(-cap, -cov, -h, id): 신축대장 1위 → 재진입 2위 → 동점 3곳(h↑ → id 오름)",
       y26_ids[:5] == ["11650-0002", "11650-0012", "11650-0010", "11650-0011", "11650-0009"],
       str(y26_ids[:5]))
    q24_1 = ser_l55["quarters"].index("2024Q1")
    q24_2 = ser_l55["quarters"].index("2024Q2")
    ck("분기 19곳 미만 null (2024Q1=18곳 → None)",
       ser_l55["base"][q24_1] is None, str(ser_l55["base"][q24_1]))
    ck("분기 19곳 이상 계산 (2024Q2=19곳 → [중위, 19])",
       ser_l55["base"][q24_2] is not None and ser_l55["base"][q24_2][1] == 19,
       str(ser_l55["base"][q24_2]))
    ck("base.now 28곳 이상 → rule='yearly_cap_top55'",
       b55["rule"] == "yearly_cap_top55" and b55["now"] is not None and b55["now_n"] >= 28,
       f"rule={b55['rule']} now={b55['now']} n={b55['now_n']}")
    ck("complexes[].leader55 가 지금 연도 명단과 일치 (leader50 없음)",
       all(("leader55" in c and "leader50" not in c and c["leader55"] == (c["id"] in set(cur_ids))) for c in idx_l55["complexes"]))

    # changes 검증 (첫해 2024 키 없음, 2025 re_entry 없음, 2026 new_build·re_entry·low_trades·rank_out 정합)
    ch = b55["changes"]
    ck("changes 첫해(2024) 미생성 · 2025/2026 생성",
       "2024" not in ch and "2025" in ch and "2026" in ch)
    ck("changes 2025: re_entry 없음 · 재진입테스트 low_trades 이탈",
       all(x["reason"] != "re_entry" for x in ch["2025"]["in"])
       and any(x["id"] == "11650-0012" and x["reason"] == "low_trades" for x in ch["2025"]["out"]),
       str(ch["2025"]["out"][:3]))
    ck("changes 2026: new_build(신축대장) · re_entry(재진입테스트) · rank_out 정합",
       any(x["id"] == "11650-0002" and x["reason"] == "new_build" for x in ch["2026"]["in"])
       and any(x["id"] == "11650-0012" and x["reason"] == "re_entry" for x in ch["2026"]["in"])
       and any(x["reason"] == "rank_out" for x in ch["2026"]["out"])
       and len(y26_ids) == len(y25_ids) + len(ch["2026"]["in"]) - len(ch["2026"]["out"])
       and not ({x["id"] for x in ch["2026"]["in"]} & {x["id"] for x in ch["2026"]["out"]}))

    # 직전 연도 폴백 시험: 2026년 now 보유가 28곳 미만이면 2025년 명단으로 폴백
    fb_raw = []
    fb_basis = {}
    for i in range(1, 31):
        cid = f"11680-{2000 + i:04d}"
        fb_basis["K_" + cid] = {
            "kaptCode": "K_" + cid, "kaptName": f"폴백단지{i:02d}",
            "bjdCode": "1168010100", "kaptAddr": f"서울특별시 강남구 역삼동 {i} 폴백단지{i:02d}",
            "doroJuso": "", "codeSaleNm": "분양", "kaptdaCnt": 1000.0, "hoCnt": 1000,
            "kaptMparea60": 0.0, "kaptMparea85": 1000.0, "kaptMparea135": 0.0, "kaptMparea136": 0.0,
            "privArea": "84000", "kaptMarea": 110000.0, "kaptUsedate": "20150101",
        }
        pr = 200000 + i * 1000
        # 2024년 3건(2025 명단 진입) + 202607~09 3건(now 보유), 2025년은 0건
        for ym in ("202407", "202408", "202409", "202607", "202608", "202609"):
            fb_raw.append(make_trade(
                aptNm=f"폴백단지{i:02d}", aptSeq=cid, sggCd="11680", umdCd="10100", umdNm="역삼동",
                bonbun=f"{i:04d}", bubun="0000", jibun=str(i), buildYear="2015",
                dealAmount=f"{pr:,}", dealYear=ym[:4], dealMonth=str(int(ym[4:])), dealDay="5",
            ))
    # 2025년만 거래가 있는 큰 단지 55곳 → 2026 명단 55곳을 다 채우지만 2026 now 없음 → 2025 명단(30곳)으로 폴백!
    for i in range(1, 56):
        cid = f"11680-{3000 + i:04d}"
        fb_basis["K_" + cid] = {
            "kaptCode": "K_" + cid, "kaptName": f"큰단지{i:02d}",
            "bjdCode": "1168010100", "kaptAddr": f"서울특별시 강남구 역삼동 {100 + i} 큰단지{i:02d}",
            "doroJuso": "", "codeSaleNm": "분양", "kaptdaCnt": 5000.0, "hoCnt": 5000,
            "kaptMparea60": 0.0, "kaptMparea85": 5000.0, "kaptMparea135": 0.0, "kaptMparea136": 0.0,
            "privArea": "420000", "kaptMarea": 550000.0, "kaptUsedate": "20150101",
        }
        for ym in ("202507", "202508", "202509"):
            fb_raw.append(make_trade(
                aptNm=f"큰단지{i:02d}", aptSeq=cid, sggCd="11680", umdCd="10100", umdNm="역삼동",
                bonbun=f"{100 + i:04d}", bubun="0000", jibun=str(100 + i), buildYear="2015",
                dealAmount="300,000", dealYear=ym[:4], dealMonth=str(int(ym[4:])), dealDay="5",
            ))
    idx_fb, _, _ = build_from_data(fb_raw, fb_basis, "202501", "202609", min_deals_24m=4)
    ck("base.now 마감 연도 28곳 미만 → 직전 연도(2025) 명단으로 폴백",
       idx_fb["base"]["rule"] == "yearly_cap_top55_prev_year_now"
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

    print("\n[14. 몇분컷 55 시총 · 오염 가드 · 빈 구간 대체 · 수동 매칭]")
    # 14-1) 4구간 시총 손계산 + 창 우선순위(6m 3건 -> 12m 3건 -> 24m 2건) + 빈 구간 대체(1건 면적 / 0건 대표면적)
    prof_4b = resolve_household_profile({
        "codeSaleNm": "분양", "h": 1000, "h_source": "kaptdaCnt",
        "mp4": (200, 500, 200, 100), "privArea": 85000.0, "kaptMarea": 110000.0,
    }, deals_avg_area=85.0)
    ck("2순위 kapt4 정상 통과", prof_4b["ok"] and prof_4b["source"] == "kapt4" and not prof_4b["flags"])
    deals_4b = [
        # band0(<=60): 6m 3건 → unit=2000만/㎡, area=50㎡ -> 100,000만/세대 (직접)
        {"ym": "202507", "area": 50.0, "price": 100000},
        {"ym": "202508", "area": 50.0, "price": 100000},
        {"ym": "202509", "area": 50.0, "price": 100000},
        # band1(60~85): 6m 2건 + 12m 1건(총 12m 3건) → unit=2500만/㎡, area=80㎡ -> 200,000만/세대 (직접)
        {"ym": "202502", "area": 80.0, "price": 200000},
        {"ym": "202508", "area": 80.0, "price": 200000},
        {"ym": "202509", "area": 80.0, "price": 200000},
        # band2(85~135): 24m 1건(area=110) → 빈 구간 대체! 인접 direct=band1(unit=2500) × 110 = 275,000만/세대
        {"ym": "202405", "area": 110.0, "price": 300000},
        # band3(>135): 0건 → 대표면적 150㎡ × 인접 direct=band1(unit=2500) = 375,000만/세대
    ]
    cap_4b = compute_complex_cap(prof_4b, deals_4b, "202512")
    # 합계: 200*100,000 + 500*200,000 + 200*275,000 + 100*375,000 = 20M + 100M + 55M + 37.5M = 212,500,000만원 = 21,250억
    # direct_cov = (200 + 500) / 1000 = 0.70
    ck("4구간 시총·빈구간 대체(1건면적·0건대표150)·커버리지 0.70 손계산 일치",
       cap_4b and cap_4b["ok"] and cap_4b["cap_man"] == 212500000 and cap_4b["direct_cov"] == 0.7,
       str(cap_4b and (cap_4b["cap_man"], cap_4b["direct_cov"])))

    # 직접 커버리지 < 50% 탈락 확인
    prof_lowcov = resolve_household_profile({
        "codeSaleNm": "분양", "h": 1000, "h_source": "kaptdaCnt",
        "mp4": (400, 600, 0, 0), "privArea": 70000.0, "kaptMarea": 95000.0,
    }, deals_avg_area=70.0)
    deals_lowcov = [
        {"ym": "202507", "area": 50.0, "price": 100000},
        {"ym": "202508", "area": 50.0, "price": 100000},
        {"ym": "202509", "area": 50.0, "price": 100000},
    ]
    cap_lowcov = compute_complex_cap(prof_lowcov, deals_lowcov, "202512")
    ck("4구간 직접 커버리지 40% (<50%) 계산",
       cap_lowcov and cap_lowcov["direct_cov"] == 0.4, str(cap_lowcov and cap_lowcov["direct_cov"]))

    # 14-2) 오염 가드 4종: 공급면적 4구간 거름 · privArea 복사 거름 · 임대 단독 제외 · kaptdaCnt=0 hoCnt
    # (a) 공급면적 기준 4구간 의심: lower_est = 0*20 + 400*60 + 600*85 = 75,000 > privArea 65,000 * 1.05 = 68,250 → 3순위 privArea!
    p_sup = resolve_household_profile({
        "codeSaleNm": "분양", "h": 1000, "h_source": "kaptdaCnt",
        "mp4": (0, 400, 600, 0), "privArea": 65000.0, "kaptMarea": 90000.0,
    }, deals_avg_area=65.0)
    ck("오염 가드 ① 공급면적 4구간 의심 → 3순위 privArea 강등 + 플래그",
       p_sup["ok"] and p_sup["source"] == "privArea" and "kapt4_supply_suspect" in p_sup["flags"],
       f"{p_sup['source']} {p_sup['flags']}")

    # (b) privArea 복사 의심: 4구간 비고 |kaptMarea - privArea|/privArea < 0.02 → 4순위 avgarea + 플래그
    p_copy = resolve_household_profile({
        "codeSaleNm": "혼합", "h": 3000, "h_source": "kaptdaCnt",
        "mp4": (0, 0, 0, 0), "privArea": 342031.67, "kaptMarea": 342031.66,
    }, deals_avg_area=84.0)
    cap_copy = compute_complex_cap(p_copy, [
        {"ym": "202507", "area": 84.0, "price": 252000},
        {"ym": "202508", "area": 84.0, "price": 252000},
        {"ym": "202509", "area": 84.0, "price": 252000},
    ], "202512")
    ck("오염 가드 ② privArea=kaptMarea 복사 의심 → 4순위 avgarea + 플래그 + direct_cov=0.0",
       p_copy["ok"] and p_copy["source"] == "avgarea"
       and "privArea_marea_copy_suspect" in p_copy["flags"]
       and cap_copy and cap_copy["direct_cov"] == 0.0 and cap_copy["cap_man"] == 3000 * 252000,
       f"{p_copy['source']} {p_copy['flags']} cap={cap_copy and cap_copy['cap_man']}")

    # (c) 임대 단독 제외 ('혼합'은 통과, '임대'는 단독이어도 제외)
    p_rent = resolve_household_profile({
        "codeSaleNm": "임대", "h": 1000, "h_source": "kaptdaCnt",
        "mp4": (500, 500, 0, 0), "privArea": 65000.0, "kaptMarea": 90000.0,
    }, deals_avg_area=65.0)
    ck("오염 가드 ③ codeSaleNm=='임대' 단독 제외",
       (not p_rent["ok"]) and p_rent["exclude_reason"] == "임대 단독 제외"
       and "rental_excluded" in p_rent["flags"])

    # (d) kaptdaCnt=0 -> hoCnt 구제 (prepare_kapt_records + resolve_household_profile)
    k_ho = prepare_kapt_records({
        "K_HO": {
            "kaptCode": "K_HO", "kaptName": "신축테스트", "bjdCode": "1165010600",
            "kaptAddr": "서울특별시 서초구 잠원동 1 신축테스트", "doroJuso": "",
            "codeSaleNm": "분양", "kaptdaCnt": 0.0, "hoCnt": 3307,
            "kaptMparea60": 0.0, "kaptMparea85": 0.0, "kaptMparea135": 0.0, "kaptMparea136": 0.0,
            "privArea": "250000.0", "kaptMarea": 330000.0, "kaptUsedate": "20250601",
        }
    })[0]
    p_ho = resolve_household_profile(k_ho, deals_avg_area=84.0)
    ck("오염 가드 ④ kaptdaCnt=0 → hoCnt(3307) 구제 + 3순위 privArea",
       k_ho["h"] == 3307 and k_ho["h_source"] == "hoCnt"
       and p_ho["ok"] and p_ho["source"] == "privArea" and "kaptdaCnt0_hoCnt" in p_ho["flags"],
       f"h={k_ho['h']} src={p_ho['source']} flags={p_ho['flags']}")

    # 14-3) 수동 매칭 (1:1 및 n:1_merge 세대 중복 금지)
    man_cxs = {
        "M_A": {"id": "M_A", "name": "압구정현대1차", "dong": "압구정동", "sggCd": "11680", "sgg": "강남구",
                "bjd10": "1168011000", "jibun": (False, 456, 0), "doro": None, "all_doros": [], "buildYear": 1976},
        "M_B": {"id": "M_B", "name": "압구정현대3차", "dong": "압구정동", "sggCd": "11680", "sgg": "강남구",
                "bjd10": "1168011000", "jibun": (False, 443, 0), "doro": None, "all_doros": [], "buildYear": 1976},
        "M_ONE": {"id": "M_ONE", "name": "구이름테스트", "dong": "대치동", "sggCd": "11680", "sgg": "강남구",
                  "bjd10": "1168010600", "jibun": (False, 999, 0), "doro": None, "all_doros": [], "buildYear": 2000},
    }
    man_basis = {
        "K_HD": {"kaptCode": "K_HD", "kaptName": "압구정현대아파트", "bjdCode": "1168011000",
                 "kaptAddr": "서울특별시 강남구 압구정동 456 압구정현대아파트", "doroJuso": "", "codeSaleNm": "분양",
                 "kaptdaCnt": 3130.0, "hoCnt": 3130, "kaptUsedate": "19760601"},
        "K_ONE": {"kaptCode": "K_ONE", "kaptName": "수동단독아파트", "bjdCode": "1168010600",
                  "kaptAddr": "서울특별시 강남구 대치동 888 수동단독아파트", "doroJuso": "", "codeSaleNm": "분양",
                  "kaptdaCnt": 600.0, "hoCnt": 600, "kaptUsedate": "20000101"},
    }
    man_rules = {
        "M_B": {"kaptCode": "K_HD", "mode": "n:1_merge", "evidence": "같은 K-apt 묶음"},
        "M_ONE": {"kaptCode": "K_ONE", "mode": "1:1", "evidence": "단지명·지번 확인"},
    }
    mt_man = match_kapt(man_cxs, man_basis, manual_match=man_rules)
    ck("수동 매칭: n:1_merge 세대 중복 없이 한 단지로 합침 + 1:1 매칭",
       mt_man.get("M_A") and mt_man["M_A"]["h"] == 3130 and mt_man["M_A"]["members"] == ["M_A", "M_B"]
       and "M_B" not in mt_man
       and mt_man.get("M_ONE") and mt_man["M_ONE"]["kapt"] == "K_ONE" and mt_man["M_ONE"]["m"] == 5,
       str({k: (v["kapt"], v["h"], v["members"]) for k, v in mt_man.items()}))

    print("\n[15. F2 교차 검증 회귀 (A1 퍼스티어 · A11 역전폴백 · A6 차수충돌 · Q1 신축예외 · Q4 이상치)]")
    # 15-1) A1: privArea/h 정상(85.2㎡) & privArea < kaptMarea → 실거래 평균(42.9㎡)과 1.5배↑ 달라도 privArea 통과
    p_firstier = resolve_household_profile({
        "codeSaleNm": "혼합", "h": 6702, "h_source": "hoCnt",
        "mp4": (0, 0, 0, 0), "privArea": 570729.0, "kaptMarea": 748764.0,
    }, deals_avg_area=42.9)
    ck("A1 디에이치퍼스티어 패턴: privArea < kaptMarea 정상 관계 → privArea 폴백 통과",
       p_firstier["ok"] and p_firstier["source"] == "privArea"
       and "priv_deal_relaxed" in p_firstier["flags"]
       and p_firstier.get("priv_deal_before") == "제외(실거래괴리)",
       f"ok={p_firstier['ok']} src={p_firstier['source']} flags={p_firstier['flags']}")

    # kaptMarea 없으면 실거래 괴리 가드 유지 (오염 방어)
    p_nomarea = resolve_household_profile({
        "codeSaleNm": "분양", "h": 1000, "h_source": "kaptdaCnt",
        "mp4": (0, 0, 0, 0), "privArea": 85000.0, "kaptMarea": 0.0,
    }, deals_avg_area=40.0)
    ck("A1 안전장치: kaptMarea=0 이면 실거래 1.5배↑ 괴리 시 여전히 제외",
       (not p_nomarea["ok"]) and "괴리" in (p_nomarea.get("exclude_reason") or ""))

    # 15-2) A11: privArea > kaptMarea * 1.02 역전 오류 → 4순위 avgarea 폴백
    p_inv = resolve_household_profile({
        "codeSaleNm": "분양", "h": 843, "h_source": "hoCnt",
        "mp4": (0, 0, 0, 0), "privArea": 157718.0, "kaptMarea": 104374.0,
    }, deals_avg_area=97.6)
    ck("A11 privArea > kaptMarea*1.02 역전 → avgarea 폴백 + 플래그",
       p_inv["ok"] and p_inv["source"] == "avgarea" and "privArea_marea_inverted" in p_inv["flags"],
       f"ok={p_inv['ok']} src={p_inv['source']} flags={p_inv['flags']}")

    # 15-3) A6: 3b 차수·단지 충돌 방어 (둘 다 숫자 있고 다르면 안 붙음, 한쪽만 있으면 기존대로)
    ck("A6 차수 충돌: 1차↔2차 / 2차↔12차 / 1단지↔2단지 불일치 차단",
       (not _norm_mutually_contains("개포래미안1차", "개포래미안2차"))
       and (not _norm_mutually_contains("강남래미안2차", "강남래미안12차"))
       and (not _norm_mutually_contains("신반포자이1단지", "신반포자이2단지"))
       and (not _norm_mutually_contains("서초현대1차", "서초현대2단지"))
       and _norm_mutually_contains("목동센트럴아이파크위브1단지", "목동센트럴아이파크위브")
       and not _has_phase_danji_conflict("대치선경2차", "대치선경1,2차"))   # 1,2차 ⊃ 2차 = 충돌 아님 (이름 포함은 쉼표 때문에 안 됨 — 지번 단계에서 붙음)
    ck("A6 2차: 한쪽에만 N차 + 본번 다름 → 안 붙음, 본번 같으면 붙음",
       _one_side_phase_lot_mismatch("한일유앤아이2차", "남현동한일유앤아이", (False, 1077, 1), (False, 1136, 0))
       and _one_side_phase_lot_mismatch("신부파스카", "신부파스카5차", (False, 313, 7), (False, 563, 0))
       and not _one_side_phase_lot_mismatch("고척LIG리가2차", "고척LIG리가", (False, 340, 1), (False, 340, 0))
       and not _one_side_phase_lot_mismatch("양천벽산블루밍2단지", "양천벽산블루밍", (False, 1027, 0), (False, 1026, 0)))

    # 15-4) Q1: 준공 2년 이내 신축 1~2건 예외(few_deals_new: true) + 미래 거래 차단
    q1_raw = []
    q1_basis = {}
    q1_basis["K_NEW1"] = {
        "kaptCode": "K_NEW1", "kaptName": "올림픽신축1건", "bjdCode": "1174010600",
        "kaptAddr": "서울특별시 강동구 둔촌동 170 올림픽신축1건", "doroJuso": "", "codeSaleNm": "분양",
        "kaptdaCnt": 0.0, "hoCnt": 12032,
        "kaptMparea60": 0.0, "kaptMparea85": 0.0, "kaptMparea135": 0.0, "kaptMparea136": 0.0,
        "privArea": "960000.0", "kaptMarea": 1250000.0, "kaptUsedate": "20241127",
    }
    q1_raw.append(make_trade(
        aptNm="올림픽신축1건", aptSeq="11740-9001", sggCd="11740", umdCd="10600", umdNm="둔촌동",
        bonbun="0170", bubun="0000", jibun="170", buildYear="2024",
        dealAmount="250,000", excluUseAr="84.95", dealYear="2025", dealMonth="11", dealDay="10",
    ))
    q1_basis["K_OLD1"] = {
        "kaptCode": "K_OLD1", "kaptName": "구축1건제외", "bjdCode": "1174010600",
        "kaptAddr": "서울특별시 강동구 둔촌동 171 구축1건제외", "doroJuso": "", "codeSaleNm": "분양",
        "kaptdaCnt": 5000.0, "hoCnt": 5000,
        "kaptMparea60": 0.0, "kaptMparea85": 5000.0, "kaptMparea135": 0.0, "kaptMparea136": 0.0,
        "privArea": "420000.0", "kaptMarea": 550000.0, "kaptUsedate": "20230228",
    }
    q1_raw.append(make_trade(
        aptNm="구축1건제외", aptSeq="11740-9002", sggCd="11740", umdCd="10600", umdNm="둔촌동",
        bonbun="0171", bubun="0000", jibun="171", buildYear="2023",
        dealAmount="250,000", excluUseAr="84.95", dealYear="2025", dealMonth="11", dealDay="10",
    ))
    idx_q1, _, _ = build_from_data(q1_raw, q1_basis, "202501", "202609", min_deals_24m=6)
    cur_q1 = idx_q1["base"]["current"]
    ck("Q1 준공 2년 이내 1건 신축 예외 진입 + few_deals_new: true + cap_est: true (2년 초과 제외)",
       len(cur_q1) == 1
       and cur_q1[0]["id"] == "11740-9001"
       and cur_q1[0].get("few_deals_new") is True
       and cur_q1[0].get("cap_est") is True,
       str(cur_q1))

    # 15-5) Q4: 거래유형 빈칸 구간(2021-11 이전) 중위 ㎡당가 ±40% 초과 제외, 2021-11 이후 미제외
    q4_raw = [
        # 2020년 빈칸 5건: 100k, 100k, 100k, 50k(-50% 제외), 150k(+50% 제외)
        make_trade(aptSeq="11680-8001", dealYear="2020", dealMonth="5", dealDay="1", dealingGbn="", dealAmount="100,000", excluUseAr="84.00"),
        make_trade(aptSeq="11680-8001", dealYear="2020", dealMonth="6", dealDay="1", dealingGbn="", dealAmount="100,000", excluUseAr="84.00"),
        make_trade(aptSeq="11680-8001", dealYear="2020", dealMonth="7", dealDay="1", dealingGbn="", dealAmount="100,000", excluUseAr="84.00"),
        make_trade(aptSeq="11680-8001", dealYear="2020", dealMonth="8", dealDay="1", dealingGbn="", dealAmount="50,000", excluUseAr="84.00"),
        make_trade(aptSeq="11680-8001", dealYear="2020", dealMonth="9", dealDay="1", dealingGbn="", dealAmount="150,000", excluUseAr="84.00"),
        # 2020년 정확히 ±40% 경계(60k, 140k)는 통과
        make_trade(aptSeq="11680-8001", dealYear="2020", dealMonth="10", dealDay="1", dealingGbn="", dealAmount="60,000", excluUseAr="84.00"),
        make_trade(aptSeq="11680-8001", dealYear="2020", dealMonth="11", dealDay="1", dealingGbn="", dealAmount="140,000", excluUseAr="84.00"),
        # 2022년 중개거래 3건(100k, 100k, 40k) → 2021-11 이후라 제외 안 함
        make_trade(aptSeq="11680-8001", dealYear="2022", dealMonth="5", dealDay="1", dealingGbn="중개거래", dealAmount="100,000", excluUseAr="84.00"),
        make_trade(aptSeq="11680-8001", dealYear="2022", dealMonth="6", dealDay="1", dealingGbn="중개거래", dealAmount="100,000", excluUseAr="84.00"),
        make_trade(aptSeq="11680-8001", dealYear="2022", dealMonth="7", dealDay="1", dealingGbn="중개거래", dealAmount="40,000", excluUseAr="84.00"),
    ]
    q4_kept, q4_st = filter_deals(q4_raw)
    ck("Q4 빈칸(2021-11 이전) ±40% 초과 2건 제외 · ±40% 경계 및 2021-11 이후 통과",
       q4_st["blank_outlier_40pct"] == 2
       and q4_st["blank_outlier_by_year"] == {"2020": 2}
       and len(q4_kept) == 8,
       f"out={q4_st['blank_outlier_40pct']} by_y={q4_st['blank_outlier_by_year']} kept={len(q4_kept)}")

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

    load_start_ym = shift_ym(args.start_ym, -24)
    raw_items, end_ym, load_meta, rtms_err = load_seoul_raw_files(load_start_ym, args.end_ym)
    if rtms_err == "missing":
        print("원자료 없음 (data/_rtms_dev 서울 파일 없음)")
        return 0
    if rtms_err is not None:
        print("원자료 읽기 실패 (data/_rtms_dev)")
        return 0

    manual_match = load_manual_match()
    br_map = load_br_area_map()
    kb_rows = load_kb_compare_csv()

    index_doc, series_doc, diag = build_from_data(
        raw_items,
        basis_v2,
        args.start_ym,
        end_ym,
        min_deals_24m=args.n,
        step_pp=step_pp,
        manual_match=manual_match,
        br_map=br_map,
        load_meta=load_meta,
        kb_rows=kb_rows,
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
    cand_m = md[1] + md[2] + md[3] + md.get(4, 0) + md.get(5, 0) + md.get("merged", 0)
    rate = (cand_m / cand_n * 100.0) if cand_n else 0.0
    st_cnt = collections.Counter(c["up"]["status"] for c in index_doc["complexes"])
    nok_cnt = sum(1 for c in index_doc["complexes"] if c["up"]["narrow_ok"])
    merged_cnt = len(diag.get("merged_rows") or [])
    t3b_cnt = len(diag.get("tier3b_rows") or [])
    man_cnt = len(diag.get("manual_applied") or [])
    print(
        f"완료: 출력 {args.start_ym}~{end_ym} (로드 {index_doc['basis']['load_from']}~{end_ym}) · "
        f"등재 {index_doc['count']}단지(ranked={index_doc['ranked_count']}, few={index_doc['few_count']}, N={args.n}) · "
        f"후보 매칭률 {cand_m}/{cand_n} ({rate:.1f}%, 합침 {merged_cnt}단지, 3b {t3b_cnt}건, 수동 {man_cnt}건) · "
        f"up(step={step_pp}): found={st_cnt['found']}/no_upper={st_cnt['no_upper']}/no_now={st_cnt['no_now']}, "
        f"narrow_ok={nok_cnt} · 기준 {index_doc['base']['label']} "
        f"as_of={index_doc['base']['as_of']} now={index_doc['base']['now']} "
        f"(n={index_doc['base']['now_n']}, gp={index_doc['base']['gukpyeong_n']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
