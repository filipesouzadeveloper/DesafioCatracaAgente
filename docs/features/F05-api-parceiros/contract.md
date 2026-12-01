# Contrato de avaliação — F05. API de parceiros

Este contrato é o acordo entre quem implementa e quem avalia a F05. O avaliador é um agente de contexto separado do implementador. Ele executa **todos** os itens abaixo, **na ordem**, no commit indicado e registra, para cada item, o veredito (APROVADO ou REPROVADO) e a evidência (saída do comando ou resposta HTTP). Cada item define um resultado esperado objetivo; qualquer divergência reprova o item.

A F05 é exercitada no ambiente real (modo padrão, `GATEWAY_DELAY_SCALE=1`, worker do F03 ativo) por `curl` contra a API, pelas rotas do organizador do F02 (para criar, publicar e editar eventos), pelo utilitário `scripts/compra.ts` do F03 (compra pelo canal `web`) e por SQL direto no banco (eventos cancelados e efeitos de F06/F07, que ainda não existem nesta branch).

## Pré-requisitos de ambiente

- **P1.** Host com Linux, macOS ou WSL, Docker com Compose v2.20+, Git, bash, curl, `xargs`, `awk`, `sort`, `uniq` e `grep`. Node **não** é necessário no host (a imagem `node:22-bookworm-slim` é usada via Docker em C20).
- **P2.** Nenhum container do projeto rodando antes de começar: `docker ps --filter label=com.docker.compose.project=catraca -q` vazio. Se houver algum, rode `./scripts/down.sh --volumes` no clone que o subiu.
- **P3.** Porta 3000 livre: `curl -s -o /dev/null http://localhost:3000` precisa falhar (código de saída 7).
- **P4.** Clone limpo do commit avaliado numa pasta que não existe:
  ```bash
  git clone https://github.com/filipesouzadeveloper/DesafioCatracaAgente.git /tmp/catraca-f05 && cd /tmp/catraca-f05 && git checkout <commit>
  ```
  O commit `<commit>` precisa estar na branch `feat/F05-api-parceiros` enviada ao GitHub (`git ls-remote origin feat/F05-api-parceiros` mostra o hash ou um descendente dele).
- **P5.** Banco zerado: dentro do clone, `./scripts/down.sh --volumes` antes de C01.

## Variáveis e funções auxiliares

Os comandos são bash e rodam na raiz do clone avaliado, todos no **mesmo shell** (os itens reaproveitam variáveis como `$E1` e `$T1`). Defina, antes de C01:

```bash
export WEB=http://localhost:3000
export API=http://localhost:3000
export KEY=catraca-parceiro-dev
FUTURO="2030-12-05T21:00"
sql() { docker compose exec -T db psql -U catraca -d catraca -tAc "$1"; }
cli() { docker compose exec -T app npx tsx scripts/compra.ts "$@"; }
# api <método> <caminho> [args do curl…]: imprime "<corpo> <status HTTP> <content-type>" numa linha
api() { local m=$1 p=$2; shift 2; curl -s -m 60 -w ' %{http_code} %{content_type}\n' -X "$m" "$API$p" "$@"; }
# comprar <evento> <corpo> : POST de compra com a chave correta
comprar() { local e=$1 b=$2; shift 2; api POST "/api/partner/events/$e/purchases" -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d "$b" "$@"; }
# ingresso <ticketId> : GET da consulta com a chave correta
ingresso() { api GET "/api/partner/tickets/$1" -H "X-Api-Key: $KEY"; }
lista() { curl -s -m 60 -H "X-Api-Key: $KEY" "$API/api/partner/events"; }
# obj <evt_id> : o objeto desse evento na listagem (nada se ausente); vagas <evt_id> : só o availableSeats
obj() { lista | grep -oE "\{[^{}]*\"id\":\"$1\"[^{}]*\}"; }
vagas() { obj "$1" | grep -oE '"availableSeats":[0-9]+'; }
tid() { grep -oE 'tkt_[a-z2-7]{12}' | head -1; }
cod() { grep -oE '"code":"[A-Z2-9]{8}"' | head -1 | cut -d'"' -f4; }
# Rotas do organizador (F02). req/form imprimem "<status HTTP> <Location cru>".
req() { local jar=$1 path=$2; shift 2
  curl -s -o /dev/null -D - -b "$jar" "$@" "$WEB$path" | tr -d '\r' \
    | awk 'NR==1{s=$2} tolower($1)=="location:"{l=$2} END{print s, l}'; }
form() { local jar=$1 path=$2 n=$3 d=$4 v=$5 c=$6 p=$7; shift 7
  req "$jar" "$path" --data-urlencode "name=$n" --data-urlencode "startsAt=$d" \
    --data-urlencode "venue=$v" --data-urlencode "capacity=$c" --data-urlencode "price=$p" "$@"; }
# evento <jar> <nome> <lotação> <preço> : cria um rascunho pelo F02 e imprime o id
evento() { form "$1" /organizador/eventos "$2" "$FUTURO" "Bar F05" "$3" "$4" \
  | sed -nE 's#^303 /organizador/eventos/(evt_[a-z2-7]{12})\?ok=criado$#\1#p'; }
publicar() { req "$1" "/organizador/eventos/$2/publicar" -d ''; }
# editar <jar> <evento> <nome> <lotação> <preço>
editar() { form "$1" "/organizador/eventos/$2/editar" "$3" "$FUTURO" "Bar F05" "$4" "$5"; }
# evento_sql <id> <lotação> <PUBLISHED|CANCELLED> : evento do organizador A inserido direto no banco
evento_sql() {
  sql "insert into events (id, owner_id, name, venue, starts_at, capacity, price_cents, status, published_at, cancelled_at, updated_at)
       values ('$1', (select id from users where email='orga@catraca.dev'), 'Evento $1', 'Bar F05',
               now() + interval '30 days', $2, 10000, '$3', now(), case when '$3' = 'CANCELLED' then now() end, now())"
}
```

Formato da saída de `api`: o corpo, um espaço, o status HTTP, um espaço e o `Content-Type` (ex.: `{"error":"unauthorized"} 401 application/json`). Códigos de ingresso usam o alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`.

## Itens verificáveis

### Ambiente e gates

**C01. Subida a partir do clone**
```bash
./scripts/up.sh; echo "exit=$?"
docker compose ps --format '{{.Service}} {{.State}} {{.Health}}' | sort
curl -s $WEB/api/health; echo
```
Esperado: `exit=0`, sem nenhum passo antes; exatamente as linhas `app running healthy`, `db running healthy` e `worker running healthy`; `{"status":"ok"}`.

**C02. Os gates passam com os testes da F05**
```bash
./scripts/gates.sh 2>&1 | tee /tmp/f05_gates.log; echo "exit=${PIPESTATUS[0]}"
grep -oE 'tests/(unit|integration)/partner[^ ]*\.test\.ts' /tmp/f05_gates.log | sort -u
grep -E 'Test Files|Tests |GATES' /tmp/f05_gates.log
docker ps --filter label=com.docker.compose.project=catraca-test -q | wc -l
```
Esperado: `exit=0` e `GATES: OK`; ESLint e `tsc --noEmit` sem erros; os 8 arquivos `tests/unit/partner-auth.test.ts`, `tests/unit/partner-schemas.test.ts`, `tests/unit/partner-http.test.ts`, `tests/integration/partner.events.test.ts`, `tests/integration/partner.purchases.test.ts`, `tests/integration/partner.tickets.test.ts`, `tests/integration/partner.burst.test.ts` e `tests/integration/partner.cross.test.ts` aparecem; 0 falhas; contagem final `0`.

**C03. Rajada pela rota repetida nos gates (F05-CA07)**
```bash
grep -nE 'ROUNDS|rodada|createSignal|capacity: 5|30|sold_out|409|202' tests/integration/partner.burst.test.ts
for n in 1 2; do
  docker compose -f docker-compose.test.yml run --rm tests sh -c "npx prisma migrate deploy >/dev/null && npx vitest run tests/integration/partner.burst.test.ts"; echo "run$n=$?"
done
docker compose -f docker-compose.test.yml down -v --remove-orphans
```
Esperado: lendo o arquivo, o teste roda **5 rodadas**, cada uma com um **evento novo** de lotação 5 (`makeEvent`), dispara **30** chamadas ao handler `POST` da rota de compra liberadas juntas por um sinal explícito (`createSignal`, sem `sleep` como sincronização) e afirma, por rodada, exatamente 5 respostas `202`, 25 respostas `409` com `{"error":"sold_out"}`, 0 outros status, 5 ingressos no banco e `availableSeats` 0 na listagem; `run1=0` e `run2=0` (somando a execução de C02, 15 rodadas).

**C04. Chave de parceiro configurada sem alteração do compose**
```bash
docker compose config | grep -E 'PARTNER_API_KEY'
grep -n 'PARTNER_API_KEY' docker-compose.test.yml
docker compose exec -T app printenv PARTNER_API_KEY
```
Esperado: exatamente uma linha `PARTNER_API_KEY: catraca-parceiro-dev` (serviço `app`); no compose dos gates, `PARTNER_API_KEY: test-key`; o container do app imprime `catraca-parceiro-dev`.

**C05. Login do organizador A (para criar eventos pelo F02)**
```bash
req /dev/null /api/auth/login -c jar_a -d 'email=orga@catraca.dev&password=Catraca@123'
```
Esperado: `303 /organizador`.

### Listagem de eventos

**C06. CF-07: rascunho fora, publicado dentro, lotação nova refletida (R02, R03, R05)**
```bash
E1=$(evento jar_a "Show API" 2 "100,00"); echo "E1=$E1"
sql "select status, capacity, price_cents from events where id='$E1'"
obj "$E1" | wc -l
publicar jar_a "$E1"
obj "$E1"
editar jar_a "$E1" "Show API" 3 "100,00"
obj "$E1"
```
Esperado: `E1=evt_` seguido de 12 caracteres; `DRAFT|2|10000`; `0` (o rascunho não aparece); `303 /organizador/eventos/<E1>?ok=publicado`; exatamente `{"id":"<E1>","name":"Show API","startsAt":"2030-12-05T21:00:00-03:00","priceCents":10000,"availableSeats":2}`; `303 /organizador/eventos/<E1>?ok=atualizado`; exatamente o mesmo objeto com `"availableSeats":3`.

**C07. Formato da listagem e filtro por status (F05-CA02)**
```bash
E2=$(evento jar_a "Show Rascunho" 5 "30,00"); echo "E2=$E2"
evento_sql evt_f05_cancelado 5 CANCELLED
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' -H "X-Api-Key: $KEY" "$API/api/partner/events"
lista > /tmp/f05_lista.json; head -c 2 /tmp/f05_lista.json; echo; tail -c 2 /tmp/f05_lista.json; echo
grep -oE '\{[^{}]*\}' /tmp/f05_lista.json | wc -l
sql "select count(*) from events where status='PUBLISHED'"
grep -oE '\{[^{}]*\}' /tmp/f05_lista.json | grep -cvE '^\{"id":"evt_[a-z2-7]{12}","name":"[^"]*","startsAt":"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}-03:00","priceCents":[1-9][0-9]*,"availableSeats":[0-9]+\}$'
grep -cE "evt_f05_cancelado|$E2" /tmp/f05_lista.json
vagas "$E1"; cli vagas --evento "$E1"
```
Esperado: `E2=evt_…`; `200 application/json`; o corpo começa com `[{` e termina com `}]`; número de objetos igual à contagem de eventos `PUBLISHED` (os dois valores `1`); `0` objetos fora do formato exato (5 chaves, nessa ordem, `startsAt` com `-03:00`, inteiros); `0` (nem o cancelado nem o rascunho aparecem); `"availableSeats":3` e o utilitário com `"capacity":3,"occupied":0,"available":3` (mesmo valor de R05).

### Compra

**C08. Compra válida responde 202 pendente e ocupa vaga (F05-CA03, R06)**
```bash
comprar "$E1" '{"buyerEmail":"Ana.F05@Example.com","cardNumber":"4000000000000001"}' | tee /tmp/f05_c08.txt
T1=$(tid < /tmp/f05_c08.txt); C1=$(cod < /tmp/f05_c08.txt); echo "T1=$T1 C1=$C1"
grep -cE '^\{"ticketId":"tkt_[a-z2-7]{12}","code":"[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}","status":"pending"\} 202 application/json$' /tmp/f05_c08.txt
sql "select status, channel, user_id is null, buyer_email, price_paid_cents from tickets where id='$T1'"
vagas "$E1"
```
Esperado: a linha da compra casa o formato exato (contagem `1`): só `ticketId`, `code` e `status` `pending`, status HTTP `202`, `application/json`; o banco mostra `pending|partner|t|ana.f05@example.com|10000`; `"availableSeats":2`.

**C09. Sem chave ou com chave inválida, as 3 rotas respondem 401, inclusive com ids inexistentes (F05-CA01)**
```bash
N0=$(sql "select count(*) from tickets")
VAL='{"buyerEmail":"x@example.com","cardNumber":"4000000000000001"}'
for v in sem errada prefixo maiusculas vazia bearer; do
  case $v in
    sem) H=() ;;
    errada) H=(-H "X-Api-Key: chave-errada") ;;
    prefixo) H=(-H "X-Api-Key: ${KEY%?}") ;;
    maiusculas) H=(-H "X-Api-Key: $(echo "$KEY" | tr a-z A-Z)") ;;
    vazia) H=(-H "X-Api-Key;") ;;
    bearer) H=(-H "Authorization: Bearer $KEY") ;;
  esac
  api GET /api/partner/events "${H[@]}"
  api GET "/api/partner/tickets/$T1" "${H[@]}"
  api GET /api/partner/tickets/tkt_inexistente "${H[@]}"
  api POST "/api/partner/events/$E1/purchases" "${H[@]}" -H "Content-Type: application/json" -d "$VAL"
  api POST /api/partner/events/evt_inexistente/purchases "${H[@]}" -H "Content-Type: application/json" -d '{"cardNumber":"123"}'
done | sort | uniq -c
sql "select count(*) - $N0 from tickets"
api GET /api/partner/events -H "x-api-key: $KEY" | grep -oE ' [0-9]{3} application/json$'
```
Esperado: exatamente uma linha, `30 {"error":"unauthorized"} 401 application/json` (6 variantes × 5 chamadas, inclusive o corpo inválido para evento inexistente, que **não** vira 422); `0` ingressos novos; com a chave correta e o nome do cabeçalho em minúsculas, ` 200 application/json`.

**C10. Corpo inválido responde 422 sem criar ingresso (F05-CA05)**
```bash
N0=$(sql "select count(*) from tickets")
while IFS= read -r corpo; do comprar "$E1" "$corpo"; done <<'EOF' | sort | uniq -c
{"cardNumber":"123"}
{"buyerEmail":"t@example.com","cardNumber":"123"}
{"buyerEmail":"t@example.com","cardNumber":"400000000000001"}
{"buyerEmail":"t@example.com","cardNumber":"40000000000000011"}
{"buyerEmail":"t@example.com","cardNumber":"4000 0000 0000 0001"}
{"buyerEmail":"t@example.com","cardNumber":"400000000000000A"}
{"buyerEmail":"t@example.com","cardNumber":4000000000000001}
{"buyerEmail":"nao-e-email","cardNumber":"4000000000000001"}
{"buyerEmail":"","cardNumber":"4000000000000001"}
{"buyerEmail":"t@example.com"}
{"cardNumber":"4000000000000001"}
{"buyerEmail":"t@example.com","cardNumber":"4000000000000001"

[]
null
"texto"
EOF
comprar "$E1" "{\"buyerEmail\":\"t@example.com\",\"cardNumber\":\"4000000000000001\",\"pad\":\"$(head -c 20000 /dev/zero | tr '\0' a)\"}"
sql "select count(*) - $N0 from tickets"
vagas "$E1"
```
Esperado: exatamente uma linha, `16 {"error":"invalid_request"} 422 application/json` (cartão `"123"`, 15 e 17 dígitos, com espaços, com letra, cartão numérico, e-mail mal formado, e-mail vazio, campo faltando, JSON mal formado, corpo vazio, array, `null` e string); o corpo maior que 16 KiB também responde `{"error":"invalid_request"} 422 application/json`; `0` ingressos novos; `"availableSeats":2` (inalterado).

**C11. Ordem dos erros da compra: corpo → evento → vaga (F05-CA04, R07)**
```bash
E3=$(evento jar_a "Show Lotado" 1 "20,00"); publicar jar_a "$E3"
N0=$(sql "select count(*) from tickets")
INV='{"buyerEmail":"x@example.com","cardNumber":"123"}'
VAL='{"buyerEmail":"x@example.com","cardNumber":"4000000000000001"}'
comprar evt_inexistente "$INV"
comprar "$E2" "$INV"
comprar evt_f05_cancelado "$INV"
comprar evt_inexistente "$VAL"
comprar "$E2" "$VAL"
comprar evt_f05_cancelado "$VAL"
comprar "$E3" '{"buyerEmail":"lotado@example.com","cardNumber":"4000000000000003"}' | grep -oE '"status":"pending"\} 202'
vagas "$E3"
comprar "$E3" "$INV"
comprar "$E3" "$VAL"
sql "select count(*) - $N0 from tickets"
sql "select count(*) from tickets where event_id in ('$E2', 'evt_f05_cancelado')"
```
Esperado, na ordem: a publicação de `$E3` imprime `303 /organizador/eventos/<E3>?ok=publicado`; `{"error":"invalid_request"} 422 application/json` três vezes (corpo inválido vence evento inexistente, rascunho e cancelado); `{"error":"event_not_available"} 404 application/json` três vezes (inexistente, rascunho e cancelado); `"status":"pending"} 202`; `"availableSeats":0`; `{"error":"invalid_request"} 422 application/json` (corpo inválido vence falta de vaga); `{"error":"sold_out"} 409 application/json`; `1` ingresso novo; `0`. As compras em `$E3` acontecem antes de 30 s da compra com final 0003 (ela ainda está `pending`).

### Consulta de ingresso

**C12. Consulta de ingresso da API, `checkedIn` e inexistente (F05-CA06)**
```bash
for i in $(seq 1 20); do s=$(sql "select status from tickets where id='$T1'"); [ "$s" = confirmed ] && break; sleep 0.5; done; echo "T1=$s"
ingresso "$T1"
sql "update tickets set checked_in = true, checked_in_at = now() where id='$T1' and status='confirmed' returning id"
ingresso "$T1"
ingresso tkt_inexistente
ingresso "$E1"
```
Esperado: `T1=confirmed`; exatamente `{"ticketId":"<T1>","code":"<C1>","eventId":"<E1>","status":"confirmed","checkedIn":false} 200 application/json`; o `update` devolve `<T1>` (simula o check-in do F06); exatamente o mesmo objeto com `"checkedIn":true`; `{"error":"ticket_not_found"} 404 application/json` duas vezes (id inexistente e id de evento).

**C13. CF-09: ingresso do canal web consultável pela API com o mesmo código e status (R09)**
```bash
P=$(sql "select id from users where email='participante@catraca.dev'")
cli comprar --evento "$E1" --email participante@catraca.dev --cartao 4000000000000003 --canal web --participante "$P" | tee /tmp/f05_c13.json
TW=$(tid < /tmp/f05_c13.json); CW=$(cod < /tmp/f05_c13.json); echo "TW=$TW CW=$CW"; date +%s > /tmp/f05_c13.t
ingresso "$TW"
cli ingresso --id "$TW" | grep -oE '"code":"[A-Z2-9]{8}"|"status":"[a-z]+"|"channel":"web"'
```
Esperado: a compra imprime `"ok":true` com `"channel":"web"` e `"userId":"<P>"`; a API responde exatamente `{"ticketId":"<TW>","code":"<CW>","eventId":"<E1>","status":"pending","checkedIn":false} 200 application/json`; o utilitário mostra o **mesmo** `"code":"<CW>"`, `"status":"pending"` e `"channel":"web"`. (A mudança para `confirmed` é conferida no fim de C14.)

### Gateway e ciclo de vida pela API

**C14. CF-08: compra com final 0004 ocupa vaga, fica pendente e vira recusada liberando a vaga (F05-CA08, R05, R06, R08)**
```bash
ER=$(evento jar_a "Show Recusa" 2 "50,00"); publicar jar_a "$ER"
vagas "$ER"
comprar "$ER" '{"buyerEmail":"t2@example.com","cardNumber":"4000000000000004"}' | tee /tmp/f05_c14.txt
T2=$(tid < /tmp/f05_c14.txt); C2=$(cod < /tmp/f05_c14.txt); echo "T2=$T2 C2=$C2"
vagas "$ER"; ingresso "$T2"
sleep 25
ingresso "$T2"; vagas "$ER"
sleep 20
ingresso "$T2"; vagas "$ER"
sql "select status, channel, round(extract(epoch from updated_at - created_at)::numeric, 1) from tickets where id='$T2'"
echo "segundos desde C13: $(( $(date +%s) - $(cat /tmp/f05_c13.t) ))"
ingresso "$TW"
cli ingresso --id "$TW" | grep -oE '"code":"[A-Z2-9]{8}"|"status":"[a-z]+"'
```
Esperado: `303 …?ok=publicado`; `"availableSeats":2`; a compra responde `202` com `"status":"pending"`; logo depois `"availableSeats":1` e `{"ticketId":"<T2>","code":"<C2>","eventId":"<ER>","status":"pending","checkedIn":false} 200 application/json`; aos 25 s, ainda `"status":"pending"` e `"availableSeats":1`; aos 45 s, exatamente `{"ticketId":"<T2>","code":"<C2>","eventId":"<ER>","status":"declined","checkedIn":false} 200 application/json` e `"availableSeats":2`; o banco mostra `declined|partner|x` com 30,0 ≤ x ≤ 45,0; com pelo menos 45 s desde C13, `TW` aparece na API como `{"ticketId":"<TW>","code":"<CW>","eventId":"<E1>","status":"confirmed","checkedIn":false} 200 application/json` e o utilitário mostra o mesmo `"code":"<CW>"` e `"status":"confirmed"` (CF-09 depois da mudança de status).

**C15. Lado provedor de CF-17: evento cancelado sai da listagem, recusa compra e os ingressos aparecem estornado/cancelado (R11)**

Como o F07 ainda não existe nesta branch, o cancelamento é simulado por SQL com os mesmos efeitos definidos no PRD (evento `CANCELLED`, `confirmed` → `refunded`, `pending` → `cancelled`).
```bash
evento_sql evt_f05_c15 5 PUBLISHED
obj evt_f05_c15 | grep -oE '"availableSeats":[0-9]+'
TA=$(comprar evt_f05_c15 '{"buyerEmail":"c15a@example.com","cardNumber":"4000000000000001"}' | tid)
TB=$(comprar evt_f05_c15 '{"buyerEmail":"c15b@example.com","cardNumber":"4000000000000003"}' | tid)
for i in $(seq 1 12); do s=$(sql "select status from tickets where id='$TA'"); [ "$s" = confirmed ] && break; sleep 0.5; done; echo "TA=$s"
sql "update events set status='CANCELLED', cancelled_at=now(), updated_at=now() where id='evt_f05_c15'; update tickets set status = case status when 'confirmed' then 'refunded'::ticket_status else 'cancelled'::ticket_status end, updated_at=now() where event_id='evt_f05_c15' and status in ('pending','confirmed')"
obj evt_f05_c15 | wc -l
comprar evt_f05_c15 '{"buyerEmail":"c15c@example.com","cardNumber":"4000000000000001"}'
ingresso "$TA" | grep -oE '"status":"[a-z]+","checkedIn":false\} 200'
ingresso "$TB" | grep -oE '"status":"[a-z]+","checkedIn":false\} 200'
```
Esperado: `"availableSeats":5`; `TA=confirmed`; depois do cancelamento simulado, `0` (fora da listagem); `{"error":"event_not_available"} 404 application/json`; `"status":"refunded","checkedIn":false} 200` para `TA` e `"status":"cancelled","checkedIn":false} 200` para `TB`. (Verificação completa de CF-17, com o cancelamento real, no contrato do F07.)

### Concorrência (R07)

**C16. Passo 15 do Fluxo do avaliador: 30 compras simultâneas em lotação 5, em dois eventos novos (F05-CA07)**
```bash
E4=$(evento jar_a "Show Carga 4" 5 "10,00"); publicar jar_a "$E4"; echo "E4=$E4"
seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" \
  -X POST "$API/api/partner/events/$E4/purchases" \
  -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' | sort | uniq -c
E5=$(evento jar_a "Show Carga 5" 5 "10,00"); publicar jar_a "$E5"; echo "E5=$E5"
seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" \
  -X POST "$API/api/partner/events/$E5/purchases" \
  -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' | sort | uniq -c
sleep 10
sql "select event_id = '$E4', count(*) filter (where status = 'confirmed'), count(*) filter (where status in ('pending','confirmed')), count(*) from tickets where event_id in ('$E4','$E5') group by event_id order by 1 desc"
vagas "$E4"; vagas "$E5"
```
Esperado: cada publicação imprime `303 /organizador/eventos/<id>?ok=publicado`; cada rajada imprime exatamente duas linhas, `5 202` e `25 409` (espaços à esquerda ignorados; nenhum `5xx` nem outro status); depois de 10 s, o banco mostra exatamente `t|5|5|5` e `f|5|5|5` (5 confirmados e nenhum ingresso a mais em cada evento); `"availableSeats":0` para os dois.

**C17. Rajada repetida com `scripts/rajada.sh` (três eventos novos)**
```bash
./scripts/rajada.sh --help | head -5
./scripts/rajada.sh 3; echo "exit=$?"
```
Esperado: a ajuda descreve o uso (`rajada.sh [rodadas]`) e as variáveis `WEB`/`API`, `KEY`, `ORG_EMAIL`/`ORG_PASSWORD`; a execução imprime exatamente 3 linhas no formato `rodada <n> <evt_id> 202=5 409=25 outros=0 OK` (n = 1, 2, 3, cada uma com um `evt_` diferente) e `exit=0`.

### Erro inesperado

**C18. Erro inesperado vira 500 `internal_error` sem stack; a chave continua verificada antes**
```bash
docker compose stop db
api GET /api/partner/events -H "X-Api-Key: $KEY"
api GET /api/partner/events
comprar "$E1" '{"buyerEmail":"erro@example.com","cardNumber":"4000000000000001"}'
ingresso "$T1"
docker compose start db && docker compose up -d --wait; echo "wait_exit=$?"
api GET /api/partner/events -H "X-Api-Key: $KEY" | grep -oE ' 200 application/json$'
docker compose logs app | grep -c '\[api-parceiros\] erro inesperado'
docker compose logs app | grep -c '4000000000000001'
```
Esperado: com o banco parado, exatamente `{"error":"internal_error"} 500 application/json` para a listagem, a compra (corpo válido) e a consulta (nenhum stack, mensagem do Prisma ou HTML no corpo); sem chave, `{"error":"unauthorized"} 401 application/json` (a chave é verificada sem tocar no banco); `wait_exit=0`; depois da volta do banco, ` 200 application/json`; o log do app tem pelo menos 1 linha `[api-parceiros] erro inesperado`; `0` ocorrências do número do cartão no log.

### Inspeção de código e escopo

**C19. Toda compra passa por `purchaseTicket`; vagas só por `seats.ts`; rotas dinâmicas; chave em tempo constante**
```bash
find src/app/api/partner -name route.ts | sort
grep -L 'export const dynamic = "force-dynamic"' $(find src/app/api/partner -name route.ts)
grep -rhoE 'from "@/[^"]+"' src/app/api/partner | sort -u
grep -rhoE 'from "@/[^"]+"' src/server/partner | sort -u
grep -nE 'purchaseTicket\(|getTicket\(|channel: "partner"|countOccupiedSeats\(|computeAvailableSeats\(' src/server/partner/service.ts
grep -rnE 'ticket\.(create|createMany|update|updateMany|upsert|delete|deleteMany|count|groupBy|aggregate)\(|withEventLock|\$executeRaw|\$queryRaw|FOR UPDATE' src/server/partner src/app/api/partner
grep -rnE 'timingSafeEqual' src/server/partner
grep -rnE 'from "@/(app/|server/(storefront|vitrine|showcase|checkin|check-in|dashboard|painel|cancel))' src/server/partner src/app/api/partner
```
Esperado:
- exatamente 3 arquivos: `src/app/api/partner/events/[eventId]/purchases/route.ts`, `src/app/api/partner/events/route.ts` e `src/app/api/partner/tickets/[ticketId]/route.ts`;
- `grep -L` não imprime nada (os 3 declaram `force-dynamic`);
- as rotas importam só `from "@/server/partner"` (uma única linha);
- o módulo importa só de `@/lib/time`, `@/server/auth/schemas`, `@/server/db`, `@/server/errors`, `@/server/purchase` (o barril, sem subcaminho) e `@/server/seats`, e as linhas de `@/server/purchase` e `@/server/seats` estão presentes;
- `service.ts` contém `purchaseTicket(` com `channel: "partner"`, `getTicket(`, `countOccupiedSeats(` e `computeAvailableSeats(`;
- o grep de escrita/contagem/trava própria não imprime nada (nenhum ingresso inserido fora do `purchaseTicket`, nenhuma contagem de vagas fora de `seats.ts`);
- `timingSafeEqual` aparece em `src/server/partner/auth.ts`;
- o último grep não imprime nada (nenhum import de páginas nem de módulos de F04/F06/F07).

**C20. Escopo da branch: só arquivos da F05**
```bash
git fetch -q origin main
git diff --name-only origin/main...HEAD
git diff --name-only origin/main...HEAD | grep -vE '^(src/app/api/partner/|src/server/partner/|tests/(unit|integration)/partner[^/]*\.test\.ts$|tests/helpers/partner\.ts$|docs/features/F05-api-parceiros/|scripts/rajada\.sh$|project-state\.json$)' | wc -l
git diff --stat origin/main...HEAD -- docker-compose.yml docker-compose.test.yml Dockerfile package.json package-lock.json prisma tests/helpers/db.ts tests/helpers/async.ts tests/helpers/events.ts src/server/errors.ts src/server/seats.ts src/server/event-lock.ts src/server/purchase src/server/events src/server/auth src/app/organizador src/app/page.tsx src/app/eventos src/app/meus-ingressos src/app/layout.tsx AGENTS.md README.md | wc -l
git show "$(git merge-base origin/main HEAD)":project-state.json > /tmp/f05_ps_base.json
docker run --rm -v "$PWD/project-state.json:/a/head.json:ro" -v /tmp/f05_ps_base.json:/a/base.json:ro node:22-bookworm-slim \
  node -e 'const a=require("/a/base.json"),b=require("/a/head.json");delete a.features.F05;delete b.features.F05;console.log(JSON.stringify(a)===JSON.stringify(b)?"so_F05":"OUTRAS_CHAVES_ALTERADAS")'
```
Esperado: a lista de arquivos alterados contém só caminhos de `src/app/api/partner/`, `src/server/partner/`, `tests/**/partner*`, `tests/helpers/partner.ts`, `docs/features/F05-api-parceiros/`, `scripts/rajada.sh` e `project-state.json` (os listados na spec em "Arquivos fora da pasta da feature"); a contagem de arquivos fora do escopo é `0`; o `git diff --stat` dos arquivos protegidos tem `0` linhas; a comparação do `project-state.json` imprime `so_F05`.

**C21. Cobertura dos testes automatizados**: na saída de C02, os 8 arquivos da F05 passam, e a leitura deles confirma que cobrem:
- `tests/unit/partner-auth.test.ts`: chave exata aceita; ausente, vazia, diferente, prefixo, maiúsculas e `Bearer` recusadas; sem chave configurada tudo é recusado; a chave é lida do ambiente a cada chamada;
- `tests/unit/partner-schemas.test.ts`: corpo válido com e-mail normalizado; todos os corpos inválidos de C10 (inclusive JSON mal formado, corpo vazio, `null`, array, string, cartão numérico) e o corpo acima de 16 KiB;
- `tests/unit/partner-http.test.ts`: `partnerRoute` responde 401 sem chamar o handler; exceção vira `500 {"error":"internal_error"}` sem a mensagem nem o stack, com log `[api-parceiros]`; `Content-Type: application/json`; `mapPurchaseError` com `invalid_card` e `invalid_buyer_email` → `invalid_request`, `event_not_available`, `sold_out`, `invalid_channel`/`TicketCodeGenerationError`/`Error` → `internal_error`;
- `tests/integration/partner.events.test.ts`: 401; só publicados (rascunho e cancelado fora); chaves exatas e na ordem; `startsAt` com `-03:00`; `availableSeats` contando só `pending` e `confirmed`; lista vazia `[]`;
- `tests/integration/partner.purchases.test.ts`: 401 antes do corpo e do evento; 202 com o formato exato e a linha `partner`/sem usuário no banco; 422 para os corpos inválidos sem criar ingresso; a ordem 422 → 404 (inexistente, rascunho, cancelado) → 409;
- `tests/integration/partner.tickets.test.ts`: 401 com id inexistente; 200 com as 5 chaves para ingresso da API e da vitrine; `checkedIn` refletido; todos os status; 404 `ticket_not_found`;
- `tests/integration/partner.burst.test.ts`: o descrito em C03;
- `tests/integration/partner.cross.test.ts`: CF-07 com os serviços do F02 (rascunho fora; publicado com `priceCents` 10000 e `availableSeats` 2; lotação 3 refletida), CF-08 (final 0004: vaga ocupada enquanto `pending`, `declined` e vaga liberada depois de `applyDueGatewayResponses`) e CF-09 (ingresso `web` do `purchaseTicket` com o mesmo código e status, antes e depois da confirmação).

### Encerramento

**C22. Derrubar encerra tudo**
```bash
./scripts/down.sh; echo "exit=$?"
docker ps --filter label=com.docker.compose.project=catraca --format '{{.Names}}' | wc -l
curl -s -o /dev/null $WEB/; echo "curl_exit=$?"
```
Esperado: `exit=0`; contagem `0`; `curl_exit=7`.

**C23. Limpeza**
```bash
./scripts/down.sh --volumes; docker ps --filter label=com.docker.compose.project=catraca -q | wc -l
rm -f jar_a /tmp/f05_*
```
Esperado: `0`.

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F05-CA01: sem `X-Api-Key` ou com chave errada, as 3 rotas respondem `401 {"error":"unauthorized"}`, inclusive com ids inexistentes | C09, C18 (401 sem tocar no banco), C21 |
| F05-CA02: `GET /api/partner/events` → `200` com itens de exatamente `id`, `name`, `startsAt` (ISO com offset), `priceCents`, `availableSeats`, só publicados e não cancelados (R02, R05) | C06, C07, C15, C21 |
| F05-CA03: compra válida → `202 {"ticketId","code","status":"pending"}` (R06) | C08, C14, C21 |
| F05-CA04: ordem dos erros: corpo inválido em evento inexistente → `422`; corpo válido em rascunho, cancelado ou inexistente → `404 event_not_available`; corpo válido sem vaga → `409 sold_out` (R07) | C11, C15, C21 |
| F05-CA05: `{"cardNumber":"123"}`, e-mail mal formado, campo faltando ou JSON inválido → `422 {"error":"invalid_request"}` | C10, C21 |
| F05-CA06: `GET /api/partner/tickets/{id}` → `200` com exatamente `ticketId`, `code`, `eventId`, `status`, `checkedIn`, para ingressos da API e da vitrine; inexistente → `404 {"error":"ticket_not_found"}` | C12, C13, C14, C21 |
| F05-CA07: duas rodadas, cada uma num evento novo de lotação 5, de 30 compras simultâneas → exatamente 5 × `202` e 25 × `409` (R07) | C16 (passo 15, E4 e E5), C17 (mais 3 rodadas), C03 e C02 (5 rodadas por execução nos gates), C19 (compra só por `purchaseTicket`) |
| F05-CA08: com o final 0004, `availableSeats` cai 1 enquanto `pending` e volta a subir quando `declined` (R05, R06, R08) | C14, C21 |
| **CF-07 (F02 → F05), verificação completa:** rascunho do F02 fora de `GET /api/partner/events`; publicado aparece com o `id` do evento, `priceCents` 10000 e `availableSeats` 2; depois de mudar a lotação para 3 no F02, `availableSeats` reflete a nova lotação (R02, R03, R05) | C06 (rotas reais do organizador), C07 (rascunho e cancelado fora), C21 (`partner.cross.test.ts`) |
| **CF-08 (F03 → F05), verificação completa:** compra pela API com final 0004 cria pelo serviço do F03 um `pending` que ocupa vaga e, depois da resposta do worker, aparece `declined` em `GET /tickets/{id}`, com a vaga liberada na listagem (R05, R06, R08) | C14 (worker real, escala 1), C19 (compra por `purchaseTicket`), C21 |
| **CF-09 (F03 → F05), verificação completa:** ingresso criado pelo serviço de compra do F03 com canal `web` é consultável em `GET /api/partner/tickets/{id}` com o mesmo código e status (R09) | C13 (`scripts/compra.ts comprar --canal web`, `pending`), C14 (mesmo ingresso já `confirmed`), C21 |
| CF-17 (F05 → F07), **lado provedor**: evento cancelado sai da listagem, a compra responde `404 event_not_available` e a consulta mostra `refunded`/`cancelled` | C15 (cancelamento simulado por SQL), C11 (cancelado → 404). Verificação completa (cancelamento real pela página de gestão, em até 10 s) no contrato do F07 |

## Formato do relatório de avaliação

O relatório fica em `docs/features/F05-api-parceiros/reports/AAAA-MM-DD-eval-NN.md` (NN sequencial a partir de `01`). É um arquivo novo a cada avaliação, commitado sozinho e **nunca editado** depois; item reprovado volta para correção e gera um relatório novo. Ele contém:
- data e hora;
- commit avaliado (hash completo) e branch (`feat/F05-api-parceiros`);
- ferramenta e modelo do avaliador;
- local de execução (clone limpo em `/tmp/catraca-f05`);
- os pré-requisitos P1–P5 conferidos;
- uma tabela com item (C01–C23), veredito (APROVADO/REPROVADO) e evidência (trecho da saída do comando ou resposta HTTP);
- o veredito final (APROVADO somente se todos os itens forem aprovados).
