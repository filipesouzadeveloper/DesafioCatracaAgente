#!/usr/bin/env bash
# Sobe o Catraca inteiro (banco + app, com migrações e seed) e espera ficar saudável.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "==> Subindo o Catraca (na primeira vez baixa imagens e faz o build; pode levar alguns minutos)"
if ! docker compose up -d --build --wait --wait-timeout 300; then
  echo "" >&2
  echo "Falha na subida. Últimos logs:" >&2
  docker compose logs --tail=100 >&2 || true
  exit 1
fi

cat <<'INFO'

Catraca no ar.
  Produto ($WEB):            http://localhost:3000
  API de parceiros ($API):   http://localhost:3000/api/partner
  Chave de parceiro:         catraca-parceiro-dev  (cabeçalho X-Api-Key)

Contas da seed (senha Catraca@123):
  Organizador A:  orga@catraca.dev
  Organizador B:  orgb@catraca.dev
  Participante:   participante@catraca.dev

Para derrubar: ./scripts/down.sh   (apagar os dados: ./scripts/down.sh --volumes)
INFO
