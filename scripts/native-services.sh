#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PWD/.local/bin:$PATH"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/18/bin}"
case "${1:-}" in
  start)
    mkdir -p .local/pg-socket .local/redis-data
    chmod 700 .local/pg-socket
    if [[ ! -f .local/pg-data/PG_VERSION ]]; then
      "$PG_BIN/initdb" -D .local/pg-data --username=tcms_bootstrap --auth-local=trust --auth-host=scram-sha-256 > .local/pg-init.log
    fi
    if ! "$PG_BIN/pg_ctl" -D .local/pg-data status > /dev/null 2>&1; then
      "$PG_BIN/pg_ctl" -D .local/pg-data -l "$PWD/.local/postgres.log" -o "-p 55432 -h 127.0.0.1 -k $PWD/.local/pg-socket" -w start
    fi
    if [[ -f .local/redis.pid ]] && kill -0 "$(cat .local/redis.pid)" 2>/dev/null; then
      echo 'Project Redis is already running.'
    else
      redis-server --bind 127.0.0.1 --port 56379 --protected-mode yes --daemonize yes --pidfile "$PWD/.local/redis.pid" --logfile "$PWD/.local/redis.log" --dir "$PWD/.local/redis-data" --save '' --appendonly no
    fi
    node scripts/bootstrap-native.mjs
    ;;
  stop)
    if [[ -f .local/redis.pid ]] && kill -0 "$(cat .local/redis.pid)" 2>/dev/null; then
      kill -TERM "$(cat .local/redis.pid)"
    fi
    if "$PG_BIN/pg_ctl" -D .local/pg-data status > /dev/null 2>&1; then
      "$PG_BIN/pg_ctl" -D .local/pg-data -m fast -w stop
    fi
    ;;
  *) echo 'Usage: bash scripts/native-services.sh start|stop' >&2; exit 1 ;;
esac
