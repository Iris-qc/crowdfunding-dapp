#!/bin/sh
set -eu

node node_modules/hardhat/internal/cli/cli.js node --hostname 0.0.0.0 &
chain_pid=$!
trap 'kill "$chain_pid" 2>/dev/null || true' EXIT
trap 'exit 0' INT TERM

for attempt in $(seq 1 30); do
  if node scripts/chain-health.js --rpc-only; then
    npm run demo
    wait "$chain_pid"
    exit $?
  fi
  kill -0 "$chain_pid"
  sleep 1
done

echo "Hardhat RPC 在 30 秒内未就绪" >&2
exit 1
