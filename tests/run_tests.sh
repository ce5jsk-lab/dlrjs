#!/usr/bin/env sh
# tests/run_tests.sh — 전체 테스트 실행 (Python stdlib + Node 내장 test runner)
# 사용: sh tests/run_tests.sh   (또는 저장소 루트에서 bash tests/run_tests.sh)
set -e
cd "$(dirname "$0")/.."

echo "== Python: sync_prices.py 빈 커밋 방지 + 정적 자산/보안 검사 =="
python3 -m unittest discover -s tests -p 'test_*.py' -v

if command -v node >/dev/null 2>&1; then
  echo "== Node: ⚡ 즉시 수집 UI 단위 테스트 (Node 20+) =="
  node --test tests/*.test.js
else
  echo "== Node 없음: JS 테스트(tests/collect_ui.test.js)는 건너뜁니다 (Node 20+ 필요) =="
fi
