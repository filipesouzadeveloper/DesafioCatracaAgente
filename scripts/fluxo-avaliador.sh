#!/usr/bin/env bash
# Uso: ./scripts/fluxo-avaliador.sh   (exige o produto no ar, ./scripts/up.sh, no modo padrão do avaliador)
# Variáveis: WEB / API (base do produto e da API, padrão http://localhost:3000),
#            KEY (chave X-Api-Key, padrão catraca-parceiro-dev).
#
# Executa os passos 2 a 16 do "Fluxo do avaliador" (docs/brief.md) contra o produto real, só por HTTP:
# as telas são exercitadas pelos mesmos formulários que o navegador envia (curl com cookies) e a API de
# parceiros pelas três rotas do contrato fixo. Não acessa banco nem containers. Os passos 1 (subir a
# partir de um clone limpo), 17 (gates, derrubar e subir de novo) e 18 (artefatos) ficam com o avaliador.
# Cada execução cria eventos e uma conta de participante novos, então pode rodar de novo sem derrubar.
# Leva cerca de 2 minutos: os passos 8 e 14 esperam 45 s do gateway lento (cartões finais 0004 e 0003).
#
# Saída: uma linha por verificação, "passo <n> OK|FALHOU <descrição> [obtido: …]", e um resumo.
# Código de saída: 0 só se todas as verificações passarem; 1 se alguma falhar;
# 2 em uso incorreto ou se o produto não responder.
# Requer só bash (3.2+), curl, grep, sed, awk, sort, xargs e seq (Linux e macOS; sem jq nem date -d).
set -uo pipefail

case "${1:-}" in
  -h | --help)
    sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'
    exit 0
    ;;
  "") ;;
  *)
    echo "uso: ./scripts/fluxo-avaliador.sh  (./scripts/fluxo-avaliador.sh --help)" >&2
    exit 2
    ;;
esac

WEB="${WEB:-http://localhost:3000}"
API="${API:-http://localhost:3000}"
KEY="${KEY:-catraca-parceiro-dev}"
SENHA_SEED="Catraca@123"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/fluxo.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
JA="$TMP/jar_a" JB="$TMP/jar_b" JP="$TMP/jar_p" JN="$TMP/jar_novo" PAGE="$TMP/page.html"
RUN="$(date +%s)$$"

# ---------------------------------------------------------------- relógio, datas e resultado

# Milissegundos desde a época (bash 5, GNU date ou perl; no pior caso, segundos × 1000).
now_ms() {
  if [ -n "${EPOCHREALTIME:-}" ]; then
    local t=${EPOCHREALTIME/,/.}
    echo $((${t%.*} * 1000 + 10#$(printf '%.3s' "${t#*.}")))
    return
  fi
  local n
  n=$(date +%s%N 2>/dev/null)
  case "$n" in *N | "") ;; *) echo $((n / 1000000)); return ;; esac
  if command -v perl >/dev/null 2>&1; then perl -MTime::HiRes=time -e 'printf "%d\n", time*1000'; return; fi
  echo $(($(date +%s) * 1000))
}

# Data local "AAAA-MM-DDTHH:MM" deslocada em dias (GNU date ou BSD date).
data_em_dias() {
  local d=$1
  date -d "$d days" +%Y-%m-%dT20:00 2>/dev/null || date -v"${d}d" +%Y-%m-%dT20:00
}
PROXIMO_MES="$(data_em_dias +30)"
ONTEM="$(data_em_dias -1)"

FALHAS=0
TOTAL=0
ok() { TOTAL=$((TOTAL + 1)); echo "passo $1 OK      $2"; }
falhou() { TOTAL=$((TOTAL + 1)); FALHAS=$((FALHAS + 1)); echo "passo $1 FALHOU  $2 [obtido: $3]"; }
# confere <passo> <descrição> <esperado> <obtido>
confere() { if [ "$3" = "$4" ]; then ok "$1" "$2"; else falhou "$1" "$2 (esperado: $3)" "$4"; fi; }
# Sem um identificador essencial, os passos seguintes não fazem sentido.
aborta() {
  echo "fluxo interrompido no passo $1: $2" >&2
  echo "resumo: $TOTAL verificações, $((FALHAS + 1)) com falha (fluxo interrompido)"
  exit 1
}

# ---------------------------------------------------------------- HTTP

# form <jar> <caminho> [args do curl…] → "<status> <Location>" (POST de formulário; segue nada)
form() {
  local jar=$1 path=$2
  shift 2
  curl -s -m 30 -o /dev/null -D - -b "$jar" -c "$jar" "$@" "$WEB$path" | tr -d '\r' |
    awk 'NR==1{s=$2} tolower($1)=="location:"{l=$2} END{print s, l}'
}
# pagina <jar> <caminho> → status HTTP; o HTML fica em $PAGE
pagina() { curl -s -m 30 -o "$PAGE" -w '%{http_code}' -b "$1" "$WEB$2"; }
# tem <texto> → 1 se a string fixa aparece em $PAGE, 0 se não (presença, não contagem: o payload RSC
# do Next repete o texto renderizado no mesmo HTML)
tem() { if grep -qF -- "$1" "$PAGE"; then echo 1; else echo 0; fi; }

# api <método> <caminho> [corpo JSON] → "<status> <corpo>" (com a chave válida)
api() {
  local m=$1 path=$2 body=${3:-}
  if [ -n "$body" ]; then
    curl -s -m 30 -w ' %{http_code}' -X "$m" -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d "$body" "$API$path"
  else
    curl -s -m 30 -w ' %{http_code}' -X "$m" -H "X-Api-Key: $KEY" "$API$path"
  fi | awk '{s=$NF; $NF=""; sub(/ $/, ""); print s, $0}'
}
comprar_api() { api POST "/api/partner/events/$1/purchases" "{\"buyerEmail\":\"$2\",\"cardNumber\":\"$3\"}"; }
json() { printf '%s' "$2" | grep -oE "\"$1\":(\"[^\"]*\"|[a-z0-9]+)" | head -1 | sed -E "s/^\"$1\"://; s/\"//g"; }
status_ingresso() { json status "$(api GET "/api/partner/tickets/$1" | cut -d' ' -f2-)"; }
# evento_api <id> → objeto do evento na listagem da API (vazio se não estiver)
evento_api() { api GET /api/partner/events | cut -d' ' -f2- | grep -oE "\{[^}]*\"id\":\"$1\"[^}]*\}"; }
na_vitrine() { curl -s -m 30 "$WEB/" | grep -c "data-evento=\"$1\""; }

# espera_status <ticket> <status> <limite ms> <início ms> → ms decorridos desde o início, ou vazio se estourar
espera_status() {
  local t=$1 alvo=$2 limite=$3 inicio=$4 agora
  while :; do
    agora=$(now_ms)
    if [ "$(status_ingresso "$t")" = "$alvo" ]; then echo $((agora - inicio)); return; fi
    [ $((agora - inicio)) -gt "$limite" ] && return
    sleep 0.25
  done
}
# espera_ate <início ms> <ms> → dorme até início + ms
espera_ate() {
  local falta=$(($1 + $2 - $(now_ms)))
  [ "$falta" -gt 0 ] && sleep "$((falta / 1000)).$(printf '%03d' $((falta % 1000)))"
  return 0
}

criar_evento() { # <jar> <nome> <data> <lotação> <preço> → "<status> <Location>"
  form "$1" /organizador/eventos --data-urlencode "name=$2" --data-urlencode "startsAt=$3" \
    --data-urlencode "venue=Bar do Fluxo" --data-urlencode "capacity=$4" --data-urlencode "price=$5"
}
id_evento() { printf '%s' "$1" | grep -oE 'evt_[a-z0-9]+' | head -1; }
editar_evento() { # <jar> <id> <nome> <lotação> <preço>
  form "$1" "/organizador/eventos/$2/editar" --data-urlencode "name=$3" --data-urlencode "startsAt=$PROXIMO_MES" \
    --data-urlencode "venue=Bar do Fluxo" --data-urlencode "capacity=$4" --data-urlencode "price=$5"
}
painel() { # <jar> <id> → "confirmados=… pendentes=… checkins=… vagas=… receita=… estornados=…"
  curl -s -m 30 -b "$1" "$WEB/organizador/eventos/$2" | grep -oE 'data-metrica="[a-z]+">[^<]*' |
    sed -E 's/^data-metrica="([a-z]+)">/\1=/' | tr '\n' ' ' | sed 's/ $//'
}
checkin() { # <jar> <id> <código> → código do resultado (?checkin=…) e a mensagem exibida
  local r
  r=$(form "$1" "/organizador/eventos/$2/checkin" --data-urlencode "code=$3")
  case "$r" in
    "303 /organizador/eventos/"*) curl -s -m 30 -b "$1" "$WEB${r#* }" | grep -oE 'data-checkin-resultado="[a-z_]+">[^<]*' | head -1 ;;
    *) echo "resposta $r" ;;
  esac
}

# ---------------------------------------------------------------- preparação

curl -s -m 10 -o /dev/null "$WEB/api/health" || {
  echo "fluxo-avaliador.sh: $WEB não responde (o produto está no ar? ./scripts/up.sh)" >&2
  exit 2
}
echo "Fluxo do avaliador contra $WEB (API $API), execução $RUN"
echo "datas: mês seguinte $PROXIMO_MES, ontem $ONTEM"

confere 2 "login do organizador A" "303 /organizador" \
  "$(form "$JA" /api/auth/login --data-urlencode email=orga@catraca.dev --data-urlencode "password=$SENHA_SEED")"

# ---------------------------------------------------------------- passo 2
N1="Fluxo E1 $RUN"
r=$(criar_evento "$JA" "$N1" "$PROXIMO_MES" 2 "100,00")
E1=$(id_evento "$r")
[ -n "$E1" ] || aborta 2 "criação de E1 falhou ($r)"
confere 2 "E1 criado como rascunho ($E1)" "303 /organizador/eventos/$E1?ok=criado" "$r"
confere 2 "vitrine deslogada não mostra o rascunho E1" 0 "$(na_vitrine "$E1")"
confere 2 "listagem da API não mostra o rascunho E1" "" "$(evento_api "$E1")"

# ---------------------------------------------------------------- passo 3
r=$(criar_evento "$JA" "Fluxo Ontem $RUN" "$ONTEM" 2 "100,00")
confere 3 "evento com a data de ontem é rejeitado" "303 /organizador/eventos/novo?erro=data_passada" "$(printf '%s' "$r" | sed -E 's/&.*//')"

# ---------------------------------------------------------------- passo 4
confere 4 "E1 publicado" "303 /organizador/eventos/$E1?ok=publicado" "$(form "$JA" "/organizador/eventos/$E1/publicar" -d '')"
confere 4 "E1 aparece na vitrine" 1 "$(na_vitrine "$E1")"
o=$(evento_api "$E1")
confere 4 "E1 na API com availableSeats 2 e priceCents 10000" "2 10000" "$(json availableSeats "$o") $(json priceCents "$o")"

# ---------------------------------------------------------------- passo 5
EMAIL_NOVO="fluxo$RUN@example.com"
confere 5 "cadastro de participante novo pela interface" "303 /" \
  "$(form "$JN" /api/auth/register --data-urlencode "name=Participante Fluxo" --data-urlencode "email=$EMAIL_NOVO" --data-urlencode "password=$SENHA_SEED")"
t0=$(now_ms)
confere 5 "compra de E1 na vitrine (cartão final 0001)" "303 /meus-ingressos?ok=compra" \
  "$(form "$JN" "/eventos/$E1/comprar" --data-urlencode cardNumber=4000000000000001)"
pagina "$JN" /meus-ingressos >/dev/null
C1=$(grep -oE 'data-codigo="[A-Z0-9]{8}"' "$PAGE" | head -1 | cut -d'"' -f2)
[ -n "$C1" ] || aborta 5 "o ingresso não aparece em Meus ingressos"
st=$(grep -oE "data-codigo=\"$C1\" data-status=\"[a-z]+\"" "$PAGE" | sed -E 's/.*data-status="([a-z]+)"/\1/')
confere 5 "Meus ingressos mostra o ingresso pendente, com o evento e o código C1=$C1" "pending 1 1" "$st $(tem "$N1") $(tem "$C1")"
ms=""
while [ $(($(now_ms) - t0)) -le 5000 ]; do
  pagina "$JN" /meus-ingressos >/dev/null
  if [ "$(tem "data-codigo=\"$C1\" data-status=\"confirmed\"")" = 1 ]; then ms=$(($(now_ms) - t0)); break; fi
  sleep 0.25
done
if [ -n "$ms" ] && [ "$(tem '>confirmado<')" = 1 ]; then ok 5 "confirmado em Meus ingressos em ${ms} ms (limite 5000), com o rótulo confirmado"; else falhou 5 "confirmado em até 5 s" "$(grep -oE "data-codigo=\"$C1\" data-status=\"[a-z]+\"" "$PAGE")"; fi

# ---------------------------------------------------------------- passo 6
t6=$(now_ms)
r=$(comprar_api "$E1" t2@example.com 4000000000000004)
T2=$(json ticketId "$r") C2=$(json code "$r")
[ -n "$T2" ] || aborta 6 "compra de T2 falhou ($r)"
confere 6 "compra pela API (final 0004) responde 202 pending (T2=$T2, C2=$C2)" "202 pending" "${r%% *} $(json status "$r")"
confere 6 "E1 na API com availableSeats 0" 0 "$(json availableSeats "$(evento_api "$E1")")"

# ---------------------------------------------------------------- passo 7
r=$(comprar_api "$E1" t2b@example.com 4000000000000001)
confere 7 "compra pela API com E1 lotado responde 409 sold_out" '409 {"error":"sold_out"}' "$r"
pagina "$JN" "/eventos/$E1" >/dev/null
confere 7 "a vitrine exibe Ingressos esgotados para o participante" 1 "$(tem 'Ingressos esgotados')"
d=$(($(now_ms) - t6))
if [ "$d" -lt 30000 ]; then ok 7 "verificações feitas ${d} ms depois do passo 6 (antes de 30 s)"; else falhou 7 "antes de 30 s do passo 6" "${d} ms"; fi

# ---------------------------------------------------------------- passo 8
echo "        … esperando 45 s desde o passo 6 (gateway lento)"
espera_ate "$t6" 45000
confere 8 "T2 está declined depois de 45 s" declined "$(status_ingresso "$T2")"
confere 8 "E1 volta a ter availableSeats 1" 1 "$(json availableSeats "$(evento_api "$E1")")"
t3=$(now_ms)
r=$(comprar_api "$E1" t3@example.com 4000000000000001)
T3=$(json ticketId "$r")
confere 8 "compra de T3 pela API responde 202" 202 "${r%% *}"
ms=$(espera_status "$T3" confirmed 5000 "$t3")
if [ -n "$ms" ]; then ok 8 "T3 confirmed em ${ms} ms (limite 5000)"; else falhou 8 "T3 confirmed em até 5 s" "$(status_ingresso "$T3")"; fi

# ---------------------------------------------------------------- passo 9
r=$(editar_evento "$JA" "$E1" "$N1" 1 "100,00")
confere 9 "reduzir a lotação de E1 para 1 é rejeitado" "303 /organizador/eventos/$E1?erro=lotacao_ocupadas" "$(printf '%s' "$r" | sed -E 's/&.*//')"
confere 9 "preço R\$ 150,00 e lotação 3 são aceitos" "303 /organizador/eventos/$E1?ok=atualizado" "$(editar_evento "$JA" "$E1" "$N1" 3 "150,00")"
t4=$(now_ms)
r=$(comprar_api "$E1" t4@example.com 4000000000000001)
T4=$(json ticketId "$r")
ms=$(espera_status "$T4" confirmed 10000 "$t4")
if [ -n "$ms" ]; then ok 9 "T4 confirmed em ${ms} ms"; else falhou 9 "T4 confirmed" "$(status_ingresso "$T4")"; fi
confere 9 "painel de E1" "confirmados=3 pendentes=0 checkins=0 vagas=0 receita=R\$ 350,00 estornados=0" "$(painel "$JA" "$E1")"

# ---------------------------------------------------------------- passo 10
confere 10 "check-in de C1" 'data-checkin-resultado="liberada">Entrada liberada' "$(checkin "$JA" "$E1" "$C1")"
confere 10 "check-in de C1 de novo" 'data-checkin-resultado="utilizado">Ingresso já utilizado' "$(checkin "$JA" "$E1" "$C1")"
confere 10 "check-in de C2" 'data-checkin-resultado="nao_confirmado">Ingresso não confirmado' "$(checkin "$JA" "$E1" "$C2")"
confere 10 "check-in de ZZZZZZZZ" 'data-checkin-resultado="invalido">Ingresso inválido para este evento' "$(checkin "$JA" "$E1" ZZZZZZZZ)"
confere 10 "painel de E1 mostra Check-ins 1" "checkins=1" "$(painel "$JA" "$E1" | grep -oE 'checkins=[0-9]+')"
GESTAO_E1="/organizador/eventos/$E1"

# ---------------------------------------------------------------- passo 11
confere 11 "login do organizador B" "303 /organizador" \
  "$(form "$JB" /api/auth/login --data-urlencode email=orgb@catraca.dev --data-urlencode "password=$SENHA_SEED")"
s=$(pagina "$JB" /organizador)
confere 11 "lista de eventos de B não mostra E1 (status, nome, id)" "200 0 0" "$s $(tem "$N1") $(tem "$E1")"
s=$(pagina "$JB" "$GESTAO_E1")
confere 11 "B no endereço de E1: 404 sem dados de E1 (Evento não encontrado, nome, painel, C1)" "404 1 0 0 0" \
  "$s $(tem 'Evento não encontrado') $(tem "$N1") $(tem 'data-metrica') $(tem "$C1")"
r=$(criar_evento "$JB" "Fluxo E2 $RUN" "$PROXIMO_MES" 1 "20,00")
E2=$(id_evento "$r")
[ -n "$E2" ] || aborta 11 "criação de E2 falhou ($r)"
confere 11 "B publica E2 ($E2)" "303 /organizador/eventos/$E2?ok=publicado" "$(form "$JB" "/organizador/eventos/$E2/publicar" -d '')"
confere 11 "E2 aparece na listagem da API" 1 "$(evento_api "$E2" | grep -c "Fluxo E2 $RUN")"
r=$(comprar_api "$E2" t-e2@example.com 4000000000000001)
C3=$(json code "$r")
confere 11 "compra de E2 pela API responde 202 (C3=$C3)" 202 "${r%% *}"
form "$JP" /api/auth/login --data-urlencode email=participante@catraca.dev --data-urlencode "password=$SENHA_SEED" >/dev/null
s=$(pagina "$JP" "$GESTAO_E1")
confere 11 "participante da seed no endereço de E1: 403 sem dados de E1" "403 1 0 0" \
  "$s $(tem 'Acesso restrito a organizadores') $(tem "$N1") $(tem 'data-metrica')"
r=$(curl -s -m 30 -o "$PAGE" -w '%{http_code} %{redirect_url}' "$WEB$GESTAO_E1")
confere 11 "visitante no endereço de E1: redirecionado (3xx) para /entrar sem dados de E1" "3xx 1 0 0" \
  "$(printf '%s' "${r%% *}" | cut -c1)xx $(printf '%s' "$r" | grep -c '/entrar') $(tem "$N1") $(tem 'data-metrica')"
confere 11 "A: C3 (de E2) no check-in de E1" 'data-checkin-resultado="invalido">Ingresso inválido para este evento' "$(checkin "$JA" "$E1" "$C3")"

# ---------------------------------------------------------------- passo 12
r=$(criar_evento "$JA" "Fluxo E3 $RUN" "$PROXIMO_MES" 5 "50,00")
E3=$(id_evento "$r")
[ -n "$E3" ] || aborta 12 "criação de E3 falhou ($r)"
confere 12 "E3 publicado ($E3)" "303 /organizador/eventos/$E3?ok=publicado" "$(form "$JA" "/organizador/eventos/$E3/publicar" -d '')"
t5=$(now_ms)
r=$(comprar_api "$E3" t5@example.com 4000000000000003)
T5=$(json ticketId "$r")
r=$(comprar_api "$E3" t6@example.com 4000000000000001)
T6=$(json ticketId "$r") C6=$(json code "$r")
[ -n "$T5" ] && [ -n "$T6" ] || aborta 12 "compras de T5/T6 falharam"
ms=$(espera_status "$T6" confirmed 10000 "$t5")
if [ -n "$ms" ]; then ok 12 "T6 confirmed (C6=$C6) ${ms} ms depois da compra de T5"; else falhou 12 "T6 confirmed" "$(status_ingresso "$T6")"; fi
confere 12 "T5 ainda pending antes do cancelamento" pending "$(status_ingresso "$T5")"
tc=$(now_ms)
r=$(form "$JA" "/organizador/eventos/$E3/cancelar" -d '')
d=$((tc - t5))
confere 12 "E3 cancelado ${d} ms depois da compra de T5" "303 /organizador/eventos/$E3?cancelamento=ok" "$r"
if [ "$d" -lt 30000 ]; then ok 12 "cancelamento antes de 30 s da compra de T5"; else falhou 12 "cancelamento antes de 30 s" "${d} ms"; fi

# ---------------------------------------------------------------- passo 13
confere 13 "E3 sai da vitrine" 0 "$(na_vitrine "$E3")"
confere 13 "E3 sai da listagem da API" "" "$(evento_api "$E3")"
confere 13 "compra de E3 pela API responde 404 event_not_available" '404 {"error":"event_not_available"}' \
  "$(comprar_api "$E3" t7@example.com 4000000000000001)"
ms=$(espera_status "$T6" refunded 10000 "$tc")
if [ -n "$ms" ]; then ok 13 "T6 refunded em ${ms} ms depois do cancelamento (limite 10000)"; else falhou 13 "T6 refunded em até 10 s" "$(status_ingresso "$T6")"; fi
confere 13 "T5 cancelled" cancelled "$(status_ingresso "$T5")"
pagina "$JA" "/organizador/eventos/$E3" >/dev/null
confere 13 "a gestão de E3 não tem o formulário de edição nem o de publicação" "0 0" \
  "$(tem "action=\"/organizador/eventos/$E3/editar\"") $(tem "action=\"/organizador/eventos/$E3/publicar\"")"
r=$(editar_evento "$JA" "$E3" "Fluxo E3 editado" 10 "60,00")
confere 13 "edição forjada de E3 é recusada" "303 /organizador/eventos/$E3?erro=cancelado" "$r"

# ---------------------------------------------------------------- passo 14
echo "        … esperando 45 s desde a compra de T5 (gateway lento)"
espera_ate "$t5" 45000
confere 14 "T5 continua cancelled depois de 45 s" cancelled "$(status_ingresso "$T5")"
confere 14 "T6 continua refunded" refunded "$(status_ingresso "$T6")"
confere 14 "check-in de C6 em E3" 'data-checkin-resultado="evento_cancelado">Evento cancelado' "$(checkin "$JA" "$E3" "$C6")"
confere 14 "painel de E3" "confirmados=0 pendentes=0 checkins=0 vagas=0 receita=R\$ 0,00 estornados=1" "$(painel "$JA" "$E3")"

# ---------------------------------------------------------------- passo 15
for nome in E4 E5; do
  r=$(criar_evento "$JA" "Fluxo $nome $RUN" "$PROXIMO_MES" 5 "10,00")
  E=$(id_evento "$r")
  [ -n "$E" ] || aborta 15 "criação de $nome falhou ($r)"
  confere 15 "$nome publicado ($E)" "303 /organizador/eventos/$E?ok=publicado" "$(form "$JA" "/organizador/eventos/$E/publicar" -d '')"
  tr0=$(now_ms)
  codes=$(seq 30 | xargs -P 30 -I{} curl -s -m 60 -o /dev/null -w '%{http_code}\n' \
    -X POST "$API/api/partner/events/$E/purchases" \
    -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
    -d "{\"buyerEmail\":\"carga{}-$nome-$RUN@example.com\",\"cardNumber\":\"4000000000000001\"}" | sort | uniq -c |
    awk '{printf "%s%s×%s", sep, $1, $2; sep=" "}')
  confere 15 "$nome: 30 compras simultâneas pela API" "5×202 25×409" "$codes"
  p=""
  while [ $(($(now_ms) - tr0)) -le 10000 ]; do
    p=$(painel "$JA" "$E" | grep -oE 'confirmados=[0-9]+|vagas=[0-9]+' | tr '\n' ' ' | sed 's/ $//')
    [ "$p" = "confirmados=5 vagas=0" ] && break
    sleep 0.5
  done
  confere 15 "$nome: painel com Confirmados 5 e Vagas disponíveis 0 em até 10 s ($(($(now_ms) - tr0)) ms)" "confirmados=5 vagas=0" "$p"
done

# ---------------------------------------------------------------- passo 16
# sem_chave <método> <caminho> [cabeçalho da chave] → "<corpo> <status>"
sem_chave() {
  local args=(-s -m 30 -w ' %{http_code}' -X "$1")
  [ -n "${3:-}" ] && args+=(-H "$3")
  [ "$1" = POST ] && args+=(-H 'Content-Type: application/json' -d '{"buyerEmail":"x@example.com","cardNumber":"4000000000000001"}')
  curl "${args[@]}" "$API$2"
}
for rota in "GET /api/partner/events" "POST /api/partner/events/$E1/purchases" "GET /api/partner/tickets/$T3"; do
  m=${rota%% *} path=${rota#* }
  confere 16 "$m $path sem chave e com chave errada" '{"error":"unauthorized"} 401 | {"error":"unauthorized"} 401' \
    "$(sem_chave "$m" "$path") | $(sem_chave "$m" "$path" 'X-Api-Key: chave-errada')"
done
confere 16 "compra com cardNumber 123 responde 422 invalid_request" '422 {"error":"invalid_request"}' "$(comprar_api "$E1" x@example.com 123)"
confere 16 "ticketId inexistente responde 404 ticket_not_found" '404 {"error":"ticket_not_found"}' "$(api GET /api/partner/tickets/tkt_naoexiste000)"

# ---------------------------------------------------------------- resumo
echo
if [ "$FALHAS" -eq 0 ]; then
  echo "resumo: $TOTAL verificações, todas OK (passos 2 a 16)"
  echo "falta o avaliador: passo 1 (subir de um clone limpo), 17 (gates, derrubar, subir de novo) e 18 (artefatos)"
  exit 0
fi
echo "resumo: $TOTAL verificações, $FALHAS com falha"
exit 1
