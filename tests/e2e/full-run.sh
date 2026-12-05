#!/bin/sh
# 전체 e2e 를 하나씩(램 8GB) 돌리고 항목마다 전체 로그를 남긴다. 끝나면 원래 실패 목록과 자동 대조.
#   sh tests/e2e/full-run.sh                → 전체
#   sh tests/e2e/full-run.sh guide,tabbar   → 고른 cdp 항목만 (regression 은 안 돌림)
#   WITH_REG=1 sh tests/e2e/full-run.sh a,b  → 고른 cdp 항목 + 회귀 전부 (빠른 묶음 시험)
#   RESUME=scratch/e2e-full/<시각> sh tests/e2e/full-run.sh
#                                           → 끊긴 실행 이어서: 그 폴더에서 끝난 항목(rc= 줄 있음)은 건너뜀
# 결과: scratch/e2e-full/<시각>/ (항목별 .log + ALL.log + compare.txt)
cd "$(dirname "$0")/../.." || exit 2
# 앞 실행이 남아 8124 를 쥐고 있으면 모든 항목이 EADDRINUSE 로 '실패'가 된다 — 먼저 멈춘다
if node -e "require('net').createServer().once('error',()=>process.exit(1)).listen(8124,'127.0.0.1',function(){this.close()})"; then :; else
  echo "포트 8124 를 다른 실행이 쓰는 중 — 앞 시험을 먼저 끝내세요"; exit 2; fi
if [ -n "$RESUME" ]; then
  RUN="$RESUME"; ALL="$RUN/ALL.log"
  # 끝나지 않은 마지막 항목(=== 만 있고 rc= 없음) 줄을 지우고 이어 쓴다
  node -e "const fs=require('fs'),p=process.argv[1],N=String.fromCharCode(10),t=fs.readFileSync(p,'utf8').split(N);let i=t.length-1;while(i>=0&&!/^rc=/.test(t[i]))i--;fs.writeFileSync(p,i<0?'':t.slice(0,i+1).join(N)+N)" "$ALL"
else
  RUN=scratch/e2e-full/$(date +%Y%m%d-%H%M%S); mkdir -p "$RUN"
  ALL="$RUN/ALL.log"; : > "$ALL"
fi
done_item() { grep -qx "=== $1" "$ALL" 2>/dev/null; }
if [ -n "$1" ]; then LIST=$(echo "$1" | tr ',' ' '); REG=""; [ -n "$WITH_REG" ] && REG=$(ls tests/e2e/regression/*.spec.mjs); else
  LIST=$(node tests/e2e/run.js --list | awk '{print $1}'); REG=$(ls tests/e2e/regression/*.spec.mjs); fi
for n in $LIST; do
  if done_item "$n"; then continue; fi
  echo "=== $n" >> "$ALL"
  node tests/e2e/run.js --only "$n" > "$RUN/$n.log" 2>&1; rc=$?
  tail -3 "$RUN/$n.log" >> "$ALL"; echo "rc=$rc" >> "$ALL"
done
for f in $REG; do
  if done_item "$f"; then continue; fi
  b=reg-$(basename "$f" .spec.mjs)
  echo "=== $f" >> "$ALL"
  npx playwright test "$f" --workers=1 --reporter=line > "$RUN/$b.log" 2>&1; rc=$?
  grep -E "passed|failed|flaky" "$RUN/$b.log" | tail -3 >> "$ALL"; echo "rc=$rc" >> "$ALL"
done
# 실패한 cdp 항목은 한 번 더(흔들림 가리기) — .retry.log
for n in $LIST; do
  if grep -q "^FAIL " "$RUN/$n.log" 2>/dev/null && [ ! -f "$RUN/$n.retry.log" ]; then
    node tests/e2e/run.js --only "$n" > "$RUN/$n.retry.log" 2>&1
  fi
done
echo ALLDONE >> "$ALL"
node tests/e2e/compare-baseline.mjs "$RUN" | tee "$RUN/compare.txt"
