# Spec técnica — F06. Check-in e painel

**Complexidade:** média (dois módulos de domínio, uma rota de mutação, duas seções de página e uma regra de concorrência; nenhuma migração, nenhuma dependência nova).

## 1. Visão técnica

**O quê.** Preencher as duas áreas reservadas pela F02 na página de gestão `/organizador/eventos/{id}`:
- **Check-in (R10):** formulário com o campo "Código do ingresso" e o botão "Validar", enviado por padrão PRG a uma rota irmã (`POST /organizador/eventos/{id}/checkin`). O serviço normaliza o código, aplica a lista de R10 na ordem e, só no caso 5, marca o ingresso com um `UPDATE … WHERE checked_in = false AND status = 'confirmed'` atômico. A mensagem volta para a página pela query string (`?checkin=<resultado>`).
- **Painel (R12):** seis números (Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados), calculados a cada carregamento a partir da tabela `tickets` (vitrine e API juntas, porque a origem é a mesma) e das vagas do `seats.ts` (R05), numa única leitura consistente.
- **Isolamento (R13):** a página já é restrita ao dono pela F02; a rota de check-in usa `authorizeOwnedEventRequest`, e o serviço de check-in recebe também o dono e recusa evento de outro organizador, para que nenhuma requisição forjada marque ingresso.

**Por quê.** O check-in e o painel são os pontos onde as regras das outras features precisam bater: o preço congelado do F03 e a edição do F02 aparecem na Receita, o worker do F03 muda a resposta do check-in, e o cancelamento do F07 tem de produzir "Evento cancelado" e estornos fora da receita. A falha relatada no brief ("Evento cancelado continuava deixando gente entrar, o painel somava estorno como receita") é exatamente o que este módulo precisa impedir: o check-in lê o status do evento e do ingresso a cada requisição, a ordem das condições é fixa, e a receita soma só `confirmed`. A marcação condicional garante que duas validações simultâneas liberem a entrada uma única vez.

**Escopo.**

*Incluído (o PRD não separa Core e Full Scope para F06: escopo completo):*
- **Domínio do check-in** (`src/server/checkin/`): normalização do código, catálogo de resultados e mensagens, serviço `checkInTicket` com a ordem de R10 e a marcação atômica.
- **Domínio do painel** (`src/server/dashboard/`): serviço `getEventDashboard` (contagens, receita e vagas numa transação `REPEATABLE READ`) e `toDashboardRows` (rótulos e valores formatados, receita com `formatBRL`).
- **Rota PRG** `src/app/organizador/eventos/[id]/checkin/route.ts` (`POST` valida; `GET` só redireciona o dono para a gestão).
- **Seções** `CheckinSection.tsx` e `PainelSection.tsx`, substituindo o conteúdo provisório da F02.
- **Testes** unitários e de integração (inclusive concorrência e as transições do worker).

*Contratos de entrada (Consome, do PRD):*
- **F02:** página de gestão restrita ao dono, com as áreas reservadas (`_secoes/CheckinSection.tsx`, `_secoes/PainelSection.tsx`, que recebem `SectionProps = { event, searchParams }` de `_secoes/types.ts`); `authorizeOwnedEventRequest(req, eventId)` e `eventManagePath(eventId)` de `src/server/events/guards.ts`; `eventNotFoundResponse` de `src/server/events/http.ts` (404 `text/plain` "Evento não encontrado"); id, dono, status e lotação do evento (tabela `events`).
- **F03:** ingressos do evento com `code` (único, 8 caracteres), `status`, `price_paid_cents` (preço congelado) e `checked_in`, criados só por `purchaseTicket` e atualizados só pelo worker (`pending` → `confirmed`/`declined`).
- **F01:** `getSeatSummary(db, eventId)` de `src/server/seats.ts` (R05, inclusive zero em evento cancelado); `formatBRL` de `src/lib/format.ts`; `redirect303`/`withQuery`/`readForm` de `src/server/http.ts`; `EventNotFoundError` de `src/server/errors.ts`; o cliente `prisma` e o tipo `Db`.

*Contratos de saída (Provê, do PRD):*
- **Check-in e painel na página de gestão, consultando o status do evento e dos ingressos a cada requisição** (usado por F07). Depois que a F07 muda o evento para `CANCELLED` e os ingressos para `refunded`/`cancelled` dentro da trava, sem nenhuma coordenação extra:
  - qualquer código do evento resulta em **Evento cancelado** (código de outro evento continua **Ingresso inválido para este evento**);
  - o painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados = número de estornados.
- Interface de domínio reaproveitável (para testes do F07): `checkInTicket`, `CHECKIN_MESSAGES`, `getEventDashboard`, `toDashboardRows` (seção 5).

*Fora do F06:*
- vitrine, `/eventos/{id}` e "Meus ingressos": F04 (desenvolvida **em paralelo**);
- `/api/partner/*` (inclusive `checkedIn` em `GET /tickets/{id}`): F05 (desenvolvida **em paralelo**);
- a ação de cancelar e os estornos: F07 (o F06 simula evento cancelado e ingressos `refunded` por SQL nos testes e no contrato);
- compra, worker e geração de códigos: F03 (já na `main`).

### Arquivos fora da pasta da feature

A pasta da feature é `src/server/checkin/**`, `src/server/dashboard/**`, `src/app/organizador/eventos/[id]/checkin/**`, `tests/unit/{checkin,dashboard}-*.test.ts`, `tests/integration/{checkin,dashboard}.*.test.ts` e `docs/features/F06-checkin-painel/**`. F06 cria ou altera **só estes** arquivos fora dela:

| Arquivo | Operação | Justificativa |
|---|---|---|
| `src/app/organizador/eventos/[id]/_secoes/CheckinSection.tsx` | Modificado | Área reservada pela F02 **para a F06** (o próprio arquivo diz "F06 substitui o conteúdo deste arquivo"). Mantém a assinatura `({ event, searchParams }: SectionProps)` e o `<section id="checkin">` com o título "Check-in" |
| `src/app/organizador/eventos/[id]/_secoes/PainelSection.tsx` | Modificado | Área reservada pela F02 **para a F06**. Mantém a assinatura e o `<section id="painel">` com o título "Painel"; passa a ser um componente server assíncrono |
| `project-state.json` | Modificado (processo) | O AGENTS.md exige atualizar o estado a cada mudança de status. F06 altera **somente a chave `features.F06`** (`status`, `docs`, `branch`, `pr`, `latestReport`); F04 e F05 alteram só as suas chaves, então um conflito de merge se resolve mantendo os três blocos |

**Não são tocados** (garantia de paralelismo com F04 e F05 e de não conflito com F07):
- `src/app/organizador/eventos/[id]/page.tsx` (já importa e renderiza as duas seções, passando `event` e a query inteira), `_secoes/types.ts` (as props atuais bastam) e `_secoes/CancelamentoSection.tsx` (F07);
- `src/server/events/**` (os guards e o 404 são só importados), `src/server/purchase/**`, `src/server/auth/**`, `src/server/errors.ts`, `src/server/seats.ts`, `src/server/event-lock.ts`;
- `src/app/api/**`, `src/app/page.tsx`, `src/app/eventos/**`, `src/app/meus-ingressos/**`, `src/app/layout.tsx`;
- `docker-compose*.yml`, `Dockerfile`, `package*.json`, `prisma/**` (o schema do F01 já tem `checked_in` e `checked_in_at`), `scripts/**`;
- `tests/helpers/db.ts`, `tests/helpers/async.ts`, `tests/helpers/events.ts` (só importados);
- `AGENTS.md`, `README.md`.
- F06 não importa nada criado por F04 ou F05: os ingressos "da vitrine" e "da API" dos testes vêm de `purchaseTicket` com `channel: "web"`/`"partner"` e, no contrato, de `scripts/compra.ts` (`--canal web|partner`, `rajada`).

## 2. Impacto na arquitetura

```mermaid
graph TD
    U[Navegador do organizador] -->|"GET /organizador/eventos/{id}"| PG["src/app/organizador/eventos/[id]/page.tsx (F02, inalterada)"]
    PG -->|"requireOwnedEvent (F02)"| G["src/server/events/guards.ts"]
    PG --> CS["_secoes/CheckinSection.tsx"]
    PG --> PS["_secoes/PainelSection.tsx (async)"]
    U -->|"POST form code"| RT["src/app/organizador/eventos/[id]/checkin/route.ts"]
    RT -->|"authorizeOwnedEventRequest (F02)"| G
    RT --> CK["src/server/checkin/service.ts (checkInTicket)"]
    CK --> MSG["src/server/checkin/messages.ts"]
    CS --> MSG
    RT -->|"303 ?checkin=resultado"| U
    PS --> DS["src/server/dashboard/service.ts (getEventDashboard)"]
    PS --> VW["src/server/dashboard/view.ts (toDashboardRows)"]
    VW --> FMT["formatBRL (F01)"]
    DS --> SEATS["getSeatSummary (F01, R05)"]
    CK -->|"UPDATE ... WHERE checked_in = false AND status = 'confirmed'"| DB[("PostgreSQL: events, tickets")]
    DS --> DB
    W["worker do gateway (F03)"] -->|"pending para confirmed/declined"| DB
    F07["F07 cancelamento (futuro)"] -.->|"CANCELLED, refunded, cancelled"| DB
```

**Fluxo do check-in (PRG):** formulário `POST /organizador/eventos/{id}/checkin` (`code=<texto>`) → `authorizeOwnedEventRequest(req, id)` (visitante → `303 /entrar?next=<gestão>`; participante → `403`; outro organizador ou inexistente → `404 "Evento não encontrado"`) → `readForm` → `checkInTicket({ ownerId, eventId, code })`:
1. normaliza o código (remove todo espaço em branco e converte para maiúsculas); vazio → `vazio`, sem nenhuma consulta;
2. lê o evento do dono (`findFirst where id, ownerId`, só `status`); ausente → `EventNotFoundError` (defesa em profundidade; a rota já respondeu 404);
3. procura o ingresso por `code` **e** `event_id`; ausente → `invalido` (caso 1);
4. evento `CANCELLED` → `evento_cancelado` (caso 2);
5. ingresso com status diferente de `confirmed` → `nao_confirmado` (caso 3);
6. ingresso com `checked_in = true` → `utilizado` (caso 4);
7. `updateMany where { id, checkedIn: false, status: "confirmed" } data { checkedIn: true, checkedInAt: agora }` (um único `UPDATE` condicional): 1 linha → `liberada` (caso 5); 0 linha → outra transação mudou o ingresso entre a leitura e a escrita, e o serviço **reclassifica** com uma nova leitura do evento e do ingresso (passos 3 a 6).

→ `redirect303(withQuery(eventManagePath(id), { checkin: <resultado> }))`. A página mostra a mensagem exata da query numa faixa de destaque dentro de `#checkin`, com o campo vazio.

**Por que a reclassificação termina:** as únicas transições que fazem o `UPDATE` não casar são monotônicas: `checked_in` só vai de `false` para `true` (F06) e `confirmed` só vai para `refunded` (F07, junto com o evento virando `CANCELLED`). Na segunda leitura, o ingresso cai necessariamente em 2, 3 ou 4. Se ainda assim a segunda leitura indicar o caso 5 (estado impossível), o serviço responde `utilizado` sem nova escrita.

**Fluxo do painel:** a página (F02) chama `requireOwnedEvent` e renderiza `<PainelSection event searchParams />`; a seção chama `getEventDashboard(event.id)`, que abre uma transação de leitura `REPEATABLE READ` e, no mesmo snapshot: (a) `groupBy status` com `_count` e `_sum(price_paid_cents)` dos ingressos do evento; (b) `count` dos `confirmed` com `checked_in = true`; (c) `getSeatSummary(tx, eventId)`. `toDashboardRows` devolve as seis linhas na ordem do PRD, com a receita em `formatBRL`. Nada é cacheado (a página já declara `force-dynamic`).

## 3. Decisões técnicas

| Decisão | Escolha | Alternativa considerada | Trade-off aceito |
|---|---|---|---|
| Atomicidade do caso 5 (F06-CA05) | `UPDATE … SET checked_in = true, checked_in_at = now() WHERE id = $1 AND checked_in = false AND status = 'confirmed'` via `updateMany`, decidindo pelo número de linhas afetadas; 0 linha → reclassificação | `SELECT … FOR UPDATE` do ingresso numa transação; `withEventLock` | Uma leitura extra no caminho raro da corrida. Em troca, nenhuma transação longa: o lock de linha do Postgres serializa as duas validações e, em READ COMMITTED, a segunda reavalia o `WHERE` depois do commit da primeira e não casa |
| Check-in e `withEventLock` | **Não** usa `withEventLock` | Travar o evento a cada validação | O check-in não ocupa nem libera vagas e não decide nada a partir delas, então está fora da regra do AGENTS.md (que vale para operações que ocupam vagas ou decidem com base nelas). A corrida com o cancelamento do F07 é resolvida pelo `status = 'confirmed'` no `WHERE`: o cancelamento muda `confirmed` → `refunded` na mesma transação em que cancela o evento; se ele confirmar antes, o `UPDATE` do check-in espera o lock da linha, deixa de casar e a reclassificação responde "Evento cancelado". Se o check-in confirmar antes, a entrada foi liberada antes do cancelamento (ordem real dos fatos) |
| Isolamento na mutação (R13) | Rota com `authorizeOwnedEventRequest` **e** serviço recebendo `ownerId`, lendo o evento com `where { id, ownerId }` e procurando o ingresso com `where { code, eventId }` | Só a checagem da rota | Uma consulta a mais por validação; uma requisição forjada não marca nada mesmo que o serviço seja chamado de outro lugar, e um código de outro evento (do mesmo ou de outro organizador) nunca é tocado |
| Busca do ingresso | Consulta própria por `code` + `event_id` (índice único `tickets_code_key`) dentro de `src/server/checkin/` | `listEventTickets` do F03 e filtro em memória | Uma consulta Prisma fora do módulo do F03, só de leitura e de `checked_in` (o F03 não provê marcação de check-in); evita carregar todos os ingressos do evento a cada validação |
| Normalização do código | Remove **todo** espaço em branco (`\s`, nas pontas e no meio) e aplica `toUpperCase()`; entrada que não é string vira vazio | Só `trim` | O PRD diz "espaços removidos, letras em maiúsculas"; remover também os espaços do meio aceita "abcd efgh" digitado em blocos, sem risco: o alfabeto do código não tem espaço |
| Retorno da mensagem (PRG) | `303` com `Location` relativo `/organizador/eventos/{id}?checkin=<resultado>`; a seção traduz o código pelo catálogo e ignora códigos desconhecidos | Cookie de "flash"; Server Action com estado | Segue o padrão do AGENTS.md (resultado por query string) e é verificável por `curl`. Recarregar a página reexibe a última mensagem e uma URL digitada à mão pode exibir uma mensagem sem validação; nada disso altera dados (a fonte de verdade é o banco, e o painel mostra os números reais) |
| Nome do parâmetro de query | `checkin` | Reaproveitar `ok`/`erro` da F02 | Não colide com os parâmetros da F02 (`ok`, `erro`, `ocupadas` e os 5 campos ecoados) nem com os que a F07 vier a usar; a página da F02 ignora `checkin` |
| Consistência do painel | Todas as leituras numa transação interativa `Prisma.TransactionIsolationLevel.RepeatableRead`, reaproveitando `getSeatSummary(tx, …)` | Consultas soltas | Os seis números vêm do mesmo snapshot (Confirmados + Pendentes = vagas ocupadas, sempre); custo de uma transação curta de leitura por carregamento |
| Origem das vagas | `getSeatSummary` do F01 (R05, zero em cancelado); nenhuma contagem de vagas no F06 | `capacity − (confirmados + pendentes)` calculado no painel | Uma regra só, a mesma do F02, F03 e F04/F05 |
| Seções | `CheckinSection` continua componente server síncrono (só lê a query); `PainelSection` vira componente server **assíncrono** que busca os números | Buscar os números na `page.tsx` e passar por props | Não altera a `page.tsx` nem `types.ts` da F02 |
| Marcação HTML verificável | Mensagem do check-in em `<p role="status" data-checkin-resultado="<resultado>">`; cada número do painel em `<dd data-metrica="<chave>">`, com valor num único nó de texto (template string, sem `<!-- -->` do React) | Só texto livre | Atributos estáveis para o contrato (`grep` objetivo), sem depender de layout |

**Premissas e decisões auto-aceitas** (o PRD não responde; Batch Mode, linhas "Partial PRD specifications" e "Technical decisions with a clear recommendation" da Auto-Accept Policy; revisáveis):
1. **Campo e botão:** `<form method="post" action="/organizador/eventos/{id}/checkin">` com `<label for="checkin-code">Código do ingresso</label>`, `<input id="checkin-code" name="code" type="text" autocomplete="off" maxlength="64">` (sem `required`, para que o envio vazio chegue ao servidor e mostre "Informe o código do ingresso") e `<button type="submit">Validar</button>`. O campo nunca é preenchido com o código anterior ("campo limpo para o próximo código").
2. **Códigos de resultado na query:** `liberada`, `utilizado`, `nao_confirmado`, `evento_cancelado`, `invalido`, `vazio`. Mensagens exatas: "Entrada liberada", "Ingresso já utilizado", "Ingresso não confirmado", "Evento cancelado", "Ingresso inválido para este evento", "Informe o código do ingresso".
3. **Entrada muito longa:** código normalizado com mais de 64 caracteres é classificado como `invalido` sem consulta (nenhum código válido passa de 8).
4. **Evento cancelado:** o campo de check-in **continua disponível** (decisão do PRD) e vale a lista; não há aviso extra na seção.
5. **Rascunho:** a seção aparece também em evento `DRAFT`; como rascunho não vende (F03), qualquer código resulta em "Ingresso inválido para este evento".
6. **`checked_in_at` e `updated_at`:** a marcação grava `checked_in_at` com o instante do servidor; `updated_at` é preenchido pelo `@updatedAt` do Prisma no `updateMany`. O status do ingresso não muda (check-in não é status).
7. **Ingresso `refunded` ou `cancelled` em evento não cancelado** (estado que só existe por SQL): segue a lista e resulta em "Ingresso não confirmado".
8. **GET na rota de check-in:** como as rotas irmãs da F02, o dono é redirecionado (303) para a página de gestão; visitante, participante e outro organizador recebem login, 403 e 404.
9. **Painel — markup e rótulos:** `<dl>` com seis pares na ordem Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados; chaves `data-metrica`: `confirmados`, `pendentes`, `checkins`, `vagas`, `receita`, `estornados`. Inteiros sem separador de milhar até 100.000 (lotação máxima); receita sempre `formatBRL` ("R$ 0,00" sem vendas, "R$ 1.234,56").
10. **Receita:** soma de `price_paid_cents` dos `confirmed` (com ou sem check-in); `pending`, `declined`, `cancelled` e `refunded` nunca entram. O máximo teórico (100.000 × R$ 100.000,00 = 10¹² centavos) cabe em `Number`.
11. **Erro inesperado no painel** (ex.: banco indisponível): não é tratado; a página inteira responde 500, como as demais páginas que leem o banco.
12. **Sem migração e sem dependência nova.**

## 4. Visão dos componentes

**Backend — check-in (`src/server/checkin/`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/server/checkin/messages.ts` | Novo | Catálogo e normalização (puro) | `CHECKIN_RESULTS` (os 6 códigos) e o tipo `CheckinResult`; `CHECKIN_MESSAGES` (mensagens exatas); `normalizeTicketCode(raw: unknown): string`; `checkinResultFromQuery(value: string \| string[] \| undefined): CheckinResult \| null` (primeiro valor; código desconhecido → `null`); `MAX_CODE_INPUT = 64` |
| `src/server/checkin/service.ts` | Novo | Caso de uso de check-in | `checkInTicket({ ownerId, eventId, code }, db = prisma): Promise<CheckinResult>` com o fluxo da seção 2; lança `EventNotFoundError` para evento inexistente ou de outro dono; nunca usa `withEventLock` |
| `src/server/checkin/index.ts` | Novo | Interface pública | Reexporta `checkInTicket`, `CHECKIN_MESSAGES`, `CHECKIN_RESULTS`, `CheckinResult`, `normalizeTicketCode`, `checkinResultFromQuery` |

**Backend — painel (`src/server/dashboard/`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/server/dashboard/service.ts` | Novo | Números do painel (R12) | `getEventDashboard(eventId, client = prisma): Promise<EventDashboard>` numa transação `REPEATABLE READ`; vagas via `getSeatSummary(tx, eventId)`; lança `EventNotFoundError` se o evento não existir |
| `src/server/dashboard/view.ts` | Novo | Apresentação (puro) | `DASHBOARD_LABELS`; `toDashboardRows(d: EventDashboard): DashboardRow[]` (`{ key, label, value }` na ordem do PRD; receita com `formatBRL`) |
| `src/server/dashboard/index.ts` | Novo | Interface pública | Reexporta `getEventDashboard`, `EventDashboard`, `toDashboardRows`, `DashboardRow`, `DASHBOARD_LABELS` |

**Frontend e rota (`src/app/organizador/eventos/[id]/`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/app/organizador/eventos/[id]/checkin/route.ts` | Novo | Rota PRG do check-in | `export const dynamic = "force-dynamic"`; `POST`: `authorizeOwnedEventRequest` → `readForm` → `checkInTicket` → `redirect303(withQuery(gestão, { checkin }))`; `EventNotFoundError` (corrida improvável) → `eventNotFoundResponse()`; `GET`: dono → 303 para a gestão |
| `src/app/organizador/eventos/[id]/_secoes/CheckinSection.tsx` | Modificado | Área de check-in | `<section id="checkin">` com `<h2>Check-in</h2>`, a faixa de resultado (só quando `checkinResultFromQuery(searchParams.checkin)` é conhecido) e o formulário da premissa 1 |
| `src/app/organizador/eventos/[id]/_secoes/PainelSection.tsx` | Modificado | Área do painel | Componente `async`; `<section id="painel">` com `<h2>Painel</h2>` e o `<dl>` com as linhas de `toDashboardRows(await getEventDashboard(event.id))` |

**Banco:** nenhuma migração. Colunas usadas: `tickets.code`, `event_id`, `status`, `price_paid_cents`, `checked_in`, `checked_in_at`; `events.id`, `owner_id`, `status`, `capacity`.

**Outros:** `project-state.json` (só a chave `F06`, processo).

## 5. Contratos de API

A única rota nova é uma mutação de formulário `application/x-www-form-urlencoded` com cookie de sessão, no padrão PRG do projeto. Todo redirecionamento usa `redirect303` com `Location` **relativo**.

### 5.1 `POST /organizador/eventos/{id}/checkin`

- **Autenticação:** cookie de sessão de organizador **dono** do evento.

**Requisição:**

| Campo | Tipo | Obrigatório | Validação | Descrição |
|---|---|---|---|---|
| `code` | string | Não (vazio → `vazio`) | normalizado: sem espaços em branco, maiúsculas; > 64 caracteres → `invalido` | Código do ingresso |

```
curl -i -b jar_a --data-urlencode 'code=  k7m2 q9xp ' http://localhost:3000/organizador/eventos/evt_k3m9q2x7ab4c/checkin
HTTP/1.1 303 See Other
location: /organizador/eventos/evt_k3m9q2x7ab4c?checkin=liberada
```

**Respostas:**

| Situação | Status | Corpo / `Location` | Efeito no banco |
|---|---|---|---|
| Código vazio (ou só espaços) | 303 | `/organizador/eventos/{id}?checkin=vazio` | nenhum (sem consulta de ingresso) |
| Inexistente ou de outro evento | 303 | `…?checkin=invalido` | nenhum |
| Evento `CANCELLED` (código do evento) | 303 | `…?checkin=evento_cancelado` | nenhum |
| Ingresso não `confirmed` | 303 | `…?checkin=nao_confirmado` | nenhum |
| Já com check-in | 303 | `…?checkin=utilizado` | nenhum |
| Caso 5 | 303 | `…?checkin=liberada` | `checked_in = true`, `checked_in_at = agora` (uma única vez) |
| Visitante | 303 | `/entrar?next=%2Forganizador%2Feventos%2F{id}` | nenhum |
| Participante | 403 | `text/plain` "Acesso restrito a organizadores" | nenhum |
| Outro organizador ou evento inexistente | 404 | `text/plain; charset=utf-8` "Evento não encontrado" | nenhum |

Resultado no domínio (equivalente JSON do retorno de `checkInTicket`):
```json
{ "result": "liberada", "message": "Entrada liberada" }
```

### 5.2 `GET /organizador/eventos/{id}/checkin`

| Situação | Resposta |
|---|---|
| Dono | `303`, `Location: /organizador/eventos/{id}` |
| Visitante / participante / outro organizador | `303 /entrar?next=…` / `403` / `404 "Evento não encontrado"` |

### 5.3 Página de gestão (F02) com as seções do F06

`GET /organizador/eventos/{id}?checkin=liberada` (dono) → `200`, contendo dentro de `<section id="checkin">`:
```html
<h2>Check-in</h2>
<p role="status" data-checkin-resultado="liberada">Entrada liberada</p>
<form method="post" action="/organizador/eventos/evt_k3m9q2x7ab4c/checkin">
  <label for="checkin-code">Código do ingresso</label>
  <input id="checkin-code" name="code" type="text" autocomplete="off" maxlength="64"/>
  <button type="submit">Validar</button>
</form>
```
e dentro de `<section id="painel">`:
```html
<h2>Painel</h2>
<dl>
  <div><dt>Confirmados</dt><dd data-metrica="confirmados">3</dd></div>
  <div><dt>Pendentes</dt><dd data-metrica="pendentes">0</dd></div>
  <div><dt>Check-ins</dt><dd data-metrica="checkins">1</dd></div>
  <div><dt>Vagas disponíveis</dt><dd data-metrica="vagas">0</dd></div>
  <div><dt>Receita</dt><dd data-metrica="receita">R$ 350,00</dd></div>
  <div><dt>Estornados</dt><dd data-metrica="estornados">0</dd></div>
</dl>
```
Outro organizador, participante ou visitante nunca veem as seções (a página responde 404, 403 ou redireciona, pela F02).

### 5.4 Interface de domínio

**`checkInTicket(input, db?) → Promise<CheckinResult>`**

| Campo | Tipo | Descrição |
|---|---|---|
| `ownerId` | `string` | Organizador da sessão |
| `eventId` | `string` | Evento da página de gestão |
| `code` | `unknown` | Texto digitado (normalizado pelo serviço) |

Erros: `EventNotFoundError` (evento inexistente ou de outro dono), sem nenhuma escrita.

**`getEventDashboard(eventId, client?) → Promise<EventDashboard>`**

| Campo | Tipo | Definição (R12) |
|---|---|---|
| `confirmed` | `number` | ingressos `confirmed` (com e sem check-in) |
| `pending` | `number` | ingressos `pending` |
| `checkedIn` | `number` | ingressos `confirmed` com `checked_in = true` |
| `available` | `number` | `getSeatSummary(...).available` (R05; 0 em cancelado) |
| `revenueCents` | `number` | soma de `price_paid_cents` dos `confirmed` |
| `refunded` | `number` | ingressos `refunded` |

```json
{ "confirmed": 3, "pending": 0, "checkedIn": 1, "available": 0, "revenueCents": 35000, "refunded": 0 }
```

`toDashboardRows` do exemplo acima:
```json
[
  { "key": "confirmados", "label": "Confirmados", "value": "3" },
  { "key": "pendentes", "label": "Pendentes", "value": "0" },
  { "key": "checkins", "label": "Check-ins", "value": "1" },
  { "key": "vagas", "label": "Vagas disponíveis", "value": "0" },
  { "key": "receita", "label": "Receita", "value": "R$ 350,00" },
  { "key": "estornados", "label": "Estornados", "value": "0" }
]
```

## 6. Modelo de dados

Nenhuma mudança de schema. O F06 só lê `events` e lê/escreve duas colunas de `tickets` já criadas no F01:

**Tabela `tickets` (colunas usadas)**

| Coluna | Tipo | Nullable | Default | Uso no F06 |
|---|---|---|---|---|
| `code` | `char(8)` | Não | — | busca do check-in (índice único `tickets_code_key`) |
| `event_id` | `text` | Não | — | filtro por evento (check-in e painel; índice `tickets_event_id_status_idx`) |
| `status` | `ticket_status` | Não | `pending` | ordem de R10 e contagens de R12 |
| `price_paid_cents` | `integer` | Não | — | receita |
| `checked_in` | `boolean` | Não | `false` | caso 4, marcação do caso 5, contagem de Check-ins |
| `checked_in_at` | `timestamptz(3)` | Sim | — | gravado na marcação (auditoria) |

**Escrita única do F06** (gerada pelo `updateMany`; atômica):
```sql
UPDATE tickets
   SET checked_in = true, checked_in_at = $agora, updated_at = $agora
 WHERE id = $1 AND checked_in = false AND status = 'confirmed';
```

**Leituras do painel** (mesmo snapshot `REPEATABLE READ`):
```sql
SELECT status, count(*), sum(price_paid_cents) FROM tickets WHERE event_id = $1 GROUP BY status;
SELECT count(*) FROM tickets WHERE event_id = $1 AND status = 'confirmed' AND checked_in = true;
-- + getSeatSummary(tx, $1): capacity/status do evento e count de pending + confirmed
```

## 7. Estratégia de testes

Os testes rodam em `./scripts/gates.sh` (Postgres real, um arquivo por vez, `GATEWAY_DELAY_SCALE=0.01`). Usam `resetDb`, `makeOrganizer`, `makeUser`, `makeEvent` e `makeTicket` de `tests/helpers/db.ts`, `formRequest`/`getRequest`/`sessionFor`/`BASE` de `tests/helpers/events.ts` e `createSignal`/`waitFor` de `tests/helpers/async.ts`, sem alterá-los. Ingressos "da vitrine" e "da API" vêm de `purchaseTicket` (`channel: "web"` / `"partner"`); confirmações vêm de `applyDueGatewayResponses(prisma, <instante futuro>)` do worker do F03; mudança de preço vem de `updateEvent` da F02. Evento cancelado e ingressos `refunded`/`cancelled` são simulados por `prisma.event.update`/`prisma.ticket.update` (o cancelamento é da F07). Concorrência sincronizada por sinais explícitos, sem `sleep` como mecanismo.

| Arquivo de teste | Tipo | Alvo |
|---|---|---|
| `tests/unit/checkin-messages.test.ts` | Unitário | `src/server/checkin/messages.ts` |
| `tests/unit/dashboard-view.test.ts` | Unitário | `src/server/dashboard/view.ts` |
| `tests/integration/checkin.service.test.ts` | Integração | `checkInTicket` (ordem de R10, isolamento, concorrência, worker) |
| `tests/integration/checkin.routes.test.ts` | Integração | `checkin/route.ts` (PRG, guards, `Location` relativo) |
| `tests/integration/dashboard.service.test.ts` | Integração | `getEventDashboard` (definições de R12, preço congelado, canais, rajada) |

**`tests/unit/checkin-messages.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `normaliza: espaços e maiúsculas` | `"  k7m2q9xp "`, `"k7m2 q9xp"`, `"\tK7M2Q9XP\n"` | `"K7M2Q9XP"` nos três |
| `normaliza: não string e vazio` | `undefined`, `null`, `123`, `"   "` | `""` |
| `mensagens exatas` | os 6 códigos | textos exatos da premissa 2 |
| `resultado da query` | `"liberada"`, `["utilizado","x"]`, `"desconhecido"`, `undefined` | `liberada`, `utilizado`, `null`, `null` |

**`tests/unit/dashboard-view.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `linhas na ordem do PRD` | dashboard qualquer | chaves e rótulos na ordem Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados |
| `receita formatada` | `revenueCents` 0, 35000, 123456 | "R$ 0,00", "R$ 350,00", "R$ 1.234,56" |
| `inteiros como texto` | `confirmed: 5`, `available: 0` | `"5"`, `"0"` |

**`tests/integration/checkin.service.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `vazio: sem consulta` | código `"   "` | `vazio`; nenhum ingresso alterado |
| `inválido: inexistente (CA01)` | `ZZZZZZZZ` e `zzzzzzzz` | `invalido` |
| `inválido: de outro evento do mesmo dono (CA01)` | ingresso `confirmed` do evento E2 do mesmo organizador, validado em E1 | `invalido`; o ingresso de E2 continua `checked_in = false` |
| `inválido: de evento de outro organizador (CF-10)` | ingresso `confirmed` do evento de B, validado em E1 de A | `invalido`; nada marcado |
| `não confirmado: pending e declined (CA02)` | `makeTicket` `pending` e `declined` | `nao_confirmado` nos dois; `checked_in = false` |
| `liberada e depois utilizado (CA03)` | `confirmed`; código em minúsculas com espaços; depois exato | `liberada` (com `checked_in = true` e `checked_in_at` preenchido); `utilizado`; `checked_in_at` inalterado |
| `cancelado: ordem de R10 (CA04)` | evento `CANCELLED` com ingressos `confirmed`, `confirmed` já com check-in, `pending`, `refunded` e `cancelled`; e um código de outro evento | `evento_cancelado` nos cinco do evento (nada marcado); `invalido` no de outro evento |
| `refunded/cancelled em evento ativo` | estado só possível por SQL | `nao_confirmado` |
| `concorrência: duas validações simultâneas (CA05)` | 20 rodadas, cada uma com um ingresso `confirmed` novo e duas chamadas disparadas juntas (liberadas por `createSignal`) | por rodada, exatamente um `liberada` e um `utilizado` |
| `concorrência: dez validações simultâneas` | 10 chamadas juntas no mesmo código | exatamente 1 `liberada` e 9 `utilizado`; `checked_in_at` único |
| `concorrência: espera o lock e reavalia` | T1 abre transação, trava a linha do ingresso (`UPDATE … SET updated_at`) e sinaliza; o check-in é disparado; T1 só marca `checked_in = true` e confirma depois que `waitFor` observa em `pg_stat_activity` uma sessão com `wait_event_type = 'Lock'` (o `UPDATE` do check-in bloqueado) | o check-in só termina depois do commit de T1 e responde `utilizado` (ordem registrada `t1:commit` → `checkin:fim`) |
| `corrida com cancelamento (provedor de CF-18)` | T1 trava o ingresso `confirmed`, muda o evento para `CANCELLED` e o ingresso para `refunded`, sinaliza; o check-in é disparado; T1 confirma depois que `waitFor` observa o check-in esperando lock em `pg_stat_activity` | o check-in responde `evento_cancelado`; `checked_in = false` |
| `worker muda o resultado (CF-13)` | `purchaseTicket` com cartão `4000000000000001` (`pending`); valida; `applyDueGatewayResponses(prisma, agora + 1 h)`; valida de novo | `nao_confirmado`; ingresso `confirmed`; `liberada` |
| `outro dono: nada marcado (CA09)` | `checkInTicket({ ownerId: B, eventId: E1, code })` com ingresso `confirmed` de E1 | `EventNotFoundError`; `checked_in = false`, linha idêntica (inclusive `updated_at`) |
| `não usa a trava do evento` | evento travado por `withEventLock` numa transação aberta (sinal) enquanto o check-in de um ingresso `confirmed` roda | o check-in termina com `liberada` antes de a trava ser liberada (decisão da seção 3) |

**`tests/integration/checkin.routes.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `dono: 303 com o resultado` | `formRequest(".../checkin", { code })` com sessão do dono, para `liberada`, `utilizado`, `nao_confirmado`, `invalido` e `vazio` | status 303; `location` exatamente `/organizador/eventos/{id}?checkin=<resultado>` |
| `evento cancelado: 303 evento_cancelado` | evento `CANCELLED`, código do evento | `?checkin=evento_cancelado` |
| `outro organizador: 404 sem marcar (CA09)` | B posta código `confirmed` de E1 | 404; corpo exatamente "Evento não encontrado"; ingresso inalterado |
| `participante e visitante` | sem cookie; cookie de participante | 303 `/entrar?next=%2Forganizador%2Feventos%2F{id}`; 403 "Acesso restrito a organizadores"; nada marcado |
| `evento inexistente` | id aleatório | 404 "Evento não encontrado" |
| `GET na rota` | dono, B, participante, visitante | 303 para a gestão; 404; 403; 303 `/entrar…` |
| `location sempre relativo` | requisições em `http://0.0.0.0:3000` | todo `location` começa com `/` e não contém `://` nem `0.0.0.0` |

**`tests/integration/dashboard.service.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `evento sem ingressos` | lotação 5 | `{ confirmed: 0, pending: 0, checkedIn: 0, available: 5, revenueCents: 0, refunded: 0 }` |
| `definições de R12 (CA06)` | lotação 10; `makeTicket`: 2 `confirmed` (1 com check-in), 1 `pending`, 1 `declined`, 1 `cancelled`, 1 `refunded` | `confirmed 2` (inclui o com check-in), `pending 1`, `checkedIn 1`, `available 7`, `revenueCents` = soma dos 2 confirmados, `refunded 1` |
| `estornados fora da receita; declined e cancelled em nada (CA08)` | preços distintos por status (`refunded` 99900, `declined` 77700, `cancelled` 55500, `pending` 33300) | nenhum desses valores entra em `revenueCents`; `declined`/`cancelled` não alteram nenhum número além de liberar vaga |
| `check-in com pending não conta` | `pending` com `checked_in = true` (estado artificial) | `checkedIn 0` |
| `evento cancelado (provedor de CF-18)` | `CANCELLED`, 1 `refunded` e 1 `cancelled` | `{ confirmed 0, pending 0, checkedIn 0, available 0, revenueCents 0, refunded 1 }` |
| `só o próprio evento` | ingressos `confirmed` em outro evento | não entram |
| `preço mudado entre as compras (CA07, CF-11)` | evento a R$ 100,00 lotação 2; 2 × `purchaseTicket` (`web` e `partner`, cartão 0001); `updateEvent` da F02 com preço "150,00" e lotação 3; 1 × `purchaseTicket`; `applyDueGatewayResponses` | `revenueCents 35000`; `toDashboardRows` mostra "R$ 350,00"; `confirmed 3`; `available 0` |
| `dois canais e rajada (CF-12)` | lotação 5; 2 compras `web` + 30 compras `partner` disparadas juntas (`createSignal`); worker aplicado | 3 sucessos e 27 `sold_out` na rajada; `confirmed 5`, `pending 0`, `available 0`; os dois canais presentes entre os confirmados |
| `rajada pura (CF-12)` | lotação 5; 30 compras simultâneas; worker aplicado | `confirmed 5`, `available 0` |
| `snapshot consistente` | `confirmed + pending` comparado a `getSeatSummary().occupied` | iguais |

**Rastreabilidade com o PRD**

- **Testes de aceite (F06):**
  - F06-CA01: `inválido: inexistente`, `inválido: de outro evento do mesmo dono`, `dono: 303 com o resultado`
  - F06-CA02: `não confirmado: pending e declined`
  - F06-CA03: `liberada e depois utilizado`, `normaliza: espaços e maiúsculas`
  - F06-CA04: `cancelado: ordem de R10`, `evento cancelado: 303 evento_cancelado`
  - F06-CA05: `concorrência: duas validações simultâneas`, `concorrência: dez validações simultâneas`, `concorrência: espera o lock e reavalia`
  - F06-CA06: `definições de R12`, `evento sem ingressos`, `snapshot consistente`, `linhas na ordem do PRD`
  - F06-CA07: `preço mudado entre as compras`, `receita formatada`
  - F06-CA08: `estornados fora da receita; declined e cancelled em nada`, `evento cancelado`
  - F06-CA09: `outro dono: nada marcado`, `outro organizador: 404 sem marcar`, `participante e visitante`
- **Cross-feature em que F06 é consumidora (verificação completa no contrato do F06):**
  - CF-10 (F02 → F06): `inválido: de evento de outro organizador`, `outro organizador: 404 sem marcar` (página conferida no contrato)
  - CF-11 (F02 → F06): `preço mudado entre as compras` (com `updateEvent` da F02)
  - CF-12 (F03 → F06): `dois canais e rajada`, `rajada pura`
  - CF-13 (F03 → F06): `worker muda o resultado`
- **Cross-feature em que F06 é provedora:** CF-18 (F06 → F07), lado provedor coberto por `corrida com cancelamento` e `evento cancelado` (painel); verificação completa no contrato do F07.
