#!/usr/bin/env bash
# 自动连播端到端仿真：跨域 iframe 视频结束 → 顶层点“下一个未完成章节”。
#
# 依赖：python3、chromium/chromium-browser、ffmpeg（仅重录 test.mp4 时需要）。
# 断言：最终 DOM 里出现 data-clicked="1"。
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
EXT="$(cd "$DIR/../.." && pwd)/extension"
PORT="${PORT:-19090}"
PROFILE="$(mktemp -d)"
OUT="$(mktemp)"
CHROME="${CHROME:-$(command -v chromium || command -v chromium-browser)}"

python3 "$DIR/server.py" &
SRV=$!
trap 'kill $SRV 2>/dev/null || true; rm -rf "$PROFILE" "$OUT"' EXIT
sleep 1

"$CHROME" --headless=new --no-sandbox --disable-gpu --no-proxy-server \
  --user-data-dir="$PROFILE" \
  --load-extension="$EXT" --disable-extensions-except="$EXT" \
  --host-resolver-rules="MAP mooc1.chaoxing.com 127.0.0.1:$PORT, MAP mooc2-ans.chaoxing.com 127.0.0.1:$PORT" \
  --dump-dom "http://mooc1.chaoxing.com:$PORT/mycourse/studentstudy?courseId=1&clazzid=2&chapterId=111" >"$OUT"

grep -q 'data-clicked="1"' "$OUT" || {
  echo "FAIL: 视频结束后没有点到下一个未完成章节" >&2
  grep -o 'id="cx-status"[^>]*>[^<]*' "$OUT" >&2 || true
  exit 1
}
echo "PASS: 跨域 iframe 视频结束后，顶层自动点了下一个未完成章节"
