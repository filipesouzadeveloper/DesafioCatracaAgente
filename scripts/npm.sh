#!/usr/bin/env bash
# Roda npm dentro de um container Node 22, com o repositório montado e o
# usuário do host (não há Node instalado no host). Uso: ./scripts/npm.sh <args do npm>
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="node:22-bookworm-slim"

TTY_FLAGS=()
if [ -t 0 ] && [ -t 1 ]; then TTY_FLAGS=(-it); fi

exec docker run --rm "${TTY_FLAGS[@]}" \
  -u "$(id -u):$(id -g)" \
  -v "$ROOT":/app -w /app \
  -e HOME=/tmp -e npm_config_cache=/tmp/.npm -e NEXT_TELEMETRY_DISABLED=1 \
  "$IMAGE" npm "$@"
