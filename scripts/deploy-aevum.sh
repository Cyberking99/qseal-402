#!/usr/bin/env bash
set -euo pipefail

# Deploy and verify QSeal402.sol on QDay Aevum Testnet (Chain ID 44005)
# Requires DEPLOYER_PRIVATE_KEY (funded with tQDAY from https://faucet.qday.info/en)
# Optional: PROVIDER_PQ_KEY_HASH (generate via `pnpm keygen`)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -f "$ROOT_DIR/.env" ]; then
  set -a
  source "$ROOT_DIR/.env"
  set +a
fi

RPC_URL="${AEVUM_RPC_URL:-https://rpc-test.qday.info}"
TUSD8="${TUSD8_ADDRESS:-0x456569838f1d43009A91ebA4263147Afd7233483}"
PRIVATE_KEY="${DEPLOYER_PRIVATE_KEY:-${PROVIDER_PRIVATE_KEY:-}}"

if [ -z "$PRIVATE_KEY" ]; then
  echo "Error: set DEPLOYER_PRIVATE_KEY or PROVIDER_PRIVATE_KEY in project/.env"
  exit 1
fi

echo "==> Deploying QSeal402 to QDay Aevum Testnet (Chain ID 44005)..."
echo "    RPC   : $RPC_URL"
echo "    tUSD8 : $TUSD8"

cd "$ROOT_DIR/contracts"
TUSD8_ADDRESS="$TUSD8" DEPLOYER_PRIVATE_KEY="$PRIVATE_KEY" \
  forge script script/Deploy.s.sol:DeployQSeal402 \
  --rpc-url "$RPC_URL" \
  --broadcast \
  --verify \
  --verifier blockscout \
  --verifier-url "https://explorer-test.qday.info/api/" \
  -vvv

echo ""
echo "==> Done! Copy the deployed QSeal402 address into project/.env as:"
echo "    QSEAL_CONTRACT_ADDRESS=0x..."
echo "    NEXT_PUBLIC_QSEAL_CONTRACT_ADDRESS=0x..."
