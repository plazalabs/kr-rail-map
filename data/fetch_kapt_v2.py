"""K-apt 단지 기본정보를 **원본 항목 그대로** 받아 둔다 — 아파트 계보의 지번 매칭용.

fetch_kapt.py --basis 는 세대수 몇 칸만 남긴다. 계보는 지번(kaptAddr)·도로명(doroJuso)·법정동(bjdCode)·
hoCnt·kaptdaCnt·kaptUsedate·codeAptNm·codeSaleNm 이 필요해서 따로 받는다.

    python data/fetch_kapt_v2.py --sido 11     # 서울 (list.json 의 sgg 앞 2자리)

결과 data/_kapt/basis_v2.json = {kaptCode: 원본 항목} (gitignore, 이어 받기 — 있는 코드는 건너뜀, 200건마다 저장)
"""
import argparse
import json
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import fetch_kapt as K  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "_kapt" / "basis_v2.json"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sido", default="11")
    o = ap.parse_args()
    key = K.load_key()
    if not key:
        sys.exit("키 없음")
    bp = K.load_endpoints()["basis"]
    lst = json.loads((ROOT / "data" / "_kapt" / "list.json").read_text("utf-8"))
    codes = sorted({x["kapt"] for x in lst if x["sgg"].startswith(o.sido)})
    have = json.loads(OUT.read_text("utf-8")) if OUT.exists() else {}
    todo = [c for c in codes if c not in have]
    print(f"대상 {len(codes)} · 있음 {len(have)} · 받을 것 {len(todo)}", flush=True)
    miss = err = streak = 0
    for i, c in enumerate(todo, 1):
        try:
            r = K.call(bp, {"kaptCode": c}, key)
        except K.ApiError as e:          # 서버 일시 오류(04 등) — 이번엔 건너뛰고 다음 실행 때 다시 받는다
            err += 1; streak += 1          # 12-04: 합계 30번이 아니라 '연속' 30번일 때만 멈춤(서버가 잠깐씩 04 — 합계로 세니 매번 일찍 끝남)
            print(f"{c} 오류 {e} — 건너뜀 (연속 {streak})", flush=True)
            if streak >= 30:
                break
            time.sleep(10 if streak < 5 else 60)
            continue
        streak = 0
        time.sleep(0.3)                  # 연속 호출로 막히지 않게 (12-03 04 오류 연발)
        items = (r or {}).get("items") or []
        if items:
            have[c] = items[0]
        else:
            miss += 1
            have[c] = None
        if i % 200 == 0:
            OUT.write_text(json.dumps(have, ensure_ascii=False), "utf-8")
            print(f"{i}/{len(todo)} (빈 응답 {miss})", flush=True)
    OUT.write_text(json.dumps(have, ensure_ascii=False), "utf-8")
    print(f"DONE {len(have)} 단지 · 빈 응답 {miss} · 오류 건너뜀 {err}")


if __name__ == "__main__":
    main()
