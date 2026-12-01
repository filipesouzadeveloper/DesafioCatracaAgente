# Spec técnica — F05. API de parceiros

**Complexidade:** simples (3 rotas JSON e um módulo de domínio fino; nenhuma mudança de banco e nenhuma tela; a concorrência é herdada do serviço de compra do F03, que já roda sob a trava do evento).

## 1. Visão técnica

**O quê.** Expor ao parceiro, sob a chave `X-Api-Key`, as três rotas do contrato fixo do brief:
- `GET /api/partner/events`: eventos à venda (publicados e não cancelados) com `availableSeats` conforme R05;
- `POST /api/partner/events/{eventId}/purchases`: compra de um ingresso pelo canal `partner`, sempre por `purchaseTicket` do F03, respondendo `202` com o ingresso `pending`;
- `GET /api/partner/tickets/{ticketId}`: consulta de um ingresso de qualquer canal.

Junto vêm: um módulo próprio `src/server/partner/` (autenticação por chave em tempo constante, validação do corpo, mapeamento de erros para os códigos estáveis, casos de uso de listagem, compra e consulta) e o script `scripts/rajada.sh`, que repete pela API a rajada do passo 15 do Fluxo do avaliador em eventos novos (citado na métrica do objetivo 1 do PRD).

**Por quê.** A API é o canal que o avaliador exercita por linha de comando, inclusive para provar R07 (30 compras simultâneas, lotação 5 → exatamente 5 × `202` e 25 × `409`). O contrato é fixo: nomes de campos, status HTTP, códigos de erro e a ordem de verificação (chave → corpo → evento → vaga) não admitem variação. A garantia de lotação não é reimplementada aqui: toda compra passa por `purchaseTicket`, que conta as vagas com `countOccupiedSeats` dentro de `withEventLock`. A F05 só traduz HTTP ↔ domínio.

**Escopo.**

*Incluído (o PRD não separa Core e Full Scope para F05: escopo completo):*
- Autenticação por `X-Api-Key` igual a `PARTNER_API_KEY`, verificada antes de qualquer outra coisa (inclusive leitura do corpo e consulta ao banco), com comparação em tempo constante.
- As três rotas, com `Content-Type: application/json` em todas as respostas (sucesso e erro), `export const dynamic = "force-dynamic"` e corpo de erro sempre `{"error":"<código>"}`.
- Validação do corpo da compra na rota, **antes** de chamar o serviço: JSON mal formado, corpo que não é objeto, campo faltando ou de tipo errado, e-mail mal formado, cartão sem exatamente 16 dígitos → `422 invalid_request`.
- Mapeamento dos erros do serviço de compra (`event_not_available` → `404`, `sold_out` → `409`) e de qualquer erro inesperado → `500 {"error":"internal_error"}`, sem stack no corpo.
- Listagem de eventos à venda implementada no próprio módulo (a vitrine do F04 tem a sua, em paralelo; duplicação aceita).
- Script `scripts/rajada.sh` (N rodadas de 30 compras simultâneas pela API, cada uma num evento novo de lotação 5).
- Testes unitários e de integração (Route Handlers chamados com `NextRequest`, PostgreSQL real), incluindo rajadas repetidas nos gates.

*Contratos de entrada (Consome):*
- **F02:** eventos na tabela `events` com `id`, `name`, `startsAt`, `priceCents`, `capacity` e `status` (`DRAFT` | `PUBLISHED` | `CANCELLED`), lidos direto pelo Prisma. Nos testes de CF-07, os serviços `createEvent`, `publishEvent` e `updateEvent` de `@/server/events/service` (só leitura/uso, sem alteração).
- **F03:** `purchaseTicket(input)` de `@/server/purchase` (canal `partner`, sem `userId`), com os erros estáveis `invalid_card`, `event_not_available` e `sold_out` (`isPurchaseError`); `getTicket(db, id)` → `TicketView` (`id`, `code`, `eventId`, `status`, `checkedIn`, …); o worker que muda `pending` → `confirmed`/`declined`.
- **F01:** `countOccupiedSeats` e `computeAvailableSeats` de `@/server/seats` (R05); `toIsoWithOffset` de `@/lib/time` (`-03:00`); `normalizeEmail` de `@/server/auth/schemas`; `ValidationError` de `@/server/errors`; o cliente `prisma` e o tipo `Db` de `@/server/db`; `PARTNER_API_KEY` já declarada nos dois compose (`catraca-parceiro-dev` no produto, `test-key` nos gates).

*Contratos de saída (Provê):*
- Rotas `/api/partner/*` (seção 5), usadas pelo F07: depois do cancelamento, o evento some da listagem, a compra responde `404 event_not_available` e a consulta mostra `refunded`/`cancelled` (CF-17, verificação completa no contrato do F07). A F05 não precisa de nenhuma mudança para isso: a listagem filtra `status = PUBLISHED`, o serviço de compra recusa evento cancelado e a consulta lê o status atual do banco.

*Fora do F05:*
- vitrine, "Meus ingressos" e "Ingressos esgotados": F04 (em paralelo; nenhum módulo do F04 é importado);
- check-in e painel: F06 (em paralelo; a F05 só lê `checked_in`);
- cancelamento de evento: F07;
- paginação, filtros, rate limiting, várias chaves ou chaves por parceiro e vínculo entre compra da API e conta de participante (fora de escopo no PRD).

## 2. Impacto na arquitetura

```mermaid
graph TD
    P["Parceiro / avaliador (curl, X-Api-Key)"] --> R1["src/app/api/partner/events/route.ts (GET)"]
    P --> R2["src/app/api/partner/events/[eventId]/purchases/route.ts (POST)"]
    P --> R3["src/app/api/partner/tickets/[ticketId]/route.ts (GET)"]
    RJ["scripts/rajada.sh"] --> R2
    RJ -->|"cria e publica eventos"| F02R["rotas do organizador (F02)"]
    R1 --> H["src/server/partner/http.ts (partnerRoute)"]
    R2 --> H
    R3 --> H
    H --> AUTH["src/server/partner/auth.ts (chave em tempo constante)"]
    R2 --> SCH["src/server/partner/schemas.ts (corpo da compra)"]
    R1 --> SVC["src/server/partner/service.ts"]
    R2 --> SVC
    R3 --> SVC
    SVC -->|"listagem"| SEATS["@/server/seats (F01)"]
    SVC -->|"compra"| PUR["purchaseTicket (@/server/purchase, F03)"]
    SVC -->|"consulta"| GT["getTicket (@/server/purchase, F03)"]
    SVC --> TIME["@/lib/time (toIsoWithOffset)"]
    PUR --> LOCK["withEventLock + countOccupiedSeats (F01)"]
    SEATS --> DB[(PostgreSQL 16)]
    LOCK --> DB
    GT --> DB
    W["worker do gateway (F03)"] -->|"pending para confirmed ou declined"| DB
```

**Fluxo comum (`partnerRoute`):** lê o cabeçalho `X-Api-Key` → se ausente ou diferente de `PARTNER_API_KEY`, responde `401 {"error":"unauthorized"}` sem ler o corpo nem tocar no banco → senão executa o handler da rota; qualquer exceção não tratada pelo handler vira `500 {"error":"internal_error"}` com log no servidor.

**Fluxo da compra:** chave (401) → lê o corpo como texto e valida (422) → `purchaseTicket({ eventId, buyerEmail, cardNumber, channel: "partner" })` → `202 {ticketId, code, status}`; `EventNotAvailableError` → 404; `SoldOutError` → 409; demais → tabela da seção 5.4.

**Fluxo da listagem:** eventos `PUBLISHED` ordenados → para cada um, `countOccupiedSeats(prisma, id)` e `computeAvailableSeats(...)` → array de objetos com as 5 chaves na ordem fixa.

**Fluxo da consulta:** `getTicket(prisma, ticketId)` → `null` vira `404 ticket_not_found`; senão `200` com as 5 chaves.

### Arquivos fora da pasta da feature

"Pasta da feature" = `src/app/api/partner/**`, `src/server/partner/**`, `tests/**/*partner*` (inclui `tests/helpers/partner.ts`) e `docs/features/F05-api-parceiros/**`. Todo arquivo que a F05 cria ou altera fora disso:

| Arquivo | Novo/Modificado | Justificativa |
|---|---|---|
| `scripts/rajada.sh` | Novo | Repete a rajada do passo 15 pela API em N eventos novos (métrica do objetivo 1 do PRD cita `scripts/rajada.sh`). Arquivo novo, sem conflito com F04/F06; usa só bash, curl, xargs, awk e sort no host |
| `project-state.json` | Modificado (processo) | Só a chave `F05` (`status`, `docs`, `branch`, `pr`, `latestReport`), conforme as regras do AGENTS.md; nenhuma outra chave é tocada |

**Não alterados** (de propósito, por causa da wave paralela com F04 e F06): `docker-compose.yml`, `docker-compose.test.yml`, `Dockerfile`, `package.json`, `package-lock.json`, `prisma/**`, `tests/helpers/db.ts`, `tests/helpers/async.ts`, `tests/helpers/events.ts`, `src/server/errors.ts`, `src/server/seats.ts`, `src/server/event-lock.ts`, `src/server/purchase/**`, `src/server/events/**`, `src/server/auth/**`, `src/app/organizador/**`, `src/app/page.tsx`, `src/app/eventos/**`, `src/app/meus-ingressos/**`, `src/app/layout.tsx`, `AGENTS.md`, `README.md`. A chave `PARTNER_API_KEY` já existe nos dois compose; nenhuma dependência nova; nenhuma migração. A menção a `scripts/rajada.sh` no README/AGENTS.md fica para a integração depois da wave (esses arquivos estão congelados para a F05); o próprio script traz o modo de uso no cabeçalho e em `--help`.

## 3. Decisões técnicas

| Decisão | Escolha | Alternativa considerada | Trade-off aceito |
|---|---|---|---|
| Onde verificar a chave | Wrapper `partnerRoute(handler)` em `src/server/partner/http.ts`, chamado por cada Route Handler | `src/middleware.ts` com matcher `/api/partner/*` | O middleware é um arquivo global (conflito potencial com F04/F06) e roda no runtime edge, sem `node:crypto`. O wrapper fica dentro da pasta da feature, é testável chamando o handler direto e garante a ordem "chave antes de tudo" por construção |
| Comparação da chave | SHA-256 da chave recebida e da esperada, comparadas com `crypto.timingSafeEqual` | `===` | Comparar os digests (32 bytes cada) elimina o vazamento por tempo e também pelo tamanho; custo desprezível |
| Validação do corpo | Zod em `schemas.ts`, sobre o texto do corpo (`req.text()` + `JSON.parse` em `try`), na rota, antes do serviço | Deixar o `purchaseTicket` validar o cartão (`invalid_card`) | O contrato exige `422` antes de `404`: um corpo inválido para evento inexistente precisa dar `422`. Validar o e-mail é responsabilidade do chamador (premissa 3 do F03). O serviço revalida o cartão (defesa em profundidade); o mapeamento cobre esse caso |
| Mapeamento de erros | Tabela única `PARTNER_ERROR_STATUS` (código → status) e `mapPurchaseError(err)` em `http.ts` | `switch` espalhado nas rotas | Um só lugar para os 6 códigos de saída; testável em unidade |
| Eventos à venda | Consulta própria em `src/server/partner/service.ts` (`status = PUBLISHED`), com `availableSeats` por `countOccupiedSeats` + `computeAvailableSeats` de `seats.ts`, sem trava | Importar a consulta da vitrine (F04) ou criar um módulo compartilhado | F04 é implementada ao mesmo tempo: a F05 não pode depender dela. A regra R05 continua só em `seats.ts`; a duplicação é só da consulta de eventos. A listagem é leitura e não decide nada, então não usa `withEventLock` (regra do AGENTS.md vale para quem decide com base nas vagas) |
| Contagem de vagas na listagem | Uma chamada a `countOccupiedSeats` por evento (N + 1 consultas, executadas em paralelo com `Promise.all`) | `groupBy` agregando todos os eventos numa consulta | O `groupBy` reescreveria a regra de ocupação (status que ocupam vaga) fora de `seats.ts`. Sem paginação (fora de escopo) e com poucos eventos, N + 1 consultas indexadas (`tickets_event_id_status_idx`) são aceitáveis |
| Formato das respostas | Objetos montados com as chaves numa ordem fixa e `new NextResponse(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })` num único helper `partnerJson` | `NextResponse.json` direto nas rotas | Ordem fixa e `Content-Type` exato (`application/json`, sem `charset`) tornam o contrato verificável por comparação de string com `curl` |
| Erro inesperado | `try/catch` no wrapper: `console.error("[api-parceiros] erro inesperado em <MÉTODO> <caminho>", err)` e `500 {"error":"internal_error"}` | Deixar o Next responder o 500 padrão (HTML) | O contrato pede JSON em todas as respostas e nenhum stack no corpo; o log fica só no servidor, sem o corpo da requisição (o número do cartão nunca é registrado) |
| Prova de R07 pela API | Teste de integração com 5 rodadas de 30 chamadas simultâneas ao handler `POST` (liberadas por `createSignal`), mais `scripts/rajada.sh` e o comando do passo 15 no contrato | Confiar só na rajada do F03 (nível de serviço) | Prova que a camada HTTP não introduz nenhum caminho de compra fora da trava (ex.: checagem de vaga antes do serviço) nem converte `sold_out` em 5xx |

**Premissas e decisões auto-aceitas** (modo batch, Auto-Accept Policy; revisar se necessário):
1. **Chave lida a cada requisição** de `process.env.PARTNER_API_KEY` (permite `vi.stubEnv` nos testes). Se a variável estiver ausente ou vazia, **toda** requisição recebe `401` (fail closed) e um aviso é registrado no log uma vez por processo. *(Política: detalhe parcial do PRD → padrão de mercado.)*
2. **Cabeçalho:** o nome é case-insensitive (padrão HTTP; `x-api-key` funciona); o valor é comparado exatamente, sem trim adicional nem prefixo (`Bearer …` é chave errada). Cabeçalho presente e vazio = chave inválida (`401`).
3. **Content-Type da requisição não é exigido:** o corpo é lido como texto e interpretado como JSON em qualquer caso; o brief mostra o cabeçalho no exemplo, mas não define erro para a ausência dele. Não há `415`.
4. **Corpo da compra:** precisa ser um **objeto** JSON (`null`, array, string ou número → `422`); `buyerEmail` e `cardNumber` precisam ser `string` (número → `422`); campos extras são ignorados; corpo maior que 16 KiB → `422` sem interpretar.
5. **E-mail:** `normalizeEmail` (trim + minúsculas, F01) e depois o validador `email()` do Zod, com no máximo 254 caracteres (mesmo critério do cadastro do F01). O e-mail é gravado normalizado.
6. **Cartão:** `^[0-9]{16}$`, sem remover espaços nem hífens (mesmo critério estrito do F03: `"4000 0000 0000 0001"` → `422`). O número nunca é registrado em log nem devolvido.
7. **Ids nos caminhos** (`eventId`, `ticketId`) não têm o formato validado: qualquer string desconhecida é simplesmente inexistente (`404 event_not_available` na compra com corpo válido; `404 ticket_not_found` na consulta).
8. **Listagem:** inclui todo evento `PUBLISHED`, mesmo com início já passado (o PRD só filtra por status, e o `purchaseTicket` também não olha a data). Ordem: `startsAt` crescente, depois `createdAt` e `id` crescentes. Sem eventos à venda → `200 []`.
9. **Mapeamento dos erros do `purchaseTicket`** (seção 5.4): `invalid_card` → `422 invalid_request` e `ValidationError` com código `invalid_buyer_email` → `422 invalid_request` (ambos defensivos: não ocorrem depois da validação da rota); `invalid_channel` → `500` (seria bug da própria rota, que sempre envia `partner`); `TicketCodeGenerationError` (`ticket_code_exhausted`) e qualquer outro erro → `500 internal_error`.
10. **Métodos não suportados** (ex.: `DELETE /api/partner/events`) ficam com o `405` padrão do Next, fora do contrato fixo (que define só os três pares método/rota).
11. **Sem cabeçalhos extras** além de `Content-Type` (nenhum `Location` no `202`, nenhum `Cache-Control` manual: `force-dynamic` já impede cache).
12. **Compras da API** sempre com `channel: "partner"` e `userId` ausente (`null` no banco), conforme o PRD.
13. **`scripts/rajada.sh`:** `./scripts/rajada.sh [rodadas]` (padrão 2). Variáveis opcionais `WEB`/`API` (padrão `http://localhost:3000`), `KEY` (padrão `catraca-parceiro-dev`), `ORG_EMAIL`/`ORG_PASSWORD` (padrão organizador A da seed). Por rodada: entra como organizador, cria e publica um evento novo (lotação 5, R$ 10,00, início `2030-12-05T21:00`) pelas rotas do F02, dispara 30 `curl` simultâneos (`xargs -P 30`, cartão final 0001) e imprime uma linha `rodada <n> <evt_id> 202=<a> 409=<b> outros=<c> <OK|FALHOU>`; sai com código 0 só se todas as rodadas tiverem exatamente 5 × `202`, 25 × `409` e 0 outros. Portável para Linux e macOS (sem `date -d`, sem `jq`).
14. **Testes leem a chave** de `process.env.PARTNER_API_KEY` (`test-key` no `docker-compose.test.yml`, que não é alterado), por meio de `tests/helpers/partner.ts`.
15. **Duplicação aceita** com a F04 (consulta de "eventos à venda"); se a integração depois da wave quiser unificar, é refatoração posterior, fora do F05.

## 4. Visão dos componentes

**Domínio da API (`src/server/partner`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/server/partner/auth.ts` | Novo | Autenticação do parceiro | `PARTNER_KEY_HEADER = "x-api-key"`; `isAuthorizedPartnerKey(provided: string \| null, expected = process.env.PARTNER_API_KEY)`: `false` para ausente, vazio ou diferente; compara os SHA-256 com `timingSafeEqual`; aviso único no log se a chave esperada não estiver configurada |
| `src/server/partner/http.ts` | Novo | Respostas e erros HTTP | `PartnerErrorCode` = `unauthorized \| invalid_request \| event_not_available \| sold_out \| ticket_not_found \| internal_error`; `PARTNER_ERROR_STATUS` (401, 422, 404, 409, 404, 500); `partnerJson(body, status)` com `Content-Type: application/json`; `partnerError(code)`; `mapPurchaseError(err)` → `PartnerErrorCode`; `partnerRoute(handler)` → Route Handler que verifica a chave antes de tudo e converte exceções em `500 internal_error` com log |
| `src/server/partner/schemas.ts` | Novo | Corpo da compra | `MAX_BODY_BYTES = 16384`; `parsePartnerPurchaseBody(text: string)` → `{ ok: true, value: { buyerEmail, cardNumber } } \| { ok: false }` (JSON, objeto, tipos, e-mail normalizado e válido, cartão de 16 dígitos) |
| `src/server/partner/service.ts` | Novo | Casos de uso | `listEventsForSale(db = prisma)` → `PartnerEvent[]`; `purchaseAsPartner(eventId, body)` → `PartnerPurchase` (chama `purchaseTicket` com `channel: "partner"`); `getPartnerTicket(db, ticketId)` → `PartnerTicket \| null` (via `getTicket`) |
| `src/server/partner/index.ts` | Novo | Interface pública do módulo | Reexporta o que as rotas usam: `partnerRoute`, `partnerJson`, `partnerError`, `mapPurchaseError`, `parsePartnerPurchaseBody`, `listEventsForSale`, `purchaseAsPartner`, `getPartnerTicket` e os tipos `PartnerEvent`, `PartnerPurchase`, `PartnerTicket`, `PartnerErrorCode` |

**Rotas (`src/app/api/partner`)** — todas com `export const dynamic = "force-dynamic"`, importando só de `@/server/partner`; parâmetros dinâmicos no formato do Next 15 (`{ params: Promise<{ … }> }`).

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/app/api/partner/events/route.ts` | Novo | `GET` listagem | `partnerRoute` → `listEventsForSale()` → `200` |
| `src/app/api/partner/events/[eventId]/purchases/route.ts` | Novo | `POST` compra | `partnerRoute` → `req.text()` → `parsePartnerPurchaseBody` (`422`) → `purchaseAsPartner` → `202`; erro de compra → `mapPurchaseError` → `partnerError`; outros erros sobem para o wrapper (`500`) |
| `src/app/api/partner/tickets/[ticketId]/route.ts` | Novo | `GET` consulta | `partnerRoute` → `getPartnerTicket` → `200` ou `404 ticket_not_found` |

**Script e apoio a testes**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `scripts/rajada.sh` | Novo | Rajada repetida pela API | Premissa 13: login do organizador (cookie em arquivo temporário), criação e publicação de um evento por rodada, 30 compras simultâneas, contagem por status HTTP, código de saída; `--help`; `set -euo pipefail`; limpa os temporários com `trap` |
| `tests/helpers/partner.ts` | Novo | Apoio aos testes da F05 | `PARTNER_KEY` (de `process.env.PARTNER_API_KEY`, padrão `test-key`); `partnerGet(path, { key })`, `partnerPost(path, body, { key, raw })` → `NextRequest` (usa `BASE` de `tests/helpers/events.ts`, só importando); `params(obj)` → `{ params: Promise.resolve(obj) }`; `readJson(res)` → `{ status, contentType, body }` |

**Banco:** nenhuma migração (seção 6).

## 5. Contratos de API

Base: `$API = http://localhost:3000`. Chave padrão do produto: `catraca-parceiro-dev` (nos gates: `test-key`). Em **todas** as respostas: `Content-Type: application/json`. Corpo de erro: sempre exatamente `{"error":"<código>"}`. As chaves dos objetos de sucesso aparecem **na ordem mostrada**.

### 5.0 Autenticação (as três rotas)

- **Cabeçalho:** `X-Api-Key: <PARTNER_API_KEY>` (nome case-insensitive).
- Verificada **antes** de qualquer outra validação: antes de ler o corpo, antes de validar ids e antes de consultar o banco.
- Ausente, vazia ou diferente → `401`:

```json
{"error":"unauthorized"}
```

Exemplos que respondem `401`: sem o cabeçalho; `X-Api-Key: chave-errada`; `X-Api-Key: catraca-parceiro-de` (prefixo); `X-Api-Key: CATRACA-PARCEIRO-DEV`; `POST …/evt_inexistente/purchases` com corpo inválido e sem chave; `GET /api/partner/tickets/tkt_inexistente` sem chave.

### 5.1 Eventos à venda

- **Método:** `GET`
- **Caminho:** `/api/partner/events`
- **Autenticação:** `X-Api-Key`
- **Requisição:** sem corpo nem parâmetros.

**Resposta (sucesso — 200):** array (possivelmente vazio) de eventos com `status = PUBLISHED` (o que exclui rascunhos e cancelados, R02), ordenados por `startsAt`, `createdAt` e `id` crescentes.

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | `string` | Id do evento (`evt_` + 12 caracteres base32) |
| `name` | `string` | Nome do evento |
| `startsAt` | `string` | Início em ISO 8601 com offset fixo `-03:00`, segundos incluídos, sem milissegundos (`toIsoWithOffset`) |
| `priceCents` | `integer` | Preço vigente em centavos |
| `availableSeats` | `integer` | `computeAvailableSeats({ capacity, occupied: countOccupiedSeats(...), eventStatus })` (R05): lotação − (pendentes + confirmados), nunca negativo |

Nenhum outro campo (sem `venue`, `capacity`, `status`).

**Exemplo:**
```
GET /api/partner/events
X-Api-Key: catraca-parceiro-dev

200 Content-Type: application/json
```
```json
[
  {
    "id": "evt_8f2kq3m7x2ab",
    "name": "Jazz no Porao",
    "startsAt": "2026-12-05T21:00:00-03:00",
    "priceCents": 10000,
    "availableSeats": 2
  }
]
```
Na resposta real o JSON é compacto (sem espaços nem quebras): `[{"id":"evt_8f2kq3m7x2ab","name":"Jazz no Porao","startsAt":"2026-12-05T21:00:00-03:00","priceCents":10000,"availableSeats":2}]`.

**Erros:**

| Código | HTTP | Quando |
|---|---|---|
| `unauthorized` | 401 | chave ausente ou inválida |
| `internal_error` | 500 | erro inesperado (ex.: banco indisponível) |

### 5.2 Compra de um ingresso

- **Método:** `POST`
- **Caminho:** `/api/partner/events/{eventId}/purchases`
- **Autenticação:** `X-Api-Key`
- **Requisição:** corpo JSON (o `Content-Type: application/json` é recomendado, não exigido — premissa 3).

| Campo | Tipo | Obrigatório | Validação | Descrição |
|---|---|---|---|---|
| `eventId` (caminho) | `string` | Sim | nenhuma de formato; inexistente → `404` | Evento |
| `buyerEmail` | `string` | Sim | trim + minúsculas; formato de e-mail (Zod `email()`); 1–254 caracteres | E-mail do comprador (gravado normalizado; não cria conta) |
| `cardNumber` | `string` | Sim | exatamente `^[0-9]{16}$` | Só o final decide o gateway simulado (F03); nunca persistido |

**Exemplo de requisição:**
```
POST /api/partner/events/evt_8f2kq3m7x2ab/purchases
X-Api-Key: catraca-parceiro-dev
Content-Type: application/json
```
```json
{ "buyerEmail": "ana@example.com", "cardNumber": "4000000000000001" }
```

**Resposta (sucesso — 202):** o ingresso foi criado `pending` pelo `purchaseTicket` e já ocupa vaga (R06); a resposta não espera o gateway.

| Campo | Tipo | Descrição |
|---|---|---|
| `ticketId` | `string` | Id do ingresso (`tkt_` + 12 caracteres base32) |
| `code` | `string` | Código único de 8 caracteres de `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (R09) |
| `status` | `string` | Sempre `"pending"` |

```json
{"ticketId":"tkt_51xqm3k7a2bc","code":"K7Q2M9XA","status":"pending"}
```

**Erros, verificados nesta ordem** (o primeiro que se aplica decide):

| Ordem | Código | HTTP | Quando | Efeito |
|---|---|---|---|---|
| 1 | `unauthorized` | 401 | chave ausente ou inválida | nada é lido nem gravado |
| 2 | `invalid_request` | 422 | corpo > 16 KiB; JSON mal formado ou vazio; corpo que não é objeto (`null`, array, string, número); `buyerEmail` ou `cardNumber` ausente ou não-string; e-mail mal formado, vazio ou > 254; cartão que não é exatamente 16 dígitos (`"123"`, 15 ou 17 dígitos, com espaços, com letras) | o serviço **não** é chamado; nenhum ingresso |
| 3 | `event_not_available` | 404 | evento inexistente, `DRAFT` ou `CANCELLED` (`EventNotAvailableError` do serviço) | nenhum ingresso |
| 4 | `sold_out` | 409 | vagas disponíveis = 0 no momento da trava (`SoldOutError`) (R07) | nenhum ingresso |
| — | `internal_error` | 500 | qualquer outro erro (seção 5.4) | transação desfeita pelo serviço; nenhum ingresso |

Exemplos: `{"cardNumber":"123"}` para `evt_inexistente` → `422 {"error":"invalid_request"}` (o corpo vem antes do evento); corpo válido para rascunho → `404 {"error":"event_not_available"}`; corpo válido para evento lotado → `409 {"error":"sold_out"}`; corpo inválido para evento lotado → `422`.

**Concorrência (R07):** 30 requisições simultâneas num evento novo de lotação 5 → exatamente 5 × `202` e 25 × `409`, nenhum `5xx`. Garantido porque a rota não decide nada sobre vagas: o `purchaseTicket` serializa as compras do evento com `withEventLock` e conta com `countOccupiedSeats` na mesma transação (pool de 40 conexões do app, já dimensionado no F03).

### 5.3 Consulta de um ingresso

- **Método:** `GET`
- **Caminho:** `/api/partner/tickets/{ticketId}`
- **Autenticação:** `X-Api-Key`
- **Requisição:** sem corpo.

**Resposta (sucesso — 200):** ingresso de **qualquer** canal (`partner` ou `web`), com o status atual do banco.

| Campo | Tipo | Descrição |
|---|---|---|
| `ticketId` | `string` | Id do ingresso |
| `code` | `string` | Código do ingresso |
| `eventId` | `string` | Evento do ingresso |
| `status` | `string` | `pending` \| `confirmed` \| `declined` \| `cancelled` \| `refunded` |
| `checkedIn` | `boolean` | Se o ingresso já passou pelo check-in (F06) |

```
GET /api/partner/tickets/tkt_51xqm3k7a2bc
X-Api-Key: catraca-parceiro-dev

200 Content-Type: application/json
```
```json
{"ticketId":"tkt_51xqm3k7a2bc","code":"K7Q2M9XA","eventId":"evt_8f2kq3m7x2ab","status":"confirmed","checkedIn":false}
```

**Erros:**

| Código | HTTP | Quando |
|---|---|---|
| `unauthorized` | 401 | chave ausente ou inválida (também para id inexistente) |
| `ticket_not_found` | 404 | nenhum ingresso com esse id |
| `internal_error` | 500 | erro inesperado |

### 5.4 Mapeamento de erros do serviço e erro inesperado

| Origem | Código interno | Resposta | Observação |
|---|---|---|---|
| validação da rota | — | `422 invalid_request` | caminho normal do corpo inválido |
| `purchaseTicket` | `invalid_card` (`InvalidCardError`) | `422 invalid_request` | defensivo: a rota já validou o cartão com a mesma regra |
| `purchaseTicket` | `invalid_buyer_email` (`ValidationError`) | `422 invalid_request` | defensivo: a rota já garante e-mail não vazio e ≤ 254 |
| `purchaseTicket` | `event_not_available` | `404 event_not_available` | |
| `purchaseTicket` | `sold_out` | `409 sold_out` | |
| `purchaseTicket` | `invalid_channel` (`ValidationError`) | `500 internal_error` | não ocorre: a rota sempre envia `partner` |
| `purchaseTicket` | `ticket_code_exhausted` (`TicketCodeGenerationError`) | `500 internal_error` | 5 colisões seguidas de código (probabilidade desprezível) |
| qualquer rota | qualquer outra exceção (banco indisponível, bug) | `500 internal_error` | corpo exatamente `{"error":"internal_error"}`; log `[api-parceiros] erro inesperado em <MÉTODO> <caminho>` + erro no stderr do app; nunca o corpo da requisição |

## 6. Modelo de dados

Sem migração e sem escrita direta: a F05 só **lê** `events` e `tickets`; a única escrita (inserção do ingresso) acontece dentro do `purchaseTicket` do F03.

**Leituras**

| Consulta | Tabela / colunas | Filtro e ordem | Índice usado |
|---|---|---|---|
| Eventos à venda | `events`: `id`, `name`, `starts_at`, `price_cents`, `capacity`, `status` | `status = 'PUBLISHED'`; `starts_at, created_at, id` | `events_status_starts_at_idx` |
| Vagas ocupadas por evento | `tickets` (via `countOccupiedSeats`) | `event_id = $1 AND status IN ('pending','confirmed')` | `tickets_event_id_status_idx` |
| Ingresso por id | `tickets` (via `getTicket`): `id`, `code`, `event_id`, `status`, `checked_in` | `id = $1` | chave primária |

**Mapeamento banco → API**

| API | Origem |
|---|---|
| eventos: `id`, `name`, `priceCents` | `events.id`, `events.name`, `events.price_cents` |
| eventos: `startsAt` | `toIsoWithOffset(events.starts_at)` |
| eventos: `availableSeats` | `computeAvailableSeats({ capacity, occupied, eventStatus })` |
| compra: `ticketId`, `code`, `status` | `PurchasedTicket.id`, `.code`, `.status` |
| ingresso: `ticketId`, `code`, `eventId`, `status`, `checkedIn` | `TicketView.id`, `.code`, `.eventId`, `.status`, `.checkedIn` |

**Gravação feita pelo serviço do F03 numa compra da API:** `channel = 'partner'`, `user_id = NULL`, `buyer_email` normalizado, `status = 'pending'`, `price_paid_cents` = preço vigente, `gateway_outcome`/`gateway_respond_at` pelo final do cartão.

## 7. Estratégia de testes

Os testes rodam em `./scripts/gates.sh` (projeto `catraca-test`, Postgres real, `GATEWAY_DELAY_SCALE=0.01`, `PARTNER_API_KEY=test-key`). Os Route Handlers são importados e chamados direto com `NextRequest` (padrão de `tests/integration/events.routes.test.ts`), usando `resetDb` e as fábricas de `tests/helpers/db.ts`, `createSignal`/`waitFor` de `tests/helpers/async.ts` e o apoio novo `tests/helpers/partner.ts`. Nenhum `sleep` curto como sincronização. Em worktree paralela: `GATES_PROJECT=catraca-test-f05 ./scripts/gates.sh`.

| Arquivo | Tipo | Alvo |
|---|---|---|
| `tests/unit/partner-auth.test.ts` | Unitário | `auth.ts` |
| `tests/unit/partner-schemas.test.ts` | Unitário | `schemas.ts` |
| `tests/unit/partner-http.test.ts` | Unitário | `http.ts` (`partnerRoute`, `partnerJson`, `mapPurchaseError`) |
| `tests/integration/partner.events.test.ts` | Integração | `GET /api/partner/events` |
| `tests/integration/partner.purchases.test.ts` | Integração | `POST /api/partner/events/{id}/purchases` |
| `tests/integration/partner.tickets.test.ts` | Integração | `GET /api/partner/tickets/{id}` |
| `tests/integration/partner.burst.test.ts` | Integração | rajadas de 30 compras simultâneas pela rota (R07) |
| `tests/integration/partner.cross.test.ts` | Integração | CF-07, CF-08, CF-09 |

**Funções de teste**

| Teste | Descrição | Asserções |
|---|---|---|
| `auth: aceita a chave exata` | `isAuthorizedPartnerKey("k", "k")` | `true` |
| `auth: recusa ausente, vazia e diferente` | `null`, `""`, `"k2"`, prefixo, sufixo extra, maiúsculas, `"Bearer k"` | todos `false` |
| `auth: sem chave configurada recusa tudo` | `expected` `undefined` e `""`, com `provided` `""` e `"x"` | `false`; aviso registrado uma vez |
| `auth: lê o ambiente a cada chamada` | `vi.stubEnv("PARTNER_API_KEY", …)` trocado entre chamadas | resultado acompanha a troca |
| `schemas: corpo válido` | e-mail com maiúsculas e espaços, cartão de 16 dígitos, campo extra | `ok: true`; e-mail normalizado; extra ignorado |
| `schemas: corpos inválidos` | `""`, `"{"`, `"null"`, `"[]"`, `"\"x\""`, `"42"`, sem `buyerEmail`, sem `cardNumber`, `cardNumber` número, `"123"`, 15/17 dígitos, com espaços, com letra, e-mail sem `@`, e-mail vazio, e-mail com 255 caracteres | todos `ok: false` |
| `schemas: corpo acima de 16 KiB` | JSON válido com campo extra grande | `ok: false` |
| `http: partnerRoute sem chave` | handler espião; requisição sem cabeçalho e com chave errada | `401 {"error":"unauthorized"}`; `Content-Type: application/json`; handler não chamado |
| `http: partnerRoute com chave` | handler devolve `partnerJson({a:1}, 200)` | resposta do handler |
| `http: erro inesperado vira 500` | handler lança `new Error("boom")`; `console.error` espionado | `500`, corpo exatamente `{"error":"internal_error"}` (sem `boom` nem `stack`); log chamado com o prefixo `[api-parceiros]` |
| `http: mapPurchaseError` | `InvalidCardError`, `EventNotAvailableError`, `SoldOutError`, `ValidationError(…, "invalid_buyer_email")`, `ValidationError(…, "invalid_channel")`, `TicketCodeGenerationError`, `Error` | `invalid_request`, `event_not_available`, `sold_out`, `invalid_request`, `internal_error`, `internal_error`, `internal_error`; `PARTNER_ERROR_STATUS` com 401/422/404/409/404/500 |
| `events: 401 sem chave e com chave errada` | GET sem cabeçalho e com `errada` | `401 unauthorized` |
| `events: só publicados e não cancelados (F05-CA02, R02)` | `makeEvent` `DRAFT`, `PUBLISHED`, `CANCELLED` | só o publicado; `Object.keys` = `["id","name","startsAt","priceCents","availableSeats"]` na ordem |
| `events: startsAt com -03:00` | `startsAt` = `2030-12-06T00:00:00Z` | `"2030-12-05T21:00:00-03:00"` |
| `events: availableSeats conforme R05` | lotação 5 com ingressos `pending`, `confirmed`, `declined`, `cancelled`, `refunded` (`makeTicket`) | `availableSeats = 3` |
| `events: lista vazia e ordem` | sem eventos; depois três publicados com inícios fora de ordem | `[]`; ordenados por `startsAt` |
| `events: Content-Type` | qualquer GET | `application/json` |
| `purchases: chave antes de tudo (F05-CA01)` | sem chave: corpo inválido em evento inexistente; corpo válido em evento publicado | `401`; 0 ingressos |
| `purchases: compra válida (F05-CA03, R06)` | evento publicado; e-mail `Ana@Example.com` | `202`; corpo com exatamente `ticketId`, `code` (alfabeto), `status: "pending"`; linha no banco `pending`, `channel = partner`, `user_id` nulo, e-mail `ana@example.com`; `availableSeats` caiu 1 |
| `purchases: corpo inválido (F05-CA05)` | os casos de `schemas: corpos inválidos` enviados como corpo cru | todos `422 {"error":"invalid_request"}`; 0 ingressos |
| `purchases: ordem dos erros (F05-CA04, R07)` | corpo inválido + evento inexistente; corpo válido + inexistente, `DRAFT` e `CANCELLED`; lotação 1 já ocupada + corpo inválido; + corpo válido | `422`; `404 event_not_available` × 3; `422`; `409 sold_out`; nenhum ingresso novo |
| `purchases: pendente ocupa vaga` | lotação 1; compra com final 0003; segunda compra | `202` e depois `409` |
| `tickets: 401 com id inexistente (F05-CA01)` | sem chave e com chave errada | `401` |
| `tickets: ingresso da API (F05-CA06)` | compra pela rota; GET | `200`; `Object.keys` = `["ticketId","code","eventId","status","checkedIn"]`; valores iguais aos da compra; `checkedIn: false` |
| `tickets: ingresso da vitrine e checkedIn` | `makeTicket({ channel: "web", userId, status: "confirmed", checkedIn: true })` | `200` com `status: "confirmed"`, `checkedIn: true` |
| `tickets: todos os status` | um ingresso por status | `status` igual ao do banco |
| `tickets: inexistente` | `tkt_inexistente` | `404 {"error":"ticket_not_found"}` |
| `burst: 5 rodadas de 30 compras em lotação 5 (F05-CA07, R07)` | por rodada: evento novo (`makeEvent({ capacity: 5 })`); 30 chamadas ao `POST` presas atrás de um `createSignal` e liberadas juntas; `Promise.all` | por rodada: exatamente 5 × `202` e 25 × `409 sold_out`, 0 outros status; 5 ingressos no banco; `countOccupiedSeats` ≤ lotação; códigos distintos; listagem com `availableSeats: 0` |
| `cross: CF-07 rascunho, publicação e lotação (R02, R03, R05)` | `createEvent` (F02, lotação 2, preço `100,00`) → GET; `publishEvent` → GET; `updateEvent` lotação 3 → GET | ausente; presente com o `id`, `priceCents: 10000`, `availableSeats: 2`; `availableSeats: 3` |
| `cross: CF-08 recusa libera a vaga (F05-CA08, R05, R06, R08)` | lotação 2; compra pela rota com final 0004; GET listagem e ingresso; `applyDueGatewayResponses(prisma, agora + 1 h)` (F03); GET de novo | `availableSeats` 2 → 1 com `pending`; depois `declined` e `availableSeats` 2 |
| `cross: CF-09 ingresso do canal web (R09)` | `purchaseTicket({ channel: "web", userId })` (F03); GET; `applyDueGatewayResponses` com final 0001; GET | mesmo `code`, `status: "pending"`; depois `confirmed` |

**Rastreabilidade com o PRD:**
- **Testes de aceite:**
  - F05-CA01: `auth: …`, `http: partnerRoute sem chave`, `events: 401…`, `purchases: chave antes de tudo`, `tickets: 401 com id inexistente`
  - F05-CA02: `events: só publicados…`, `events: startsAt com -03:00`, `events: availableSeats conforme R05`
  - F05-CA03: `purchases: compra válida`
  - F05-CA04: `purchases: ordem dos erros`
  - F05-CA05: `schemas: corpos inválidos`, `purchases: corpo inválido`
  - F05-CA06: `tickets: ingresso da API`, `tickets: ingresso da vitrine e checkedIn`, `tickets: inexistente`
  - F05-CA07: `burst: 5 rodadas…` (e, no ambiente real, o passo 15 e `scripts/rajada.sh` no contrato)
  - F05-CA08: `cross: CF-08…` (e, no ambiente real com escala 1, o item do contrato com espera de 45 s)
- **Integração (critérios cross-feature):**
  - CF-07 (F02 → F05), **verificação completa aqui:** `cross: CF-07…` e, no ambiente real, criação/publicação/edição pelas rotas do organizador no contrato.
  - CF-08 (F03 → F05), **verificação completa aqui:** `cross: CF-08…` e o item de 45 s do contrato (worker real, escala 1).
  - CF-09 (F03 → F05), **verificação completa aqui:** `cross: CF-09…` e, no contrato, `scripts/compra.ts comprar --canal web` consultado pela API.
  - CF-17 (F05 → F07), **lado provedor:** `events: só publicados e não cancelados`, `purchases: ordem dos erros` (cancelado → 404) e `tickets: todos os status` (`refunded`/`cancelled`). Verificação completa (cancelamento real) no contrato do F07.
