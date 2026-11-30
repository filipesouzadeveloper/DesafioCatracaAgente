# Spec técnica — F03. Motor de compra e gateway simulado

**Complexidade:** média (vários componentes de domínio, um processo em segundo plano e concorrência sob trava; nenhuma rota HTTP, nenhuma tela e nenhuma migração).

## 1. Visão técnica

**O quê.** Implementar o núcleo de venda do Catraca, sem interface própria:
- o **serviço de compra** `purchaseTicket`, que valida o cartão, trava o evento, confere status e vagas e grava um ingresso `pending` com código único, preço congelado e o resultado previsto do gateway;
- o **gerador oficial de códigos** de ingresso (8 caracteres, alfabeto sem caracteres ambíguos, com nova tentativa em colisão), que passa a ser usado também pela fábrica de testes;
- o **gateway simulado**, que decide resultado e momento da resposta pelo final do cartão, com atrasos multiplicados por `GATEWAY_DELAY_SCALE`;
- o **worker** do gateway, um processo separado (serviço `worker` no compose, mesma imagem) que a cada 250 ms aplica as respostas vencidas só a ingressos ainda `pending`;
- **consultas do ciclo de vida** do ingresso (por id, por evento e por participante) para as features consumidoras;
- um **utilitário de linha de comando** (`scripts/compra.ts`) que compra, consulta ingressos e vagas e dispara rajadas, para que o contrato seja verificável no ambiente real (modo padrão, escala 1) sem depender de F04 ou F05.

**Por quê.** É aqui que R07 deixa de ser uma intenção: a compra precisa rodar dentro de `withEventLock` e decidir pelo `countOccupiedSeats` do F01, na mesma transação, para que 30 compras simultâneas numa lotação 5 resultem em exatamente 5 ingressos. A resposta assíncrona do gateway, gravada no ingresso e aplicada por um `UPDATE` condicional, faz a compra responder na hora (R06), sobrevive a restarts e impede que uma resposta tardia altere um ingresso cancelado ou estornado (R11). F04 e F05 vão chamar o mesmo serviço, e F06 e F07 vão ler os mesmos ingressos: a interface de saída precisa ser estável desde já.

**Escopo.**

*Incluído:*
- **Compra:** `purchaseTicket` com validação do cartão antes de qualquer acesso ao banco; status do evento, contagem de vagas e inserção dentro da trava; preço congelado (R03); erros com códigos estáveis `invalid_card`, `event_not_available` e `sold_out`.
- **Código do ingresso:** gerador oficial em `src/server/purchase/code.ts`; inserção protegida pelo índice único `tickets_code_key` com até 5 tentativas (R09).
- **Gateway simulado:** tabela de finais (0001, 0002, 0003, 0004, outros), sorteio uniforme do atraso na faixa, escala lida de `GATEWAY_DELAY_SCALE` (padrão 1).
- **Worker:** varredura a cada 250 ms, `UPDATE … WHERE status = 'pending'` (aprovado → `confirmed`, recusado → `declined`), heartbeat com healthcheck, desligamento gracioso, serviço `worker` no `docker-compose.yml` que só sobe depois do app saudável (migrações aplicadas).
- **Consultas do ciclo de vida:** `getTicket`, `listEventTickets` e `listUserTickets`.
- **Utilitário de linha de comando:** subcomandos `comprar`, `ingresso`, `vagas` e `rajada`, executados com `docker compose exec -T app npx tsx scripts/compra.ts …`.
- **Testes:** unitários (cartão, código, gateway, escala) e de integração com PostgreSQL real (serviço, trava, rajada de 10 × 30, worker, restart, utilitário).
- **Infraestrutura de testes:** pool de conexões dos gates igual ao do produto (`connection_limit=40`) e helpers de sincronização explícita.

*Contratos de entrada (Consome, do F01):*
- modelo de dados de evento e ingresso (`prisma/schema.prisma`, colunas `code`, `price_paid_cents`, `channel`, `buyer_email`, `user_id`, `gateway_outcome`, `gateway_respond_at`, já existentes);
- cálculo de vagas: `countOccupiedSeats(tx, eventId)`, `computeAvailableSeats(...)` e `getSeatSummary(db, eventId)` de `src/server/seats.ts`;
- trava por evento: `withEventLock(eventId, fn)` de `src/server/event-lock.ts`, que entrega o `LockedEvent` (`status`, `capacity`, `priceCents`) lido sob `FOR UPDATE`;
- `newId("tkt")`, `DomainError`/`ValidationError`/`EventNotFoundError`, `normalizeEmail`, o cliente `prisma` e o tipo `Db`.

*Contratos de saída (Provê, do PRD):*
- **Serviço de compra** (usado por F04 e F05): `purchaseTicket(input)` → `PurchasedTicket` (id, código, status `pending`, …) ou `PurchaseError` com `code` ∈ {`invalid_card`, `event_not_available`, `sold_out`}. Interface na seção 5.
- **Ciclo de vida do ingresso** (usado por F04, F05, F06 e F07): status `pending` → `confirmed` | `declined`; código único, preço pago e `checkedIn` consultáveis por ingresso (`getTicket`), por evento (`listEventTickets`) e por participante (`listUserTickets`).
- **Vagas disponíveis por evento** (usado por F04, F05 e F06): continuam vindo de `getSeatSummary` (F01); F03 garante que elas refletem os ingressos criados pela compra e liberados pelo worker.
- **Regra do worker** (usado por F07): o resultado do gateway só é aplicado a ingressos ainda `pending`; F07 pode mudar `pending` → `cancelled` e `confirmed` → `refunded` dentro da trava sem coordenação extra com o worker.

*Fora do F03, feito em outras features:*
- formulário de compra na vitrine, "Ingressos esgotados" e "Meus ingressos": F04;
- rotas `/api/partner/*` (inclusive validação de e-mail e mapeamento para `422`/`404`/`409`): F05;
- check-in (`checked_in`) e painel: F06;
- cancelamento de evento (`cancelled`/`refunded`): F07;
- criação, edição e publicação de eventos: F02 (os testes e o contrato do F03 criam eventos por `makeEvent` ou por SQL direto).

## 2. Impacto na arquitetura

Componentes novos e o fluxo de uma compra até a resposta do gateway:

```mermaid
graph TD
    F04["F04 vitrine (futuro)"] -.-> SVC
    F05["F05 API de parceiros (futuro)"] -.-> SVC
    CLI["scripts/compra.ts (CLI)"] --> CLIL["src/server/purchase/cli.ts"]
    CLIL --> SVC["src/server/purchase/service.ts (purchaseTicket)"]
    CLIL --> Q["src/server/purchase/tickets.ts (consultas)"]
    SVC --> CARD["card.ts (16 dígitos)"]
    SVC --> SIM["src/server/gateway/simulator.ts"]
    SIM --> CFG["src/server/gateway/config.ts (GATEWAY_DELAY_SCALE)"]
    SVC --> LOCK["withEventLock (F01)"]
    LOCK --> SEATS["countOccupiedSeats + computeAvailableSeats (F01)"]
    SVC --> CODE["code.ts (gerador oficial)"]
    LOCK --> DB[(PostgreSQL 16)]
    W["worker/index.ts"] --> WL["src/server/gateway/worker.ts"]
    WL -->|"UPDATE ... WHERE status = 'pending'"| DB
    Q --> DB
    HELP["tests/helpers/db.ts (makeTicket)"] --> CODE
    subgraph Docker Compose catraca
      APP["app :3000 (entrypoint: migrate, seed, next start)"]
      WK["worker (mesma imagem; node --import tsx worker/index.ts)"]
      DBC["db"]
    end
    WK -->|"depends_on: app healthy"| APP
```

**Fluxo da compra (`purchaseTicket`):**
1. valida o cartão (`^[0-9]{16}$`); se inválido, `InvalidCardError` sem nenhuma consulta ao banco;
2. normaliza o e-mail do comprador e decide o resultado do gateway pelo final do cartão (resultado e atraso já escalado);
3. `withEventLock(eventId, …)`: evento inexistente (`EventNotFoundError`) vira `EventNotAvailableError`; status diferente de `PUBLISHED` → `EventNotAvailableError`;
4. ainda dentro da trava: `occupied = countOccupiedSeats(tx, eventId)`; `available = computeAvailableSeats({capacity, occupied, eventStatus})`; `available <= 0` → `SoldOutError`;
5. ainda dentro da trava: calcula `gateway_respond_at = agora + atraso` e insere o ingresso `pending` com `price_paid_cents = priceCents` do evento travado; em colisão de código, tenta de novo com outro código (até 5 vezes);
6. commit; devolve o `PurchasedTicket`.

**Fluxo do worker:** a cada ciclo, um único `UPDATE` atômico muda para `confirmed` os ingressos `pending` aprovados com `gateway_respond_at <= agora` e para `declined` os recusados; grava o heartbeat; agenda o próximo ciclo 250 ms depois do fim do atual (sem sobreposição).

**Fluxo de subida (`up.sh`, inalterado):** `db` healthy → `app` (migrações, seed, `next start`) healthy → `worker` inicia e fica healthy quando grava o primeiro heartbeat → `--wait` retorna. `down.sh` (inalterado) derruba os três serviços do projeto `catraca`.

## 3. Decisões técnicas

| Decisão | Escolha | Alternativa considerada | Trade-off aceito |
|---|---|---|---|
| Garantia de lotação (R07) | Compra inteira dentro de `withEventLock` (F01), contando com `countOccupiedSeats(tx, …)` e decidindo com `computeAvailableSeats` na mesma transação | Contador atômico na tabela de eventos; SERIALIZABLE com retry | Compras do mesmo evento são serializadas (latência cresce linearmente numa rajada: 30 compras levam centenas de ms), em troca de uma regra única, já provada no F01 e compartilhada com F02 e F07 |
| Sinalização de erros | Exceções `InvalidCardError`, `EventNotAvailableError` e `SoldOutError`, subclasses de `PurchaseError extends DomainError`, com `code` tipado como a união `PurchaseErrorCode`, em `src/server/purchase/errors.ts` | Tipo `Result` discriminado; acrescentar classes em `src/server/errors.ts` | Segue o padrão do F01 (`DomainError` com `code`) sem tocar no arquivo compartilhado `src/server/errors.ts`, que a F02 pode estender em paralelo |
| Colisão de código (R09) | Inserção com `createMany({ data: [linha], skipDuplicates: true })` (`INSERT … ON CONFLICT DO NOTHING`); contagem 0 → novo código, até 5 tentativas | `create` e captura do erro `P2002` | Um erro de unicidade dentro da transação interativa aborta a transação no Postgres e impediria a nova tentativa; `ON CONFLICT DO NOTHING` não aborta. Custo: um `findUniqueOrThrow` depois da inserção para devolver a linha |
| Gateway simulado | Resultado e momento decididos na compra e gravados no ingresso (`gateway_outcome`, `gateway_respond_at`); o worker só aplica o que venceu | Fila/timer em memória no app | Persistido, sobrevive a restarts (F03-CA11) e permite testar o worker injetando o relógio, sem esperar os atrasos reais |
| Worker e a trava | O worker **não** usa `withEventLock`: aplica um `UPDATE … WHERE status = 'pending' AND gateway_respond_at <= $agora` atômico | Travar cada evento antes de aplicar | O worker nunca aumenta a ocupação (aprovar mantém, recusar libera) e não decide nada a partir da contagem, então não ameaça R07. Contra o cancelamento do F07, o lock de linha do Postgres basta: o `UPDATE` do worker espera a linha travada pela transação do cancelamento e, em READ COMMITTED, reavalia o `WHERE` depois do commit, deixando de casar com `cancelled`/`refunded` (R11). É uma exceção deliberada e documentada à regra do AGENTS.md, que vale para operações que podem ocupar vagas |
| Processo do worker | Container separado `worker`, mesma imagem (`build` com alvo `runner`), comando `node --import tsx worker/index.ts`; loop com `setTimeout` encadeado de 250 ms após o fim de cada ciclo | Thread/intervalo dentro do `next start` | Exigido pelo PRD; isola falhas e restarts. Custo: mais um processo com seu pool de conexões (limitado a 5) |
| Saúde do worker | Heartbeat em `/tmp/catraca-worker-heartbeat` após cada ciclo bem-sucedido; healthcheck do compose falha se o arquivo tiver mais de 5 s | Sem healthcheck | `up.sh --wait` passa a esperar o worker de fato conectado ao banco; dá evidência objetiva no contrato |
| Ordem de subida | `worker.depends_on.app.condition: service_healthy` | Worker rodando as próprias migrações | Garante que as migrações (feitas pelo entrypoint do app) terminaram antes da primeira varredura; um único dono das migrações |
| Verificação sem HTTP | Utilitário `scripts/compra.ts` (casca fina) sobre `src/server/purchase/cli.ts` (lógica testável), saída em uma linha JSON | Rota HTTP de diagnóstico | Nenhuma superfície HTTP nova (a API é da F05) e nenhum conflito com páginas; roda no container do app com o mesmo `DATABASE_URL` |
| Pool nos gates | `connection_limit=40&pool_timeout=20` também no `DATABASE_URL` do `docker-compose.test.yml` | Pool padrão do Prisma (núcleos × 2 + 1) | A rajada nos gates roda nas mesmas condições do produto; o Postgres de teste tem 100 conexões, folga suficiente |

**Premissas e decisões auto-aceitas** (modo batch, Auto-Accept Policy; revisar se necessário):
1. **Cartão estrito:** só `typeof cardNumber === "string"` e `^[0-9]{16}$`; não há remoção de espaços nem de hífens (`"4000 0000 0000 0001"` é `invalid_card`). O número do cartão **não** é persistido nem registrado em log; só o final de 4 dígitos é usado para decidir o gateway. *(Política: detalhe parcial do PRD → padrão de mercado.)*
2. **Ordem das validações:** cartão → (e-mail) → evento → vagas. Um cartão inválido para evento inexistente devolve `invalid_card` (nenhuma consulta ao banco antes).
3. **E-mail do comprador:** o serviço aplica `normalizeEmail` (trim + minúsculas) e só recusa vazio ou com mais de 254 caracteres, lançando `ValidationError({ buyerEmail })` com código `invalid_buyer_email`. **Validar o formato é responsabilidade do chamador** (F05 responde `422 invalid_request` antes de chamar; F04 usa o e-mail da sessão). Esse erro não faz parte dos códigos estáveis da compra.
4. **Canal e participante:** `channel` ∈ {`web`, `partner`} (validado em tempo de execução; valor fora disso → `ValidationError` com código `invalid_channel`); `userId` é opcional nos dois canais e não é cruzado com o canal. Um `userId` inexistente falha na FK como erro inesperado.
5. **Data do evento:** a compra não verifica se o evento já começou (o PRD só exige publicado e não cancelado). Só o status `PUBLISHED` é aceito.
6. **Sorteio do atraso:** uniforme e contínuo dentro da faixa (0001: 2.000–4.500 ms; 0002 e outros: 2.000–5.000 ms; 0003 e 0004: 30.000–40.000 ms), multiplicado pela escala e arredondado para milissegundos. O momento da resposta é calculado **dentro da trava**, imediatamente antes da inserção, para que a espera pela trava não consuma o atraso.
7. **Escala:** `GATEWAY_DELAY_SCALE` lida a cada compra; número finito e > 0, senão vale 1 (com um aviso em log). O compose do produto fixa `"1"` no `app` e no `worker`; os gates usam `"0.01"`.
8. **Relógios:** `gateway_respond_at` usa o relógio do processo do app; o worker compara com o relógio do próprio processo (parâmetro `now` injetável). Os containers compartilham o relógio do host.
9. **`updated_at` no worker:** o `UPDATE` do worker (SQL cru) grava `updated_at = now()` explicitamente, porque o `@updatedAt` do Prisma só é preenchido pelo cliente. Isso permite medir a latência da confirmação por `updated_at − created_at` no contrato.
10. **Gerador de código:** `crypto.randomBytes(8)` e `byte & 31` sobre o alfabeto de 32 símbolos (sem viés, porque 256 é múltiplo de 32), no mesmo estilo de `newId`. Esgotadas as 5 tentativas, `TicketCodeGenerationError` (código `ticket_code_exhausted`, fora dos códigos estáveis: os consumidores tratam como erro inesperado, `500 internal_error` na F05). A transação é desfeita e nenhum ingresso é criado.
11. **Fábrica de testes:** `tests/helpers/db.ts` deixa de ter alfabeto e gerador próprios; `makeTicket` usa `generateTicketCode` de `src/server/purchase/code.ts`. O nome `randomCode` continua exportado como apelido de `generateTicketCode`, para não quebrar testes da F02 escritos em paralelo.
12. **Sem migração:** o schema do F01 já tem tudo que o F03 usa (inclusive os índices `tickets_code_key` e `tickets_status_gateway_respond_at_idx`). O F03 não toca em `prisma/**`.
13. **Pools de conexão:** app 40 (já no F01); worker `connection_limit=5`; o utilitário de linha de comando roda no container do app e herda o limite 40. Pior caso 85 conexões, abaixo das 100 do Postgres padrão.
14. **Worker resiliente:** erro num ciclo (ex.: banco indisponível) é registrado em log e o loop continua no próximo ciclo; `SIGTERM`/`SIGINT` encerram o loop depois do ciclo em andamento, desconectam o Prisma e saem com código 0. `restart: unless-stopped` no serviço (respeita `docker compose stop worker`).
15. **Logs do worker:** uma linha na partida (`worker do gateway iniciado (intervalo 250 ms, escala X)`) e uma por ciclo que alterou algo (`worker: N confirmado(s), M recusado(s)`); ciclos vazios não geram log.
16. **Utilitário de linha de comando:** ferramenta de desenvolvimento e avaliação, não faz parte do produto exposto. Sempre imprime **uma linha JSON** no stdout (`JSON.stringify` sem espaços); códigos de saída 0 (sucesso), 2 (erro de domínio com código estável) e 1 (uso incorreto ou erro inesperado, com detalhes no stderr).
17. **AGENTS.md:** recebe só acréscimos pontuais (serviço `worker`, utilitário de compra e a regra "compras só por `purchaseTicket`"), para reduzir conflito com a F02.

### Arquivos fora da pasta da feature

"Pasta da feature" = `src/server/purchase/**`, `src/server/gateway/**`, `worker/**`, `tests/**/*purchase*` e `docs/features/F03-compra/**`. Todo arquivo que o F03 cria ou altera fora disso:

| Arquivo | Novo/Modificado | Justificativa |
|---|---|---|
| `docker-compose.yml` | Modificado | Acrescenta o serviço `worker` (mesma imagem, `depends_on` app healthy, `GATEWAY_DELAY_SCALE: "1"`, healthcheck por heartbeat). Exigido pelo PRD; F03 é a única feature da wave autorizada a mexer nele |
| `docker-compose.test.yml` | Modificado | `connection_limit=40&pool_timeout=20` no `DATABASE_URL` dos gates, para a rajada de 30 compras rodar como no produto |
| `tests/helpers/db.ts` | Modificado | Substitui o `randomCode()` provisório pelo gerador oficial (`makeTicket` passa a importar `generateTicketCode`); mantém `randomCode` como apelido |
| `tests/helpers/async.ts` | Novo | `createSignal()` (sinal explícito) e `waitFor(condição, prazo)` para sincronizar os testes concorrentes e do worker sem `sleep` curto; reaproveitável por F06/F07 |
| `scripts/compra.ts` | Novo | Ponto de entrada do utilitário de linha de comando (lê `process.argv`, chama `runPurchaseCli`, imprime e sai); fica em `scripts/` junto dos demais utilitários do harness |
| `AGENTS.md` | Modificado | Documenta o serviço `worker` (logs, healthcheck), o utilitário `scripts/compra.ts` e a regra de que toda compra passa por `purchaseTicket` |
| `project-state.json` | Modificado (processo) | Status do F03 (`spec_ready` → `in_progress` → `in_review` → `done`), branch, PR e relatório, conforme as regras do AGENTS.md; não é alterado pelo código |

**Não alterados** (de propósito): `src/server/errors.ts` (os erros da compra ficam em `src/server/purchase/errors.ts`), `src/server/seats.ts`, `src/server/event-lock.ts`, `prisma/**`, `src/app/**` (nenhuma página ou rota), `Dockerfile` (o worker usa o alvo `runner` existente, que já traz `tsx`), `package.json`/`package-lock.json` (nenhuma dependência nova), `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh`.

## 4. Visão dos componentes

**Domínio da compra (`src/server/purchase`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/server/purchase/index.ts` | Novo | Interface pública (barril) | Reexporta **só** o contrato de saída: `purchaseTicket`, `PurchaseInput`, `PurchasedTicket`, `PurchaseError`, `PurchaseErrorCode`, `InvalidCardError`, `EventNotAvailableError`, `SoldOutError`, `isPurchaseError`, `getTicket`, `listEventTickets`, `listUserTickets`, `TicketView`, `UserTicketView`. Consumidores (F04–F07) importam de `@/server/purchase` |
| `src/server/purchase/errors.ts` | Novo | Erros da compra | `PurchaseErrorCode = "invalid_card" \| "event_not_available" \| "sold_out"`; `PurchaseError` (base, `code` tipado); as três subclasses com mensagens em PT-BR ("O número do cartão deve ter 16 dígitos", "Evento indisponível", "Ingressos esgotados"); `isPurchaseError`; `TicketCodeGenerationError` (interno) |
| `src/server/purchase/card.ts` | Novo | Validação do cartão | `isValidCardNumber(value: unknown)`; `assertValidCard(value)` lança `InvalidCardError`; `cardSuffix(card)` devolve os 4 últimos dígitos |
| `src/server/purchase/code.ts` | Novo | Código do ingresso (R09) | `TICKET_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"`, `TICKET_CODE_LENGTH = 8`, `TICKET_CODE_PATTERN` (regex), `generateTicketCode()`, `MAX_CODE_ATTEMPTS = 5` |
| `src/server/purchase/service.ts` | Novo | Caso de uso de compra | `purchaseTicket(input, deps?)`: fluxo da seção 2; `deps` opcional (`now`, `random`, `generateCode`, `delayScale`) só para testes, com padrões reais |
| `src/server/purchase/tickets.ts` | Novo | Consultas do ciclo de vida | `getTicket(db, ticketId)` → `TicketView \| null`; `listEventTickets(db, eventId)` (mais antigo primeiro); `listUserTickets(db, userId)` → `UserTicketView[]` (mais recente primeiro, com `event: {id, name, startsAt, venue}`) |
| `src/server/purchase/cli.ts` | Novo | Lógica do utilitário | `runPurchaseCli(argv): Promise<{ exitCode, stdout }>` com os subcomandos `comprar`, `ingresso`, `vagas`, `rajada` (seção 5); parsing de `--opção valor`; nunca chama `process.exit` (testável) |

**Gateway (`src/server/gateway`) e worker**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/server/gateway/config.ts` | Novo | Escala dos atrasos | `getGatewayDelayScale(env = process.env)`: finito e > 0, senão 1 (com aviso) |
| `src/server/gateway/simulator.ts` | Novo | Gateway simulado | `GATEWAY_RULES` (tabela de finais → resultado e faixa em ms); `decideGateway(cardNumber, { scale, random })` → `{ outcome: "approved" \| "declined", delayMs }` |
| `src/server/gateway/worker.ts` | Novo | Aplicação das respostas | `applyDueGatewayResponses(db, now = new Date())` → `{ confirmed, declined }` com o `UPDATE` condicional da seção 6; `startGatewayWorker({ intervalMs = 250, now, heartbeatPath, logger })` → `{ stop(): Promise<void> }`; `WORKER_HEARTBEAT_PATH` |
| `worker/index.ts` | Novo | Processo do worker | Lê a escala para o log de partida, chama `startGatewayWorker`, trata `SIGTERM`/`SIGINT` (para o loop, `prisma.$disconnect()`, sai com 0) |

**Utilitário, infraestrutura e testes de apoio**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `scripts/compra.ts` | Novo | Entrada do utilitário | `runPurchaseCli(process.argv.slice(2))`, imprime `stdout`, desconecta o Prisma e sai com `exitCode` |
| `docker-compose.yml` | Modificado | Serviço `worker` | `build` igual ao do `app` (alvo `runner`); `command: ["node", "--import", "tsx", "worker/index.ts"]`; `DATABASE_URL` com `connection_limit=5`; `GATEWAY_DELAY_SCALE: "1"`; `depends_on.app.condition: service_healthy`; `restart: unless-stopped`; healthcheck `node -e` sobre a idade do heartbeat (< 5 s; intervalo 3 s, timeout 3 s, 10 tentativas, `start_period` 15 s); sem portas |
| `docker-compose.test.yml` | Modificado | Pool dos gates | `DATABASE_URL` com `?connection_limit=40&pool_timeout=20` |
| `tests/helpers/db.ts` | Modificado | Fábricas | `makeTicket` usa `generateTicketCode`; remove `CODE_ALPHABET` local; `randomCode` vira apelido |
| `tests/helpers/async.ts` | Novo | Sincronização | `createSignal()` → `{ signal, reached }`; `waitFor(fn, { timeoutMs, intervalMs })` (polling da condição observada, falha com mensagem clara ao estourar o prazo) |
| `AGENTS.md` | Modificado | Documentação | Linha do `worker` na tabela de comandos/endereços, `docker compose logs worker`, utilitário `scripts/compra.ts` e regra "compras só via `purchaseTicket`" |

**Banco:** nenhuma migração (premissa 12).

## 5. Contratos de interface

O F03 não expõe rota HTTP. O contrato de saída é a interface TypeScript de `@/server/purchase`, consumida por F04 e F05, e o contrato do utilitário de linha de comando, usado pelo avaliador.

### 5.1 `purchaseTicket(input): Promise<PurchasedTicket>`

**Entrada (`PurchaseInput`):**

| Campo | Tipo | Obrigatório | Validação | Descrição |
|---|---|---|---|---|
| `eventId` | `string` | Sim | qualquer string; inexistente → `event_not_available` | Evento da compra |
| `buyerEmail` | `string` | Sim | trim + minúsculas; vazio ou > 254 → `ValidationError` (`invalid_buyer_email`); formato validado pelo chamador | E-mail do comprador |
| `cardNumber` | `string` | Sim | exatamente 16 dígitos `0-9` → senão `invalid_card` | Só o final decide o gateway; não é persistido |
| `channel` | `"web" \| "partner"` | Sim | enum | `web` na vitrine (F04), `partner` na API (F05) |
| `userId` | `string \| null` | Não | FK `users` | Participante da vitrine; ausente nas compras de parceiro |

```json
{
  "eventId": "evt_8f2kq3m7x2ab",
  "buyerEmail": "Comprador@Exemplo.com",
  "cardNumber": "4000000000000001",
  "channel": "partner"
}
```

**Saída (`PurchasedTicket`), sempre com `status: "pending"`:**

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | `string` | `tkt_` + 12 caracteres base32 |
| `code` | `string` | 8 caracteres de `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` |
| `status` | `"pending"` | Sempre pendente na resposta (R06) |
| `eventId` | `string` | Evento |
| `pricePaidCents` | `number` | Preço vigente congelado (R03) |
| `channel` | `"web" \| "partner"` | Canal |
| `buyerEmail` | `string` | Normalizado |
| `userId` | `string \| null` | Participante |
| `createdAt` | `Date` | Momento da compra |

```json
{
  "id": "tkt_q3m7x2ab8f2k",
  "code": "K7M2Q9XP",
  "status": "pending",
  "eventId": "evt_8f2kq3m7x2ab",
  "pricePaidCents": 10000,
  "channel": "partner",
  "buyerEmail": "comprador@exemplo.com",
  "userId": null,
  "createdAt": "2026-12-01T21:00:00.000Z"
}
```

O resultado previsto do gateway (`gatewayOutcome`, `gatewayRespondAt`) **não** faz parte da saída: é estado interno entre a compra e o worker.

**Erros (lançados como exceção; `err.code` estável):**

| `code` | Classe | Quando | Efeito | Mapeamento sugerido aos consumidores |
|---|---|---|---|---|
| `invalid_card` | `InvalidCardError` | cartão não é string de 16 dígitos | nenhum acesso ao banco, nenhum ingresso | F04: "O número do cartão deve ter 16 dígitos"; F05: `422 invalid_request` (já validado antes pelo corpo) |
| `event_not_available` | `EventNotAvailableError` | evento inexistente, `DRAFT` ou `CANCELLED` | nenhum ingresso | F04: "Evento indisponível"; F05: `404 event_not_available` |
| `sold_out` | `SoldOutError` | vagas disponíveis = 0 no momento da trava | nenhum ingresso | F04: "Ingressos esgotados"; F05: `409 sold_out` |

Qualquer outro erro (`ValidationError` de e-mail/canal, `TicketCodeGenerationError`, falha de banco) é inesperado para o consumidor (F05: `500 internal_error`). Uso recomendado: `if (isPurchaseError(err)) switch (err.code) { … }`.

### 5.2 Consultas do ciclo de vida (`tickets.ts`)

`TicketView`: `{ id, code, eventId, status, checkedIn, pricePaidCents, channel, buyerEmail, userId, createdAt }`, com `status` ∈ `pending | confirmed | declined | cancelled | refunded`.

| Função | Retorno | Ordem |
|---|---|---|
| `getTicket(db, ticketId)` | `TicketView \| null` | — |
| `listEventTickets(db, eventId)` | `TicketView[]` | `createdAt` crescente |
| `listUserTickets(db, userId)` | `UserTicketView[]` = `TicketView & { event: { id, name, startsAt, venue } }` | `createdAt` decrescente |

Todas aceitam o `prisma` global ou uma transação (`Db`), sem cache. Vagas por evento: `getSeatSummary(db, eventId)` do F01.

### 5.3 Utilitário de linha de comando (`scripts/compra.ts`)

Execução no ambiente do produto: `docker compose exec -T app npx tsx scripts/compra.ts <subcomando> [opções]`. Saída: uma linha JSON no stdout.

| Subcomando | Opções | Sucesso (exit 0) | Erro de domínio (exit 2) |
|---|---|---|---|
| `comprar` | `--evento <id>` `--email <e-mail>` `--cartao <número>` `[--canal web\|partner]` (padrão `partner`) `[--participante <usr_id>]` | `{"ok":true,"elapsedMs":37,"ticket":{…PurchasedTicket}}` (`elapsedMs` mede só a chamada a `purchaseTicket`) | `{"ok":false,"error":"invalid_card"}` / `"event_not_available"` / `"sold_out"` |
| `ingresso` | `--id <tkt_id>` | `{"ok":true,"ticket":{…TicketView,"gatewayOutcome":"approved","gatewayRespondAt":"…","updatedAt":"…"}}` | `{"ok":false,"error":"ticket_not_found"}` |
| `vagas` | `--evento <id>` | `{"ok":true,"eventId":"evt_…","capacity":5,"occupied":1,"available":4}` | `{"ok":false,"error":"event_not_found"}` |
| `rajada` | `--evento <id>` `[--compras 30]` `[--cartao 4000000000000001]` | `{"ok":true,"eventId":"evt_…","compras":30,"sucesso":5,"sold_out":25,"outros":0,"capacity":5,"occupied":5}` (todas as compras disparadas ao mesmo tempo, e-mails `rajada+N@teste.dev`) | `{"ok":false,"error":"event_not_found"}` |

Uso incorreto (subcomando desconhecido, opção obrigatória ausente, `--compras` fora de 1–200): `{"ok":false,"error":"uso","message":"…"}` com exit 1. Erro inesperado: `{"ok":false,"error":"internal_error"}` com exit 1 e detalhes no stderr.

Exemplo:
```
$ docker compose exec -T app npx tsx scripts/compra.ts comprar --evento evt_f03_c04 --email Ana@Exemplo.com --cartao 4000000000000003
{"ok":true,"elapsedMs":41,"ticket":{"id":"tkt_m3x7q2ab9k4d","code":"P4ZK7N2Q","status":"pending","eventId":"evt_f03_c04","pricePaidCents":10000,"channel":"partner","buyerEmail":"ana@exemplo.com","userId":null,"createdAt":"2026-12-01T21:00:00.123Z"}}
```

### 5.4 Gateway simulado (`GATEWAY_RULES`)

| Final do cartão | `gateway_outcome` | Atraso base (ms) | Com escala 1 | Com escala 0.01 |
|---|---|---|---|---|
| `0001` | `approved` | 2.000–4.500 | 2,0–4,5 s | 20–45 ms |
| `0002` | `declined` | 2.000–5.000 | 2–5 s | 20–50 ms |
| `0003` | `approved` | 30.000–40.000 | 30–40 s | 300–400 ms |
| `0004` | `declined` | 30.000–40.000 | 30–40 s | 300–400 ms |
| outro | `declined` | 2.000–5.000 | 2–5 s | 20–50 ms |

Com escala 1, a confirmação do final 0001 fica visível em até 4,5 s + 250 ms (ciclo do worker) + tempo do `UPDATE`, abaixo dos 5 s de F03-CA08.

## 6. Modelo de dados

Sem migração. O F03 passa a preencher e transicionar colunas que o F01 já criou.

**Tabela `tickets`: uso pelo F03**

| Coluna | Escrita por | Valor |
|---|---|---|
| `id` | compra | `newId("tkt")` |
| `event_id` | compra | evento travado |
| `code` | compra | `generateTicketCode()`; único por `tickets_code_key` |
| `status` | compra / worker | `pending` na compra; `confirmed` ou `declined` pelo worker (só a partir de `pending`) |
| `price_paid_cents` | compra | `price_cents` do evento lido sob `FOR UPDATE` |
| `channel`, `buyer_email`, `user_id` | compra | da entrada (e-mail normalizado) |
| `gateway_outcome` | compra | `approved` ou `declined`, pelo final do cartão |
| `gateway_respond_at` | compra | agora + atraso escalado (calculado dentro da trava) |
| `created_at` | compra | padrão do banco |
| `updated_at` | compra / worker | cliente Prisma na inserção; `now()` explícito no `UPDATE` do worker |
| `checked_in`, `checked_in_at` | — | não tocados (F06) |

**Máquina de estados**

| De | Para | Quem | Condição |
|---|---|---|---|
| (nenhum) | `pending` | `purchaseTicket` | dentro da trava, evento `PUBLISHED`, vagas disponíveis > 0 |
| `pending` | `confirmed` | worker | `gateway_outcome = 'approved'` e `gateway_respond_at <= agora` |
| `pending` | `declined` | worker | `gateway_outcome = 'declined'` e `gateway_respond_at <= agora`; a vaga é liberada (R05, R08) |
| `pending` | `cancelled` | F07 | cancelamento do evento (fora do F03) |
| `confirmed` | `refunded` | F07 | cancelamento do evento (fora do F03) |
| `cancelled`/`refunded`/`declined` | qualquer | — | nunca: o worker filtra `status = 'pending'` (R11) |

**Comando do worker (um por ciclo, atômico):**
```sql
UPDATE tickets
SET status = CASE gateway_outcome WHEN 'approved' THEN 'confirmed'::ticket_status
                                  ELSE 'declined'::ticket_status END,
    updated_at = now()
WHERE status = 'pending'
  AND gateway_respond_at <= $1          -- $1 = agora (relógio do worker)
RETURNING status;                        -- contagem de confirmados e recusados para o log
```
Usa o índice `tickets_status_gateway_respond_at_idx`. Concorrência com o cancelamento (F07): o `UPDATE` espera o lock de linha da transação do cancelamento e, em READ COMMITTED, reavalia o `WHERE` com a versão já commitada; ingressos que viraram `cancelled`/`refunded` deixam de casar.

**Inserção na compra (dentro de `withEventLock`):** `INSERT … ON CONFLICT DO NOTHING` (via `createMany` com `skipDuplicates`); `count = 0` significa colisão de `code` (ou de `id`) e dispara nova tentativa com novo código e novo id, até 5.

**Índices e constraints usados (todos do F01):** `tickets_code_key` (unicidade do código), `tickets_event_id_status_idx` (`countOccupiedSeats`), `tickets_status_gateway_respond_at_idx` (varredura do worker), `tickets_user_id_created_at_idx` (`listUserTickets`), `tickets_price_paid_cents_check` (`> 0`).

## 7. Estratégia de testes

Os testes rodam em `./scripts/gates.sh` (compose `catraca-test`, Postgres real, `GATEWAY_DELAY_SCALE=0.01`, pool de 40). Integração usa `resetDb` e as fábricas de `tests/helpers/db.ts`; a sincronização usa `createSignal`/`waitFor` de `tests/helpers/async.ts` (nenhum `sleep` curto como mecanismo de sincronização). Testes longos declaram timeout próprio (60 s).

| Arquivo | Tipo | Alvo |
|---|---|---|
| `tests/unit/purchase-card-code.test.ts` | Unitário | `card.ts`, `code.ts` |
| `tests/unit/purchase-gateway.test.ts` | Unitário | `simulator.ts`, `config.ts` |
| `tests/integration/purchase.service.test.ts` | Integração | `purchaseTicket`, `tickets.ts` |
| `tests/integration/purchase.burst.test.ts` | Integração | rajada sob `withEventLock` (R07, CF-03) |
| `tests/integration/purchase.worker.test.ts` | Integração | `applyDueGatewayResponses`, `startGatewayWorker` |
| `tests/integration/purchase.cli.test.ts` | Integração | `runPurchaseCli` |

**Funções de teste**

| Teste | Descrição | Asserções |
|---|---|---|
| `card: aceita exatamente 16 dígitos` | `"4000000000000001"` | válido |
| `card: recusa formatos inválidos` | 15 e 17 dígitos, letra, espaços, hífen, vazio, `number`, `null` | todos inválidos; `assertValidCard` lança `InvalidCardError` com `code = "invalid_card"` |
| `code: formato` | 10.000 códigos | todos casam `^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$` |
| `code: distribuição` | 100.000 códigos | todos distintos; os 32 símbolos aparecem |
| `gateway: tabela de finais` | finais 0001–0004 e 9999, `random` = 0 e ≈1, escala 1 | resultado e atraso nos limites exatos da tabela 5.4 (0001 nunca > 4.500 ms) |
| `gateway: escala` | escala 0.01 com `random` = 1 no final 0004 | atraso = 400 ms |
| `gateway: leitura da escala` | ausente, `"1"`, `"0.01"`, `"abc"`, `"0"`, `"-1"` | 1, 1, 0.01, 1, 1, 1 |
| `purchase: compra válida (CA01)` | evento publicado, preço 10000, cartão 0003 com `delayScale` 1 | devolve `pending` em < 1.000 ms; código no alfabeto; `pricePaidCents = 10000`; linha no banco com `gateway_outcome = approved` e `gateway_respond_at − created_at` entre 30 e 40 s |
| `purchase: preço congelado (R03)` | compra, muda `price_cents` para 15000, nova compra | primeiro ingresso continua 10000; segundo 15000 |
| `purchase: e-mail, canal e participante` | `channel: "web"`, `userId` de `makeUser`, e-mail com maiúsculas | campos gravados; e-mail em minúsculas |
| `purchase: pendente ocupa vaga (CA03)` | lotação 1; compra `partner` pendente; segunda compra `web` | segunda lança `SoldOutError`; 1 ingresso; `getSeatSummary.available = 0` |
| `purchase: cartão inválido (CA04)` | casos do teste unitário contra evento publicado | `invalid_card`; 0 ingressos |
| `purchase: cartão validado antes do banco` | cartão inválido + evento inexistente | `invalid_card` (não `event_not_available`) |
| `purchase: evento indisponível (CA05)` | inexistente, `DRAFT`, `CANCELLED` | `EventNotAvailableError`; 0 ingressos |
| `purchase: decisão do gateway gravada por final` | finais 0001–0004 e 9999 (escala 0.01 do ambiente) | `gateway_outcome` e `gateway_respond_at − created_at` conforme a tabela × 0.01 |
| `purchase: 1.000 códigos distintos (CA02)` | 1.000 compras num evento de lotação 1.000 | 1.000 ingressos, `count(distinct code) = 1000`, todos no alfabeto |
| `purchase: nova tentativa em colisão` | `generateCode` injetado devolve um código já existente e depois um novo | compra concluída com o segundo código; 2 chamadas ao gerador |
| `purchase: colisões esgotadas` | `generateCode` devolve sempre um código existente | `TicketCodeGenerationError` após 5 chamadas; nenhum ingresso novo |
| `purchase: espera a trava do evento (CF-03)` | lotação 1; uma transação `withEventLock` insere um ingresso e sinaliza; a compra dispara só depois do sinal; a transação faz commit | a compra termina depois do commit e lança `SoldOutError` (enxergou o ingresso de quem segurava a trava) |
| `tickets: consultas` | ingressos em dois eventos e dois usuários | `getTicket` (e `null` para id inexistente), `listEventTickets` e `listUserTickets` com filtros e ordens da seção 5.2 |
| `burst: 10 rodadas de 30 compras em lotação 5 (CA06, CF-03)` | por rodada: evento novo (`makeEvent({capacity: 5})`); 30 chamadas presas atrás de um `createSignal` e liberadas juntas; `Promise.allSettled` | por rodada: exatamente 5 sucessos e 25 `SoldOutError`, 0 outros erros; 5 ingressos no banco; `countOccupiedSeats = 5 ≤ capacity`; códigos distintos |
| `burst: rajada mista web + partner` | 1 rodada, canais alternados | mesmos números; os dois canais contam na lotação |
| `worker: aplica só respostas vencidas` | ingressos aprovados e recusados com `gateway_respond_at` no passado e no futuro; `applyDueGatewayResponses(prisma, now)` | vencidos → `confirmed`/`declined`; futuros continuam `pending`; contagens devolvidas; `updated_at` atualizado |
| `worker: finais com escala baixa (CA07)` | compras com 0001, 0002, 0003, 0004 e 9999; `startGatewayWorker` rodando; `waitFor` sem pendentes | 0001 e 0003 `confirmed`; 0002, 0004 e 9999 `declined` |
| `worker: recusa libera vaga (CA09)` | lotação 1, compra 0002; worker | `available` vai de 0 para 1; nova compra é aceita |
| `worker: não altera cancelled nem refunded (CA10)` | dois ingressos pendentes vencidos alterados para `cancelled` e `refunded`; `applyDueGatewayResponses` com `now` no futuro | status mantidos; contagens 0 |
| `worker: corrida com cancelamento sob trava (CA10)` | uma transação `withEventLock` muda o pendente vencido para `cancelled` e sinaliza antes do commit; `applyDueGatewayResponses` disparado depois do sinal; commit | o worker termina depois do commit; status final `cancelled` |
| `worker: pendência sobrevive a restart (CA11)` | worker iniciado e parado (`stop()`); compra 0001; `waitFor` até `gateway_respond_at` vencer, ainda `pending`; novo `startGatewayWorker` | ingresso vira `confirmed` |
| `worker: heartbeat e parada limpa` | `heartbeatPath` temporário | arquivo criado e atualizado; `stop()` resolve e nenhum ciclo roda depois |
| `worker: erro num ciclo não derruba o loop` | `applyDueGatewayResponses` injetado falha uma vez | erro registrado no logger; ciclo seguinte roda |
| `cli: comprar, ingresso, vagas` | evento de `makeEvent` | exit 0 e JSON com os campos da seção 5.3; `elapsedMs` numérico |
| `cli: erros de domínio` | `sold_out`, `invalid_card`, `event_not_available`, `ticket_not_found` | exit 2 e `{"ok":false,"error":…}` exatos |
| `cli: rajada` | evento lotação 5, `--compras 30` | `sucesso 5`, `sold_out 25`, `outros 0`, `occupied 5` |
| `cli: uso incorreto` | subcomando desconhecido; `--evento` ausente | exit 1, `error: "uso"` |
| `helpers: makeTicket usa o gerador oficial` | 50 `makeTicket` | códigos no alfabeto; `randomCode === generateTicketCode` |

**Rastreabilidade com o PRD:**
- **Testes de aceite:**
  - F03-CA01: `purchase: compra válida`, `purchase: preço congelado`
  - F03-CA02: `purchase: 1.000 códigos distintos`, `code: distribuição`, colisão
  - F03-CA03: `purchase: pendente ocupa vaga`
  - F03-CA04: `card: …`, `purchase: cartão inválido`, `purchase: cartão validado antes do banco`
  - F03-CA05: `purchase: evento indisponível`
  - F03-CA06: `burst: 10 rodadas de 30 compras em lotação 5`
  - F03-CA07: `worker: finais com escala baixa`, `gateway: tabela de finais`
  - F03-CA08: `gateway: tabela de finais` (limites com escala 1) e verificação no ambiente real pelo contrato (modo padrão)
  - F03-CA09: `worker: recusa libera vaga`
  - F03-CA10: `worker: não altera cancelled nem refunded`, `worker: corrida com cancelamento sob trava`
  - F03-CA11: `worker: pendência sobrevive a restart` e restart real do container no contrato
- **Integração (critérios cross-feature):**
  - CF-03 (F01 → F03), **verificação completa aqui:** `burst: …`, `purchase: espera a trava do evento`, inspeção de código no contrato e rajada no ambiente real.
  - Lado provedor (verificação completa no contrato da consumidora): CF-05 e CF-06 (F04), CF-08 e CF-09 (F05), CF-12 e CF-13 (F06), CF-15 (F07). Cobertos aqui por `purchase: pendente ocupa vaga` (canais `partner` + `web`, CF-06), `worker: finais com escala baixa` (CF-05, CF-13), `worker: recusa libera vaga` (CF-08), `purchase: e-mail, canal e participante` + `tickets: consultas` (CF-09), `burst: rajada mista` (CF-12), `purchase: evento indisponível` + `worker: não altera cancelled nem refunded` (CF-15).
