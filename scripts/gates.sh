#!/usr/bin/env bash
# Roda os gates do projeto (lint, typecheck e testes automatizados) num ambiente
# Docker isolado e sempre derruba esse ambiente ao final. Sai com o código dos testes.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

COMPOSE=(docker compose -f docker-compose.test.yml)

cleanup() {
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "==> Build da imagem de testes"
if ! "${COMPOSE[@]}" build tests; then
  echo "GATES: FALHOU (build da imagem)" >&2
  exit 1
fi

echo "==> Lint, typecheck e testes"
"${COMPOSE[@]}" run --rm tests
status=$?

if [ "$status" -eq 0 ]; then
  echo "GATES: OK"
else
  echo "GATES: FALHOU (código $status)" >&2
fi
exit "$status"
