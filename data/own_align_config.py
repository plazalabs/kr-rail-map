#!/usr/bin/env python3
"""독자 선형 설정 — 우리 선형을 만드는 데 쓰는 표.

여기 적힌 것은 모두 '사실'(어느 역 다음에 어느 역이 오는가)과 공개 발표(계획 노선의 경유지)다.
선 모양은 이 표가 아니라 build_own_alignments.py 가 만든다:
  - 선로가 있는 구간: OpenStreetMap(ODbL) 선로를 따라간다.
  - 선로가 아직 없는 구간(계획·구상): 역과 역을 부드럽게 이은 '개략선'을 직접 그린다.

형식
----
LINES[노선 id] = {
  "mode":
      track  : 역 순서대로 OSM 선로를 따라간다. 길이 없으면 실패로 보고(직선으로 메우지 않는다).
      named  : OSM 선로 가운데 이름이 names 인 것을 모아 잇는다 (공사 중 노선·역이 없는 화물선).
      sketch : 선로를 찾지 않는다. 역을 부드럽게 이은 개략선.
  "parts": [ [역 이름, ...], ... ]   # track·sketch. 조각 = 지도에 그리는 선 하나.
  "allow": track 에서 쓸 OSM railway 값 (기본: 운행 선로)
  "names", "name_railway", "km": named 에서 쓸 선로 이름 · railway 값 · 기대 길이(±15% 밖이면 실패)
  "closed": sketch 에서 마지막 역을 첫 역에 잇는다 (순환선)
}
"""

OPEN_RAIL = ("rail", "subway", "light_rail", "monorail", "tram")
RAIL = ("rail",)
BUILDING = ("construction",)

LINES = {
    # ── 운행 중: OSM 선로 ───────────────────────────────────────────────────
    "great-train-express-line-a": {
        "mode": "track",
        "note": "운정중앙~서울역 · 수서~동탄 두 구간이 따로 운행 중 (서울역~수서는 미개통)",
        "parts": [
            ["운정중앙", "킨텍스", "대곡", "연신내", "서울"],
            ["수서", "성남", "구성", "동탄"],
        ],
    },
    "yeongdong-line": {
        "mode": "track", "allow": RAIL,
        "parts": [
            ["영주", "봉화", "춘양", "임기", "현동", "분천", "양원", "승부", "석포", "철암",
             "동백산", "도계", "신기", "동해", "묵호", "정동진", "강릉"],
            ["묵호", "묵호항"],
        ],
    },
    "taebaek-line": {
        # 송학은 OSM 역 위치가 지금 선로에서 1.5km 떨어져 있어(이설 전 자리로 보임) 경유점으로 쓰지 않는다.
        "mode": "track", "allow": RAIL,
        "parts": [
            ["제천", "입석리", "쌍룡", "연당", "청령포", "영월역", "탄부", "연하", "석항",
             "예미", "조동", "자미원", "민둥산", "사북", "고한", "추전", "태백", "문곡", "동백산"],
            ["예미", "함백", "조동"],
        ],
    },
    "donghae-line": {
        "mode": "track", "allow": RAIL,
        "parts": [
            ["부전", "거제해맞이", "거제", "교대", "동래", "안락", "부산원동", "재송", "센텀", "벡스코",
             "신해운대", "송정", "오시리아", "기장", "일광", "좌천", "월내", "서생", "남창", "망양",
             "덕하", "개운포", "태화강", "북울산", "경주", "서경주", "안강", "포항", "월포", "장사",
             "강구", "영덕", "영해", "고래불", "후포", "평해", "기성", "매화", "울진", "죽변",
             "흥부", "옥원", "임원", "근덕", "삼척", "삼척해변", "추암", "동해"],
        ],
    },
    "mokpo-boseong-line": {
        "mode": "track", "allow": RAIL,
        "parts": [["임성리", "영암", "해남", "강진", "전남장흥", "장동", "신보성"]],
    },
    "gunsan-cargo-line": {
        "mode": "named", "names": ["군산항선"], "name_railway": RAIL,
        "note": "화물 전용선 (대야~군산항)",
    },
    "janghang-cargo-line": {
        "mode": "named", "names": ["장항화물선"], "name_railway": RAIL,
        "note": "화물 전용선",
    },

    "gyeongwon-line": {
        # 우리 자료에서 경원선 소속 역은 5곳뿐이라, 수도권 전철 1호선과 함께 쓰는 구간은 경유역을 빌려 온다.
        "mode": "track", "allow": RAIL, "borrow": True,
        "parts": [["용산", "이촌", "서빙고", "한남", "옥수", "응봉", "왕십리", "청량리", "회기", "광운대", "창동", "도봉산",
                   "의정부", "양주", "덕정", "동두천", "소요산", "전곡", "연천", "신망리", "대광리", "신탄리", "백마고지"]],
    },
    "samcheok-line": {
        "mode": "track", "allow": RAIL, "borrow": True,
        "parts": [["동해", "추암", "삼척해변", "삼척"]],
    },
    "jichuk-depot-line": {"mode": "track", "note": "차량기지 연결선",
                          "parts": [[[126.91884, 37.63686], [126.90548, 37.6518]]]},
    # 역이 없는 짧은 연결선 — 양 끝 분기점 사이를 OSM 선로로 잇는다.
    "okseo-triangular-junction": {"mode": "track", "allow": RAIL,
                                  "parts": [[[126.60778, 36.30833], [126.60363, 36.30144]]]},
    "seoul-metro-line-4-nowon-chang-dong-line": {"mode": "track",
                                                 "parts": [[[127.06133, 37.65587], [127.05521, 37.65763]]]},
    "seoul-metro-line-4-chang-dong-depot-line": {"mode": "track",
                                                 "parts": [[[127.05521, 37.65763], [127.04977, 37.6537]]]},
    "posco-pohang-jecheol-line": {"mode": "track", "allow": RAIL,
                                  "parts": [[[129.3776, 35.99785], [129.41776, 36.03312]]]},

    # ── 미개통이지만 선로(공사 중 포함)가 OSM 에 있는 것 ─────────────────────
    "gtx-a-seoul-suseo": {
        "mode": "named", "names": ["수도권광역급행철도에이선"], "name_railway": BUILDING, "km": 13.7,
        "attach": ["서울", "삼성", "수서"],
        "note": "미개통 — 삼성역 구간 보강 문제로 2027년 상반기 무정차 통과 전망 (국토교통부 2026-11-03). 삼성역 정차는 2028년 10월 목표보다 늦어짐(새 날짜 미정). '개통 후' 길찾기는 삼성 정차(서울역~삼성 6분·삼성~수서 3분)와 GTX-C 같은 승강장 평면환승 기준",
    },
    "gtx-a-pyeongtaek": {
        "mode": "track", "allow": RAIL,
        "note": "계획 — 수서평택고속선 선로를 함께 쓰는 연장안. 설계 단계(2028년 착공 구상), 개통 시기 미확정",
        "parts": [["동탄", "평택지제"]],
    },
    "dongbuk-line": {
        "mode": "named", "names": ["동북선", "서울 경전철 동북선"], "name_railway": BUILDING, "km": 13.4,
        "note": "서울 경전철 동북선 (공사 중)",
    },
    # 수도권 공사 중 노선 (2026-12-04, data/add_capital_construction.js). 상·하행이 양 끝에서 이어진 고리는 split_far 로 반만.
    "sinansan-line": {
        "mode": "named", "names": ["신안산선"], "name_railway": BUILDING, "km": 32.0, "split_far": True, "longest_only": True,
    },
    "seoul-subway-line-9-phase4": {
        "mode": "named", "names": ["9호선"], "name_railway": BUILDING, "km": 4.5, "split_far": True,
        "attach": ["중앙보훈병원"],
    },
    "wolgot-pangyo-line": {
        "mode": "named", "names": ["경강선"], "name_railway": BUILDING, "km": 39.8, "split_far": True,
        "bbox": [126.6, 37.2, 127.2, 37.5], "attach": ["판교"],
    },
    "indeogwon-dongtan-line": {
        "mode": "named", "names": ["동탄인덕원선"], "name_railway": BUILDING, "km": 38.3, "split_far": True,
    },
    "shinbundang-line-homaesil": {
        "mode": "named", "names": ["신분당선"], "name_railway": BUILDING, "km": 9.9, "split_far": True,
        "attach": ["광교중앙"],
    },
    "daejang-hongdae-line": {
        "mode": "named", "names": ["대장홍대선"], "name_railway": BUILDING, "km": 20.1, "split_far": True,
    },
    "seoul-subway-line-7-cheongna": {
        "mode": "named", "names": ["서울 지하철 7호선"], "name_railway": BUILDING, "km": 10.8, "split_far": True,
        "attach": ["석남"],
    },
    "dobongsan-okjeong-line": {
        "mode": "named", "names": ["도봉산옥정선", "서울 지하철 7호선 도봉산옥정선"], "name_railway": BUILDING, "km": 13.0,
        "split_far": True, "longest_only": True, "attach": ["장암"],
    },
    "okjeong-pocheon-line": {
        "mode": "named", "names": ["옥정포천선"], "name_railway": BUILDING, "km": 16.9, "split_far": True,
    },
    "wirye-line": {
        "mode": "named", "names": ["위례선", "위례선 지선"], "name_railway": ("tram", "construction"), "km": 5.4,
        "split_far": True,
    },
    # 수도권 공사 중 남은 4노선 (data/add_capital_construction.js)
    # 우이신설선 방학 연장: OSM 에 공사 중 선로 없음 → 회장 결정(12-05 A안) 개략선, 실제 선로 아님 표기
    "ui-sinseol-bangak": {
        "mode": "sketch", "parts": [["솔밭공원", "방학"]],
    },
    # 인천발·수원발 KTX 직결: 운행 선로(track) + 공사 중 연결선(extra_named) 두 조각 (2026-12-05)
    "incheon-ktx-link": {
        "mode": "track", "allow": RAIL, "parts": [["송도", "초지", "어천"]],
        "extra_named": {"names": ["화성고속연결선"], "name_railway": BUILDING, "km": 3.19, "split_far": True},
    },
    "suwon-ktx-link": {
        "mode": "track", "allow": RAIL, "borrow": True, "parts": [["수원", "서정리"]],
        # 수원시 사업 연장 L=9.99km 는 상·하행 갈래를 합친 값으로 보임 — OSM 조각 합 8.7km, 서정리 0.35km~평택지제 0.16km 를 한 줄로 이으면 4.3km
        "extra_named": {"names": ["평택고속연결선"], "name_railway": BUILDING, "km": 4.3, "split_far": True},
    },
    "yeoju-wonju-line": {
        "mode": "named", "names": ["경강선"], "name_railway": BUILDING, "km": 22.2, "split_far": True,
        "bbox": [127.55, 37.22, 127.90, 37.40], "attach": ["여주", "서원주"],
    },
    "daegusaneop-line": {
        "mode": "named", "names": ["대구산업선"], "name_railway": BUILDING, "km": 36.4,
        "note": "서대구~대구국가산단 36.4km (공사 중)",
    },
    "gwangju-metro-line-2-inner-circle-line": {
        "mode": "named", "names": ["광주 도시철도 2호선"], "name_railway": BUILDING,
        "note": "순환선 (공사 중)",
    },
    "daejeon-metro-line-2": {
        "mode": "named", "name_railway": BUILDING,
        "names": ["대전 도시철도 2호선", "대전 도시철도 2호선 연축지선", "대전 도시철도 2호선 진잠지선"],
        "note": "트램, 2024-12-11 착공 (공사 중)",
    },

    # ── 계획·구상: 역을 이은 개략선 (자체 작성) ─────────────────────────────
    "gtx-d": {
        "mode": "sketch",
        "note": "제5차 국가철도망 구축계획(안) 신규 반영 (2026-12-04 공청회, 최종 고시 예정) · 세부 경유지는 2024년 구상안 기준, 최종 고시 후 확정 — 노선·역 변경 가능. 색상 임시(공식 미정)",
        "parts": [
            ["인천공항2터미널", "인천공항1터미널", "영종국제도시", "청라국제업무단지", "가정", "작전", "대장",
             "부천종합운동장", "광명시흥", "가산디지털단지", "신림", "사당", "강남", "삼성"],
            ["장기", "신검단중앙", "계양", "대장"],
            ["삼성", "수서", "모란", "경기광주", "곤지암", "이천", "부발", "여주", "서원주", "원주"],
            ["삼성", "잠실", "강동", "교산", "팔당"],
        ],
    },
    "gtx-e": {
        "mode": "sketch",
        "note": "제5차 국가철도망 구축계획(안) 신규 반영 (2026-12-04 공청회, 최종 고시 예정) · 세부 경유지는 2024년 구상안 기준, 최종 고시 후 확정 — 노선·역 변경 가능. 색상 임시(공식 미정)",
        "parts": [
            ["인천공항2터미널", "인천공항1터미널", "공항화물청사", "영종국제도시", "청라국제업무단지", "가정", "작전",
             "대장", "등촌", "디지털미디어시티", "연신내", "평창", "신정릉", "광운대", "신내", "구리", "일패", "덕소"],
        ],
    },
    "gtx-f": {
        "mode": "sketch", "closed": True,
        "note": "제5차 국가철도망 구축계획(안) 신규 반영 (2026-12-04 공청회, 최종 고시 예정, 수도권 순환) · 세부 경유지는 2024년 구상안 기준, 최종 고시 후 확정 — 노선·역 변경 가능. 색상 임시(공식 미정)",
        "parts": [
            ["교산", "덕소", "일패", "왕숙", "풍양", "탑석", "의정부", "장흥", "대곡", "김포공항",
             "부천종합운동장", "신천", "시흥시청", "초지", "야목", "오목천", "수원", "기흥", "정자", "모란", "복정"],
        ],
    },
    "gtx-g": {
        "mode": "sketch",
        "note": "경기도 제안 (GTX 플러스, 2024) — 정부 계획 미반영, 노선·역 변경 가능. 색상 임시(공식 미정)",
        "parts": [["송우", "동의정부", "별내", "구리", "건대입구", "논현", "사당", "광명", "신천", "숭의"]],
    },
    "gtx-h": {
        "mode": "sketch",
        "note": "경기도 제안 (GTX 플러스, 2024) — 정부 계획 미반영, 노선·역 변경 가능. 색상 임시(공식 미정)",
        "parts": [["문산", "금촌", "조리", "삼송", "연신내", "동대문역사문화공원", "건대입구", "잠실", "위례역사공원"]],
    },
    "dongbu-line": {
        "mode": "sketch",
        "note": "서울 경전철 동부선 (구상) — 노선·역 미확정",
        "parts": [["4.19민주묘지", "광산사거리", "강북구청사거리", "번동사거리", "시립어린이전문병원", "강북구보건소",
                   "월계2교", "광운대학교", "장위뉴타운", "석관중학교", "신이문", "장한평", "성수", "청담", "종합운동장"]],
    },
}

# 계획 노선의 새 역 — 위치가 정해지지 않았으므로 '이름이 가리키는 곳'(OpenStreetMap 지명·시설)에 둔다.
PLANNED_STATION_COORDS = {
    "청학": ([126.66942, 37.42535], "청학사거리 (인천시 발표 위치)"),
    "왕숙": ([127.16128, 37.65422], "진건읍 진관리 556 일원, 경춘선 선로 위 (퇴계원 1.7km·사릉 1.6km, 자리 추정 — v390)"),
    "영종국제도시": ([126.55152, 37.48828], "영종하늘도시"),
    "청라국제업무단지": ([126.62493, 37.532987], "7호선 청라 연장 005역 자리(추정, v383)"),
    "대장": ([126.772131, 37.537795], "대장홍대선 대장역 자리(추정, v383)"),
    "광명시흥": ([126.85408, 37.43074], "광명 학온동"),
    "교산": ([127.20301, 37.52453], "하남 교산동"),
    "평창": ([126.96942, 37.60649], "평창동주민센터"),
    "신정릉": ([127.01336, 37.60283], "우이신설선 정릉역"),
    "일패": ([127.18346, 37.62120], "남양주 일패동"),
    "풍양": ([127.16360, 37.70366], "남양주 진접읍 내각리"),
    "송우": ([127.13886, 37.82318], "포천 소흘읍 행정복지센터(송우리)"),
    "동의정부": ([127.10619, 37.74519], "의정부 민락동"),
    "조리": ([126.81332, 37.74829], "파주 조리읍 봉일천"),
    "위례역사공원": ([127.14186, 37.47303], "위례중앙광장"),
}
