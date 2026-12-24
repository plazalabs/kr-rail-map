#!/usr/bin/env python3
"""노선별 정적 랜딩 페이지 + sitemap.xml 생성기.

- data/lines.geojson, data/stations.geojson 을 읽어
  line/<id>.html 을 만든다 (크롤러가 읽을 수 있는 실제 콘텐츠).
- 수도권(수도권 bbox 안에 역이 있는) 노선만 생성한다.

사용: python build_pages.py
"""
import json
import math
import os
import re
import html
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
# 배포 도메인은 한 곳에서만 정의한다. canonical·og:url·JSON-LD·sitemap·robots 가
# 전부 이 값에서 파생되므로, 손으로 고칠 곳이 없다.
# 다른 도메인으로 배포할 때는 SITE_URL 환경변수로 덮어쓴다.
SITE = os.environ.get("SITE_URL", "https://mincut.pages.dev").rstrip("/")
OUT = os.path.join(HERE, "line")
TODAY = date.today().isoformat()

METRO = (126.28, 36.88, 128.02, 38.36)  # minLng, minLat, maxLng, maxLat
CAT_KO = {"metro": "도시철도", "urban": "광역·도시철도", "ktx": "KTX·고속철도",
          "conventional": "일반철도", "etc": "기타"}

KIND_KO = {
    # 광역급행철도(GTX)
    "great-train-express-line-a": "광역급행철도(GTX)",
    "gtx-a-changneung": "광역급행철도(GTX)",
    "gtx-a-seoul-suseo": "광역급행철도(GTX)",
    "gtx-a-pyeongtaek": "광역급행철도(GTX)",
    "gtx-b": "광역급행철도(GTX)",
    "gtx-c": "광역급행철도(GTX)",
    "gtx-c-sangnoksu": "광역급행철도(GTX)",
    "gtx-d": "광역급행철도(GTX)",
    "gtx-e": "광역급행철도(GTX)",
    "gtx-f": "광역급행철도(GTX)",
    "gtx-g": "광역급행철도(GTX)",
    "gtx-h": "광역급행철도(GTX)",
    # 도시철도(트램)
    "daejeon-metro-line-2": "도시철도(트램)",
    "wirye-line": "도시철도(트램)",
    # 도시철도(경전철)
    "ui-sinseol-line": "도시철도(경전철)",
    "ui-sinseol-bangak": "도시철도(경전철)",
    "sillim-line": "도시철도(경전철)",
    "uijeongbu-lrt": "도시철도(경전철)",
    "yongin-light-rail-transit": "도시철도(경전철)",
    "gimpo-goldline": "도시철도(경전철)",
    "busan-gimhae-light-rail-transit": "도시철도(경전철)",
    "busan-metro-line-4-blue-line": "도시철도(경전철)",
    "daegu-metro-line-3": "도시철도(경전철)",
    "incheon-subway-line-2": "도시철도(경전철)",
    "dongbuk-line": "도시철도(경전철)",
    "dongbu-line": "도시철도(경전철)",
    "yangsan-line": "도시철도(경전철)",
    # 궤도시설·공항 셔틀
    "wolmi-sea-train": "궤도(관광 모노레일)",
    "incheon-airport-maglev-line-eastbound": "자기부상열차",
    "incheon-international-airport-shuttle-train": "공항 내 셔틀",
    # 도시철도(지하철)
    "seoul-subway-line-2": "도시철도(지하철)",
    "seoul-subway-line-5": "도시철도(지하철)",
    "seoul-subway-line-6": "도시철도(지하철)",
    "seoul-subway-line-7": "도시철도(지하철)",
    "seoul-subway-line-7-cheongna": "도시철도(지하철)",
    "dobongsan-okjeong-line": "도시철도(지하철)",
    "okjeong-pocheon-line": "도시철도(지하철)",
    "seoul-subway-line-8": "도시철도(지하철)",
    "seoul-subway-line-9": "도시철도(지하철)",
    "seoul-subway-line-9-phase4": "도시철도(지하철)",
    "busan-metro-line-1": "도시철도(지하철)",
    "busan-metro-line-2-green-line": "도시철도(지하철)",
    "busan-metro-line-2-yangsan-ext": "도시철도(지하철)",
    "busan-metro-line-3-brown-line": "도시철도(지하철)",
    "daegu-metro-line-1": "도시철도(지하철)",
    "daegu-metro-line-2": "도시철도(지하철)",
    "gwangju-metro-line-1-pyeongdong-nokdong": "도시철도(지하철)",
    "gwangju-metro-line-2-inner-circle-line": "도시철도(지하철)",
    "daejeon-metro-line-1": "도시철도(지하철)",
    "incheon-subway-line-1": "도시철도(지하철)",
    # 수도권 전철(도시철도·광역철도 직결)
    "seoul-metropolitan-subway-line-1": "수도권 전철(도시철도·광역철도 직결)",
    "seoul-metro-line-3": "수도권 전철(도시철도·광역철도 직결)",
    "seoul-metropolitan-subway-line-4": "수도권 전철(도시철도·광역철도 직결)",
    # 법정 광역철도
    "seoul-metropolitan-subway-shinbundang-line": "광역철도",
    "shinbundang-line-homaesil": "광역철도",
    "sinansan-line": "광역철도",
    # 비수도권 광역전철
    "daegyeong-line": "광역전철",
    "donghae-line": "광역전철",
    # 수도권 전철(일반·광역 혼재 또는 공항철도)
    "arex": "수도권 전철",
    "gyeongui-jungang-line": "수도권 전철",
    "gyeongui-line-seoul": "수도권 전철",
    "seoul-metropolitan-subway-gyeongchun-line": "수도권 전철",
    "seoul-metropolitan-subway-gyeonggang-line": "수도권 전철",
    "wolgot-pangyo-line": "수도권 전철",
    "yeoju-wonju-line": "수도권 전철",
    "suin-bundang-line": "수도권 전철",
    "seoul-metropolitan-subway-seohae-line": "수도권 전철",
    "indeogwon-dongtan-line": "수도권 전철",
    "daejang-hongdae-line": "수도권 전철",
}

LOOP_START = {
    "seoul-subway-line-2": "시청",
}

PLAN5_TITLE = "제5차 국가철도망 구축계획 안(2026-12-04 공청회) 기준 — 확정 고시 전"


def line_kind(p):
    return KIND_KO.get(p.get("id")) or CAT_KO.get(p.get("category"), "철도")


def station_label(p, n):
    if p.get("stations_label"):
        return p["stations_label"]
    tot = p.get("stations_total")
    if isinstance(tot, int) and tot > n:
        return f"주요역 {n}곳 표시 · 전체 정거장 {tot}개소"
    return None


def hav(a, b):
    R = 6371.0
    lat1, lon1, lat2, lon2 = map(math.radians, (a[1], a[0], b[1], b[0]))
    h = (math.sin((lat2 - lat1) / 2) ** 2 +
         math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2)
    return 2 * R * math.asin(math.sqrt(h))


def parts(geom):
    if geom["type"] == "LineString":
        return [geom["coordinates"]]
    return [p for p in geom["coordinates"] if len(p) >= 2]


def length_km(geom):
    return sum(sum(hav(p[i], p[i + 1]) for i in range(len(p) - 1)) for p in parts(geom))


def chain_parts(ps, kx, ky, join_km=1.5):
    """v351: 선 조각들을 끝점끼리 이어 한 줄(들)로. 가장 긴 조각에서 시작해 양 끝에 가장 가까운 조각을 붙인다.
    못 붙는 조각(갈래)은 뒤에 따로 둔다. 예전엔 파일 속 조각 순서대로 거리를 쌓아 순서가 꼬였다(9호선 개화 38번 등)."""
    P = lambda c: (c[0] * kx, c[1] * ky)
    left = [list(p) for p in ps]
    def plen(p):
        return sum(math.hypot(P(p[i + 1])[0] - P(p[i])[0], P(p[i + 1])[1] - P(p[i])[1]) for i in range(len(p) - 1))
    out = []
    while left:
        left.sort(key=plen, reverse=True)
        chain = left.pop(0)
        grown = True
        while grown and left:
            grown = False
            best = None
            for i, q in enumerate(left):
                for end in ("head", "tail"):
                    e = P(chain[0] if end == "head" else chain[-1])
                    for rev in (False, True):
                        qq = q[::-1] if rev else q
                        # tail 에는 qq[0] 이, head 에는 qq[-1] 이 닿아야 한다
                        c = P(qq[0] if end == "tail" else qq[-1])
                        d = math.hypot(e[0] - c[0], e[1] - c[1])
                        if best is None or d < best[0]:
                            best = (d, i, end, qq)
            if best and best[0] <= join_km:
                _, i, end, qq = best
                left.pop(i)
                chain = chain + qq if end == "tail" else qq + chain
                grown = True
        out.append(chain)
    # 본선 = 이어 붙인 줄 중 가장 긴 줄 (갈래가 본선 '중간'에 T 자로 붙으면 첫 줄이 본선이 아닐 수 있다 — 1호선·경의중앙선)
    out.sort(key=plen, reverse=True)
    for i in range(1, len(out)):  # 갈래는 앞 줄들에 붙은 쪽 끝부터 (5호선 마천 갈래가 마천부터 나오던 것)
        pts = [P(c) for ch in out[:i] for c in ch]
        near = lambda c: min(math.hypot(P(c)[0] - q[0], P(c)[1] - q[1]) for q in pts)
        if near(out[i][-1]) < near(out[i][0]):
            out[i] = out[i][::-1]
    # v352: 본선 '중간'에 T 자로 붙은 갈래가 본선의 남은 꼬리보다 길면 맞바꾼다 —
    # 1호선은 OSM 조각 하나가 청량리→병점→서동탄이고 신창 쪽이 병점에서 따로 붙어, 서동탄이 본선 끝이 되던 것
    if len(out) > 1:
        main = out[0]
        for i in range(1, len(out)):
            b0 = P(out[i][0])
            k = min(range(len(main)), key=lambda j: math.hypot(P(main[j])[0] - b0[0], P(main[j])[1] - b0[1]))
            d = math.hypot(P(main[k])[0] - b0[0], P(main[k])[1] - b0[1])
            if d <= join_km and 0 < k < len(main) - 1 and plen(main[k:]) < plen(out[i]):
                main, out[i] = main[:k + 1] + out[i], main[k:]
        out[0] = main
    return out


def order_stations(geom, sts, lat0, stops=None, info=None, loop_start=None):
    kx = 111.32 * math.cos(math.radians(lat0))
    ky = 110.57
    segs, acc = [], 0.0
    main_len = None
    chained = chain_parts(parts(geom), kx, ky)
    for part in chained:
        prev = None
        for c in part:
            p = (c[0] * kx, c[1] * ky)
            if prev is not None:
                segs.append((prev, p, acc))
                acc += math.hypot(p[0] - prev[0], p[1] - prev[1])
            prev = p
        if main_len is None:
            main_len = acc
        acc += 100000.0  # 이어지지 않는 갈래는 본선 뒤로 (줄마다 10만 km 칸 — 아래 d // 100000 이 줄 번호)
    if info is not None and chained and len(chained[0]) >= 3 and main_len is not None and main_len > 3.0:
        a, b = chained[0][0], chained[0][-1]
        info["is_loop"] = math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * ky) <= 1.5
    out = []
    for s in sts:
        c = s["geometry"]["coordinates"]
        p = (c[0] * kx, c[1] * ky)
        best = (1e18, 0.0)
        cand = []
        for a, b, base in segs:
            dx, dy = b[0] - a[0], b[1] - a[1]
            l2 = dx * dx + dy * dy
            t = 0 if l2 == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
            px, py = a[0] + t * dx, a[1] + t * dy
            d = (p[0] - px) ** 2 + (p[1] - py) ** 2
            cand.append((d, base + t * math.sqrt(l2)))
            if d < best[0]:
                best = (d, base + t * math.sqrt(l2))
        # v352: 겹친 선(1호선 영등포~가산은 본선과 광명 갈래 조각이 겹침)에서는 거의 같은 거리면 앞 줄(본선)에 붙인다
        # v363: 같은 줄 안에서 선이 되돌아와 겹친 구간(경의·중앙선 가좌~한국항공대)도 먼저 지난 구간에 붙인다
        # 역이 정말 그 선 위에 있을 때만(0.15km 안) — 묵호항처럼 본선 옆 갈래 역까지 본선에 끌려오지 않게
        tol = min((math.sqrt(best[0]) + 0.1) ** 2, 0.15 ** 2)
        near_ = [x for x in cand if x[0] <= tol]
        if near_:
            best = min(near_, key=lambda x: x[1] // 100000)
            same = [x for x in near_ if x[1] // 100000 == best[1] // 100000]
            first_pos = min(x[1] for x in same)
            best = min((x for x in same if x[1] - first_pos <= 0.5), key=lambda x: x[0])
        out.append((best[1], s))
    out.sort(key=lambda x: x[0])
    if loop_start and not stops and info is not None and info.get("is_loop"):
        main_items = [(d, s) for d, s in out if int(d // 100000) == 0]
        branch_items = [(d, s) for d, s in out if int(d // 100000) > 0]
        idx = next((i for i, (_, s) in enumerate(main_items) if s["properties"]["name_ko"] == loop_start), None)
        if idx is not None:
            out = main_items[idx:] + main_items[:idx] + branch_items
    res = [s for _, s in out]
    # 소개 글 '○○부터 ○○까지' 의 끝 역은 본선 끝 (5호선이 갈래 끝 '마천까지'로 나오던 것)
    if info is not None:
        on_main = [s for d, s in out if main_len is not None and d <= main_len + 1e-9]
        # 갈래 역이 많으면(25% 이상) 본선이 '주 노선'이라 하기 어렵다 → 역이 가장 많은 갈래의 끝
        # (경의중앙선 '행신까지' → '도라산까지', 1호선이 셔틀 갈래 '광명까지'로 끝나지 않게)
        if on_main and len(on_main) >= 0.75 * len(out):
            info["main_last"] = on_main[-1]
        else:
            groups = {}
            for d, st in out:
                if main_len is not None and d > main_len + 1e-9:
                    groups.setdefault(int(d // 100000), []).append(st)
            info["main_last"] = max(groups.values(), key=len)[-1] if groups else None
    # v352: 갈래 머리줄 — 갈래마다 (첫 역, 끝 역). 갈라지는 역 이름은 선 모양으로는 자주 틀려서(겹쳐 그린 조각) 적지 않는다
    if info is not None and not stops:
        groups = {}
        for d, st in out:
            groups.setdefault(int(d // 100000), []).append(st)
        info["branches"] = [(groups[g][0]["properties"]["name_ko"], groups[g][-1]["properties"]["name_ko"])
                            for g in sorted(groups) if g > 0]
    # 정차역 순서(stops)가 있으면 그것이 정답 — 거리 순서는 stops 에 없는 역에만 쓴다
    if stops:
        flat = []  # 갈래가 있으면 [[본선…], [갈래…]] — 차례로 펴고 겹치는 역은 처음 것만
        for x in stops:
            for n in ([x] if isinstance(x, str) else x):
                if n not in flat:
                    flat.append(n)
        rank = {n: i for i, n in enumerate(flat)}
        named = [s for s in res if s["properties"]["name_ko"] in rank]
        named.sort(key=lambda s: rank[s["properties"]["name_ko"]])
        rest = [s for s in res if s["properties"]["name_ko"] not in rank]
        res = named + rest
    return res


STYLE = """
:root{--bg:#fff;--surface:#f6f7f9;--text:#16191d;--text2:#4a5158;--muted:#5b6470;--border:#e3e6ea;--accent:#0b57d0}
*{box-sizing:border-box}
body{margin:0;font-family:"Pretendard",-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;
color:var(--text);background:var(--bg);line-height:1.65;-webkit-font-smoothing:antialiased}
a{color:inherit}
.wrap{max-width:760px;margin:0 auto;padding:0 20px 80px}
header{border-bottom:1px solid var(--border);background:var(--surface)}
header .wrap{padding:14px 20px;display:flex;align-items:center;gap:10px}
.logo{font-weight:700;font-size:16px;text-decoration:none;letter-spacing:-.02em}
.logo i{display:inline-block;width:4px;height:15px;border-radius:2px;margin-right:7px;vertical-align:-2px;
background:linear-gradient(180deg,#0052a4 0 33%,#00a84d 33% 66%,#ef7c1c 66% 100%)}
header nav{margin-left:auto;font-size:13px;color:var(--muted)}
h1{font-size:28px;line-height:1.3;letter-spacing:-.03em;margin:28px 0 8px}
.lede{color:var(--text2);font-size:15px;margin:0 0 22px}
.stats{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 26px;padding:0;list-style:none}
.stats li{background:var(--surface);border-radius:9px;padding:10px 14px;font-size:13px;color:var(--text2)}
.stats b{display:block;font-size:19px;color:var(--text);font-variant-numeric:tabular-nums}
h2{font-size:16px;margin:32px 0 12px;letter-spacing:-.02em}
ol.st{list-style:none;padding:0;margin:0;counter-reset:s}
ol.st li{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--border);font-size:14px}
ol.st li:last-child{border-bottom:0}
ol.st li.br{display:block;padding:14px 0 6px 36px;font-size:12px;font-weight:600;color:var(--text2);border-bottom:1px solid var(--border)}
ol.st .n{width:26px;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums;text-align:right}
ol.st .dot{width:9px;height:9px;border-radius:50%;flex:0 0 9px}
ol.st .est{color:var(--muted);font-size:12px;margin-left:4px}
ol.st .en{margin-left:auto;color:var(--muted);font-size:12px}
.rel{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.rel a{display:inline-flex;align-items:center;gap:6px;text-decoration:none;font-size:13px;
border:1px solid var(--border);border-radius:8px;padding:7px 11px}
.rel a:hover{background:var(--surface)}
.rel i{width:9px;height:9px;border-radius:50%}
.cta{display:inline-flex;align-items:center;gap:8px;margin:34px 0 0;background:var(--accent);color:#fff;
text-decoration:none;font-weight:600;font-size:15px;padding:13px 22px;border-radius:11px}
.cta:hover{filter:brightness(1.07)}
.plan{margin:14px 0 0;padding:12px 14px;border:1px solid var(--border);border-left:4px solid #d97706;border-radius:10px;font-size:14px;line-height:1.6}.plan span{font-size:12px;color:var(--muted)}.plan .p5{display:inline-block;margin-left:6px;padding:0 8px;border:1px solid var(--border);border-radius:999px;font-size:12px;font-weight:600;color:var(--text2);background:var(--surface)}
.note{margin-top:34px;padding-top:16px;border-top:1px solid var(--border);font-size:12px;color:var(--muted)}
@media(max-width:560px){h1{font-size:23px}.stats li{padding:8px 11px}}
"""


def esc(s):
    return html.escape(str(s), quote=True)


# 순환선·일부 순환(루프) 구간 노선은 '첫 역부터 끝 역까지' 대신 순환 성격을 적는다 (v353)
LOOP_DESCS = {
    "seoul-subway-line-2": "시청을 기점으로 도는 순환선과 성수·신정 지선으로 이루어진",
    "seoul-subway-line-6": "응암 순환 구간(응암·역촌·불광·독바위·연신내·구산)을 돌아 신내까지 이어지는",
    "daejeon-metro-line-2": "서대전·대전·정부청사·유성온천 등 대전 도심을 도는 순환",
    "wolmi-sea-train": "인천역에서 출발해 월미공원·월미문화의거리·박물관을 도는 순환",
    "gtx-f": "교산·의정부·대곡·김포공항·수원·복정 등 수도권 외곽을 도는 순환",
    "gwangju-metro-line-2-inner-circle-line": "광주 도심을 도는 순환",
}


def josa_eun(name):
    s = re.sub(r"[\s)\]\"'”’]+$", "", str(name or ""))
    if not s:
        return "은"
    ch = s[-1]
    code = ord(ch)
    if 0xAC00 <= code <= 0xD7A3:
        return "은" if (code - 0xAC00) % 28 else "는"
    if ch in "013678lmnrLMNR":
        return "은"
    return "는"


def line_desc(p, seq, first, last, km, cat, status, oinfo, slbl=None):
    name = p["name_ko"]
    lead = LOOP_DESCS.get(p["id"])
    if not lead:
        if oinfo.get("is_loop"):
            lead = f"{first} 등을 도는 순환"
        else:
            lead = f"{first}부터 {last}까지 이어지는"
    tot = p.get("stations_total")
    if p.get("stations_label"):
        st_part = slbl
    elif slbl:
        st_part = f"정거장 {tot}개소(지도에는 주요역 {len(seq)}곳)"
    else:
        st_part = f"정차역 {len(seq)}곳"
    return (f"{name}{josa_eun(name)} {lead} {cat} 노선입니다. "
            f"{st_part}, 노선 연장 {km:.1f}km, {status}. "
            f"지도에서 노선과 역 위치를 확인하고 최단 경로·환승을 계산해 보세요.")


def main():
    lines = json.load(open(os.path.join(HERE, "data", "lines.geojson"), encoding="utf-8"))
    stations = json.load(open(os.path.join(HERE, "data", "stations.geojson"), encoding="utf-8"))
    sts = stations["features"]
    by_line = {}
    for s in sts:
        for lid in s["properties"].get("lines") or []:
            by_line.setdefault(lid, []).append(s)

    os.makedirs(OUT, exist_ok=True)
    made = []
    for f in lines["features"]:
        p = f["properties"]
        lid = p["id"]
        mine = by_line.get(lid, [])
        if len(mine) < 3:
            continue
        # 예전에는 수도권 bbox 안에 역이 있는 노선만 페이지를 만들었다.
        # 그런데 지도는 부산·대구·광주·대전 노선과 전국 KTX 를 이미 그린다.
        # 지도에 있는데 페이지가 없는 상태는 색인 측면에서도 일관성이 없어 필터를 없앴다.

        # v352: 앱(LineStatus.lengthKm)과 같은 규칙 — 공식 연장이 있으면 그것
        km = p["km_official"] if isinstance(p.get("km_official"), (int, float)) else length_km(f["geometry"])
        lat0 = sum(s["geometry"]["coordinates"][1] for s in mine) / len(mine)
        oinfo = {}
        ordered = order_stations(f["geometry"], mine, lat0, p.get("stops"), oinfo, LOOP_START.get(lid))
        seen, seq = set(), []
        for s in ordered:
            nm = s["properties"]["name_ko"]
            if nm in seen:
                continue
            seen.add(nm)
            seq.append(s)
        if len(seq) < 3:
            continue

        color = p.get("color") or "#8a8f98"
        cat = line_kind(p)
        status = {"open": "운행 중", "construction": "공사 중",
                  "planned": "계획 중", "proposed": "계획 중"}.get(p.get("status"), "운행 중")
        slbl = station_label(p, len(seq))
        first, last = seq[0]["properties"]["name_ko"], seq[-1]["properties"]["name_ko"]
        if not p.get("stops") and oinfo.get("main_last") is not None:
            last = oinfo["main_last"]["properties"]["name_ko"]
        plan_html = ""
        if p.get("status") != "open" and p.get("plan_stage"):
            p_urls = p.get("plan_urls")
            if isinstance(p_urls, list) and p_urls:
                src_links = " · ".join(
                    '<a href="' + esc(u["url"]) + '" rel="noopener" target="_blank">출처(' + esc(u["label"]) + ')</a>'
                    for u in p_urls if u.get("url")
                )
            elif p.get("plan_url"):
                src_links = '<a href="' + esc(p["plan_url"]) + '" rel="noopener" target="_blank">출처</a>'
            else:
                src_links = ""
            plan_html = ('<div class="plan"><b>' + esc(p["plan_stage"]) + '</b>' +
                         (' <span class="p5" title="' + esc(PLAN5_TITLE) + '">' + esc(p["plan5"]) + '</span>' if p.get("plan5") else '') +
                         ' · 개통: ' + esc(p.get("opened") or "미정") +
                         '<br>근거: ' + esc(p.get("plan_basis") or "") +
                         (' · ' + src_links if src_links else "") +
                         '<br><span>마지막 확인 ' + esc(p.get("plan_checked") or "") + ' · 계획은 바뀔 수 있습니다. 앱의 연도별 순위는 &lsquo;그해까지 개통한다고 가정&rsquo;한 값입니다.</span></div>')
        if p.get("status") == "open" and p.get("opened"):
            plan_html = '<p class="opened"><b>운행 중</b> · 개통: ' + esc(re.sub(r"\s*개통$", "", p["opened"])) + '</p>'
        title = (f"{p['name_ko']} 노선도 · {slbl} · {km:.1f}km | 몇분컷" if slbl
                 else f"{p['name_ko']} 노선도 · 역 {len(seq)}곳 · {km:.1f}km | 몇분컷")
        if p.get("stations_label"):
            h2_st = "정거장 " + esc(slbl)
        elif slbl:
            h2_st = f"주요역 {len(seq)}곳 (전체 정거장 {p.get('stations_total')}개소)"
        else:
            h2_st = f"정차역 {len(seq)}곳"
        tot = p.get("stations_total")
        if p.get("stations_label"):
            stat_st = f'<li><b>{esc(p["stations_label"])}</b>정거장</li>'
        elif slbl:
            stat_st = f'<li><b>{tot}</b>전체 정거장 (주요역 {len(seq)}곳 표시)</li>'
        else:
            stat_st = f'<li><b>{len(seq)}</b>정차역</li>'
        desc = line_desc(p, seq, first, last, km, cat, status, oinfo, slbl)

        # 환승 노선
        rel, seen_rel = [], set()
        for s in seq:
            for other in s["properties"].get("lines") or []:
                if other == lid or other in seen_rel:
                    continue
                of = next((x for x in lines["features"] if x["properties"]["id"] == other), None)
                if not of or len(by_line.get(other, [])) < 3:
                    continue
                seen_rel.add(other)
                rel.append(of["properties"])
        rel = rel[:14]

        # v352: 갈래가 시작하는 곳에 머리줄 (1호선 '갈래 · 서동탄 방면' 등 — 본선 다음 갈래가 눈에 보이게)
        br_at = {b[0]: b for b in (oinfo.get("branches") or [])}
        def br_row(s):
            b = br_at.get(s["properties"]["name_ko"])
            return (f'<li class="br">갈래 · {esc(b[1])} 방면</li>\n') if b else ''
        def est_mark(sp):   # v383: 자리가 추정인 역 (js/line-status.js posNote 와 같은 기준)
            return ' <small class="est">자리 추정</small>' if sp.get("pos_estimated") or "미확정" in str(sp.get("coord_source") or "") else ""
        def clean_en(v):
            s = str(v or "").strip()
            return "" if re.search(r"[가-힣]", s) else s
        station_rows = "\n".join(
            br_row(s) +
            f'<li><span class="n">{i + 1}</span>'
            f'<span class="dot" style="background:{color}"></span>'
            f'<span>{esc(s["properties"]["name_ko"])}{est_mark(s["properties"])}</span>'
            f'<span class="en">{esc(clean_en(s["properties"].get("name_en")))}</span></li>'
            for i, s in enumerate(seq))

        rel_html = "\n".join(
            f'<li><a href="{esc(r["id"])}.html"><i style="background:{r.get("color") or "#8a8f98"}"></i>'
            f'{esc(r["name_ko"])}</a></li>' for r in rel) or '<li class="muted">환승 노선이 없습니다</li>'

        ld = {
            "@context": "https://schema.org",
            "@graph": [
                {"@type": "BreadcrumbList", "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "몇분컷", "item": SITE + "/"},
                    {"@type": "ListItem", "position": 2, "name": f"{p['name_ko']} 노선도",
                     "item": f"{SITE}/line/{lid}.html"}]},
                {"@type": "WebPage", "@id": f"{SITE}/line/{lid}.html",
                 "url": f"{SITE}/line/{lid}.html", "name": title, "description": desc,
                 "inLanguage": "ko", "isPartOf": {"@type": "WebSite", "name": "몇분컷", "url": SITE + "/"},
                 "about": {"@type": "Thing", "name": p["name_ko"]}},
                {"@type": "ItemList", "name": f"{p['name_ko']} {slbl}" if slbl else f"{p['name_ko']} 정차역",
                 "numberOfItems": len(seq),
                 "itemListElement": [
                     {"@type": "ListItem", "position": i + 1,
                      "name": s["properties"]["name_ko"]} for i, s in enumerate(seq[:60])]},
            ],
        }

        doc = f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<!-- 11-15: 노선 페이지에만 CSP 가 없었다 — 메인과 같은 원칙(자기 출처 + Umami 통계만). 인라인 style 속성이 있어 style-src unsafe-inline, JSON-LD 는 실행 안 되는 자료라 막히지 않는다 -->
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' https://cloud.umami.is; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://cloud.umami.is https://api-gateway.umami.dev https://gateway.umami.is; base-uri 'self'; form-action 'self'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="icon" type="image/png" href="../icons/icon-192.png">
<link rel="canonical" href="{SITE}/line/{esc(lid)}.html">
<meta property="og:type" content="article">
<meta property="og:site_name" content="몇분컷">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{SITE}/line/{esc(lid)}.html">
<meta property="og:image" content="{SITE}/image/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="{esc(color)}">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
<style>{STYLE}</style>
<!-- 방문 통계: Umami(쿠키 없음, 실제 사이트에서만 셈 — data-domains). 자료 페이지 '방문 통계' 참고 -->
<script defer src="https://cloud.umami.is/script.js" data-website-id="090a0561-5e07-4582-8c99-095ddf26e6cd" data-domains="mincut.pages.dev" data-exclude-hash="true" data-exclude-search="true"></script>
</head>
<body>
<header><div class="wrap"><a class="logo" href="../"><i></i>몇분컷</a>
<nav>수도권 전철 노선도</nav></div></header>
<main class="wrap">
<nav aria-label="위치" style="font-size:12px;color:var(--muted);margin-top:18px">
<a href="../" style="text-decoration:none">홈</a> › {esc(cat)} › {esc(p["name_ko"])}</nav>
<h1>{esc(p["name_ko"])} 노선도</h1>
<p class="lede">{esc(desc)}</p>
<ul class="stats">
{stat_st}
<li><b>{km:.1f}km</b>노선 연장{"*" if p.get("length_note") else ""}</li>
<li><b>{esc(cat)}</b>구분</li>
<li><b>{esc(status)}</b>상태</li>
</ul>
{('<p style="font-size:13px;color:var(--muted);margin:6px 0 0">* 노선 연장은 지도에 그린 선을 잰 값입니다. ' + esc(p["length_note"]) + '</p>') if p.get("length_note") else ""}{plan_html}<h2>{esc(p["name_ko"])} {h2_st}</h2>
<ol class="st">
{station_rows}
</ol>
<h2>환승 노선</h2>
<ul class="rel">
{rel_html}
</ul>
<a class="cta" href="../?line={esc(lid)}">지도에서 {esc(p["name_ko"])} 보기 →</a>
<p class="note">노선·역 데이터는 OSM(ODbL)·국가철도공단 역위치 자료로 확인했습니다. 개통 전 노선의 역명은 계획 발표 기준(확정 아님). 출구 좌표 © OpenStreetMap contributors (ODbL) · 지도 © OpenStreetMap · OpenFreeMap · <a href="../data.html">데이터 출처</a><br>
© 2026 플라자랩스 — 무단 복제·재배포 금지 · <a href="../data.html#copyright">저작권 안내</a><br>
표시된 연장은 선형 데이터 기준이며 실제 영업거리와 다를 수 있습니다.</p>
</main>
</body>
</html>
"""
        fn = os.path.join(OUT, lid + ".html")
        with open(fn, "w", encoding="utf-8") as fp:
            fp.write(doc)
        made.append((lid, p["name_ko"], len(seq), km))

    # sitemap
    # 메인·순위표·게시판·자료 페이지도 사이트맵에 (2026-11-13 — 예전엔 손으로 넣어 다시 만들면 빠졌다)
    urls = [f"{SITE}/", f"{SITE}/rank.html", f"{SITE}/gtx.html", f"{SITE}/home.html", f"{SITE}/board.html", f"{SITE}/data.html"] + [f"{SITE}/line/{lid}.html" for lid, *_ in made]
    sm = ['<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u in urls:
        # 지금 사이트맵과 같은 우선순위 (메인 1.0 · 순위표 0.9 · 게시판 0.6 · 자료 0.5 · 노선 0.8)
        pri = {f"{SITE}/": "1.0", f"{SITE}/rank.html": "0.9", f"{SITE}/gtx.html": "0.9", f"{SITE}/home.html": "0.9", f"{SITE}/board.html": "0.6", f"{SITE}/data.html": "0.5"}.get(u, "0.8")
        sm.append(f"  <url><loc>{u}</loc><lastmod>{TODAY}</lastmod><priority>{pri}</priority></url>")
    sm.append("</urlset>")
    open(os.path.join(HERE, "sitemap.xml"), "w", encoding="utf-8").write("\n".join(sm))

    open(os.path.join(HERE, "robots.txt"), "w", encoding="utf-8").write(
        "User-agent: *\nAllow: /\n\nSitemap: " + SITE + "/sitemap.xml\n")

    print(f"생성 완료: {len(made)}개 노선 페이지 + sitemap({len(urls)} URL)")
    for lid, name, n, km in made[:10]:
        print(f"  - {name}: {n}역 {km:.1f}km")


if __name__ == "__main__":
    main()
