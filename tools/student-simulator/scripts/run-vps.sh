#!/usr/bin/env bash
# Chạy k6 từ một máy riêng, nhắm vào hệ thống trên VPS (k6 -> Caddy -> nginx -> 3 backend).
# Hành vi sinh viên nằm ở scenarios/ và src/; script này chỉ lo cấu hình, kiểm tra trước khi chạy và thu số liệu.
#
#   bash scripts/run-vps.sh check             chỉ kiểm tra, không gửi tải
#   bash scripts/run-vps.sh smoke [số VU]     đăng nhập và đọc trạng thái, không tạo booking (mặc định 5)
#   bash scripts/run-vps.sh ride [số VU]      mỗi VU đi trọn một chuyến xe, kiểm tra cả máy IoT (mặc định 1)
#   bash scripts/run-vps.sh normal            hành trình hỗn hợp, tối đa 20 VU trong 10 phút
#   bash scripts/run-vps.sh scale <số VU>     giữ một mốc trong 5 phút, xem config/scale/
#   bash scripts/run-vps.sh ladder            tăng số VU theo mốc 5 -> 2.000, tự dừng khi vượt ngưỡng
#   bash scripts/run-vps.sh breakpoint        tăng số hành trình/phút tới khi vượt ngưỡng
#
# Cấu hình lấy từ .env.k6 ở gốc repo (đổi bằng K6_ENV_FILE). Xem docs/deploy-split-k6.md.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2

die() { echo "LỖI: $*" >&2; exit 2; }
ok() { echo "  OK  $*"; }

mode="${1:-}"
arg="${2:-}"
[ -z "$arg" ] || [[ "$arg" =~ ^[1-9][0-9]*$ ]] || die "số VU phải là số nguyên dương: $arg"

scenario=scenarios/mixed.ts
profile=''
config=''
case "$mode" in
  check) config=config/default.json ;;
  smoke) scenario=scenarios/smoke.ts config=config/default.json; students="${arg:-5}" ;;
  ride) scenario=scenarios/ride.ts config=config/ride.json; students="${arg:-1}" ;;
  normal) profile=normal config=config/load-normal.json ;;
  scale) [ -n "$arg" ] || die "thiếu số VU, ví dụ: scale 50"
    # capacity-lab.ts tự sinh config và đặt tên lần chạy qua hai biến VPS_SCALE_CONFIG, VPS_RUN_ID.
    profile=ladder config="${VPS_SCALE_CONFIG:-config/scale/users-$arg.json}" ;;
  ladder) profile=ladder config=config/load-ladder.json ;;
  breakpoint) profile=breakpoint config=config/load-breakpoint.json ;;
  *) sed -n '5,11s/^# \{0,1\}//p' scripts/run-vps.sh; exit 2 ;;
esac
[ -f "$config" ] || die "không có $config. Các mốc có sẵn: $(ls config/scale | tr -dc '0-9\n' | sort -n | xargs)"
students="${students:-$(sed -n 's/.*"students": *\([0-9]*\).*/\1/p' "$config" | head -1)}"

# ---- Cấu hình ----
env_file="${K6_ENV_FILE:-../../.env.k6}"
[ -f "$env_file" ] || die "không có $env_file. Copy .env.k6.example thành .env.k6 ở gốc repo rồi điền."
set -a
# shellcheck disable=SC1090
. <(tr -d '\r' < "$env_file")
set +a
VPS_URL="${VPS_URL:-}"
VPS_URL="${VPS_URL%/}"
[[ "$VPS_URL" =~ ^https?://[^/]+$ ]] || die "VPS_URL phải có dạng https://domain, không kèm /api/v1."
[ -n "${STUDENT_SIMULATOR_PASSWORD:-}" ] || die "thiếu STUDENT_SIMULATOR_PASSWORD trong $env_file."
export SIM_BASE_URL="$VPS_URL/api/v1"

# ---- Kiểm tra máy chạy k6 ----
echo "Kiểm tra trước khi chạy ($VPS_URL)"
command -v k6 > /dev/null || die "chưa cài k6."
k6 version | grep -q '^k6 v2\.' || die "cần k6 2.x, đang có: $(k6 version)"
ulimit -n "$(ulimit -Hn)" 2> /dev/null
ok "$(k6 version | cut -d' ' -f1,2), tối đa $(ulimit -n) file mở"
accounts=.local/accounts.json
[ -f "$accounts" ] || die "không có $accounts. Chạy npm run students:prepare hoặc copy từ máy khác."

# ---- Kiểm tra hệ thống trên VPS ----
body=$(mktemp)
trap 'rm -f "$body"' EXIT
# In mã HTTP, nội dung trả về nằm trong $body. Không theo redirect vì k6 cũng không theo.
get() { curl -sS --max-time 10 -o "$body" -w '%{http_code}' "$@"; }

code=$(get "$VPS_URL/health/readiness") || die "không kết nối được $VPS_URL."
[[ "$code" != 3* ]] || die "$VPS_URL trả redirect $code. Dùng đúng địa chỉ cuối cùng, thường là https."
[ "$code" = 200 ] && grep -q '"ready"' "$body" || die "backend chưa sẵn sàng (HTTP $code): $(head -c 200 "$body")"
ok "backend sẵn sàng, database và Redis đang chạy"

# Không đọc được đồng hồ thì simulator âm thầm chạy tốc độ 1x, nên phải chặn từ đây.
code=$(get "$SIM_BASE_URL/system/clock")
speed=$(sed -n 's/.*"speed":\([0-9.]*\).*/\1/p' "$body")
[ "$code" = 200 ] && [ -n "$speed" ] || die "không đọc được đồng hồ hệ thống (HTTP $code)."
ok "đồng hồ hệ thống chạy ${speed}x"

workers=$(for _ in 1 2 3 4 5 6 7 8 9; do
  curl -sS --max-time 10 -o /dev/null -D - "$SIM_BASE_URL/health"
done | tr -d '\r' | sed -n 's/^[Xx]-[Ww]orker-[Ii]d: //p' | sort | uniq -c | awk '{printf "%s×%s ", $2, $1}')
ok "nginx chia 9 request: ${workers:-không thấy header X-Worker-Id}"
[ "$(wc -w <<< "$workers")" -ge 3 ] || echo "  !!  Chưa thấy đủ 3 backend trả lời."

# Tài khoản cuối cùng của bài test phải đăng nhập được, nếu không thì VPS chưa seed đủ.
offset="${SIM_ACCOUNT_OFFSET:-0}"
for index in $((offset + 1)) $((offset + students)); do
  email=$(sed -n 's/.*"email": *"\([^"]*\)".*/\1/p' "$accounts" | sed -n "${index}p")
  [ -n "$email" ] || die "bài test cần $((offset + students)) tài khoản, $accounts không đủ."
  password=${STUDENT_SIMULATOR_PASSWORD//\\/\\\\}
  password=${password//\"/\\\"}
  code=$(printf '{"email":"%s","password":"%s"}' "$email" "$password" |
    get -X POST -H 'Content-Type: application/json' --data-binary @- "$SIM_BASE_URL/auth/login")
  [ "$code" = 200 ] || die "tài khoản thứ $index ($email) không đăng nhập được (HTTP $code). VPS chưa seed đủ tài khoản hoặc sai mật khẩu."
done
ok "tài khoản thứ $((offset + 1)) và $((offset + students)) đăng nhập được"

# ---- Phần tùy chọn qua SSH ----
vps() { ssh -o BatchMode=yes -o ConnectTimeout=10 "$VPS_SSH" "$@"; }
snapshot() {
  # shellcheck disable=SC2016
  vps 'docker exec -i pg-18-alpine sh -c '\''psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USERNAME" -d "$POSTGRES_DB"'\''' \
    < scripts/audit-snapshot.sql > "$1" || { rm -f "$1"; echo "  !!  Không lấy được snapshot database." >&2; }
}
if [ -n "${VPS_SSH:-}" ]; then
  vps 'docker ps -q > /dev/null' || die "không SSH được vào $VPS_SSH bằng key, hoặc user đó không chạy được docker."
  ok "SSH vào $VPS_SSH"
else
  echo "  --  Không có VPS_SSH: bỏ qua CPU/RAM của VPS và snapshot database."
fi
[ "$mode" != check ] || { echo "Xong, chưa gửi tải."; exit 0; }

# ---- Chạy ----
# smoke và ride in kết quả thẳng ra màn hình, không cần thu số liệu.
if [ -z "$profile" ]; then
  SIM_STUDENTS="$students" k6 run "$scenario"
  exit $?
fi

run_id="${VPS_RUN_ID:-vps-$mode${arg:+-$arg}-$(date +%Y%m%d-%H%M%S)}"
out="output/$run_id"
mkdir -p output
export SIM_PROFILE="$profile" SIM_CONFIG="../$config" SIM_RUN_ID="$run_id" SIM_ENVIRONMENT=vps
commit=$(git rev-parse HEAD 2> /dev/null) && export SIM_GIT_COMMIT="$commit"
export K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_EXPORT="$out.dashboard.html"
export MEMORY_GUARD_LOG="$out.k6-host.log"

stats_pid=''
if [ -n "${VPS_SSH:-}" ]; then
  snapshot "$out.before.db.json"
  # Giờ của VPS, để đọc log không phụ thuộc đồng hồ máy k6.
  since=$(vps 'date +%s')
  # exec để stats_pid là chính tiến trình ssh: kill nó thì vòng lặp trên VPS cũng dừng.
  # shellcheck disable=SC2016
  (exec ssh -o BatchMode=yes "$VPS_SSH" 'while docker stats --no-stream --format "{{.Name}},{{.CPUPerc}},{{.MemUsage}}" | sed "s/^/$(date +%T),/"; do sleep 5; done') \
    > "$out.vps-stats.csv" 2> /dev/null < /dev/null &
  stats_pid=$!
fi

echo "Chạy $run_id. Dashboard: http://localhost:5665. Ctrl+C một lần để dừng và vẫn ghi kết quả."
# setsid: Ctrl+C chỉ tới script này rồi được chuyển cho k6 đúng một lần.
# Nhận hai lần thì k6 thoát ngay, không ghi kết quả. tee cũng phải bỏ qua Ctrl+C (-i) để k6 còn chỗ ghi.
exec 3> >(exec tee -i "$out.k6.log")
tee_pid=$!
setsid bash scripts/run-with-memory-guard.sh run --log-format=raw --console-output "$out.events.jsonl" "$scenario" >&3 2>&1 &
guard_pid=$!
exec 3>&-
trap 'kill -TERM "$guard_pid" 2> /dev/null' INT TERM HUP
while kill -0 "$guard_pid" 2> /dev/null; do wait "$guard_pid"; done
wait "$guard_pid"
code=$?
trap : INT
wait "$tee_pid"

if [ -n "${VPS_SSH:-}" ]; then
  kill "$stats_pid" 2> /dev/null
  snapshot "$out.after.db.json"
  echo "Trên VPS trong lúc chạy:"
  # shellcheck disable=SC2016
  vps "since=$since"'
    names=$(docker ps --format "{{.Names}}")
    lost=0
    for c in $(echo "$names" | grep -E "backend-[0-9]"); do
      n=$(docker logs --since "$since" "$c" 2>&1 | grep -c "not dispatched")
      lost=$((lost + n))
    done
    echo "  chuyến không gửi được sang máy IoT: $lost"
    echo "  request mỗi backend nhận từ nginx:"
    docker logs --since "$since" "$(echo "$names" | grep nginx | head -1)" 2> /dev/null |
      sed -n "s/.* ua=\([0-9.:]*\) us=\([0-9]\).*/\1 \2xx/p" | sort | uniq -c
  ' < /dev/null | tee "$out.vps-summary.txt"
fi

echo
case "$code" in
  0) echo "k6: đạt mọi ngưỡng." ;;
  99) echo "k6: vượt ngưỡng. Xem mục scale trong $out.metrics.json để biết mốc nào." ;;
  98) echo "k6: máy chạy k6 hết RAM nên phải dừng, chưa kết luận được về VPS." ;;
  105) echo "k6: dừng bằng Ctrl+C, kết quả chỉ tính tới lúc dừng." ;;
  *) echo "k6: dừng với mã $code." ;;
esac
echo "Kết quả: $out.*"
echo "Báo cáo đúng/sai nghiệp vụ: npm run students:report -- $run_id (chạy từ gốc repo, cần Node)"
exit "$code"
