#!/usr/bin/env bash
# Runs k6 with the given arguments and stops it before the machine runs out of memory.
#
# k6 needs roughly 1.5 MB per VU to initialise and about 2 MB per VU while running (measured: 2,000 VUs
# -> 2.98 GB after init, 3.96 GB peak). When k6, backend and PostgreSQL share one WSL VM, running out of
# memory restarts the whole VM. This guard watches MemAvailable and, below the limit, sends SIGINT so k6
# stops like Ctrl+C and still writes its end-of-test summary; SIGTERM follows if it has not exited.
#
# Usage: bash scripts/run-with-memory-guard.sh <k6 arguments...>
#   e.g. bash scripts/run-with-memory-guard.sh run -e SIM_PROFILE=breakpoint -e SIM_CONFIG=../config/load-breakpoint-5k.json scenarios/mixed.ts
# Env:
#   MEMORY_GUARD_MB   stop when MemAvailable falls below this many MB (default 1024)
#   MEMORY_GUARD_LOG      optional file; every 15 s appends memory and the CPU/RSS of k6, node and PostgreSQL
set -u
LIMIT_MB="${MEMORY_GUARD_MB:-1024}"
LOG="${MEMORY_GUARD_LOG:-}"
if [ "$#" -eq 0 ]; then echo "usage: $0 <k6 arguments...>" >&2; exit 2; fi
if [ ! -r /proc/meminfo ]; then echo "memory guard needs Linux /proc/meminfo (run it in WSL)" >&2; exit 2; fi

available_mb() { awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo; }

k6 "$@" &
K6_PID=$!
stopped_by_guard=0
last_log=0

on_signal() { kill -INT "$K6_PID" 2>/dev/null; }
trap on_signal INT TERM

while kill -0 "$K6_PID" 2>/dev/null; do
  avail=$(available_mb)
  if [ "$stopped_by_guard" -eq 0 ] && [ "$avail" -lt "$LIMIT_MB" ]; then
    stopped_by_guard=1
    echo "memory-guard: MemAvailable ${avail} MB < ${LIMIT_MB} MB at $(date -Is); stopping k6 (SIGINT)." >&2
    kill -INT "$K6_PID" 2>/dev/null
    ( sleep 30; kill -0 "$K6_PID" 2>/dev/null && { echo "memory-guard: k6 still running; SIGTERM." >&2; kill -TERM "$K6_PID"; } ) &
  fi
  now=$(date +%s)
  if [ -n "$LOG" ] && [ $((now - last_log)) -ge 15 ]; then
    last_log=$now
    {
      echo "=== $(date -Is) MemAvailable=${avail}MB"
      ps -eo pid,pcpu,rss,comm,args --sort=-pcpu | awk 'NR==1 || /k6|node|postgres/' | cut -c1-140 | head -12
    } >> "$LOG"
  fi
  sleep 2
done
wait "$K6_PID"
code=$?
if [ "$stopped_by_guard" -eq 1 ]; then
  echo "memory-guard: k6 was stopped for lack of memory; results cover only the levels reached before that." >&2
  exit 98
fi
exit "$code"
