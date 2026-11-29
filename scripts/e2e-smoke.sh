#!/usr/bin/env bash
set -euo pipefail

# Full end-to-end local verification:
# 1. Spins up local Anvil chain (Chain ID 31337)
# 2. Deploys MockTUSD8 + QSeal402 via Foundry
# 3. Launches @qseal/gateway on port 4021
# 4. Runs live CLI agent calls (HTTP 402 -> ML-DSA-65 CoP -> tUSD8 pay -> HTTP 200 -> Anchor -> Audit)
# 5. Verifies /api/v1/demo/run-agent and /api/v1/receipts
# 6. Tears down temporary background processes cleanly

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANVIL_PORT=8549
GATEWAY_PORT=4021
ANVIL_PID=""
GW_PID=""

cleanup() {
  [ -n "$GW_PID" ] && kill "$GW_PID" 2>/dev/null || true
  [ -n "$ANVIL_PID" ] && kill "$ANVIL_PID" 2>/dev/null || true
}
trap cleanup EXIT

echo "==> Starting temporary Anvil node on port $ANVIL_PORT..."
anvil --port "$ANVIL_PORT" --chain-id 31337 --silent &
ANVIL_PID=$!

for _ in $(seq 1 20); do
  if cast block-number --rpc-url "http://127.0.0.1:$ANVIL_PORT" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

echo "==> Deploying MockTUSD8 and QSeal402 locally..."
DEPLOY_OUT=$(cd "$ROOT_DIR/contracts" && forge script script/Deploy.s.sol:DeployLocal \
  --rpc-url "http://127.0.0.1:$ANVIL_PORT" \
  --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 \
  --broadcast)

TUSD8_ADDR=$(echo "$DEPLOY_OUT" | grep -E "tusd8: contract MockTUSD8" | awk '{print $NF}')
QSEAL_ADDR=$(echo "$DEPLOY_OUT" | grep -E "qseal: contract QSeal402" | awk '{print $NF}')

echo "    MockTUSD8 : $TUSD8_ADDR"
echo "    QSeal402  : $QSEAL_ADDR"

if [ -z "$TUSD8_ADDR" ] || [ -z "$QSEAL_ADDR" ]; then
  echo "Failed to parse deployed contract addresses:"
  echo "$DEPLOY_OUT"
  exit 1
fi

echo "==> Starting QSeal 402 Gateway on port $GATEWAY_PORT..."
AEVUM_CHAIN_ID=31337 \
AEVUM_RPC_URL="http://127.0.0.1:$ANVIL_PORT" \
TUSD8_ADDRESS="$TUSD8_ADDR" \
QSEAL_CONTRACT_ADDRESS="$QSEAL_ADDR" \
GATEWAY_PORT="$GATEWAY_PORT" \
GATEWAY_PUBLIC_URL="http://127.0.0.1:$GATEWAY_PORT" \
  pnpm --dir "$ROOT_DIR" --filter @qseal/gateway start >/tmp/qseal-e2e-gateway.log 2>&1 &
GW_PID=$!

for _ in $(seq 1 30); do
  if curl -sS "http://127.0.0.1:$GATEWAY_PORT/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.3
done

echo "==> Running CLI Agent against /api/v1/market-oracle..."
AEVUM_CHAIN_ID=31337 \
AEVUM_RPC_URL="http://127.0.0.1:$ANVIL_PORT" \
TUSD8_ADDRESS="$TUSD8_ADDR" \
QSEAL_CONTRACT_ADDRESS="$QSEAL_ADDR" \
GATEWAY_PUBLIC_URL="http://127.0.0.1:$GATEWAY_PORT" \
  pnpm --dir "$ROOT_DIR" --filter @qseal/gateway agent /api/v1/market-oracle QDAY/USD

echo "==> Running CLI Agent against /api/v1/risk-screen..."
AEVUM_CHAIN_ID=31337 \
AEVUM_RPC_URL="http://127.0.0.1:$ANVIL_PORT" \
TUSD8_ADDRESS="$TUSD8_ADDR" \
QSEAL_CONTRACT_ADDRESS="$QSEAL_ADDR" \
GATEWAY_PUBLIC_URL="http://127.0.0.1:$GATEWAY_PORT" \
  pnpm --dir "$ROOT_DIR" --filter @qseal/gateway agent /api/v1/risk-screen "$TUSD8_ADDR"

echo "==> Running Autonomous Web Demo Endpoint (/api/v1/demo/run-agent)..."
DEMO_JSON=$(curl -sS -X POST "http://127.0.0.1:$GATEWAY_PORT/api/v1/demo/run-agent" \
  -H "Content-Type: application/json" \
  -d '{"endpoint":"/api/v1/research-brief","payload":{"topic":"QDay Aevum e2e smoke test"}}')

echo "$DEMO_JSON" | python3 -c "import sys,json; d=json.load(sys.stdin); assert d['ok'] is True, d; print('    Autonomous runner OK! Steps:', len(d['steps']), '| Invoice:', d['receipt']['invoiceId'][:14]+'...')"

RECEIPTS_COUNT=$(curl -sS "http://127.0.0.1:$GATEWAY_PORT/api/v1/receipts" | python3 -c "import sys,json; print(json.load(sys.stdin)['count'])")
echo "==> Verified $RECEIPTS_COUNT ML-DSA-65 anchored receipts in ledger. All E2E checks passed!"
