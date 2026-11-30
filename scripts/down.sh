#!/usr/bin/env bash
# Derruba tudo que ./scripts/up.sh iniciou. Com --volumes (ou -v), apaga também os dados do banco.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ARGS=(down --remove-orphans)
case "${1:-}" in
  "") ;;
  -v | --volumes) ARGS+=(--volumes) ;;
  *)
    echo "Uso: $0 [--volumes]" >&2
    exit 2
    ;;
esac

docker compose "${ARGS[@]}"
echo "Catraca derrubado."
