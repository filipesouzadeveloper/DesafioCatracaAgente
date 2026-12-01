# Contrato de avaliação — F07. Cancelamento de evento

Este contrato é o acordo entre quem implementa e quem avalia o F07. O avaliador é um agente de contexto separado do implementador. Ele executa **todos** os itens abaixo, na ordem, no commit indicado, e registra para cada item o veredito (APROVADO ou REPROVADO) e a evidência (saída do comando ou resposta HTTP). Cada item define um resultado esperado objetivo; qualquer divergência reprova o item.

O F07 é exercitado no ambiente real (modo padrão, `GATEWAY_DELAY_SCALE=1`) e junto com **todas** as features anteriores, já integradas na `main`: eventos criados e publicados pelas rotas da F02; compras pela vitrine (F04), pela API de parceiros (F05) e pelo utilitário do F03 (`scripts/compra.ts`); confirmações pelo worker real; check-in e painel da F06. As integrações CF-14 a CF-18 são verificadas **separadamente**, uma por item, e a vitrine (CF-16) e a API (CF-17) têm itens próprios, porque a consulta "eventos à venda" existe em dois módulos (`src/server/storefront` e `src/server/partner`).

**Convenções dos comandos** (lições da Wave 3, registradas no AGENTS.md):
- O Next repete o texto renderizado dentro de `self.__next_f.push(...)` no mesmo HTML. Por isso o HTML é salvo **numa linha só** e os itens usam `grep -c` (presença: `1` ou `0`) ou a tag inteira; nunca a contagem de uma string solta.
- Consultas que ordenam por coluna enum usam `::text`.
- O React 19 (inclusive o embutido no Next 15) sempre escreve `<form action="…" method="…">`, com `action` antes de `method`, qualquer que seja a ordem no JSX. As buscas pela tag `<form>` seguem essa ordem.
- Nenhum comando corta a saída com `head -N` quando o esperado depende de vários arquivos.

## Pré-requisitos de ambiente

- **P1.** Host com Linux, macOS ou WSL, Docker com Compose v2.20+, Git, bash, curl, `awk`, `sed`, **GNU grep** e `paste`. Se o `grep` do shell for um alias ou função para outra ferramenta (ex.: `ugrep`), rode `unset -f grep; unalias grep 2>/dev/null` antes de começar. Node **não** é necessário no host.
- **P2.** Nenhum container do projeto rodando antes de começar: `docker ps --filter label=com.docker.compose.project=catraca -q` vazio. Se houver algum, pare e avise quem pediu a avaliação (outras sessões compartilham o projeto e a porta).
- **P3.** Porta 3000 livre: `curl -s -o /dev/null http://localhost:3000` precisa falhar (código de saída 7).
- **P4.** Clone limpo do commit avaliado numa pasta que não existe:
  ```bash
  rm -rf /tmp/catraca-f07
  git clone https://github.com/filipesouzadeveloper/DesafioCatracaAgente.git /tmp/catraca-f07 && cd /tmp/catraca-f07 && git checkout <commit>
  ```
  O commit `<commit>` precisa estar na branch `feat/F07-cancelamento` enviada ao GitHub (`git ls-remote origin feat/F07-cancelamento` mostra o hash ou um descendente dele).
- **P5.** Banco zerado: dentro do clone, `./scripts/down.sh --volumes` antes de C01.

## Variáveis e funções auxiliares

Os comandos são bash e rodam na raiz do clone avaliado, todos no **mesmo shell** (os itens reaproveitam variáveis como `$E1` e `$T1`). Defina uma vez, **antes de C01**:

```bash
export WEB=http://localhost:3000 API=http://localhost:3000 KEY=catraca-parceiro-dev
FUTURO="2030-12-05T21:00"
sql() { docker compose exec -T db psql -U catraca -d catraca -tAc "$1"; }
cli() { docker compose exec -T app npx tsx scripts/compra.ts "$@"; }
tid() { grep -oE 'tkt_[a-z2-7]{12}' | head -1; }
# req <jar> <caminho> [args do curl…]: imprime "<status HTTP> <header Location cru>"
req() { local jar=$1 path=$2; shift 2
  curl -s -o /dev/null -D - -b "$jar" "$@" "$WEB$path" | tr -d '\r' \
    | awk 'NR==1{s=$2} tolower($1)=="location:"{l=$2} END{print s, l}'; }
# pagina <jar> <caminho>: salva o corpo NUMA LINHA SÓ em /tmp/f07.html e imprime o status
pagina() { curl -s -o /tmp/f07.raw -w "%{http_code}\n" -b "$1" "$WEB$2"; tr -d '\r\n' < /tmp/f07.raw > /tmp/f07.html; }
# tem <texto>: 1 se o texto está na última página salva, 0 se não
tem() { grep -cF -- "$1" /tmp/f07.html; }
# Rotas do organizador (F02) e do cancelamento (F07)
criar() { req "$1" /organizador/eventos --data-urlencode "name=$2" --data-urlencode "startsAt=$FUTURO" \
    --data-urlencode "venue=Bar F07" --data-urlencode "capacity=$3" --data-urlencode "price=$4" | grep -oE 'evt_[a-z2-7]{12}'; }
publicar() { req "$1" "/organizador/eventos/$2/publicar" -d ''; }
editar() { req "$1" "/organizador/eventos/$2/editar" --data-urlencode "name=$3" --data-urlencode "startsAt=$FUTURO" \
    --data-urlencode "venue=Bar F07" --data-urlencode "capacity=$4" --data-urlencode "price=$5"; }
cancelar() { req "$1" "/organizador/eventos/$2/cancelar" -d ''; }
# Vitrine (F04)
comprar_web() { req "$1" "/eventos/$2/comprar" --data-urlencode "cardNumber=$3"; }
# linha <código>: a linha de "Meus ingressos" desse código na última página salva, ou AUSENTE
linha() { grep -q "<tr data-codigo=\"$1\"" /tmp/f07.html || { echo AUSENTE; return; }
  sed -E "s|.*(<tr data-codigo=\"$1\")|\1|" /tmp/f07.html | sed -E 's|</tr>.*|</tr>|'; }
# API de parceiros (F05): imprimem "<corpo> <status HTTP>"
comprar_api() { curl -s -m 60 -w ' %{http_code}\n' -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
    -d "{\"buyerEmail\":\"$2\",\"cardNumber\":\"$3\"}" "$API/api/partner/events/$1/purchases"; }
ingresso() { curl -s -m 60 -w ' %{http_code}\n' -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$1"; }
lista() { curl -s -m 60 -H "X-Api-Key: $KEY" "$API/api/partner/events"; }
# Ingressos no banco
st() { sql "select status from tickets where id='$1'"; }
cod() { sql "select code from tickets where id='$1'"; }
# espera <segundos> <tkt>=<status> …: imprime "ok <n>s" ou "timeout"
espera() { local max=$1; shift; local t0; t0=$(date +%s)
  while :; do local ok=1; for p in "$@"; do [ "$(st "${p%%=*}")" = "${p#*=}" ] || ok=0; done
    [ $ok = 1 ] && { echo "ok $(( $(date +%s) - t0 ))s"; return 0; }
    [ $(( $(date +%s) - t0 )) -ge "$max" ] && { echo "timeout"; return 1; }; sleep 0.5; done; }
# Check-in e painel (F06)
checkin() { local r; r=$(req "$1" "/organizador/eventos/$2/checkin" --data-urlencode "code=$3"); echo "$r"
  case "$r" in "303 /organizador/eventos/"*) curl -s -b "$1" "$WEB${r#* }" | grep -oE 'data-checkin-resultado="[a-z_]+">[^<]*';; esac; }
painel() { curl -s -b "$1" "$WEB/organizador/eventos/$2" | grep -oE 'data-metrica="[a-z]+">[^<]*' \
    | sed -E 's/^data-metrica="([a-z]+)">/\1=/' | paste -sd' '; }
# snap <evento>: estado do evento e dos ingressos numa linha (para comparar antes/depois)
snap() { sql "select status, cancelled_at, updated_at from events where id='$1'" | paste -sd' '
  sql "select id, status::text, updated_at from tickets where event_id='$1' order by id" | paste -sd' '; }
```

Cartões: `4000000000000001` aprova em 2,0–4,5 s; `4000000000000002` recusa em 2–5 s; `4000000000000003` aprova em 30–40 s (fica `pending` nesse intervalo). Para o visitante, use `/dev/null` como jar.

## Itens verificáveis

### Ambiente e gates

**C01. Subida a partir do clone**
```bash
./scripts/up.sh; echo "exit=$?"
curl -s $WEB/api/health; echo
docker compose ps --format '{{.Service}} {{.State}} {{.Health}}' | sort
```
Esperado: `exit=0`; `{"status":"ok"}`; exatamente `app running healthy`, `db running healthy` e `worker running healthy`.

**C02. Os gates passam com os testes do F07**
```bash
GATES_PROJECT=catraca-test-f07 ./scripts/gates.sh 2>&1 | tee /tmp/f07_gates.log; echo "exit=${PIPESTATUS[0]}"
grep -oE 'tests/(unit|integration)/cancellation[^ ]*\.test\.ts' /tmp/f07_gates.log | sort -u
grep -E 'Test Files|Tests |GATES' /tmp/f07_gates.log
docker ps --filter label=com.docker.compose.project=catraca-test-f07 -q | wc -l
```
Esperado: `exit=0` e `GATES: OK`; ESLint e `tsc --noEmit` sem erros; aparecem exatamente os 5 arquivos `tests/integration/cancellation.concurrency.test.ts`, `tests/integration/cancellation.cross.test.ts`, `tests/integration/cancellation.routes.test.ts`, `tests/integration/cancellation.service.test.ts` e `tests/unit/cancellation-messages.test.ts`; 0 falhas; contagem final `0`.

**C03. Provas de concorrência repetidas isoladamente (CA04, CA05)**
```bash
grep -nE 'pg_stat_activity|applyDueGatewayResponses|createSignal|withEventLock|rodada|ROUNDS' tests/integration/cancellation.concurrency.test.ts
for n in 1 2; do
  docker compose -p catraca-test-f07 -f docker-compose.test.yml run --rm tests sh -c "npx prisma migrate deploy >/dev/null && npx vitest run tests/integration/cancellation.concurrency.test.ts"; echo "run$n=$?"
done
docker compose -p catraca-test-f07 -f docker-compose.test.yml down -v --remove-orphans
```
Esperado: lendo o arquivo, há:
- (a) **janela do worker:** uma transação que roda `applyDueGatewayResponses` do worker e mantém a linha de um ingresso `pending` confirmada sem commit; o cancelamento é disparado; a transação do worker só faz commit depois que `pg_stat_activity` mostra o `UPDATE` de ingressos do cancelamento bloqueado por lock; o teste afirma que o ingresso termina `refunded` (nunca `confirmed`);
- (b) cancelamento primeiro e worker depois: o ingresso continua `cancelled`;
- (c) o cancelamento espera uma `withEventLock` aberta por outra transação (observado em `pg_stat_activity`);
- (d) **5 rodadas** de 30 compras + 1 cancelamento liberados pelo mesmo `createSignal` (sem `sleep` como sincronização), afirmando 0 ingressos `pending`/`confirmed` depois do cancelamento e `cancelled` = sucessos;
- as duas execuções isoladas terminam com `run1=0` e `run2=0`.

### Preparação e seção na página de gestão

**C04. Logins, eventos e ingressos de todos os canais**

Rode o bloco inteiro de uma vez.
```bash
req /dev/null /api/auth/login -c jar_a -d 'email=orga@catraca.dev&password=Catraca@123'
req /dev/null /api/auth/login -c jar_b -d 'email=orgb@catraca.dev&password=Catraca@123'
req /dev/null /api/auth/login -c jar_p -d 'email=participante@catraca.dev&password=Catraca@123'
E1=$(criar jar_a "Show F07 Principal" 10 "100,00"); publicar jar_a "$E1"
E2=$(criar jar_a "Show F07 Rascunho" 5 "80,00")
E3=$(criar jar_a "Show F07 Unico" 5 "50,00"); publicar jar_a "$E3"
echo "E1=$E1 E2=$E2 E3=$E3"
comprar_web jar_p "$E1" 4000000000000001
T1=$(sql "select id from tickets where event_id='$E1' and channel='web'"); echo "T1=$T1"
R2=$(comprar_api "$E1" parceiro.f07@exemplo.com 4000000000000001); echo "$R2"; T2=$(echo "$R2" | tid)
R3=$(comprar_api "$E1" pendente.f07@exemplo.com 4000000000000003); echo "$R3"; T3=$(echo "$R3" | tid); T3_T0=$(date +%s)
R4=$(comprar_api "$E1" recusado.f07@exemplo.com 4000000000000002); echo "$R4"; T4=$(echo "$R4" | tid)
T5=$(cli comprar --evento "$E3" --email unico.f07@exemplo.com --cartao 4000000000000001 --canal partner | tid)
echo "T2=$T2 T3=$T3 T4=$T4 T5=$T5"
espera 20 "$T1=confirmed" "$T2=confirmed" "$T4=declined" "$T5=confirmed"
echo "T3: $(st "$T3")"
checkin jar_a "$E1" "$(cod "$T2")"
ingresso "$T2"
painel jar_a "$E1"
painel jar_a "$E3"
```
Esperado:
- os três logins respondem `303 /organizador`, `303 /organizador` e `303 /`; `E1`, `E2`, `E3` e `T1` a `T5` preenchidos (`evt_…`, `tkt_…`);
- a compra pela vitrine responde `303 /meus-ingressos?ok=compra`; as três compras pela API respondem `{"ticketId":"tkt_…","code":"…","status":"pending"} 202`;
- `espera` imprime `ok <n>s`; `T3: pending`;
- o check-in de T2 imprime `303 /organizador/eventos/<E1>?checkin=liberada` e `data-checkin-resultado="liberada">Entrada liberada`;
- `ingresso "$T2"` mostra `"status":"confirmed"` e `"checkedIn":true` com status `200` (**check-in da F06 refletido na API da F05**, nota do `project-state.json`);
- painel de E1: `confirmados=2 pendentes=1 checkins=1 vagas=7 receita=R$ 200,00 estornados=0`; painel de E3: `confirmados=1 pendentes=0 checkins=0 vagas=4 receita=R$ 50,00 estornados=0`.

**C05. A seção mostra o passo certo para cada status, e a confirmação não muda nada**
```bash
pagina jar_a "/organizador/eventos/$E2"
echo "rascunho: $(tem 'O cancelamento fica disponível depois que o evento for publicado.') $(tem 'Cancelar evento</button>') $(tem "action=\"/organizador/eventos/$E2/cancelar\"")"
pagina jar_a "/organizador/eventos/$E1"
echo "publicado: $(tem '<section id="cancelamento">') $(tem 'Cancelar evento</button>') $(tem "<form action=\"/organizador/eventos/$E1\" method=\"get\"") $(tem 'name="cancelar"') $(tem 'value="confirmar"') $(tem 'data-cancelamento-confirmacao') $(tem "action=\"/organizador/eventos/$E1/cancelar\"") $(tem "action=\"/organizador/eventos/$E1/editar\"")"
S0=$(snap "$E1")
pagina jar_a "/organizador/eventos/$E1?cancelar=confirmar"
echo "confirmação: $(tem '<p role="alert" data-cancelamento-confirmacao="">Esta ação é irreversível. Confirmar cancelamento?</p>') $(tem "<form action=\"/organizador/eventos/$E1/cancelar\" method=\"post\"") $(tem 'Confirmar cancelamento</button>') $(tem "href=\"/organizador/eventos/$E1\">Voltar</a>")"
[ "$S0" = "$(snap "$E1")" ] && echo "nada mudou"
```
Esperado:
- `rascunho: 1 0 0` (texto de rascunho, sem botão nem formulário de cancelamento);
- `publicado: 1 1 1 1 1 0 0 1` (seção presente, botão "Cancelar evento" num formulário `GET` para a própria gestão com `cancelar=confirmar`, **sem** confirmação nem `POST` de cancelamento ainda, e o formulário de edição da F02 presente: a página está aberta antes do cancelamento, CF-14);
- `confirmação: 1 1 1 1`;
- `nada mudou`.

**C06. Rascunho não pode ser cancelado (CA01)**
```bash
cancelar jar_a "$E2"
pagina jar_a "/organizador/eventos/$E2?cancelamento=rascunho"
tem '<p role="alert" data-cancelamento-resultado="rascunho">Apenas eventos publicados podem ser cancelados</p>'
sql "select status, cancelled_at is null from events where id='$E2'"
```
Esperado: `303 /organizador/eventos/<E2>?cancelamento=rascunho`; `1`; `DRAFT|t`.

**C07. Isolamento: só o dono cancela (CA06, R13)**
```bash
S0=$(snap "$E1")
cancelar jar_b "$E1"; curl -s -b jar_b -d '' "$WEB/organizador/eventos/$E1/cancelar"; echo
cancelar jar_p "$E1"; curl -s -b jar_p -d '' "$WEB/organizador/eventos/$E1/cancelar"; echo
cancelar /dev/null "$E1"
req jar_b "/organizador/eventos/$E1/cancelar"
cancelar jar_a evt_inexistente0
[ "$S0" = "$(snap "$E1")" ] && echo "nada mudou"
```
Esperado: `404` (sem `Location`) e corpo exatamente `Evento não encontrado`; `403` e corpo `Acesso restrito a organizadores`; `303 /entrar?next=%2Forganizador%2Feventos%2F<E1>`; o `GET` de B responde `404`; o evento inexistente responde `404`; `nada mudou` (E1 continua publicado, ingressos intactos).

### Cancelamento

**C08. Cancelar um evento publicado: tudo de uma vez, dentro da resposta (CA01, CA03)**
```bash
t0=$(date +%s%N); cancelar jar_a "$E1"; t1=$(date +%s%N); echo "ms=$(( (t1 - t0) / 1000000 ))"
sql "select status, cancelled_at is not null from events where id='$E1'"
for t in "$T1" "$T2" "$T3" "$T4"; do echo "$t $(st "$t")"; done
sql "select count(*) from tickets where event_id='$E1' and status in ('pending','confirmed')"
docker compose logs app 2>&1 | grep -F "[cancelamento] evento $E1"
```
Esperado: `303 /organizador/eventos/<E1>?cancelamento=ok`; `ms` menor que `10000`; `CANCELLED|t`; `T1 refunded`, `T2 refunded`, `T3 cancelled`, `T4 declined` (lidos logo depois da resposta, sem espera); contagem `0`; uma linha de log com `2 estornados, 1 cancelados`.

**C09. A página depois do cancelamento (CA01, CA02, lado página de CF-14)**
```bash
pagina jar_a "/organizador/eventos/$E1?cancelamento=ok"
echo "$(tem 'Status: Cancelado') $(tem '<p role="status" data-cancelamento-resultado="ok">Evento cancelado. Ingressos confirmados foram estornados e pendentes foram cancelados.</p>') $(tem 'Este evento foi cancelado e não pode mais ser editado.')"
echo "$(tem "action=\"/organizador/eventos/$E1/editar\"") $(tem "action=\"/organizador/eventos/$E1/publicar\"") $(tem 'Cancelar evento</button>') $(tem "action=\"/organizador/eventos/$E1/cancelar\"")"
pagina jar_a "/organizador/eventos/$E1?cancelar=confirmar"
echo "$(tem 'data-cancelamento-confirmacao') $(tem 'Este evento foi cancelado.')"
```
Esperado: `1 1 1`; `0 0 0 0` (sem edição, sem "Publicar", sem botão nem formulário de cancelamento); `0 1` (a etapa de confirmação não aparece em evento cancelado).

**C10. A F02 recusa edição e publicação forjadas (CA02, CF-14)**
```bash
S0=$(sql "select name, capacity, price_cents, status from events where id='$E1'")
editar jar_a "$E1" "Nome Novo" 50 "200,00"
publicar jar_a "$E1"
pagina jar_a "/organizador/eventos/$E1?erro=cancelado"; tem 'Evento cancelado não pode ser editado'
[ "$S0" = "$(sql "select name, capacity, price_cents, status from events where id='$E1'")" ] && echo "nada mudou"
```
Esperado: `303 /organizador/eventos/<E1>?erro=cancelado` nas duas; `1`; `nada mudou`.

**C11. Cancelar de novo não tem efeito**
```bash
S0=$(snap "$E1")
cancelar jar_a "$E1"
pagina jar_a "/organizador/eventos/$E1?cancelamento=ja_cancelado"
tem '<p role="alert" data-cancelamento-resultado="ja_cancelado">Este evento já foi cancelado</p>'
[ "$S0" = "$(snap "$E1")" ] && echo "nada mudou"
```
Esperado: `303 /organizador/eventos/<E1>?cancelamento=ja_cancelado`; `1`; `nada mudou` (inclusive `cancelled_at` e os `updated_at`).

### Efeitos nas outras features (cada integração separada)

**C12. Vitrine e "Meus ingressos" (CF-16, F04)**
```bash
pagina /dev/null /; tem "data-evento=\"$E1\""
pagina jar_p "/eventos/$E1"; tem 'Evento indisponível'; tem 'Show F07 Principal'
N0=$(sql "select count(*) from tickets where event_id='$E1'")
comprar_web jar_p "$E1" 4000000000000001
[ "$N0" = "$(sql "select count(*) from tickets where event_id='$E1'")" ] && echo "nenhum ingresso criado"
pagina jar_p /meus-ingressos; linha "$(cod "$T1")" | grep -oE 'data-status="[a-z]+"|<td>(estornado|cancelado|confirmado)</td>'
```
Esperado: `0` (o evento sumiu da vitrine); `404`, `1`, `0` (página do evento mostra "Evento indisponível", sem dados do evento); `303 /eventos/<E1>?erro=event_not_available`; `nenhum ingresso criado`; a linha de T1 mostra `data-status="refunded"` e `<td>estornado</td>`.

**C13. API de parceiros (CF-17, F05)**
```bash
lista | grep -c "\"id\":\"$E1\""
comprar_api "$E1" depois.f07@exemplo.com 4000000000000001
ingresso "$T2"; ingresso "$T3"; ingresso "$T4"
```
Esperado: `0` (o evento sumiu da listagem); `{"error":"event_not_available"} 404`; `T2` com `"status":"refunded"` e `"checkedIn":true`; `T3` com `"status":"cancelled"`; `T4` com `"status":"declined"`; todos `200` (lidos logo depois do cancelamento, bem dentro de 10 s).

**C14. Check-in e painel (CF-18, F06)**
```bash
checkin jar_a "$E1" "$(cod "$T1")"
painel jar_a "$E1"
cancelar jar_a "$E3"
checkin jar_a "$E3" "$(cod "$T5")"
painel jar_a "$E3"
```
Esperado:
- o código de T1 (estornado) em E1 imprime `303 …?checkin=evento_cancelado` e `data-checkin-resultado="evento_cancelado">Evento cancelado`;
- painel de E1: `confirmados=0 pendentes=0 checkins=0 vagas=0 receita=R$ 0,00 estornados=2`;
- E3 (um confirmado): `303 /organizador/eventos/<E3>?cancelamento=ok`; o código confirmado de T5 dá `Evento cancelado`; painel exatamente `confirmados=0 pendentes=0 checkins=0 vagas=0 receita=R$ 0,00 estornados=1` (critério literal do CF-18).

**C15. Compra e resposta tardia do gateway (CF-15, CA04, F03)**
```bash
cli comprar --evento "$E1" --email cli.f07@exemplo.com --cartao 4000000000000001; echo "exit=$?"
while [ $(( $(date +%s) - T3_T0 )) -lt 45 ]; do sleep 1; done
echo "decorridos=$(( $(date +%s) - T3_T0 ))s"
sql "select status, gateway_outcome, gateway_respond_at <= now() from tickets where id='$T3'"
cli ingresso --id "$T3" | grep -oE '"status":"[a-z]+"'
for t in "$T1" "$T2" "$T4"; do echo "$t $(st "$t")"; done
```
Esperado: a compra pelo serviço do F03 imprime `"error":"event_not_available"` com `exit=2`; `decorridos` ≥ 45 s; `cancelled|approved|t` (a resposta aprovada do gateway já venceu e o worker não reativou o ingresso); `"status":"cancelled"`; `T1 refunded`, `T2 refunded`, `T4 declined`.

**C16. Rajada de compras com cancelamento no meio (CA05, R07)**

Rode o bloco inteiro de uma vez.
```bash
E4=$(criar jar_a "Show F07 Rajada" 300 "10,00"); publicar jar_a "$E4"; echo "E4=$E4"
cli rajada --evento "$E4" --compras 200 --cartao 4000000000000001 > /tmp/f07_rajada.json &
RJ=$!
for i in $(seq 1 200); do [ "$(sql "select count(*) from tickets where event_id='$E4'")" -ge 1 ] && break; sleep 0.05; done
cancelar jar_a "$E4"
sql "select count(*) from tickets where event_id='$E4' and status in ('pending','confirmed')"
wait $RJ; cat /tmp/f07_rajada.json; echo
sql "select status::text, count(*) from tickets where event_id='$E4' group by status order by status::text"
sleep 6; sql "select count(*) from tickets where event_id='$E4' and status in ('pending','confirmed')"
```
Esperado:
- `303 /organizador/eventos/<E4>?cancelamento=ok`;
- a contagem lida logo depois da resposta do cancelamento é `0`;
- a rajada mostra `"compras":200`, `"sold_out":0`, `"occupied":0`, e `sucesso` + `outros` = 200 (as compras posteriores ao cancelamento falham com `event_not_available`, contadas em `outros`);
- o banco mostra apenas linhas `cancelled` e/ou `refunded`, cuja soma é igual a `sucesso` (nenhuma linha `pending` ou `confirmed`; nenhuma linha, se `sucesso` = 0). Um ingresso aprovado pelo gateway antes do cancelamento (cartão `…0001`, 2–5 s) termina `refunded`, o que é correto;
- a contagem final, depois de o worker ter tido tempo de responder, continua `0`.

A ordem exata entre compras e cancelamento depende do tempo real; a prova determinística da intercalação é o C03.

### Inspeção de código e escopo

**C17. Regras técnicas do AGENTS.md e decisões da spec no código da feature**
```bash
R="src/app/organizador/eventos/[id]/cancelar/route.ts"
grep -c "export const dynamic = ['\"]force-dynamic['\"]" "$R"
grep -nE "NextResponse\.redirect|req\.url|request\.url" "$R" src/server/cancellation/*.ts; echo "--"
grep -nE "authorizeRequest|authorizeOwnedEventRequest|redirect303|cancelEvent|eventNotFoundResponse" "$R"
grep -nE "withEventLock|MAX_CANCEL_ATTEMPTS|40P01|P2034" src/server/cancellation/service.ts
grep -cE "UPDATE tickets" src/server/cancellation/service.ts
grep -nE "CASE status WHEN 'confirmed' THEN 'refunded'|status IN \('pending', ?'confirmed'\)" src/server/cancellation/service.ts
grep -rnE "ticket\.(update|updateMany|create|createMany|delete|deleteMany|upsert)\(" src/server/cancellation "src/app/organizador/eventos/[id]/cancelar"; echo "--"
grep -rhoE "from ['\"][^'\"]+['\"]" src/server/cancellation "src/app/organizador/eventos/[id]/cancelar" "src/app/organizador/eventos/[id]/_secoes/CancelamentoSection.tsx" | sort -u
```
Esperado:
- `1` (a rota declara `force-dynamic`);
- o bloco de `NextResponse.redirect`/`req.url` é vazio;
- a rota usa `redirect303`, `cancelEvent` e `eventNotFoundResponse`, e um guard (`authorizeRequest` e/ou `authorizeOwnedEventRequest`);
- `service.ts` usa `withEventLock`, define `MAX_CANCEL_ATTEMPTS` com valor `3` e trata `40P01` e/ou `P2034` como repetíveis;
- **`1`**: um único `UPDATE tickets` no serviço (o avaliador lê o trecho e confirma que é um só comando com `CASE status WHEN 'confirmed' THEN 'refunded' … ELSE 'cancelled'` e `WHERE event_id = … AND status IN ('pending','confirmed')`, dentro do `withEventLock`, antes do `UPDATE` do evento);
- a busca por escrita de ingresso via Prisma (`ticket.update…`) é vazia (os ingressos mudam só pelo `UPDATE` único);
- os imports se limitam a: `@/server/{db,errors,event-lock,http}`, `@/server/auth/guards`, `@/server/events/guards`, `@/server/events/http`, o próprio `@/server/cancellation` (ou caminhos relativos), `./types`, `next/server`, `react` e `@prisma/client`.

**C18. F07 não toca arquivos fora do escopo**
```bash
git fetch -q origin main
git diff --name-only origin/main...HEAD
git diff --name-only origin/main...HEAD | grep -vE '^(src/server/cancellation/|src/app/organizador/eventos/\[id\]/cancelar/|src/app/organizador/eventos/\[id\]/_secoes/CancelamentoSection\.tsx$|tests/unit/cancellation-[^/]*\.test\.ts$|tests/integration/cancellation\.[^/]*\.test\.ts$|docs/features/F07-cancelamento/|project-state\.json$)' || echo "nenhum arquivo fora do escopo"
git diff origin/main...HEAD -- project-state.json | grep -E '^[-+] '
git diff --stat origin/main...HEAD -- "src/app/organizador/eventos/[id]/page.tsx" "src/app/organizador/eventos/[id]/_secoes/types.ts" "src/app/organizador/eventos/[id]/_secoes/CheckinSection.tsx" "src/app/organizador/eventos/[id]/_secoes/PainelSection.tsx" src/server/events src/server/purchase src/server/gateway src/server/storefront src/server/partner src/server/checkin src/server/dashboard src/server/auth src/server/errors.ts src/server/seats.ts src/server/event-lock.ts worker src/app/api src/app/page.tsx src/app/eventos src/app/meus-ingressos src/app/layout.tsx prisma scripts tests/helpers docker-compose.yml docker-compose.test.yml Dockerfile package.json package-lock.json AGENTS.md README.md | wc -l
```
Esperado: `nenhum arquivo fora do escopo`; as linhas alteradas de `project-state.json` pertencem só ao bloco `"F07"`; `0`.

**C19. Testes automatizados do F07 (na saída de C02)**

O avaliador confere na saída verbose de C02 que os testes abaixo existem e passaram, e lê os arquivos para confirmar que as asserções correspondem à descrição:
- `tests/unit/cancellation-messages.test.ts`: mensagens e textos exatos; leitura de `?cancelamento=` (desconhecido → nulo) e de `?cancelar=confirmar`; classificação de erros repetíveis (deadlock e serialização sim; `EventNotFoundError` e erro comum não).
- `tests/integration/cancellation.service.test.ts`: publicado → `confirmed` para `refunded` (check-in preservado) e `pending` para `cancelled`, com `declined`/`cancelled`/`refunded` intocados (CA01, CA03); rascunho recusado; já cancelado sem efeito; outro dono → `EventNotFoundError` sem escrita (CA06); só o próprio evento; **rollback completo** com trigger temporário que falha no `UPDATE` do evento; repetição em `40P01` (conclui na 2ª tentativa) e nenhuma repetição em erro comum.
- `tests/integration/cancellation.concurrency.test.ts`: os quatro testes de C03 e "compra depois do commit → `event_not_available`".
- `tests/integration/cancellation.routes.test.ts`: `303 ?cancelamento=ok|rascunho|ja_cancelado`; 404 para outro organizador e inexistente; 403 para participante; 303 `/entrar?next=…` para visitante; `GET`; `Location` relativo com host `0.0.0.0`.
- `tests/integration/cancellation.cross.test.ts`: CF-14 (edição e publicação da F02 recusadas), CF-15 (compra e worker do F03), CF-16 (vitrine e "Meus ingressos" com "estornado"), CF-17 (rotas da F05), CF-18 (check-in "evento cancelado" e painel zerado com `refunded 1`) e o check-in refletido em `GET /api/partner/tickets/{id}` com `checkedIn: true`, antes e depois do cancelamento.
```bash
grep -ohE "applyDueGatewayResponses|pg_stat_activity|createSignal|purchaseTicket|checkInTicket|getEventDashboard|listMyTickets|listStorefrontEvents" tests/integration/cancellation.*.test.ts | sort -u
grep -ciE "create (or replace )?trigger" tests/integration/cancellation.service.test.ts
grep -cE "40P01" tests/integration/cancellation.service.test.ts tests/unit/cancellation-messages.test.ts
grep -rnE "INSERT INTO tickets|insert into tickets" tests/unit/cancellation-*.test.ts tests/integration/cancellation.*.test.ts; echo "--"
```
Esperado: a primeira busca imprime exatamente as 8 palavras `applyDueGatewayResponses`, `checkInTicket`, `createSignal`, `getEventDashboard`, `listMyTickets`, `listStorefrontEvents`, `pg_stat_activity` e `purchaseTicket`; a segunda contagem é ≥ 1; nas duas linhas da terceira, contagem ≥ 1; a última busca é vazia (ingressos só por `purchaseTicket` ou pela fábrica `makeTicket`).

### Encerramento

**C20. Derrubar e limpar**
```bash
./scripts/down.sh; echo "exit=$?"
docker ps --filter label=com.docker.compose.project=catraca --format '{{.Names}}' | wc -l
curl -s -o /dev/null $WEB/; echo "curl_exit=$?"
./scripts/down.sh --volumes; docker ps --filter label=com.docker.compose.project=catraca -q | wc -l
```
Esperado: `exit=0`; contagem `0`; `curl_exit=7`; contagem final `0`.

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F07-CA01: "Cancelar evento" e "Confirmar cancelamento" mudam o status para Cancelado; rascunho sem botão e recusado com "Apenas eventos publicados podem ser cancelados" (R11) | C05, C06, C08, C09, C19 |
| F07-CA02: depois do cancelamento, sem formulário de edição nem "Publicar"; edição ou republicação forjada recusada com "Evento cancelado não pode ser editado" (R11) | C09, C10, C19 |
| F07-CA03: em até 10 s, todos os `confirmed` estão `refunded` e todos os `pending` estão `cancelled` (R11) | C08 (lido logo depois da resposta), C13, C16, C19 |
| F07-CA04: `pending` com cartão `…0003` cancelado junto com o evento continua `cancelled` 45 s depois da compra (R11) | C15, C03 (b), C19 |
| F07-CA05: rajada com cancelamento no meio → depois do commit, nenhum `pending`/`confirmed` no evento (R07, R11) | C03 (a), (c), (d), C16, C19 |
| F07-CA06: B não cancela o evento de A: "Evento não encontrado" e o evento continua publicado (R13) | C07, C19 |
| **CF-14 (F02 → F07)**, verificação completa: cancelamento acionado na página de gestão aberta desde antes; depois, edição e publicação indisponíveis na página e recusadas pelo servidor da F02 (R04, R11) | C05 (página com edição antes), C08, C09, C10, C19 |
| **CF-15 (F03 → F07)**, verificação completa: o serviço de compra devolve `event_not_available`; o worker não altera `cancelled` nem `refunded` com a resposta tardia (R11) | C15, C16, C03 (a), (b), C19 |
| **CF-16 (F04 → F07)**, verificação completa: o evento sai da vitrine, `/eventos/{id}` mostra "Evento indisponível" e "Meus ingressos" mostra o confirmado como **estornado** (R02, R11) | C12, C19 |
| **CF-17 (F05 → F07)**, verificação completa: o evento sai de `GET /api/partner/events`, `POST …/purchases` → `404 event_not_available`, `GET /tickets/{id}` → `refunded` (confirmado) e `cancelled` (pendente) em até 10 s (R11) | C13, C19 |
| **CF-18 (F06 → F07)**, verificação completa: código confirmado → "Evento cancelado"; painel Confirmados 0, Pendentes 0, Check-ins 0, Vagas 0, Receita R$ 0,00, Estornados 1 (R05, R10, R11, R12) | C14 (E3, literal), C19 |
| Nota do `project-state.json`: check-in da F06 refletido em `GET /api/partner/tickets/{id}` da F05 com `"checkedIn": true` | C04, C13, C19 |

## Formato do relatório de avaliação

O relatório fica em `docs/features/F07-cancelamento/reports/AAAA-MM-DD-eval-NN.md`. É um arquivo novo a cada avaliação, commitado sozinho e **nunca editado** depois. Ele contém:
- data e hora;
- commit avaliado (hash completo) e branch `feat/F07-cancelamento`;
- ferramenta e modelo do avaliador;
- local de execução (clone limpo em `/tmp/catraca-f07`);
- os pré-requisitos conferidos (P1 a P5), inclusive qual `grep` foi usado;
- uma tabela com item, veredito e evidência (trecho da saída do comando);
- o veredito final (APROVADO somente se todos os itens C01 a C20 forem aprovados).
