#!/usr/bin/env bash
# Uso: ./scripts/rajada.sh [rodadas]   (padrão: 2 rodadas; exige o produto no ar, ./scripts/up.sh)
# Variáveis: WEB / API (base do produto e da API, padrão http://localhost:3000),
#            KEY (chave X-Api-Key, padrão catraca-parceiro-dev),
#            ORG_EMAIL / ORG_PASSWORD (organizador que cria os eventos, padrão orga@catraca.dev / Catraca@123).
#
# Rajada repetida pela API de parceiros (F05, R07): repete o passo 15 do Fluxo do avaliador em
# eventos novos. A cada rodada: entra como organizador, cria e publica um evento de lotação 5
# pelas rotas do organizador (F02) e dispara 30 compras simultâneas pela API (cartão final 0001).
#
# Saída: uma linha por rodada, "rodada <n> <evt_id> 202=<a> 409=<b> outros=<c> <OK|FALHOU>".
# Código de saída: 0 só se todas as rodadas tiverem exatamente 5 × 202, 25 × 409 e 0 outros;
# 1 se alguma rodada falhar; 2 em uso incorreto ou falha de preparação (login, criação, publicação).
# Requer só bash, curl, xargs, awk e sort (Linux e macOS; sem jq nem date -d).
set -euo pipefail

usage() {
  sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'
}

case "${1:-}" in
  -h | --help)
    usage
    exit 0
    ;;
esac

ROUNDS="${1:-2}"
if ! [[ "$ROUNDS" =~ ^[1-9][0-9]*$ ]]; then
  echo "rajada.sh: número de rodadas inválido: '$ROUNDS'" >&2
  echo "uso: ./scripts/rajada.sh [rodadas]  (./scripts/rajada.sh --help)" >&2
  exit 2
fi
if [ "$#" -gt 1 ]; then
  echo "uso: ./scripts/rajada.sh [rodadas]  (./scripts/rajada.sh --help)" >&2
  exit 2
fi

WEB="${WEB:-http://localhost:3000}"
API="${API:-http://localhost:3000}"
KEY="${KEY:-catraca-parceiro-dev}"
ORG_EMAIL="${ORG_EMAIL:-orga@catraca.dev}"
ORG_PASSWORD="${ORG_PASSWORD:-Catraca@123}"

PURCHASES=30
CAPACITY=5
STARTS_AT="2030-12-05T21:00"
PRICE="10,00"
CARD="4000000000000001"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/rajada.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
JAR="$TMP/cookies"

fail_setup() {
  echo "rajada.sh: $1" >&2
  exit 2
}

# post_form <caminho> [args do curl…] → imprime "<status HTTP> <Location>"
post_form() {
  local path=$1
  shift
  curl -s -m 30 -o /dev/null -D - -b "$JAR" -c "$JAR" "$@" "$WEB$path" | tr -d '\r' |
    awk 'NR==1{s=$2} tolower($1)=="location:"{l=$2} END{print s, l}'
}

login=$(post_form /api/auth/login --data-urlencode "email=$ORG_EMAIL" --data-urlencode "password=$ORG_PASSWORD") ||
  fail_setup "não foi possível falar com $WEB (o produto está no ar? ./scripts/up.sh)"
[ "$login" = "303 /organizador" ] || fail_setup "login do organizador falhou ($login)"

failed=0
for n in $(seq 1 "$ROUNDS"); do
  created=$(post_form /organizador/eventos \
    --data-urlencode "name=Rajada $n ($(date +%s))" \
    --data-urlencode "startsAt=$STARTS_AT" \
    --data-urlencode "venue=Rajada F05" \
    --data-urlencode "capacity=$CAPACITY" \
    --data-urlencode "price=$PRICE") || true
  evt=$(printf '%s\n' "$created" | sed -nE 's#^303 /organizador/eventos/(evt_[a-z2-7]{12})\?ok=criado$#\1#p')
  [ -n "$evt" ] || fail_setup "rodada $n: criação do evento falhou ($created)"

  published=$(post_form "/organizador/eventos/$evt/publicar" -d '') || true
  [ "$published" = "303 /organizador/eventos/$evt?ok=publicado" ] ||
    fail_setup "rodada $n: publicação de $evt falhou ($published)"

  codes=$(seq "$PURCHASES" | xargs -P "$PURCHASES" -I{} curl -s -m 60 -o /dev/null -w '%{http_code}\n' \
    -X POST "$API/api/partner/events/$evt/purchases" \
    -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
    -d "{\"buyerEmail\":\"rajada$n-{}@example.com\",\"cardNumber\":\"$CARD\"}" | sort) || true

  read -r ok sold others < <(printf '%s\n' "$codes" |
    awk '$1=="202"{a++} $1=="409"{b++} $1!="202" && $1!="409"{c++} END{print a+0, b+0, c+0}')

  if [ "$ok" -eq "$CAPACITY" ] && [ "$sold" -eq $((PURCHASES - CAPACITY)) ] && [ "$others" -eq 0 ]; then
    verdict=OK
  else
    verdict=FALHOU
    failed=1
  fi
  echo "rodada $n $evt 202=$ok 409=$sold outros=$others $verdict"
done

exit "$failed"
