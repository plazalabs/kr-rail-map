"""출퇴근 배차 간격 → data/headways.json (2026-11-12)

공식 원자료 (둘 다 로그인 없이 받음, 원본은 저장소에 넣지 않는다 — 크다):
  1) 서울교통공사_서울 도시철도 열차운행시각표_20260901 (공공데이터포털 15098251, CSV)
     — 1~9호선 전 역 (코레일 구간 포함) 열차별 도착·출발 시각
  2) 레일포털 '전체_도시철도운행정보_20260630' (data.kric.go.kr id=900, XLSX, 데이터 기준일 2026-05-31)
     — 코레일 광역전철·민자·경전철·지방 도시철도 열차별 시각 (일부 운영사는 운행간격 글)
계산: 평일 07:00~09:00(출근) 각 역에서 방향별로 떠나는 열차 수 → 배차 = 120분 ÷ 열차 수,
      두 방향 중 촘촘한 쪽. 역마다 따로 남기고, 노선 값은 역 중앙값.
      에버라인은 평일 자료가 '운영시간 17:00~20:00 운행간격 4분'(퇴근) 글뿐이라 4분,
      인천 2호선은 '운행시격 2분30초~10분' 글뿐이라 가장 짧은 2.5분(출퇴근)으로 읽는다.
GTX: GTX-A 운정중앙~서울역 출퇴근 6.25분(국토교통부, 2025-03-01 시행), 수서~동탄 17분(언론 보도).
     개통 전 GTX-B·C 등은 공식 출퇴근 배차가 아직 없어 GTX-A 운정중앙~서울역과 같게 둔다(추정 — 표에 src 'estimate').

실행: python data/build_headways.py <서울교통공사 CSV> <hw_kric.json(레일포털에서 뽑은 역별 값)>
      (hw_kric.json 은 레일포털 XLSX 를 읽어 만든 중간 결과 — 만드는 스크립트는 docs 주석 참고)
"""
import csv, io, json, os, statistics, sys, collections

sys.stdout.reconfigure(encoding='utf-8')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

SM_LINES = {'1': 'seoul-metropolitan-subway-line-1', '2': 'seoul-subway-line-2', '3': 'seoul-metro-line-3',
            '4': 'seoul-metropolitan-subway-line-4', '5': 'seoul-subway-line-5', '6': 'seoul-subway-line-6',
            '7': 'seoul-subway-line-7', '8': 'seoul-subway-line-8', '9': 'seoul-subway-line-9'}
KRIC_LINES = {
    '경강선': 'seoul-metropolitan-subway-gyeonggang-line', '경의중앙선': 'gyeongui-jungang-line',
    '경춘선': 'seoul-metropolitan-subway-gyeongchun-line', '수인분당선': 'suin-bundang-line',
    '서해선': 'seoul-metropolitan-subway-seohae-line', '신분당선': 'seoul-metropolitan-subway-shinbundang-line',
    '인천국제공항선': 'arex', '수도권 경량도시철도 신림선': 'sillim-line', '수도권 경량도시철도 우이신설선': 'ui-sinseol-line',
    '김포골드라인': 'gimpo-goldline', '의정부': 'uijeongbu-lrt', '인천지하철 1호선': 'incheon-subway-line-1',
    '동해선': 'donghae-line', '대구도시철도 1호선': 'daegu-metro-line-1', '대구도시철도 2호선': 'daegu-metro-line-2',
    '대구도시철도 3호선': 'daegu-metro-line-3', '대전 도시철도 1호선': 'daejeon-metro-line-1',
    '부산 도시철도 1호선': 'busan-metro-line-1', '부산 도시철도 2호선': 'busan-metro-line-2-green-line',
    '부산 도시철도 3호선': 'busan-metro-line-3-brown-line', '부산 도시철도 4호선': 'busan-metro-line-4-blue-line',
    '부산김해경전철': 'busan-gimhae-light-rail-transit', '광주1호선': 'gwangju-metro-line-1-pyeongdong-nokdong',
}
# 시간대 (정반합 8차 A5, 2026-11-15): HW_BAND=off 이면 평시(평일 10~16시) → data/headways-off.json. 기본은 출근(07~09시) → headways.json
BAND = os.environ.get('HW_BAND', 'peak')
T0, T1 = (600, 960) if BAND == 'off' else (420, 540)
WIN = T1 - T0
BAND_TXT = '평일 10~16시' if BAND == 'off' else '평일 07~09시'
SRC_SM = '서울교통공사 열차운행시각표 2026-09-01 (공공데이터포털 15098251), ' + BAND_TXT + ' 출발 횟수로 계산'
SRC_KRIC = '레일포털 전체 도시철도운행정보 (data.kric.go.kr id=900, 데이터 기준 2026-05-31), ' + BAND_TXT + ' 출발 횟수로 계산'


def norm(n):
    n = n.strip()
    if n.endswith('역') and len(n) > 2:
        n = n[:-1]
    return n


def eff_headway(ts, n):
    """불규칙 배차 (11-15): 아무 때나 닿는 사람의 평균 기다림 = Σ간격² ÷ (2·Σ간격) → 환산 배차 = Σ간격² ÷ Σ간격.
    고르게 오면 120/n 과 같고, 몰려 오면 커진다. 1대면 120, 0대면 999"""
    if not n:
        return 999
    if n == 1 or len(ts) < 2:
        return WIN / n
    ts = sorted(ts)
    g = [b - a for a, b in zip(ts, ts[1:]) if b > a]
    if not g:
        return WIN / n
    return max(WIN / n, sum(x * x for x in g) / sum(g))


def seoul_metro(path):
    """(역별 촘촘한 쪽, 방향별 '역>다음역') — 열차코드마다 시각 순으로 늘어놓아 다음 역을 안다 (2026-11-15).
    출근 시간 1대뿐인 역도 남긴다(120분), 낮엔 서는데 출근 시간 0대면 999."""
    raw = open(path, 'rb').read()
    try:
        text = raw.decode('utf-8')
    except UnicodeDecodeError:
        text = raw.decode('cp949')
    trains = collections.defaultdict(list)
    for r in csv.DictReader(io.StringIO(text)):
        if r['주중주말'] != 'DAY':
            continue
        t = r['열차출발시간'] or r['열차도착시간']
        if not t:
            continue
        m = int(t[:2]) * 60 + int(t[3:5])
        if m < 180: m += 1440   # 자정 넘은 열차
        trains[(r['호선'], r['열차코드'], r['방향'], r['출발역'], r['도착역'], r['급행여부'])].append((m, norm(r['역사명']), bool(r['열차출발시간'])))
    cnt = collections.Counter(); day = collections.Counter(); deps = collections.defaultdict(list)
    exp_cnt = collections.Counter(); exp_day = collections.Counter(); exp_deps = collections.defaultdict(list)   # 급행: (호선, 역, 방향) — 일반 열차의 다음 역 쪽에도 센다
    local_next = collections.defaultdict(collections.Counter)          # (호선, 역, 방향) → 일반 열차 다음 역
    for (ln, tno, d, a, b, ex), seq in trains.items():
        seq.sort()
        for i, (m, st, dep) in enumerate(seq[:-1]):
            nxt = seq[i + 1][1]
            if nxt == st:
                continue
            day[(ln, st, nxt)] += 1
            if T0 <= m < T1:
                cnt[(ln, st, nxt)] += 1
                deps[(ln, st, nxt)].append(m)
            if ex not in ('', '0'):
                exp_day[(ln, st, d, nxt)] += 1
                if T0 <= m < T1:
                    exp_cnt[(ln, st, d, nxt)] += 1
                    exp_deps[(ln, st, d, nxt)].append(m)
            else:
                local_next[(ln, st, d)][nxt] += 1
    # 급행은 일반 열차가 서는 다음 역을 지나쳐 같은 방향으로 간다 → 그 방향(일반 열차 다음 역) 배차에도 더한다.
    # 단 9호선(seoul-subway-line-9)은 js/route.js EXPRESS('line9-express') 로 급행을 따로 다루므로 일반 배차에 더하지 않는다 (A4).
    for (ln, st, d, enxt), n in exp_day.items():
        if SM_LINES.get(ln) == 'seoul-subway-line-9':
            continue
        for nxt in local_next.get((ln, st, d), {}):
            if nxt != enxt:   # 급행이 그 역에 서면 이미 셌다
                cnt[(ln, st, nxt)] += exp_cnt.get((ln, st, d, enxt), 0)
                deps[(ln, st, nxt)].extend(exp_deps.get((ln, st, d, enxt), []))
    per = collections.defaultdict(dict); dirs = collections.defaultdict(dict)
    for (ln, st, nxt), nd in day.items():
        n = cnt.get((ln, st, nxt), 0)
        hw = eff_headway(deps.get((ln, st, nxt), []), n)
        dirs[ln][st + '>' + nxt] = hw
        if n:
            per[ln][st] = min(per[ln].get(st, 999), hw)
    return per, dirs


# 레일포털 역 이름은 줄임말이 많다 ('경광주', '평내호', '디엠시', '1양원') — 우리 역 이름에 맞춘다
ALIAS = {'디엠시': '디지털미디어시티', '경광주': '경기광주', '세종릉': '세종대왕릉', '도예촌': '신둔도예촌', '항공대': '한국항공대',
         '홍대입': '홍대입구', '효창공': '효창공원앞', '강남구': '강남구청', '수원시': '수원시청', '매탄권': '매탄권선',
         '평내호': '평내호평', '총신대입구': '총신대입구(이수)'}


def match_names(sts, ours):
    out = {}
    for k, v in sts.items():
        k2 = k.lstrip('0123456789').strip()
        cands = []
        if k2 in ours: cands = [k2]
        elif ALIAS.get(k2) in ours: cands = [ALIAS[k2]]
        else:
            cands = [o for o in ours if len(k2) >= 2 and o.startswith(k2)]
        if len(cands) == 1:
            out[cands[0]] = min(out.get(cands[0], 999), v)
    return out


def match_dir(dirs, ours):
    """'역>다음역' 두 이름을 우리 역 이름으로. 못 맞추면 버린다"""
    def one(k):
        m = match_names({k: 0}, ours)
        return next(iter(m)) if m else None
    out = {}
    for k, v in dirs.items():
        a, b = k.split('>', 1)
        a2, b2 = one(norm(a)), one(norm(b))
        if a2 and b2 and a2 != b2:
            key = a2 + '>' + b2
            out[key] = round(min(out.get(key, 9999), v), 2)
    return out


def main():
    stations = json.load(open(os.path.join(ROOT, 'data', 'stations.geojson'), encoding='utf-8'))['features']
    ours_of = collections.defaultdict(set)
    for f in stations:
        for l in f['properties'].get('lines') or []:
            ours_of[l].add(f['properties']['name_ko'])
    sm, sm_dir = seoul_metro(sys.argv[1])
    kric = json.load(open(sys.argv[2], encoding='utf-8'))
    lines = {}
    for no, lid in SM_LINES.items():
        sts = {k: round(v, 2) for k, v in match_names(sm.get(no, {}), ours_of[lid]).items()}
        if not sts:
            continue
        lines[lid] = {'min': round(statistics.median(sts.values()), 2), 'src': 'official', 'source': SRC_SM, 'stations': sts,
                      'dir': match_dir(sm_dir.get(no, {}), ours_of[lid])}
    for name, lid in KRIC_LINES.items():
        k = kric.get(name)
        if not k:
            continue
        sts = match_names({norm(s): v for s, v in k['stations'].items()}, ours_of[lid])
        kd = {'>'.join(norm(x) for x in kk.split('>', 1)): v for kk, v in k.get('dir', {}).items()}
        lines[lid] = {'min': k['median'], 'src': 'official', 'source': SRC_KRIC, 'stations': sts,
                      'dir': match_dir(kd, ours_of[lid])}
        if lid == 'gyeongui-jungang-line':
            # 경의선 서울역 방면(지도에선 다른 노선 id) — 예전엔 이 노선 역(서울·신촌)이 이름 맞추기에서 빠져 배차가 없었다 (11-15, 리뷰 2-1)
            gs = 'gyeongui-line-seoul'
            gst = match_names({norm(s): v for s, v in k['stations'].items()}, ours_of[gs])
            gdir = match_dir(kd, ours_of[gs])
            if gst or gdir:
                v = sorted(gst.values()) or [k['median']]
                lines[gs] = {'min': round(statistics.median(v), 2), 'src': 'official', 'source': SRC_KRIC, 'stations': gst, 'dir': gdir}
    lines['yongin-light-rail-transit'] = {'min': 4, 'src': 'official', 'source': "레일포털 전체 도시철도운행정보 — 에버라인 평일 '운영시간 17:00~20:00 운행간격 4분' (퇴근)"}
    lines['incheon-subway-line-2'] = {'min': 2.5, 'src': 'official', 'source': "레일포털 전체 도시철도운행정보 — 인천 2호선 평일 '운행시격 2분30초~10분' 중 가장 짧은 값(출퇴근)"}
    gtx_a = "국토교통부: GTX-A 운정중앙~서울역 출퇴근 배차 10분 → 6.25분 (2025-03-01 시행)"
    lines['great-train-express-line-a'] = {'min': 6.25, 'src': 'official', 'source': gtx_a,
                                           'south_min': 17, 'south_source': 'GTX-A 수서~동탄 출퇴근 17분 (언론 보도)', 'south_stations': ['수서', '성남', '구성', '동탄']}
    est = 'GTX-A 운정중앙~서울역 출퇴근 6.25분과 같게 (개통 전 — 공식 출퇴근 배차 없음, 추정)'
    for lid in ['gtx-a-seoul-suseo', 'gtx-a-changneung', 'gtx-b', 'gtx-c', 'gtx-d', 'gtx-e', 'gtx-f', 'gtx-g', 'gtx-h']:
        lines[lid] = {'min': 6.25, 'src': 'estimate', 'source': est}
    for lid, why in [('gtx-a-pyeongtaek', '연장 구간 — 본선 열차의 절반으로 가정 (추정)'), ('gtx-c-sangnoksu', '4호선 선로를 같이 씀 — 본선 열차의 절반으로 가정 (추정)')]:
        lines[lid] = {'min': 12.5, 'src': 'estimate', 'source': why}
    for lid in ['dongbu-line', 'daejeon-metro-line-2', 'gwangju-metro-line-2-inner-circle-line', 'daegusaneop-line']:
        lines[lid] = {'min': 5, 'src': 'estimate', 'source': '개통 전 — 공식 배차 없음 (추정)'}
    # 개통 전이지만 발표된 운행 계획이 있는 노선 (2026-12-24) — (출퇴근, 평시, 출처)
    for lid, (pk, off, why) in {'dongbuk-line': (3, 5, '개통 전 계획값 — 서울시 2019-09-27: 출퇴근 2분 30초~3분, 평시 3분 30초~5분 (긴 쪽)'), 'wirye-line': (7.5, 12.5, '개통 전 계획값 — 서울교통공사 업무보고(한국경제 2025-06-27): 출퇴근 5~10분, 그 외 10~15분 (가운데)')}.items():
        lines[lid] = {'min': off if BAND == 'off' else pk, 'src': 'estimate', 'source': why}
    doc = {
        'schema': 'kr-rail-map/headways/3', 'updated': '2026-11-15',
        'band': BAND,
        'basis': ('평시(평일 10~16시)' if BAND == 'off' else '출퇴근(평일 07~09시)') + ' 배차 간격(분). 운영기관 공식 시간표 기준, 개통 전 노선은 추정. dir = 방향별(역>다음역) 환산 배차(불규칙하면 Σ간격²÷Σ간격 — 평균 기다림의 2배), 999 = 그 시간대 열차 없음.',
        'default': {'urban': 5, 'metro': 5, 'conventional': 30, 'ktx': 0},
        'lines': lines,
    }
    if BAND == 'off':
        # 평시 공식 값이 없는 손 입력 노선(에버라인·인천 2호선 글, GTX 발표)은 출퇴근 값을 그대로 쓰되 '추정'으로 표시
        for lid, v in lines.items():
            if v['src'] == 'official' and not v.get('stations') and not v.get('dir'):
                v['src'] = 'estimate'; v['source'] = v['source'] + ' — 평시 공식 값 없음, 출퇴근 값 그대로 (추정)'
        # GTX-A 운정중앙~서울역: 2025-03 증편은 출퇴근만 10분 → 6.25분 (국토교통부 2025-02-28 발표, 뉴시스 보도) — 평시는 10분 그대로
        lines['great-train-express-line-a'].update({'min': 10, 'src': 'official',
            'source': '국토교통부 2025-02-28 발표: 출퇴근 배차만 10분→6.25분, 평시는 개통 때 10분 그대로 (뉴시스 NISX20250228_0003083102)',
            'south_source': 'GTX-A 수서~동탄 평시 공식 값 없음 — 출퇴근 17분 그대로 (추정)'})
        for lid in ['gtx-a-seoul-suseo', 'gtx-a-changneung', 'gtx-b', 'gtx-c', 'gtx-d', 'gtx-e', 'gtx-f', 'gtx-g', 'gtx-h']:
            lines[lid].update({'min': 10, 'source': 'GTX-A 운정중앙~서울역 평시 10분과 같게 (개통 전 — 공식 배차 없음, 추정)'})
    out = os.path.join(ROOT, 'data', 'headways-off.json' if BAND == 'off' else 'headways.json')
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    off = sum(1 for v in lines.values() if v['src'] == 'official')
    print(os.path.basename(out), len(lines), '노선 (공식', off, ', 개통 전 추정', len(lines) - off, ')', round(os.path.getsize(out) / 1024), 'KB')
    for lid in ['seoul-subway-line-2', 'seoul-metropolitan-subway-line-1', 'gyeongui-jungang-line', 'seoul-metropolitan-subway-gyeongchun-line', 'arex']:
        print(' ', lid, lines[lid]['min'], '역', len(lines[lid].get('stations', {})))


if __name__ == '__main__':
    main()
