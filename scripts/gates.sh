#!/usr/bin/env bash
# Roda os gates do projeto (lint, typecheck e testes automatizados) num ambiente
# Docker isolado e sempre derruba esse ambiente ao final. Sai com o código dos testes.
#
# GATES_PROJECT (opcional, padrão "catraca-test") define o nome do projeto do compose de
# testes. Em worktrees paralelas, use um nome por feature (ex.: GATES_PROJECT=catraca-test-f02)
# para que uma execução não derrube o banco de testes da outra.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PROJECT="${GATES_PROJECT:-catraca-test}"
if [[ ! "$PROJECT" =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
  echo "GATES_PROJECT inválido: '$PROJECT' (use letras minúsculas, dígitos, '-' ou '_')" >&2
  exit 2
fi

COMPOSE=(docker compose -p "$PROJECT" -f docker-compose.test.yml)

cleanup() {
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "==> Projeto de testes: $PROJECT"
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
