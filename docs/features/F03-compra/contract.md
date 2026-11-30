# Contrato de avaliação — F03. Motor de compra e gateway simulado

Este contrato é o acordo entre quem implementa e quem avalia o F03. O avaliador é um agente de contexto separado do implementador. Ele executa **todos** os itens abaixo no commit indicado e registra, para cada item, o veredito (APROVADO ou REPROVADO) e a evidência (saída do comando). Cada item define um resultado esperado objetivo; qualquer divergência reprova o item.

O F03 não tem tela nem rota HTTP. O ambiente real (modo padrão, `GATEWAY_DELAY_SCALE=1`) é exercitado pelo utilitário de linha de comando `scripts/compra.ts`, executado dentro do container do app, e por SQL direto no banco. Os eventos são criados por SQL (o F03 não depende da F02).

## Convenções

Os comandos são bash e rodam na raiz do clone avaliado. Antes do primeiro item, defina na mesma sessão de shell:

```bash
export WEB=http://localhost:3000
sql() { docker compose exec -T db psql -U catraca -d catraca -tAc "$1"; }
cli() { docker compose exec -T app npx tsx scripts/compra.ts "$@"; }
tid() { grep -oE 'tkt_[a-z2-7]{12}' | head -1; }
# uso: novo_evento <id> <lotação> <DRAFT|PUBLISHED|CANCELLED> [preço_em_centavos]
novo_evento() {
  sql "insert into events (id, owner_id, name, venue, starts_at, capacity, price_cents, status, published_at, cancelled_at, updated_at)
       values ('$1', (select id from users where email='orga@catraca.dev'), 'Evento $1', 'Bar F03',
               now() + interval '30 days', $2, ${4:-10000}, '$3',
               case when '$3' <> 'DRAFT' then now() end, case when '$3' = 'CANCELLED' then now() end, now())"
}
```

Saída do utilitário: uma linha JSON por chamada; código de saída 0 em sucesso, 2 em erro de domínio e 1 em uso incorreto. Códigos de ingresso usam o alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`.

## Pré-requisitos de ambiente

- **P1.** Host com Linux, macOS ou WSL, Docker com Compose v2.20+, Git, bash e curl. Node **não** é necessário no host.
- **P2.** Nenhum container do projeto rodando antes de começar: `docker ps --filter label=com.docker.compose.project=catraca -q` vazio. Se houver algum, rode `./scripts/down.sh --volumes` no clone que o subiu.
- **P3.** Porta 3000 livre: `curl -s -o /dev/null $WEB` precisa falhar (código de saída 7).
- **P4.** Clone limpo do commit avaliado numa pasta vazia:
  ```bash
  git clone https://github.com/filipesouzadeveloper/DesafioCatracaAgente.git /tmp/catraca-f03 && cd /tmp/catraca-f03 && git checkout <commit>
  ```
  O commit avaliado precisa estar acessível na branch `feat/F03-compra` enviada ao GitHub (`git ls-remote origin feat/F03-compra`).

## Itens verificáveis

### Ambiente e worker

**C01. Subida com o worker saudável**
```bash
./scripts/up.sh; echo "exit=$?"
docker compose ps --format '{{.Service}} {{.State}} {{.Health}}' | sort
docker compose logs worker | grep -o 'worker do gateway iniciado.*'
```
Esperado: `exit=0`, sem nenhum passo antes; exatamente as linhas `app running healthy`, `db running healthy` e `worker running healthy`; o log do worker mostra `worker do gateway iniciado (intervalo 250 ms, escala 1)`.

**C02. Configuração do serviço worker**
```bash
awk '/^  worker:/{f=1;print;next} f&&/^(  )?[a-z]/{exit} f' docker-compose.yml
docker compose config | grep -E 'GATEWAY_DELAY_SCALE'
```
Esperado: o bloco `worker` usa o mesmo `build` do app (`target: runner`), o comando `node --import tsx worker/index.ts`, `depends_on` com `app` e `condition: service_healthy`, `GATEWAY_DELAY_SCALE: "1"`, `DATABASE_URL` com `connection_limit=5`, um `healthcheck` e nenhuma porta publicada; a configuração efetiva tem exatamente duas linhas `GATEWAY_DELAY_SCALE: "1"` (app e worker) e nenhum outro valor.

### Compra no ambiente real (escala 1)

**C03. Compra válida cria ingresso pendente, rápido e com código válido**
```bash
novo_evento evt_f03_c03 2 PUBLISHED 10000
cli comprar --evento evt_f03_c03 --email Ana.F03@Exemplo.com --cartao 4000000000000003 | tee /tmp/f03_c03.json; echo "exit=${PIPESTATUS[0]}"
grep -oE '"elapsedMs":[0-9]+|"status":"pending"|"code":"[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}"|"pricePaidCents":10000|"channel":"partner"' /tmp/f03_c03.json
T=$(tid < /tmp/f03_c03.json); sql "select status, length(code), price_paid_cents, channel, buyer_email, gateway_outcome from tickets where id='$T'"
```
Esperado: `exit=0`; as 5 ocorrências aparecem, com `elapsedMs` < 1000; o banco tem `pending|8|10000|partner|ana.f03@exemplo.com|approved`.

**C04. Preço congelado e compra pelo canal web consultável**
```bash
sql "update events set price_cents = 15000, updated_at = now() where id = 'evt_f03_c03'"
P=$(sql "select id from users where email='participante@catraca.dev'")
T2=$(cli comprar --evento evt_f03_c03 --email participante@catraca.dev --cartao 4000000000000003 --canal web --participante "$P" | tee /tmp/f03_c04.json | tid)
grep -oE '"pricePaidCents":[0-9]+|"code":"[A-Z2-9]{8}"' /tmp/f03_c04.json
cli ingresso --id "$T2" | grep -oE '"code":"[A-Z2-9]{8}"|"status":"[a-z]+"|"channel":"web"|"userId":"usr_[a-z2-7]{12}"'
sql "select price_paid_cents from tickets where event_id = 'evt_f03_c03' order by created_at"
```
Esperado: a compra nova tem `"pricePaidCents":15000`; `ingresso` devolve o **mesmo** `code` da compra, `"status":"pending"`, `"channel":"web"` e o `userId` do participante (`$P`); as linhas do banco são `10000` e `15000` (o primeiro ingresso manteve o preço da compra).

**C05. Ingresso pendente ocupa vaga (lotação 1)**
```bash
novo_evento evt_f03_c05 1 PUBLISHED
cli comprar --evento evt_f03_c05 --email p1@exemplo.com --cartao 4000000000000003 --canal partner | grep -oE '"status":"pending"'
cli vagas --evento evt_f03_c05
cli comprar --evento evt_f03_c05 --email p2@exemplo.com --cartao 4000000000000001 --canal web; echo " exit=$?"
sql "select count(*) from tickets where event_id = 'evt_f03_c05'"
```
Esperado: `"status":"pending"`; `vagas` contém `"capacity":1,"occupied":1,"available":0`; a segunda compra imprime `{"ok":false,"error":"sold_out"}` e `exit=2`; contagem `1`.

**C06. Cartão inválido não cria ingresso e é validado antes do evento**
```bash
novo_evento evt_f03_c06 5 PUBLISHED
for c in 400000000000001 40000000000000011 400000000000000A "4000 0000 0000 0001"; do
  cli comprar --evento evt_f03_c06 --email c@exemplo.com --cartao "$c"; echo " exit=$?"
done
cli comprar --evento evt_f03_inexistente --email c@exemplo.com --cartao 123; echo " exit=$?"
sql "select count(*) from tickets where event_id = 'evt_f03_c06'"
```
Esperado: as 5 chamadas imprimem `{"ok":false,"error":"invalid_card"}` com `exit=2` (inclusive a do evento inexistente, que não vira `event_not_available`); contagem `0`.

**C07. Evento inexistente, rascunho ou cancelado**
```bash
novo_evento evt_f03_c07r 5 DRAFT
novo_evento evt_f03_c07c 5 CANCELLED
for e in evt_f03_inexistente evt_f03_c07r evt_f03_c07c; do
  cli comprar --evento $e --email d@exemplo.com --cartao 4000000000000001; echo " exit=$?"
done
sql "select count(*) from tickets where event_id in ('evt_f03_c07r', 'evt_f03_c07c')"
```
Esperado: as 3 chamadas imprimem `{"ok":false,"error":"event_not_available"}` com `exit=2`; contagem `0`.

### Gateway simulado e worker no ambiente real

**C08. Resultado e momento da resposta gravados por final do cartão**
```bash
novo_evento evt_f03_c08 10 PUBLISHED
for f in 0001 0002 0003 0004 9999; do
  T=$(cli comprar --evento evt_f03_c08 --email g$f@exemplo.com --cartao 400000000000$f | tid)
  sql "select '$f', gateway_outcome, round(extract(epoch from gateway_respond_at - created_at)::numeric, 2) from tickets where id='$T'"
done
```
Esperado (tolerância de +0,2 s no limite superior, pelo intervalo entre o início da transação e o cálculo): `0001|approved|` entre 2,00 e 4,70; `0002|declined|` entre 2,00 e 5,20; `0003|approved|` entre 30,00 e 40,20; `0004|declined|` entre 30,00 e 40,20; `9999|declined|` entre 2,00 e 5,20.

**C09. Final 0001 fica confirmado em até 5 s**
```bash
novo_evento evt_f03_c09 5 PUBLISHED
T=$(cli comprar --evento evt_f03_c09 --email r1@exemplo.com --cartao 4000000000000001 | tid)
sql "select status from tickets where id='$T'"
for i in $(seq 1 12); do s=$(sql "select status from tickets where id='$T'"); echo "$i $s"; [ "$s" = confirmed ] && break; sleep 0.5; done
sql "select status, round(extract(epoch from updated_at - created_at)::numeric, 2) from tickets where id='$T'"
cli ingresso --id "$T" | grep -oE '"status":"[a-z]+"'
```
Esperado: a primeira consulta mostra `pending`; o laço chega a `confirmed` em no máximo 10 iterações (≤ 5 s depois do retorno da compra); a linha final é `confirmed|x` com x ≤ 5,00 (latência medida no banco); `ingresso` mostra `"status":"confirmed"`.

**C10. Final 0004 continua pendente aos 25 s, vira recusado até 45 s e libera a vaga**
```bash
novo_evento evt_f03_c10 1 PUBLISHED
T=$(cli comprar --evento evt_f03_c10 --email r4@exemplo.com --cartao 4000000000000004 | tid)
cli vagas --evento evt_f03_c10
sleep 25
sql "select status, round(extract(epoch from now() - created_at)::numeric, 1) from tickets where id='$T'"
cli vagas --evento evt_f03_c10
sleep 20
sql "select status, round(extract(epoch from updated_at - created_at)::numeric, 1) from tickets where id='$T'"
cli vagas --evento evt_f03_c10
```
Esperado: primeiras `vagas` com `"occupied":1,"available":0`; aos 25 s, `pending|y` com y ≥ 25,0, e `vagas` ainda com `"available":0`; depois, `declined|x` com 30,0 ≤ x ≤ 45,0; últimas `vagas` com `"occupied":0,"available":1`.

**C11. Resposta tardia não altera ingresso cancelado nem estornado**
```bash
novo_evento evt_f03_c11 5 PUBLISHED
TC=$(cli comprar --evento evt_f03_c11 --email x1@exemplo.com --cartao 4000000000000003 | tid)
TR=$(cli comprar --evento evt_f03_c11 --email x2@exemplo.com --cartao 4000000000000003 | tid)
TK=$(cli comprar --evento evt_f03_c11 --email x3@exemplo.com --cartao 4000000000000003 | tid)
sql "update tickets set status='cancelled', updated_at=now() where id='$TC' and status='pending' returning status"
sql "update tickets set status='refunded', updated_at=now() where id='$TR' and status='pending' returning status"
sleep 45
sql "select status, gateway_outcome, gateway_respond_at < now() from tickets where id in ('$TC','$TR','$TK') order by created_at"
```
Esperado: os dois `update` devolvem a linha `cancelled` e a linha `refunded` (estavam `pending`); depois de 45 s, exatamente `cancelled|approved|t`, `refunded|approved|t` e `confirmed|approved|t` (o ingresso de controle foi confirmado; os outros dois mantiveram o status mesmo com a resposta vencida).

**C12. Pendências sobrevivem a restart do app e do worker**
```bash
novo_evento evt_f03_c12 5 PUBLISHED
docker compose stop worker
T1=$(cli comprar --evento evt_f03_c12 --email w1@exemplo.com --cartao 4000000000000001 | tid)
T2=$(cli comprar --evento evt_f03_c12 --email w2@exemplo.com --cartao 4000000000000002 | tid)
docker compose restart app && docker compose up -d --wait app; echo "app_exit=$?"
sleep 6
sql "select status, gateway_respond_at < now() from tickets where id in ('$T1','$T2') order by created_at"
docker compose start worker
for i in $(seq 1 20); do n=$(sql "select count(*) from tickets where id in ('$T1','$T2') and status='pending'"); [ "$n" = 0 ] && break; sleep 0.5; done; echo "iteracoes=$i"
sql "select status from tickets where id in ('$T1','$T2') order by created_at"
docker compose up -d --wait worker; echo "worker_exit=$?"
```
Esperado: `app_exit=0`; com o worker parado e a resposta já vencida, as duas linhas são `pending|t`; depois de iniciar o worker, `n` chega a 0 (`iteracoes` ≤ 20) e as linhas são `confirmed` e `declined`; `worker_exit=0` (worker saudável de novo).

**C13. Rajada no ambiente real: 30 compras simultâneas em lotação 5, três eventos novos (CF-03)**
```bash
for r in 1 2 3; do
  novo_evento evt_f03_r$r 5 PUBLISHED
  cli rajada --evento evt_f03_r$r --compras 30 --cartao 4000000000000001
done
sleep 10
sql "select event_id, count(*) filter (where status in ('pending','confirmed')), count(*) filter (where status = 'confirmed'), count(*) from tickets where event_id like 'evt_f03_r%' group by event_id order by event_id"
for r in 1 2 3; do cli vagas --evento evt_f03_r$r; done
```
Esperado: as 3 linhas da rajada contêm `"compras":30,"sucesso":5,"sold_out":25,"outros":0` e `"capacity":5,"occupied":5`; o banco mostra exatamente `evt_f03_r1|5|5|5`, `evt_f03_r2|5|5|5` e `evt_f03_r3|5|5|5`; cada `vagas` contém `"occupied":5,"available":0`.

**C14. Códigos únicos no banco e gerador oficial na fábrica de testes**
```bash
sql "select count(*) = count(distinct code), count(*) filter (where code !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$') from tickets"
grep -nE 'generateTicketCode|CODE_ALPHABET|randomBytes|randomCode' tests/helpers/db.ts
grep -rln 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' src tests/helpers
```
Esperado: `t|0`; o helper importa `generateTicketCode` de `@/server/purchase/code`, usa-o em `makeTicket`, mantém `randomCode` só como apelido e não tem `CODE_ALPHABET` nem `randomBytes`; o alfabeto literal aparece apenas em `src/server/purchase/code.ts`.

### Testes automatizados (gates)

**C15. Os gates passam com os testes do F03**
```bash
./scripts/gates.sh 2>&1 | tee /tmp/f03_gates.log; echo "exit=${PIPESTATUS[0]}"
grep -oE 'tests/(unit|integration)/purchase[^ ]*\.test\.ts' /tmp/f03_gates.log | sort -u
grep -E 'Test Files|Tests ' /tmp/f03_gates.log
docker ps --filter label=com.docker.compose.project=catraca-test -q | wc -l
```
Esperado: `exit=0`; a saída mostra ESLint, `tsc --noEmit` e Vitest sem erros; os 6 arquivos `tests/unit/purchase-card-code.test.ts`, `tests/unit/purchase-gateway.test.ts`, `tests/integration/purchase.service.test.ts`, `tests/integration/purchase.burst.test.ts`, `tests/integration/purchase.worker.test.ts` e `tests/integration/purchase.cli.test.ts` aparecem; 0 falhas; contagem final `0`.

**C16. Rajada repetida nos gates: 10 rodadas de 30 compras em lotação 5 (CA06, CF-03)**
```bash
grep -nE 'ROUNDS|rodada|30|capacity: 5|createSignal|allSettled|SoldOutError|countOccupiedSeats' tests/integration/purchase.burst.test.ts
for n in 1 2; do
  docker compose -f docker-compose.test.yml run --rm tests sh -c "npx prisma migrate deploy >/dev/null && npx vitest run tests/integration/purchase.burst.test.ts"; echo "run$n=$?"
done
docker compose -f docker-compose.test.yml down -v --remove-orphans
```
Esperado: lendo o arquivo, o teste roda **10 rodadas**, cada uma com um **evento novo** de lotação 5 criado por `makeEvent`, dispara **30** compras liberadas juntas por um sinal explícito (`createSignal`, sem `sleep` como sincronização) e afirma, por rodada, exatamente 5 sucessos, 25 `SoldOutError`, 0 outros erros, 5 ingressos no banco e `countOccupiedSeats` ≤ lotação; as duas execuções isoladas terminam com `run1=0` e `run2=0` (somando a de C15, 30 rodadas).

**C17. Testes do serviço de compra**: na saída de C15, `tests/integration/purchase.service.test.ts` passa, e a leitura do arquivo confirma que ele cobre:
- compra válida com cartão 0003 e escala 1 devolvendo `pending` em < 1.000 ms, código no alfabeto e preço vigente (CA01);
- preço congelado após mudança do preço do evento (R03);
- 1.000 compras com 1.000 códigos distintos (CA02), nova tentativa em colisão e erro após 5 colisões sem criar ingresso;
- pendente ocupa vaga: lotação 1, segunda compra `sold_out` (CA03);
- cartões inválidos → `invalid_card` sem ingresso, e cartão inválido em evento inexistente → `invalid_card` (CA04);
- evento inexistente, rascunho e cancelado → `event_not_available` sem ingresso (CA05);
- a compra espera a trava do evento segurada por outra transação e enxerga o ingresso que ela criou (CF-03).

**C18. Testes do worker**: na saída de C15, `tests/integration/purchase.worker.test.ts` passa, e a leitura do arquivo confirma que ele cobre:
- com escala baixa, finais 0001 e 0003 terminam `confirmed` e 0002, 0004 e outro final terminam `declined` (CA07);
- a recusa libera a vaga: disponíveis sobem em 1 (CA09);
- ingressos `cancelled` e `refunded` com resposta vencida não mudam, inclusive na corrida com uma transação sob `withEventLock` que cancela o ingresso (CA10);
- ingresso pendente criado com o worker parado é processado depois que um novo worker inicia (CA11);
- só respostas vencidas são aplicadas, heartbeat, parada limpa e erro num ciclo sem derrubar o loop.

**C19. Testes unitários e do utilitário**: na saída de C15, `tests/unit/purchase-card-code.test.ts`, `tests/unit/purchase-gateway.test.ts` e `tests/integration/purchase.cli.test.ts` passam, e a leitura confirma: validação de 16 dígitos; formato e unicidade dos códigos; limites exatos de cada final do gateway com escala 1 (0001 nunca acima de 4.500 ms) e com escala 0,01; leitura de `GATEWAY_DELAY_SCALE` com padrão 1 para valor ausente ou inválido; subcomandos `comprar`, `ingresso`, `vagas` e `rajada` com os códigos de saída 0, 2 e 1.

### Inspeção de código e isolamento da wave

**C20. A compra usa a trava e o cálculo de vagas do F01 (CF-03)**
```bash
grep -nE 'withEventLock|countOccupiedSeats|computeAvailableSeats' src/server/purchase/service.ts
grep -rnE 'ticket\.count\(|count\(\*\)|COUNT\(\*\)|FOR UPDATE' src/server/purchase src/server/gateway worker scripts/compra.ts
```
Esperado: `service.ts` importa `withEventLock` de `@/server/event-lock` e `countOccupiedSeats`/`computeAvailableSeats` de `@/server/seats`, e a leitura confirma que a contagem, a decisão de `sold_out` e a inserção acontecem **dentro** do callback de `withEventLock`; o segundo comando não imprime nada (nenhuma contagem de vagas nem trava própria fora dos módulos do F01).

**C21. Interface pública estável e arquivos alterados**
```bash
grep -nE '^export' src/server/purchase/index.ts
grep -nE '"invalid_card"|"event_not_available"|"sold_out"' src/server/purchase/errors.ts
B=$(git merge-base HEAD origin/main)
git diff --stat "$B" HEAD -- src/server/errors.ts src/server/seats.ts src/server/event-lock.ts prisma src/app Dockerfile package.json package-lock.json
git diff --name-only "$B" HEAD
grep -nE 'worker|scripts/compra\.ts|purchaseTicket' AGENTS.md
```
Esperado: `index.ts` exporta `purchaseTicket`, os tipos `PurchaseInput` e `PurchasedTicket`, `PurchaseError`, `PurchaseErrorCode`, `InvalidCardError`, `EventNotAvailableError`, `SoldOutError`, `isPurchaseError`, `getTicket`, `listEventTickets`, `listUserTickets` e os tipos `TicketView`/`UserTicketView`; os três códigos aparecem em `errors.ts`; o `git diff --stat` sobre os arquivos protegidos é **vazio**; a lista de arquivos alterados contém só arquivos de `src/server/purchase/`, `src/server/gateway/`, `worker/`, `tests/**/*purchase*`, `docs/features/F03-compra/` e os listados na spec em "Arquivos fora da pasta da feature" (`docker-compose.yml`, `docker-compose.test.yml`, `tests/helpers/db.ts`, `tests/helpers/async.ts`, `scripts/compra.ts`, `AGENTS.md`, `project-state.json`); o AGENTS.md menciona o serviço `worker`, o utilitário `scripts/compra.ts` e `purchaseTicket`.

### Encerramento

**C22. Derrubar encerra tudo, inclusive o worker**
```bash
./scripts/down.sh; echo "exit=$?"
docker ps --filter label=com.docker.compose.project=catraca --format '{{.Names}}' | wc -l
curl -s -o /dev/null $WEB/; echo "curl_exit=$?"
```
Esperado: `exit=0`, e a saída do `down` lista a remoção de `catraca-worker-1`, `catraca-app-1` e `catraca-db-1`; contagem `0`; `curl_exit=7`.

**C23. Limpeza**
```bash
./scripts/down.sh --volumes; docker ps --filter label=com.docker.compose.project=catraca -q | wc -l
```
Esperado: `0`.

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F03-CA01: compra válida cria `pending` com código de 8 caracteres do alfabeto e preço vigente, em < 1 s, sem esperar o gateway | C03, C04, C17 |
| F03-CA02: 1.000 ingressos com códigos distintos | C14, C17, C19 |
| F03-CA03: pendente ocupa vaga; lotação 1 → segunda compra `sold_out` | C05, C17 |
| F03-CA04: cartão fora de 16 dígitos numéricos → `invalid_card`, sem ingresso | C06, C17, C19 |
| F03-CA05: evento inexistente, rascunho ou cancelado → `event_not_available`, sem ingresso | C07, C17 |
| F03-CA06: 10 rodadas de 30 compras simultâneas em eventos novos de lotação 5 → 5 ingressos e 25 `sold_out` por rodada | C16, C15, C13 |
| F03-CA07: escala baixa → 0001/0003 `confirmed`; 0002/0004/outros `declined` | C18, C19 |
| F03-CA08: escala 1 → 0001 `confirmed` em ≤ 5 s; 0004 `pending` aos 25 s e `declined` até 45 s | C01, C02, C08, C09, C10 |
| F03-CA09: recusa libera a vaga (disponíveis +1) | C10, C18 |
| F03-CA10: `cancelled`/`refunded` antes do vencimento mantêm o status após o worker | C11, C18 |
| F03-CA11: pendente criado antes de restart do worker é processado depois | C12, C18 |
| **CF-03 (F01 → F03), verificação completa:** a compra roda dentro da trava por evento do F01 e usa o cálculo de vagas do F01; a rajada de 30 compras em lotação 5 resulta em exatamente 5 ingressos, em várias rodadas e eventos novos (R05, R07) | C20 (trava e cálculo no código), C17 (compra espera a trava), C16 (10 rodadas × 3 execuções nos gates), C13 (3 rodadas no ambiente real, escala 1), C05 (pendente conta como ocupada) |
| CF-05 (F03 → F04), **lado provedor**: serviço de compra cria `pending` e o worker confirma o final 0001 em ≤ 5 s | C03, C09, C18. Verificação completa (vitrine e "Meus ingressos") no contrato do F04 |
| CF-06 (F03 → F04), **lado provedor**: `sold_out` devolvido pelo serviço, inclusive por pendente do canal `partner` bloqueando compra `web` | C05. Verificação completa ("Ingressos esgotados" na vitrine) no contrato do F04 |
| CF-08 (F03 → F05), **lado provedor**: final 0004 cria `pending` que ocupa vaga e vira `declined` liberando a vaga | C10, C18. Verificação completa (`GET /tickets/{id}` e `availableSeats`) no contrato do F05 |
| CF-09 (F03 → F05), **lado provedor**: ingresso do canal `web` consultável por id com o mesmo código e status | C04. Verificação completa (`GET /api/partner/tickets/{id}`) no contrato do F05 |
| CF-12 (F03 → F06), **lado provedor**: rajada de 30 em lotação 5 gera 5 ingressos que o worker confirma | C13, C16. Verificação completa (painel Confirmados 5, Vagas 0) no contrato do F06 |
| CF-13 (F03 → F06), **lado provedor**: o worker muda `pending` → `confirmed` | C09, C18. Verificação completa (check-in "Ingresso não confirmado" → "Entrada liberada") no contrato do F06 |
| CF-15 (F03 → F07), **lado provedor**: serviço devolve `event_not_available` para evento cancelado; worker não altera `cancelled`/`refunded` | C07, C11, C18. Verificação completa (após o cancelamento real) no contrato do F07 |

## Formato do relatório de avaliação

O relatório fica em `docs/features/F03-compra/reports/AAAA-MM-DD-eval-NN.md`. É um arquivo novo a cada avaliação, commitado sozinho e **nunca editado** depois. Ele contém:
- data e hora;
- commit avaliado (hash completo) e branch (`feat/F03-compra`);
- ferramenta e modelo do avaliador;
- local de execução (clone limpo em `/tmp/catraca-f03`);
- os pré-requisitos conferidos;
- uma tabela com item, veredito e evidência (trecho da saída do comando);
- o veredito final (APROVADO somente se todos os itens forem aprovados).
