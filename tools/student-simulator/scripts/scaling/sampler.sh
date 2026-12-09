# Đọc CPU/RAM của các container e-mobile-hub mỗi 5 giây. Chạy bằng `bash -s`, trên máy này hoặc qua SSH trên VPS.
# Đọc thẳng cgroup thay vì gọi docker stats: số cộng dồn chính xác hơn và gần như không tốn CPU của máy đang đo.
# Dòng in ra: I nhân ramMB cpu | T giờ(ms) ramMáyĐangDùngMB | C tên cpu(usec) ram(byte) | E hết một mẫu | X lỗi
list=$(docker ps --no-trunc --format '{{.ID}} {{.Names}}' | grep -E 'e-mobile-hub-(nginx|redis|backend-[0-9]+)-|pg-18-alpine')
[ -n "$list" ] || { echo "X không thấy container e-mobile-hub nào đang chạy"; exit 1; }
field() { while read -r key value _; do [ "$key" = "$2" ] && { REPLY=$value; return; }; done < "$1"; REPLY=0; }
field /proc/meminfo MemTotal:; mem_total=$REPLY
echo "I $(nproc) $((mem_total / 1024)) $(sed -n 's/^model name[^:]*: //p' /proc/cpuinfo | head -1)"
while :; do
  field /proc/meminfo MemAvailable:
  now=${EPOCHREALTIME/[.,]/}
  echo "T $((now / 1000)) $(((mem_total - REPLY) / 1024))"
  while read -r id name; do
    dir=/sys/fs/cgroup/system.slice/docker-$id.scope
    [ -r "$dir/cpu.stat" ] || dir=/sys/fs/cgroup/docker/$id
    [ -r "$dir/cpu.stat" ] || continue
    field "$dir/cpu.stat" usage_usec; cpu=$REPLY
    read -r ram < "$dir/memory.current"
    # Trừ inactive_file như docker stats: đó là cache file, hệ điều hành tự thu hồi khi thiếu RAM.
    field "$dir/memory.stat" inactive_file
    echo "C $name $cpu $((ram - REPLY))"
  done <<< "$list"
  echo E || exit 0
  sleep 5
done
