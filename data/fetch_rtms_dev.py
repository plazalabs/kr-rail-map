"""아파트 매매 실거래 **상세** 자료(RTMSDataSvcAptTradeDev)를 원본 그대로 받아 둔다 — 아파트 계보용.

기본 API 와 다른 점: 단지일련번호 aptSeq · 본번 bonbun · 부번 bubun · 법정동 umdCd 가 있다
(12-03 실호출: 2016-01 종로도 100% 채움). 거래유형·매도/매수자 구분은 2021-11 전엔 빈칸.

    python data/fetch_rtms_dev.py --seoul --from 201601 --to 202609
    python data/fetch_rtms_dev.py --lawd 11110 --from 202609 --to 202609

받은 달은 data/_rtms_dev/{lawd}_{YYYYMM}.json (원본 항목 그대로, gitignore) — 있으면 건너뜀(이어 받기).
하루 한도 초과면 멈추고, 다음 날 같은 명령으로 이어 받는다.
"""
import argparse
import json
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import fetch_rtms as F  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "_rtms_dev"
URL = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seoul", action="store_true", help="서울 25구")
    ap.add_argument("--lawd", help="시군구 코드 5자리(쉼표로 여러 개)")
    ap.add_argument("--from", dest="a", required=True)
    ap.add_argument("--to", dest="b", required=True)
    o = ap.parse_args()
    lawds = sorted(F.SGG.values()) if o.seoul else (o.lawd or "").split(",")
    lawds = [x.strip() for x in lawds if x.strip()]
    if not lawds:
        sys.exit("--seoul 또는 --lawd 필요")
    key = F.load_key()
    if not key:
        sys.exit("키 없음: DATA_GO_KR_KEY 또는 data/.secrets.json")
    F.url_of = lambda kind: URL          # fetch() 를 그대로 쓰고 주소만 상세 API 로
    OUT.mkdir(parents=True, exist_ok=True)
    yms = F.months(o.a, o.b)
    done = skip = n = fail = 0
    for lawd in lawds:
        for ym in yms:
            p = OUT / f"{lawd}_{ym}.json"
            if p.exists():
                skip += 1
                continue
            for t in range(3):               # 연결 끊김(10060 등)은 잠깐 쉬고 다시
                try:
                    items, total = F.fetch(lawd, ym, key)
                    break
                except F.QuotaExceeded:
                    raise
                except Exception as e:           # noqa: BLE001
                    print(f"{lawd} {ym} 다시 시도 {t + 1}: {e}", flush=True)
                    time.sleep(5 * (t + 1))
            else:
                fail += 1
                continue
            if len(items) < int(total or 0):
                sys.exit(f"{lawd} {ym}: {len(items)}/{total} 덜 받음 — 저장 안 함")
            p.write_text(json.dumps(items, ensure_ascii=False), "utf-8")
            done += 1
            n += len(items)
        print(f"{lawd} 끝 (받음 {done} · 건너뜀 {skip} · 거래 {n})", flush=True)
    print(f"DONE 받음 {done}달 · 건너뜀 {skip}달 · 실패 {fail}달 · 거래 {n}건")


if __name__ == "__main__":
    main()
