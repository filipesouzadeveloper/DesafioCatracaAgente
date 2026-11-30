# Spec técnica — F02. Gestão de eventos do organizador

**Complexidade:** média (vários componentes de página, rota e domínio; 3 rotas de mutação e 4 páginas; nenhuma mudança de banco; usa a trava e o cálculo de vagas do F01).

## 1. Visão técnica

**O quê.** Implementar a área do organizador sobre a fundação do F01:
- lista dos eventos do organizador logado em `/organizador`, que substitui a página provisória do F01;
- criação de evento em `/organizador/eventos/novo`, com os 5 campos do PRD, e o evento sempre nascendo como rascunho;
- página de gestão com URL própria em `/organizador/eventos/{id}`, com formulário de edição preenchido, botão "Publicar" (só em rascunho) e três áreas reservadas (Check-in, Painel e Cancelamento) para F06 e F07;
- edição com a regra de lotação (R03) dentro da trava do evento, contando as vagas ocupadas com `countOccupiedSeats` do F01;
- publicação (rascunho → publicado), sem despublicar;
- isolamento por dono (R13) em toda leitura e escrita, e bloqueio de edição e publicação de evento cancelado (regra que F07 consome).

**Por quê.** F04, F05, F06 e F07 consomem os eventos criados aqui. A página de gestão é o ponto onde F06 (check-in e painel) e F07 (cancelamento) se encaixam. Por isso F02 já entrega as áreas reservadas em arquivos próprios e os helpers de "evento do dono", para que essas features não precisem editar a página nem reimplementar o isolamento. A edição de lotação é uma das três operações que mudam vagas (com compra e cancelamento) e precisa passar pela mesma trava do F01 para manter R07.

**Escopo.**

*Incluído (o PRD não separa Core e Full Scope para F02: escopo completo):*
- **Domínio** (`src/server/events/`): validação dos campos (Zod mais parsers próprios de preço e lotação), mensagens, erros de domínio da feature, serviço (criar, listar, obter do dono, editar, publicar) e guards de "evento do dono" para páginas e Route Handlers.
- **Rotas de mutação** (padrão PRG): criar, editar e publicar.
- **Páginas:** lista, criação, gestão, 404 "Evento não encontrado" e uma rota catch-all que mantém todo `/organizador/**` atrás do guard.
- **Áreas reservadas:** componentes `CheckinSection`, `PainelSection` e `CancelamentoSection`, que F06 e F07 vão preencher.
- **Testes** unitários e de integração.

*Contratos de entrada (Consome, do PRD):*
- F01: modelo `Event`/`User` (`prisma/schema.prisma`), contas de organizador da seed, `countOccupiedSeats` e `getSeatSummary` (`src/server/seats.ts`), `withEventLock` (`src/server/event-lock.ts`), `requireOrganizer` e `authorizeRequest` (`src/server/auth/guards.ts`), `redirect303`/`withQuery`/`readForm` (`src/server/http.ts`), `newId("evt")`, `parseLocalDateTime`/`toLocalInputValue` (`src/lib/time.ts`), `formatBRL`/`formatDateTime` (`src/lib/format.ts`), `ValidationError`, `DomainError` e `EventNotFoundError` (`src/server/errors.ts`).

*Contratos de saída (Provê, do PRD):*
- **Eventos** na tabela `events` com id `evt_…`, nome, início, local, lotação, preço em centavos, status (`DRAFT`, `PUBLISHED`, `CANCELLED`) e dono. Usado por F04, F05, F06 e F07, que leem direto do Prisma.
- **Página de gestão** `/organizador/eventos/{id}`, restrita ao dono, com áreas reservadas em arquivos próprios (F06, F07). Pontos de extensão:
  - F06 preenche `CheckinSection.tsx` e `PainelSection.tsx` e cria `src/app/organizador/eventos/[id]/checkin/route.ts`;
  - F07 preenche `CancelamentoSection.tsx` e cria `src/app/organizador/eventos/[id]/cancelar/route.ts`;
  - as duas reaproveitam `requireOwnedEvent` (páginas) e `authorizeOwnedEventRequest` (rotas), de `src/server/events/guards.ts`, que já devolvem o 403, o redirecionamento ao login e o 404 "Evento não encontrado".
- **Regra de edição** (consumida por F07): `isEventEditable(status)` e `EventCancelledError` (`src/server/events/`). Edição e publicação de evento `CANCELLED` são recusadas no servidor com "Evento cancelado não pode ser editado", e a página de gestão não renderiza o formulário de edição nem o botão "Publicar" quando o evento está cancelado. F07 só precisa mudar o status dentro da trava; o bloqueio já existe.

*Fora do F02:*
- compra, gerador de códigos, worker e serviço `worker` no compose: F03 (desenvolvida **em paralelo**, em outra branch);
- vitrine e `/eventos/{id}`: F04;
- `/api/partner/*`: F05;
- conteúdo do check-in e do painel: F06;
- ação de cancelar: F07;
- despublicar, excluir e duplicar evento: fora de escopo no PRD.

### Arquivos fora da pasta da feature

A pasta da feature é `src/app/organizador/**`, `src/server/events/**` e `tests/**/*events*`. F02 cria ou altera **só estes** arquivos fora dela:

| Arquivo | Operação | Justificativa |
|---|---|---|
| `docs/features/F02-eventos/spec.md`, `plan.md`, `contract.md` | Novo | Documentos da própria feature (pasta exclusiva do F02) |
| `docs/features/F02-eventos/reports/AAAA-MM-DD-eval-NN.md` | Novo (avaliador) | Relatório imutável da avaliação independente (regra do AGENTS.md) |
| `project-state.json` | Modificado | O AGENTS.md exige atualizar o estado a cada mudança de status. F02 altera **somente a chave `features.F02`** (`status`, `docs`, `branch`, `pr`, `latestReport`). F03 altera só `features.F03`, então um eventual conflito de merge se resolve mantendo os dois blocos |

**Não são tocados** (garantia de paralelismo com F03 e de não conflito):
- `docker-compose.yml`, `docker-compose.test.yml`, `Dockerfile`, `package.json`, `package-lock.json`, `prisma/**` (o schema já é completo; nenhuma migração);
- `tests/helpers/db.ts` (F03 vai alterá-lo): o apoio de testes do F02 fica em `tests/helpers/events.ts`;
- `src/server/errors.ts`: os erros novos ficam em `src/server/events/errors.ts`, estendendo `DomainError`;
- `src/app/layout.tsx` (o cabeçalho já tem "Meus eventos"), `src/app/not-found.tsx`, `src/app/forbidden.tsx`, `AGENTS.md`, `README.md`, `scripts/**`;
- nenhum módulo criado por F03: F02 não importa serviço de compra, gerador de códigos nem worker. As vagas ocupadas vêm de `countOccupiedSeats` do F01 e, nos testes, de `makeTicket`.

## 2. Impacto na arquitetura

```mermaid
graph TD
    U[Navegador do organizador] -->|"GET páginas"| PL["src/app/organizador/page.tsx (lista)"]
    U -->|"GET"| PN["src/app/organizador/eventos/novo/page.tsx"]
    U -->|"GET"| PG["src/app/organizador/eventos/[id]/page.tsx (gestão)"]
    U -->|"POST form"| RC["eventos/route.ts (criar)"]
    U -->|"POST form"| RE["eventos/[id]/editar/route.ts"]
    U -->|"POST form"| RP["eventos/[id]/publicar/route.ts"]
    PG --> SEC["_secoes: Checkin, Painel, Cancelamento (reservadas)"]
    PL --> G["src/server/events/guards.ts"]
    PG --> G
    RC --> G
    RE --> G
    RP --> G
    G --> AG["src/server/auth/guards.ts (F01)"]
    RC --> SV["src/server/events/service.ts"]
    RE --> SV
    RP --> SV
    SV --> SC["src/server/events/schemas.ts"]
    SV --> LOCK["withEventLock (F01)"]
    SV --> SEATS["countOccupiedSeats (F01)"]
    SV --> DB[("PostgreSQL: events, tickets")]
    F06["F06 / F07 (futuro)"] -.-> SEC
    F06 -.-> G
    F04["F04 / F05 (futuro)"] -.->|"leem events"| DB
```

**Fluxo de edição (PRG):** formulário `POST /organizador/eventos/{id}/editar` → `authorizeRequest(req, "ORGANIZER")` → `updateEvent(user.id, id, form)` → `withEventLock(id)` → (1) dono diferente → `EventNotFoundError`; (2) `CANCELLED` → `EventCancelledError`; (3) validação dos campos → `ValidationError`; (4) `countOccupiedSeats(tx, id)` e nova lotação < ocupadas → `CapacityBelowOccupiedError(N)`; (5) `UPDATE events` → commit → `redirect303("/organizador/eventos/{id}?ok=atualizado")`. Erros de domínio viram `303` para a página com `?erro=<código>` e os valores digitados; o 404 sai como `404 text/plain "Evento não encontrado"`.

**Ordem das checagens em toda mutação sobre evento existente:** autenticação (visitante → login, participante → 403) → dono (404) → cancelado → campos → lotação × ocupadas. Assim, uma requisição forjada de outro organizador nunca descobre se o evento existe, se está cancelado ou se os dados eram válidos.

## 3. Decisões técnicas

| Decisão | Escolha | Alternativa considerada | Trade-off aceito |
|---|---|---|---|
| Local dos Route Handlers | Dentro de `src/app/organizador/eventos/**` (`route.ts` em segmentos sem `page.tsx`): `POST /organizador/eventos`, `POST /organizador/eventos/{id}/editar`, `POST /organizador/eventos/{id}/publicar` | `src/app/api/organizador/*`, como `/api/auth/*` do F01 | URLs de mutação fora de `/api`, em troca de manter tudo na pasta da feature (sem conflito com F03) e de deixar F06/F07 criarem rotas irmãs (`checkin`, `cancelar`) no mesmo lugar |
| Trava na edição e na publicação | `withEventLock` + `countOccupiedSeats(tx, …)` na edição (R03); a publicação também roda dentro de `withEventLock` | Publicar com `updateMany … where status = 'DRAFT'` sem trava | Uma transação curta a mais por publicação, em troca de serializar edição e publicação com o cancelamento de F07: nenhuma edição ou publicação entra depois de um cancelamento confirmado |
| Edição completa | O formulário envia sempre os 5 campos e a edição substitui todos (inclusive a regra de data futura, R01) | Edição parcial (só os campos enviados) | Editar um evento cuja data já passou exige informar uma data futura (coerente com R01) |
| Validação | Zod para o objeto e parsers próprios para preço e lotação, com mensagens em PT-BR; erros como `ValidationError(fields, code)` do F01 | Só Zod (`z.coerce.number`) | `z.coerce` aceitaria "150.00", "1e3" e "2.0"; os parsers por regex garantem as regras exatas do PRD |
| Erros na UI | PRG do F01: `303` para a página com `?erro=<código>` (o primeiro campo inválido, na ordem do formulário) e os valores digitados ecoados na query (`name`, `startsAt`, `venue`, `capacity`, `price`, cada um truncado a 200 caracteres); a página mostra a mensagem junto ao campo correspondente | Vários códigos de erro por vez; Server Actions com estado | Um erro por envio. Em troca, segue o padrão do F01, funciona sem JS e é verificável por `curl` |
| N da mensagem de lotação | Enviado na query (`ocupadas=N`) com o valor lido dentro da trava; se ausente ou inválido, a página usa a contagem atual | Recalcular sempre na página | Mensagem determinística, igual à decisão tomada no servidor |
| 404 do evento | Páginas: `notFound()` com `src/app/organizador/eventos/[id]/not-found.tsx` ("Evento não encontrado"). Rotas: `404 text/plain; charset=utf-8` com o corpo `Evento não encontrado` (mesmo formato do 403 de `authorizeRequest`) | Redirecionar para `/organizador?erro=…` | Status HTTP correto e nenhum dado do evento no corpo. O segmento não tem `loading.tsx`, para não iniciar o streaming antes do `notFound()`/`forbidden()` (o que trocaria o status para 200) |
| Guard de todo `/organizador/**` | Cada página chama `requireOrganizer(<caminho>)`; a rota catch-all `src/app/organizador/[...resto]/page.tsx` chama `requireOrganizer("/organizador")` e depois `notFound()`; cada `route.ts` também exporta `GET`, que autoriza e redireciona (303) para a página correspondente | `middleware.ts` (roda no edge, sem Prisma) ou `layout.tsx` com guard | Um arquivo a mais, em troca de qualquer URL sob `/organizador` responder 403 ao participante e levar o visitante ao login |
| Áreas reservadas | Três componentes server em `src/app/organizador/eventos/[id]/_secoes/`, cada um recebendo `{ event, searchParams }` e renderizando `<section id="checkin|painel|cancelamento">` com título e o texto "Disponível em breve." | Placeholders inline na `page.tsx` | F06 e F07 substituem o conteúdo de um arquivo próprio, sem editar a página de gestão nem disputar linhas entre si |
| Erros novos | `src/server/events/errors.ts` (`EventCancelledError`, `CapacityBelowOccupiedError`, `EventAlreadyPublishedError`), estendendo `DomainError` | Acrescentar em `src/server/errors.ts` | Erros de domínio em dois lugares, em troca de não tocar em arquivo compartilhado durante a wave paralela |
| Publicar evento já publicado | Recusado sem efeito, com `?erro=ja_publicado` ("Este evento já está publicado") | No-op silencioso | Resposta explícita para requisições repetidas ou forjadas; `published_at` não muda |

**Premissas e decisões auto-aceitas** (o PRD não responde; Batch Mode, linha "Partial PRD specifications" / "Technical decisions with a clear recommendation" da Auto-Accept Policy; revisáveis):
1. **Nomes dos campos do formulário:** `name`, `startsAt` (`datetime-local`), `venue`, `capacity`, `price`. Campos extras (`status`, `ownerId`, `id`) são ignorados: o evento nasce `DRAFT` e o dono é sempre o usuário da sessão.
2. **Formato do preço:** depois do trim, precisa casar com `^\d{1,9}(,\d{1,2})?$` (zeros à esquerda são aceitos: "0150" → 15000). Centavos = parte inteira × 100 + decimais completados à direita ("150,5" → 15050). Precisa ser > 0 e ≤ 10.000.000 centavos. "R$ 150", "150.00", "1.500,00", "150,555" e "-10" são recusados.
3. **Formato da lotação:** depois do trim, precisa casar com `^\d+$` e ficar entre 1 e 100.000. "2.0", "2,5", "1e3", "-1" e vazio são recusados.
4. **Nome e local:** trim nas pontas; 1–120 e 1–200 caracteres, respectivamente.
5. **Data:** formato `datetime-local` lido por `parseLocalDateTime` (−03:00); "no futuro" significa estritamente depois do instante do servidor (`> now`). O `now` é injetável na função de validação para os testes.
6. **Mensagens que o PRD não define** (as do PRD são usadas literalmente):
   - nome inválido: "Informe o nome do evento (até 120 caracteres)";
   - local inválido: "Informe o local do evento (até 200 caracteres)";
   - data ausente ou mal formada: "Informe a data e a hora de início";
   - lotação > 100.000: "A lotação deve ser no máximo 100.000";
   - preço > R$ 100.000,00: "O preço deve ser no máximo R$ 100.000,00";
   - publicação repetida: "Este evento já está publicado";
   - sucesso da publicação: "Evento publicado".
7. **Ordem da lista em `/organizador`:** `starts_at` crescente e, no empate, `created_at` crescente. Colunas: Nome (link para a gestão), Data, Local, Preço (`formatBRL`) e Status (Rascunho, Publicado ou Cancelado). Sem eventos: "Nenhum evento ainda.".
8. **Preço no formulário de edição:** preenchido como "150,00" (centavos → reais com vírgula, sem separador de milhar), um formato que o parser aceita de volta.
9. **Ajuda de lotação:** a página de gestão mostra "Vagas ocupadas: N" junto ao campo Lotação (via `getSeatSummary`), para o organizador saber o mínimo permitido. Não é o painel de F06.
10. **Evento cancelado na gestão:** o cabeçalho mostra o status "Cancelado" e o texto "Este evento foi cancelado e não pode mais ser editado."; o formulário de edição e o botão "Publicar" não aparecem; as três áreas reservadas continuam visíveis (F06 exige check-in disponível em evento cancelado).
11. **Destino do login nos guards:** páginas passam o próprio caminho como `next` (ex.: `/entrar?next=%2Forganizador%2Feventos%2Fevt_…`); rotas passam a página de origem (`/organizador/eventos/novo` na criação, `/organizador/eventos/{id}` na edição e na publicação). O login do F01 manda o organizador sempre para `/organizador`.
12. **Seed:** F02 não altera a seed (que não cria eventos). Os eventos dos testes e do contrato são criados pela UI ou pelas fábricas.

## 4. Visão dos componentes

**Backend (`src/server/events/`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/server/events/messages.ts` | Novo | Textos da feature | `EVENT_ERROR_MESSAGES` (códigos da seção 5 → mensagem); `EVENT_SUCCESS_MESSAGES` (`criado`, `atualizado`, `publicado`); `EVENT_STATUS_LABELS` (`DRAFT` → "Rascunho", `PUBLISHED` → "Publicado", `CANCELLED` → "Cancelado"); `eventErrorMessage(code, { ocupadas })`, que monta "A lotação não pode ser menor que as vagas ocupadas (N)" e devolve `null` para código desconhecido; `ERROR_FIELD` (código → campo do formulário, para exibir junto ao campo) |
| `src/server/events/schemas.ts` | Novo | Validação | `parsePriceToCents(raw)` e `parseCapacity(raw)` (regras das premissas 2 e 3); `formatPriceInput(cents)` ("150,00"); `parseEventInput(raw, now = new Date())` → `EventInput {name, startsAt: Date, venue, capacity, priceCents}` ou lança `ValidationError(fields, code)`, com `code` igual ao primeiro campo inválido na ordem nome → data → local → lotação → preço e `fields` com todos os erros |
| `src/server/events/errors.ts` | Novo | Erros da feature | `EventCancelledError` (código `cancelado`); `CapacityBelowOccupiedError` (código `lotacao_ocupadas`, propriedade `occupied`); `EventAlreadyPublishedError` (código `ja_publicado`), todos estendendo `DomainError` do F01 |
| `src/server/events/service.ts` | Novo | Casos de uso | `createEvent(ownerId, raw)` (valida e cria com `newId("evt")`, status `DRAFT`); `listOwnerEvents(ownerId)`; `getOwnedEvent(ownerId, eventId)` (`findFirst` por id **e** dono, ou `null`); `updateEvent(ownerId, eventId, raw)` (dentro de `withEventLock`: dono → cancelado → campos → `countOccupiedSeats(tx, id)` → update); `publishEvent(ownerId, eventId)` (dentro de `withEventLock`: dono → cancelado → já publicado → `status = PUBLISHED`, `publishedAt = now`); `isEventEditable(status)` (`DRAFT`/`PUBLISHED` → true; `CANCELLED` → false). Nenhuma função recalcula vagas: usa só `seats.ts` |
| `src/server/events/http.ts` | Novo | Respostas HTTP da feature | `eventNotFoundResponse()` → `404 text/plain; charset=utf-8` "Evento não encontrado"; `eventFormEcho(form)` (os 5 campos truncados a 200 caracteres); `eventErrorRedirect(path, error, form)`, que traduz `ValidationError`/`CapacityBelowOccupiedError` (com `ocupadas` e eco) e `EventCancelledError`/`EventAlreadyPublishedError` (sem eco) num `redirect303(withQuery(path, …))` |
| `src/server/events/guards.ts` | Novo | Evento do dono | Páginas: `requireOwnedEvent(eventId)` → `requireOrganizer("/organizador/eventos/" + id)` e depois `getOwnedEvent` ou `notFound()`; devolve `{ user, event }`. Rotas: `authorizeOwnedEventRequest(req, eventId)` → `authorizeRequest(req, "ORGANIZER", "/organizador/eventos/" + id)` e depois `getOwnedEvent` ou `{ response: eventNotFoundResponse() }`. Reaproveitado por F06 e F07 |

**Rotas e páginas (`src/app/organizador/`)**

Toda `page.tsx` e todo `route.ts` declara `export const dynamic = 'force-dynamic'`. Nenhum usa `NextResponse.redirect` nem `req.url`.

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/app/organizador/page.tsx` | Modificado | Lista "Meus eventos" | `requireOrganizer("/organizador")`; `listOwnerEvents(user.id)`; tabela da premissa 7; link "Novo evento" para `/organizador/eventos/novo` |
| `src/app/organizador/[...resto]/page.tsx` | Novo | Guard catch-all | `requireOrganizer("/organizador")` e depois `notFound()`: qualquer URL inexistente sob `/organizador` dá 403 ao participante, login ao visitante e 404 ao organizador |
| `src/app/organizador/eventos/route.ts` | Novo | Criar | `POST`: `authorizeRequest(req, "ORGANIZER", "/organizador/eventos/novo")` → `readForm` → `createEvent` → `303 /organizador/eventos/{id}?ok=criado`; erro → `303 /organizador/eventos/novo?erro=…&<eco>`. `GET`: autoriza e responde `303 /organizador` |
| `src/app/organizador/eventos/_components/EventForm.tsx` | Novo | Campos do formulário (criação e edição) | Componente server sem JS: recebe `action`, `values` (strings), `error` (`{ field, message }` ou nada) e `submitLabel`; renderiza Nome (`maxLength 120`), Data e hora de início (`datetime-local`), Local (`maxLength 200`), Lotação (`type="number" min=1 max=100000 step=1`), Preço (`type="text" inputMode="decimal"`, placeholder "150,00"), todos `required`, com a mensagem em `role="alert"` logo abaixo do campo com erro |
| `src/app/organizador/eventos/novo/page.tsx` | Novo | Criação | `requireOrganizer("/organizador/eventos/novo")`; título "Novo evento"; `EventForm` com `action="/organizador/eventos"`, botão "Criar evento", valores do eco e mensagem do `?erro=` |
| `src/app/organizador/eventos/[id]/page.tsx` | Novo | Gestão | `requireOwnedEvent(id)`; cabeçalho (h1 com o nome, status pelo rótulo, data `formatDateTime`); faixa de sucesso (`?ok=`) ou de erro geral (`cancelado`, `ja_publicado`); se `isEventEditable`: `EventForm` de edição (`action="/organizador/eventos/{id}/editar"`, botão "Salvar alterações", valores do evento ou do eco quando há `?erro=`) com "Vagas ocupadas: N" e, se `DRAFT`, o form `POST /organizador/eventos/{id}/publicar` com o botão "Publicar"; senão, o texto da premissa 10; depois `<CheckinSection>`, `<PainelSection>` e `<CancelamentoSection>` |
| `src/app/organizador/eventos/[id]/not-found.tsx` | Novo | 404 do evento | "Evento não encontrado", sem nenhum dado do evento |
| `src/app/organizador/eventos/[id]/editar/route.ts` | Novo | Editar | `POST`: `authorizeRequest` → `readForm` → `updateEvent` → `303 /organizador/eventos/{id}?ok=atualizado`; `EventNotFoundError` → `eventNotFoundResponse()`; outros erros de domínio → `eventErrorRedirect("/organizador/eventos/{id}", …)`. `GET`: `authorizeOwnedEventRequest` e `303` para a gestão |
| `src/app/organizador/eventos/[id]/publicar/route.ts` | Novo | Publicar | `POST`: `authorizeRequest` → `publishEvent` → `303 /organizador/eventos/{id}?ok=publicado`; 404 e erros como na edição. `GET`: igual à edição |
| `src/app/organizador/eventos/[id]/_secoes/CheckinSection.tsx` | Novo | Área reservada (F06) | `<section id="checkin"><h2>Check-in</h2>` + "Disponível em breve." |
| `src/app/organizador/eventos/[id]/_secoes/PainelSection.tsx` | Novo | Área reservada (F06) | `<section id="painel"><h2>Painel</h2>` + "Disponível em breve." |
| `src/app/organizador/eventos/[id]/_secoes/CancelamentoSection.tsx` | Novo | Área reservada (F07) | `<section id="cancelamento"><h2>Cancelamento</h2>` + "Disponível em breve." |

**Testes**

| Arquivo | Novo/Modificado | Propósito |
|---|---|---|
| `tests/helpers/events.ts` | Novo | `formRequest(path, fields, token?)` (`NextRequest` em `http://0.0.0.0:3000`, como em `auth.routes.test.ts`); `getRequest(path, token?)`; `sessionFor(user)` (cria sessão e devolve o token); `localInput(offsetMs)` (string `datetime-local` em −03:00 relativa a agora); `validEventFields(overrides)`; `deferred()` (sinal explícito para os testes de concorrência) |
| `tests/unit/events-schemas.test.ts` | Novo | Validação e mensagens |
| `tests/integration/events.service.test.ts` | Novo | Serviço com PostgreSQL real |
| `tests/integration/events.routes.test.ts` | Novo | Route Handlers chamados com `NextRequest` |

**Banco:** nenhuma migração. O schema do F01 já tem todas as colunas, os índices (`events_owner_id_idx` para R13) e os CHECKs (`capacity >= 1`, `price_cents > 0`).

## 5. Contratos de API

As mutações são formulários `application/x-www-form-urlencoded` com cookie de sessão. Todo redirecionamento das rotas usa `redirect303` com `Location` **relativo**.

**Respostas comuns a todas as rotas**

| Situação | Resposta |
|---|---|
| Visitante (sem sessão válida) | `303`, `Location: /entrar?next=<página de origem codificada>` |
| Participante | `403 text/plain` "Acesso restrito a organizadores" (de `authorizeRequest`) |
| Evento inexistente ou de outro organizador (edição, publicação) | `404 text/plain; charset=utf-8` "Evento não encontrado", sem alterar nada |
| Erro inesperado | `500` padrão do Next (não tratado) |

**`POST /organizador/eventos`** (criar)

| Campo | Tipo | Obrigatório | Validação | Descrição |
|---|---|---|---|---|
| `name` | string | Sim | 1–120 caracteres após trim | Nome |
| `startsAt` | string | Sim | `AAAA-MM-DDTHH:MM`, interpretado em −03:00, estritamente no futuro | Início |
| `venue` | string | Sim | 1–200 caracteres após trim | Local |
| `capacity` | string | Sim | `^\d+$`, 1–100.000 | Lotação |
| `price` | string | Sim | `^\d{1,9}(,\d{1,2})?$`, > 0 e ≤ 100.000,00 | Preço em reais |

```
curl -i -b jar_a --data-urlencode 'name=Show do Contrato' --data-urlencode 'startsAt=2030-12-05T21:00' \
  --data-urlencode 'venue=Bar do Avaliador' -d capacity=2 --data-urlencode 'price=100,00' \
  http://localhost:3000/organizador/eventos
HTTP/1.1 303 See Other
location: /organizador/eventos/evt_k3m9q2x7ab4c?ok=criado
```

Linha criada (equivalente JSON):
```json
{
  "id": "evt_k3m9q2x7ab4c",
  "ownerId": "usr_…(orga)",
  "name": "Show do Contrato",
  "venue": "Bar do Avaliador",
  "startsAt": "2030-12-05T21:00:00-03:00",
  "capacity": 2,
  "priceCents": 10000,
  "status": "DRAFT",
  "publishedAt": null,
  "cancelledAt": null
}
```

Erro de validação (nada é criado):
```
HTTP/1.1 303 See Other
location: /organizador/eventos/novo?erro=preco&name=Show+do+Contrato&startsAt=2030-12-05T21%3A00&venue=Bar+do+Avaliador&capacity=2&price=150.00
```

**`POST /organizador/eventos/{id}/editar`** (editar): mesmos 5 campos e as mesmas validações da criação, mais a regra de lotação.

| Situação | Resposta |
|---|---|
| Sucesso | `303` → `/organizador/eventos/{id}?ok=atualizado` |
| Campo inválido | `303` → `/organizador/eventos/{id}?erro=<código>&<eco>` |
| Lotação < ocupadas | `303` → `/organizador/eventos/{id}?erro=lotacao_ocupadas&ocupadas=2&<eco>` |
| Evento cancelado (mesmo com campos inválidos) | `303` → `/organizador/eventos/{id}?erro=cancelado` |

**`POST /organizador/eventos/{id}/publicar`** (sem campos)

| Situação | Resposta |
|---|---|
| Rascunho | `303` → `/organizador/eventos/{id}?ok=publicado`; `status = PUBLISHED`, `published_at = now()` |
| Já publicado | `303` → `/organizador/eventos/{id}?erro=ja_publicado`, sem alteração |
| Cancelado | `303` → `/organizador/eventos/{id}?erro=cancelado`, sem alteração |

**`GET`** em qualquer uma das três rotas: visitante → `303 /entrar?next=…`; participante → `403`; organizador → `303 /organizador` (criação) ou `303 /organizador/eventos/{id}` (edição e publicação, com 404 se não for o dono).

**Páginas**

| Página | Visitante | Participante | Organizador não dono | Dono |
|---|---|---|---|---|
| `/organizador` | `307 /entrar?next=%2Forganizador` | `403` "Acesso restrito a organizadores" | — | `200`, só os próprios eventos |
| `/organizador/eventos/novo` | `307 /entrar?next=…` | `403` | — | `200` |
| `/organizador/eventos/{id}` | `307 /entrar?next=…` | `403` | `404` "Evento não encontrado" (inexistente idem) | `200` |
| `/organizador/<qualquer outro caminho>` | `307 /entrar?next=%2Forganizador` | `403` | `404` | `404` |

**Códigos de erro (`?erro=`) e mensagens**

| Código | Campo | Mensagem | Origem |
|---|---|---|---|
| `nome` | `name` | Informe o nome do evento (até 120 caracteres) | Premissa 6 |
| `data` | `startsAt` | Informe a data e a hora de início | Premissa 6 |
| `data_passada` | `startsAt` | A data de início precisa estar no futuro | PRD |
| `local` | `venue` | Informe o local do evento (até 200 caracteres) | Premissa 6 |
| `lotacao` | `capacity` | A lotação deve ser um número inteiro maior ou igual a 1 | PRD |
| `lotacao_maxima` | `capacity` | A lotação deve ser no máximo 100.000 | Premissa 6 |
| `lotacao_ocupadas` | `capacity` | A lotação não pode ser menor que as vagas ocupadas (N) | PRD |
| `preco` | `price` | Informe um preço maior que zero (ex.: 150,00) | PRD |
| `preco_maximo` | `price` | O preço deve ser no máximo R$ 100.000,00 | Premissa 6 |
| `cancelado` | — (faixa geral) | Evento cancelado não pode ser editado | PRD |
| `ja_publicado` | — (faixa geral) | Este evento já está publicado | Premissa 6 |

**Mensagens de sucesso (`?ok=`):** `criado` → "Evento criado como rascunho"; `atualizado` → "Evento atualizado"; `publicado` → "Evento publicado".

**Parâmetros de query reservados:** a página de gestão lê `ok`, `erro`, `ocupadas` e os ecos `name`, `startsAt`, `venue`, `capacity` e `price`. Os demais parâmetros ficam livres para F06 e F07, e a página repassa o `searchParams` inteiro às áreas reservadas.

## 6. Modelo de dados

Nenhuma alteração de schema nem migração: F02 usa as tabelas do F01 (veja a seção 6 da spec do F01).

**Tabela `events`: uso pelo F02**

| Coluna | Escrita pelo F02 | Regra |
|---|---|---|
| `id` | Criação | `newId("evt")` |
| `owner_id` | Criação | Sempre o usuário da sessão; nunca vem do formulário |
| `name`, `venue` | Criação e edição | Trim; 1–120 e 1–200 caracteres |
| `starts_at` | Criação e edição | `parseLocalDateTime` (−03:00), no futuro |
| `capacity` | Criação e edição | 1–100.000; na edição, ≥ `countOccupiedSeats` dentro da trava |
| `price_cents` | Criação e edição | 1–10.000.000; a edição não altera `tickets.price_paid_cents` |
| `status` | Criação (`DRAFT`) e publicação (`PUBLISHED`) | Nunca vem do formulário; `CANCELLED` só por F07 |
| `published_at` | Publicação | `now()` na transição `DRAFT` → `PUBLISHED` |
| `cancelled_at` | — | Escrita só por F07 |
| `updated_at` | Toda escrita | `@updatedAt` do Prisma (a coluna não tem default no banco) |

**Tabela `tickets`:** só leitura, por `countOccupiedSeats` (ocupadas = `pending` + `confirmed`) e `getSeatSummary`. F02 nunca escreve ingressos; nos testes eles vêm de `makeTicket` e, no contrato, de `INSERT` via psql.

**Índices usados:** `events_owner_id_idx` (lista e `getOwnedEvent`, R13) e `tickets_event_id_status_idx` (vagas ocupadas).

**Constraints que valem como segunda barreira:** `events_capacity_check` (`capacity >= 1`) e `events_price_cents_check` (`price_cents > 0`).

**Consulta da trava (do F01) usada na edição e na publicação:** `SELECT id, owner_id, status, capacity, price_cents FROM events WHERE id = $1 FOR UPDATE`. O dono e o status são checados no `LockedEvent` devolvido, antes de qualquer escrita.

## 7. Estratégia de testes

Os testes rodam em `./scripts/gates.sh` (Postgres real, um arquivo por vez). Os testes de integração usam `resetDb`, `makeUser`, `makeOrganizer`, `makeEvent` e `makeTicket` de `tests/helpers/db.ts` (sem alterá-lo) e os utilitários de `tests/helpers/events.ts`. As vagas ocupadas vêm de `makeTicket(eventId, { status })`, nunca do motor de compra do F03. A concorrência é sincronizada com sinais explícitos (`deferred()`), sem `sleep` curto.

| Arquivo de teste | Tipo | Alvo |
|---|---|---|
| `tests/unit/events-schemas.test.ts` | Unitário | `schemas.ts`, `messages.ts` |
| `tests/integration/events.service.test.ts` | Integração | `service.ts` (com a trava e `countOccupiedSeats`) |
| `tests/integration/events.routes.test.ts` | Integração | Handlers `eventos/route.ts`, `[id]/editar/route.ts`, `[id]/publicar/route.ts` e `guards.ts` (`authorizeOwnedEventRequest`) |

**`tests/unit/events-schemas.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `preço: aceita inteiro e vírgula decimal` | "150", "150,00", "150,5", " 99,90 ", "0150" | 15000, 15000, 15050, 9990, 15000 |
| `preço: recusa ponto, milhar, 3 casas, zero, negativo e texto` | "150.00", "1.500,00", "150,555", "0", "0,00", "-10", "abc", "" | código `preco` em todos |
| `preço: limite de R$ 100.000,00` | "100000" e "100000,01" | 10000000; código `preco_maximo` |
| `lotação: aceita inteiros de 1 a 100.000` | "1", "100000", " 2 ", "02" | 1, 100000, 2, 2 |
| `lotação: recusa 0, negativo, decimal e texto` | "0", "-1", "2.5", "2,0", "1e3", "abc", "" | código `lotacao` |
| `lotação: acima de 100.000` | "100001" | código `lotacao_maxima` |
| `nome e local: trim e limites` | só espaços; 120/121 e 200/201 caracteres | `nome`/`local` nos inválidos; aceitos nos limites, sem espaços nas pontas |
| `data: formato inválido` | "", "05/12/2030 21:00", "2030-02-30T10:00" | código `data` |
| `data: passado e agora são recusados` | `now` injetado; um minuto antes e exatamente `now` | código `data_passada` |
| `data: futuro interpretado em −03:00` | "2030-12-05T21:00" | `toIsoWithOffset` = "2030-12-05T21:00:00-03:00" |
| `parseEventInput: código do primeiro campo inválido` | nome vazio e preço inválido juntos | `code = "nome"`; `fields` tem `name` e `price` |
| `formatPriceInput` | 15000, 15050, 10000000 | "150,00", "150,50", "100000,00" (aceito de volta por `parsePriceToCents`) |
| `mensagens` | `eventErrorMessage("lotacao_ocupadas", { ocupadas: 2 })`; `"data_passada"`; código desconhecido | "A lotação não pode ser menor que as vagas ocupadas (2)"; "A data de início precisa estar no futuro"; `null` |

**`tests/integration/events.service.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `criar: nasce rascunho com preço em centavos` | `createEvent` com lotação "2" e preço "100,00" | `status = DRAFT`, `priceCents = 10000`, `capacity = 2`, id com prefixo `evt_`, `ownerId` = organizador |
| `criar: ignora status e dono vindos do formulário` | `status=PUBLISHED`, `ownerId=<outro>` | `DRAFT`; dono = organizador da chamada |
| `criar: data no passado` | `startsAt` de ontem | `ValidationError` com código `data_passada`; nenhum evento |
| `listar: só os eventos do dono, por data` | 2 eventos de A (datas invertidas) e 1 de B | A recebe os 2, em ordem de `startsAt`; B recebe só o seu |
| `obter do dono: outro organizador ou inexistente` | `getOwnedEvent(B, eventoDeA)`; id aleatório | `null` nos dois |
| `editar: atualiza todos os campos` | novos nome, data, local, lotação e preço | linha atualizada |
| `editar: lotação abaixo das ocupadas (CF-01)` | lotação 2 com `makeTicket` `pending` e `confirmed`, mais `declined`, `cancelled` e `refunded`; nova lotação 1 | `CapacityBelowOccupiedError` com `occupied = 2`; `capacity` continua 2 |
| `editar: lotação igual às ocupadas e maior são aceitas` | mesmo cenário; lotação 2 e depois 3 | aceitas; `capacity = 3` |
| `editar: preço novo não reprecifica ingressos` | ingressos a 10000; preço "150,00" | `priceCents = 15000`; todos os `pricePaidCents` continuam 10000 |
| `editar: data no passado` | — | `ValidationError` `data_passada`; `startsAt` inalterado |
| `editar: outro organizador ou inexistente` | B edita evento de A; id aleatório | `EventNotFoundError`; linha idêntica (inclusive `updatedAt`) |
| `editar: evento cancelado` | evento `CANCELLED`, com dados válidos e inválidos | `EventCancelledError` nos dois; nada muda |
| `publicar: rascunho vira publicado` | — | `PUBLISHED`; `publishedAt` preenchido |
| `publicar: já publicado` | publicar duas vezes | `EventAlreadyPublishedError`; `publishedAt` inalterado |
| `publicar: outro organizador e cancelado` | — | `EventNotFoundError` / `EventCancelledError`; status inalterado |
| `trava: redução de lotação espera e enxerga ocupação comprometida` | T1 abre `withEventLock`, insere um ingresso `pending` com `tx` e sinaliza; só então T2 chama `updateEvent` reduzindo a lotação para 1 (já havia 1 `confirmed`); T1 é liberada por sinal | T2 só termina depois do commit de T1 e recebe `CapacityBelowOccupiedError` com `occupied = 2`; ordem registrada `t1:commit` → `t2:fim` |
| `isEventEditable` | os três status | `true`, `true`, `false` |

**`tests/integration/events.routes.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `criar: 303 para a gestão com ok=criado` | form válido de organizador | status 303; `location` casa com `^/organizador/eventos/evt_[a-z2-7]{12}\?ok=criado$`; evento `DRAFT` no banco |
| `criar: erro volta ao formulário com os valores` | preço "150.00" | 303 para `/organizador/eventos/novo?erro=preco&…` com `name`, `startsAt`, `venue`, `capacity` e `price` ecoados; nenhum evento |
| `criar: visitante e participante` | sem cookie; cookie de participante | 303 `/entrar?next=%2Forganizador%2Feventos%2Fnovo`; 403 com o corpo "Acesso restrito a organizadores"; nenhum evento |
| `editar: sucesso` | — | 303 `/organizador/eventos/{id}?ok=atualizado` |
| `editar: lotação abaixo das ocupadas` | 2 ingressos ocupando; lotação 1 | 303 com `erro=lotacao_ocupadas` e `ocupadas=2`; `capacity` inalterada |
| `editar: forjada por outro organizador` | B posta no evento de A | 404; corpo exatamente "Evento não encontrado"; linha idêntica |
| `editar e publicar: evento cancelado` | evento `CANCELLED` | 303 `/organizador/eventos/{id}?erro=cancelado` nos dois; nada muda |
| `publicar: sucesso, repetição e outro dono` | — | `?ok=publicado`; `?erro=ja_publicado`; 404 para B |
| `GET nas rotas` | organizador dono, outro organizador, participante e visitante | 303 para a página; 404; 403; 303 `/entrar…` |
| `location sempre relativo` | requests em `http://0.0.0.0:3000` para criar (sucesso e erro), editar (sucesso, erro e cancelado), publicar e o visitante | todo `location` começa com `/` e não contém `://` nem `0.0.0.0` |

**Rastreabilidade com o PRD**

- **Testes de aceite:**
  - F02-CA01: `criar: nasce rascunho…`, `criar: 303 para a gestão…` (lista conferida no contrato)
  - F02-CA02: `criar: data no passado`, `editar: data no passado`, `data: passado e agora…`
  - F02-CA03: os testes de preço e de lotação em `events-schemas`, `criar: erro volta ao formulário…`
  - F02-CA04: `publicar: rascunho vira publicado`, `publicar: já publicado` (ausência de despublicar conferida no contrato)
  - F02-CA05: `editar: lotação abaixo das ocupadas`, `editar: lotação igual às ocupadas e maior…`, `trava: …`
  - F02-CA06: `editar: preço novo não reprecifica ingressos`
  - F02-CA07: `editar: sucesso`, `publicar: …` (página conferida no contrato)
  - F02-CA08: `listar: só os eventos do dono…`, `obter do dono…`, `editar: forjada por outro organizador`, `publicar: … outro dono`
  - F02-CA09: `criar: visitante e participante`, `GET nas rotas`
- **Cross-feature em que F02 é consumidora (verificação completa no contrato do F02):**
  - CF-01: `editar: lotação abaixo das ocupadas (CF-01)` (ocupadas = `pending` + `confirmed`, via `countOccupiedSeats`) e `trava: …` (via `withEventLock`)
  - CF-02: `criar: visitante e participante` e `GET nas rotas`
- **Cross-feature em que F02 é provedora (só o lado provedor aqui):**
  - CF-04 e CF-07 (rascunho e publicado, preço em centavos, nova lotação): `criar…`, `publicar…`, `editar: lotação igual às ocupadas e maior…`
  - CF-10 (áreas na página de gestão, restritas ao dono): `GET nas rotas` e a página conferida no contrato
  - CF-11 (preço novo só para compras posteriores): `editar: preço novo não reprecifica ingressos`
  - CF-14 (bloqueio de evento cancelado na interface e no servidor): `editar e publicar: evento cancelado`, `isEventEditable`

  A verificação completa de CF-04 fica no contrato do F04, a de CF-07 no do F05, as de CF-10 e CF-11 no do F06 e a de CF-14 no do F07.
- **UI:** as páginas (RSC) são verificadas por `curl` com cookie jar no contrato, como no F01.
