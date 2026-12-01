# Spec técnica — F04. Vitrine e Meus ingressos

**Complexidade:** média (3 páginas, 1 rota de mutação, um módulo de domínio próprio e integração com F01, F02 e F03; nenhuma mudança de banco, nenhuma dependência nova).

## 1. Visão técnica

**O quê.** Implementar a interface do participante sobre as features já integradas na `main`:
- a **vitrine pública** em `/`, que substitui a página provisória do F01 e lista só eventos publicados e não cancelados, por data de início, com nome, data e hora, local, preço e vagas disponíveis;
- a **página do evento** em `/eventos/{id}`, com os detalhes e o formulário "Número do cartão" + "Comprar ingresso", trocado por **Ingressos esgotados** quando não há vaga e por "Compras disponíveis apenas para participantes" para organizadores; evento rascunho, cancelado ou inexistente mostra "Evento indisponível";
- a **rota de compra** `POST /eventos/{id}/comprar` (padrão PRG), que exige participante logado e chama `purchaseTicket` do F03 com canal `web`, o e-mail da conta e o id do participante;
- **"Meus ingressos"** em `/meus-ingressos`, com os ingressos do participante logado (do mais recente para o mais antigo), evento, data, status em português e código;
- um módulo próprio `src/server/storefront/` com as consultas da vitrine, o catálogo de mensagens e rótulos, a autorização da compra e o mapeamento dos erros do F03 para a interface.

**Por quê.** É aqui que três features se encontram diante do participante: os eventos do F02 precisam aparecer (ou sumir) conforme o status (R02), a compra precisa passar pelo serviço único do F03, que é o único lugar que decide vagas sob a trava (R06, R07), e a confirmação aplicada pelo worker precisa aparecer em "Meus ingressos" ao recarregar (R08, R09). A vitrine só **exibe** vagas, sempre pelo módulo `seats.ts` do F01; a decisão de vender ou responder `sold_out` é sempre do `purchaseTicket`, por isso "Ingressos esgotados" aparece tanto no lugar do formulário quanto como resposta a uma compra que perdeu a corrida.

**Escopo.**

*Incluído (o PRD não separa Core e Full Scope para F04: escopo completo):*
- **Domínio** (`src/server/storefront/`): consultas "eventos à venda" e "evento da vitrine" com vagas disponíveis, modo de compra da página (formulário, esgotado ou aviso de organizador), "Meus ingressos" com rótulos, autorização da rota de compra, chamada ao `purchaseTicket` e tradução dos erros em códigos de `?erro=`.
- **Rota de mutação** (PRG): `POST /eventos/{id}/comprar`; `GET` na mesma rota volta para a página do evento.
- **Páginas:** vitrine (`/`), evento (`/eventos/{id}`) com o 404 "Evento indisponível" do segmento, e "Meus ingressos" (`/meus-ingressos`).
- **Testes** unitários e de integração (PostgreSQL real), inclusive o fluxo compra → worker → "Meus ingressos" e a corrida por `sold_out`.

*Contratos de entrada (Consome, do PRD):*
- **F01:** sessão e papéis: `getCurrentUser` e `requireParticipant` (`src/server/auth/guards.ts`), `getUserBySessionToken` e `SESSION_COOKIE` (`src/server/auth/session.ts`); login com retorno por `next` (`/entrar?next=…`, já implementado pela rota `/api/auth/login`); `redirect303`, `withQuery`, `readForm` (`src/server/http.ts`); `countOccupiedSeats` e `computeAvailableSeats` (`src/server/seats.ts`); `formatBRL`, `formatDateTime` (`src/lib/format.ts`); `DomainError` (`src/server/errors.ts`); o cliente `prisma` e o tipo `Db`.
- **F02:** eventos na tabela `events` (id, nome, início, local, lotação, preço em centavos, status `DRAFT`/`PUBLISHED`/`CANCELLED`), lidos direto pelo Prisma. F04 não importa nada de `src/server/events/**`.
- **F03:** `purchaseTicket` e os erros com `code` (`invalid_card`, `event_not_available`, `sold_out`), `isPurchaseError` e `listUserTickets`, todos importados **só** de `@/server/purchase`. O serviço também pode lançar `ValidationError` com código `invalid_buyer_email` ou `invalid_channel` e `TicketCodeGenerationError` (código `ticket_code_exhausted`); F04 os reconhece pelo `code` de `DomainError`, sem importar os módulos internos do F03.

*Contratos de saída (Provê, do PRD):*
- **Vitrine filtrada por status do evento** (usado por F07): `/` lista e `/eventos/{id}` vende só eventos `PUBLISHED`; um evento que vira `CANCELLED` some da lista no próximo carregamento, a página mostra "Evento indisponível" (404) e a rota de compra devolve `?erro=event_not_available` (decidido pelo `purchaseTicket`). Não há cache: toda página declara `force-dynamic`.
- **"Meus ingressos" com o status atual** (usado por F07): cada carregamento relê os ingressos do participante; `cancelled` aparece como "cancelado" e `refunded` como "estornado".

*Fora do F04:*
- API de parceiros (`/api/partner/**`): F05, desenvolvida **em paralelo**. A consulta "eventos à venda" do F04 é própria; F05 terá a sua (duplicação aceita para não acoplar a wave).
- Check-in e painel na página de gestão: F06, desenvolvida **em paralelo**.
- Ação de cancelar evento: F07 (o contrato do F04 simula o cancelamento por SQL só para verificar o lado provedor de CF-16).
- Cancelamento ou transferência de ingresso pelo participante, busca, filtros, paginação e atualização em tempo real: fora de escopo no PRD.

### Arquivos fora da pasta da feature

A pasta da feature é `src/app/eventos/**`, `src/app/meus-ingressos/**`, `src/server/storefront/**`, `tests/**/*storefront*` e `docs/features/F04-vitrine/**`. F04 cria ou altera **só estes** arquivos fora dela:

| Arquivo | Operação | Justificativa |
|---|---|---|
| `src/app/page.tsx` | Modificado | É a vitrine provisória do F01 ("substituída pela vitrine real na F04"). F04 é a dona desse arquivo na wave 3; F05 e F06 não o tocam |
| `project-state.json` | Modificado (processo) | O AGENTS.md exige atualizar o estado a cada mudança de status. F04 altera **somente a chave `features.F04`** (`status`, `docs`, `branch`, `pr`, `latestReport`). F05 e F06 alteram só as próprias chaves; um conflito de merge se resolve mantendo os três blocos |

**Não são tocados** (garantia de paralelismo com F05 e F06):
- `docker-compose.yml`, `docker-compose.test.yml`, `Dockerfile`, `package.json`, `package-lock.json`, `prisma/**` (nenhuma migração, variável ou dependência nova);
- `tests/helpers/db.ts`, `tests/helpers/async.ts`, `tests/helpers/events.ts` (só importados, nunca alterados);
- `src/server/errors.ts`, `src/server/purchase/**`, `src/server/events/**`, `src/server/auth/**`, `src/server/seats.ts`, `src/server/http.ts`;
- `src/app/organizador/**` (F06 trabalha lá), `src/app/api/**` (F05 trabalha lá), `src/app/entrar/**`, `src/app/cadastro/**`, `src/app/not-found.tsx`, `src/app/forbidden.tsx`;
- `src/app/layout.tsx`: **não é alterado**, porque o cabeçalho do F01 já mostra "Meus ingressos" (`/meus-ingressos`) para participantes e "Entrar"/"Criar conta" para visitantes;
- `AGENTS.md`, `README.md`, `scripts/**`;
- nenhum módulo criado por F05 ou F06: F04 não importa nada deles nem depende de rota ou componente que eles criem.

## 2. Impacto na arquitetura

```mermaid
graph TD
    V[Navegador do visitante ou participante] -->|"GET /"| PV["src/app/page.tsx (vitrine)"]
    V -->|"GET /eventos/id"| PE["src/app/eventos/[id]/page.tsx"]
    V -->|"POST form"| RC["src/app/eventos/[id]/comprar/route.ts"]
    V -->|"GET /meus-ingressos"| PM["src/app/meus-ingressos/page.tsx"]
    PE -->|"notFound()"| NF["src/app/eventos/[id]/not-found.tsx (Evento indisponível)"]
    PV --> CAT["src/server/storefront/catalog.ts"]
    PE --> CAT
    PE --> MSG["src/server/storefront/messages.ts"]
    PM --> MT["src/server/storefront/my-tickets.ts"]
    RC --> HTTP["src/server/storefront/http.ts (autorização e caminhos)"]
    RC --> BUY["src/server/storefront/purchase.ts"]
    CAT --> SEATS["src/server/seats.ts (F01)"]
    BUY -->|"channel web, e-mail e id da conta"| PT["@/server/purchase: purchaseTicket (F03)"]
    MT -->|"listUserTickets"| PT
    PT --> LOCK["withEventLock + countOccupiedSeats (F01)"]
    HTTP --> SESS["src/server/auth/session.ts (F01)"]
    PE --> GU["src/server/auth/guards.ts (F01)"]
    PM --> GU
    CAT --> DB[(PostgreSQL 16)]
    LOCK --> DB
    W["worker do gateway (F03)"] -->|"pending para confirmed ou declined"| DB
```

**Fluxo de uma compra pela vitrine:**
1. o participante abre `/eventos/{id}`; a página lê o evento publicado e as vagas (`countOccupiedSeats` + `computeAvailableSeats`) e decide o modo: esgotado, aviso de organizador ou formulário;
2. o formulário envia `POST /eventos/{id}/comprar` com `cardNumber`;
3. a rota autoriza pelo cookie da própria requisição: sem sessão válida → `303 /entrar?next=%2Feventos%2F{id}`; organizador → `303 /eventos/{id}?erro=apenas_participantes`;
4. participante → `purchaseTicket({ eventId, buyerEmail: user.email, cardNumber, channel: "web", userId: user.id })`, que valida o cartão, trava o evento, confere status e vagas e grava o ingresso `pending`;
5. sucesso → `303 /meus-ingressos?ok=compra`; erro esperado → `303 /eventos/{id}?erro=<código>`; erro inesperado (banco fora) → propaga (500);
6. o worker do F03 aplica a resposta do gateway; ao recarregar `/meus-ingressos`, o status novo aparece.

**Fluxo de exibição:** cada carregamento de `/`, `/eventos/{id}` e `/meus-ingressos` consulta o banco (`force-dynamic`, sem cache nem `loading.tsx`).

## 3. Decisões técnicas

| Decisão | Escolha | Alternativa considerada | Trade-off aceito |
|---|---|---|---|
| Onde vive a lógica | Módulo próprio `src/server/storefront/` (consultas, mensagens, autorização, mapeamento de erros); páginas e rota finas | Lógica dentro das páginas; reaproveitar `src/server/events/` | Testável sem servidor (padrão do AGENTS.md) e sem acoplamento com F02, F05 ou F06. Custo: a consulta "eventos à venda" fica duplicada com a da F05, de propósito |
| Vagas exibidas | Por evento, `countOccupiedSeats(prisma, id)` + `computeAvailableSeats(...)` do F01, fora da trava (só exibição) | `groupBy` por status numa consulta única; `getSeatSummary` | Mantém a regra R05 só em `seats.ts`. Custo: N+1 consultas na vitrine, aceitável sem paginação (fora de escopo) e com eventos pequenos. A decisão de venda continua sob a trava, no `purchaseTicket` |
| Autorização da compra | Helper próprio `authorizePurchase(req, eventId)` que lê o cookie da requisição (`getUserBySessionToken`): visitante → login com `next`; organizador → `?erro=apenas_participantes` | `authorizeRequest(req, "PARTICIPANT")` do F01, que responde 403 em texto puro ao organizador | Organizador forjando a compra recebe a mesma mensagem da página ("Compras disponíveis apenas para participantes") pelo padrão PRG, em vez de uma resposta crua. Sessão expirada é tratada como visitante (PRD) |
| Sinalização de erro na UI | `?erro=` com os códigos estáveis do F03 (`invalid_card`, `sold_out`, `event_not_available`) mais `apenas_participantes` e `falha_compra`; mensagens num catálogo único | Códigos próprios em português | Um mapeamento direto e verificável; o número do cartão nunca vai para a URL |
| Página de evento indisponível | `notFound()` com `src/app/eventos/[id]/not-found.tsx` mostrando "Evento indisponível" (HTTP 404), sem nenhum dado do evento | Página 200 com o aviso | Mesmo padrão do 404 da gestão do F02; um rascunho nunca vaza nome, data ou preço |
| Marcadores para verificação | Item da vitrine `<li data-evento="{id}" data-vagas="{n}">` e linha de "Meus ingressos" `<tr data-codigo="{código}" data-status="{status}">`, com cada texto renderizado como uma única string | Inspeção só por texto livre | O contrato consegue isolar o item de um evento ou a linha de um ingresso por `grep`/`sed` sem falso positivo. Textos como `` `Vagas disponíveis: ${n}` `` em template literal evitam os comentários `<!-- -->` que o React insere entre textos adjacentes |

**Premissas e decisões auto-aceitas** (Batch Mode, Auto-Accept Policy; revisar se necessário):
1. **Visitante vê o formulário.** A página do evento mostra o formulário também para visitantes; o envio cai na rota, que responde `303 /entrar?next=%2Feventos%2F{id}` sem criar ingresso. O login de participante com esse `next` volta para `/eventos/{id}` (comportamento existente do F01). *(Política: detalhe parcial do PRD → padrão de mercado.)*
2. **Cadastro não volta ao evento.** `/cadastro` redireciona para `/` (F01, não alterado). O retorno ao evento exigido pelo PRD (F04-CA02) é o do login.
3. **Organizador:** a página do evento troca o formulário por "Compras disponíveis apenas para participantes"; um POST forjado responde `303 /eventos/{id}?erro=apenas_participantes`, sem criar ingresso. Em "Meus ingressos", o organizador é levado a `/organizador` (comportamento de `requireParticipant` do F01) e o visitante a `/entrar?next=%2Fmeus-ingressos`.
4. **Precedência na página do evento:** vagas disponíveis = 0 → "Ingressos esgotados" para todos (inclusive organizador e visitante); senão, organizador → aviso; senão, formulário.
5. **Sem filtro por data:** a vitrine lista eventos publicados mesmo que a data de início já tenha passado, igual ao `purchaseTicket` (que só exige `PUBLISHED`) e ao PRD (que só fala em publicado e não cancelado).
6. **Ordem da vitrine:** `startsAt` crescente; empate por `createdAt` e depois `id`, crescentes. Ordem de "Meus ingressos": a de `listUserTickets` (`createdAt` decrescente, empate por `id`).
7. **Evento indisponível para todos:** rascunho, cancelado ou id inexistente em `/eventos/{id}` responde 404 "Evento indisponível" inclusive para o organizador dono (a pré-visualização é a página de gestão do F02).
8. **Cartão:** a rota repassa `cardNumber` ao `purchaseTicket` só com `trim()` das pontas; espaços internos e hífens continuam inválidos (regra estrita do F03). O campo não tem `required`, `pattern` nem `minLength`, para que a mensagem exata "O número do cartão deve ter 16 dígitos" venha sempre do servidor; tem `inputMode="numeric"` e `autoComplete="cc-number"`. O número nunca é ecoado na URL, gravado ou registrado em log.
9. **Mapeamento dos erros do `purchaseTicket`:**

   | Erro lançado | `?erro=` | Mensagem na página do evento |
   |---|---|---|
   | `invalid_card` | `invalid_card` | "O número do cartão deve ter 16 dígitos" |
   | `sold_out` | `sold_out` | "Ingressos esgotados" |
   | `event_not_available` | `event_not_available` | a página responde 404 "Evento indisponível" (o evento não está mais publicado) |
   | `ValidationError` com `code` `invalid_buyer_email` ou `invalid_channel` | `falha_compra` | "Não foi possível registrar a compra. Tente novamente." |
   | `DomainError` com `code` `ticket_code_exhausted` (`TicketCodeGenerationError`) | `falha_compra` | idem |
   | qualquer outro erro (ex.: banco indisponível) | — | propaga: 500, sem ingresso (a transação do F03 é desfeita) |

   `invalid_buyer_email` e `invalid_channel` não devem ocorrer (o e-mail vem da conta, validado no cadastro, e o canal é a constante `web`), mas ficam mapeados. Os três casos de `falha_compra` registram em log uma linha com o código do erro e o id do evento (sem o cartão).
10. **Dados da compra:** `buyerEmail` = e-mail da sessão (já normalizado no cadastro); `userId` = id da sessão; `channel` = `"web"`. Nenhum valor vem do formulário além de `cardNumber` (campos extras são ignorados).
11. **Compras repetidas:** o participante pode comprar mais de um ingresso do mesmo evento, um por compra (R06); não há proteção contra duplo clique além da trava do F03, que garante a lotação.
12. **Sucesso:** `303 /meus-ingressos?ok=compra`, que mostra "Compra registrada! Aguardando confirmação do pagamento." O novo ingresso aparece como "pendente" (primeira linha).
13. **`GET /eventos/{id}/comprar`** responde `303 /eventos/{id}` (evita 405 se alguém abrir a URL).
14. **Item esgotado na vitrine:** além de `Vagas disponíveis: 0`, o item mostra "Ingressos esgotados".
15. **"Meus ingressos" mostra todos os status** (`pending`, `confirmed`, `declined`, `cancelled`, `refunded`), sempre com o código; os rótulos ficam no catálogo do F04 (F06/F07 podem ter os seus).
16. **Testes:** reaproveitam, sem alterar, `tests/helpers/db.ts` (`resetDb`, fábricas), `tests/helpers/events.ts` (`formRequest`, `getRequest`, `sessionFor`, `BASE` em `0.0.0.0`) e `tests/helpers/async.ts` (`createSignal`). O worker é exercitado nos testes por `applyDueGatewayResponses(prisma, now)` com `now` no futuro (determinístico), importado só nos testes.
17. **Sem migração, sem variável de ambiente e sem dependência nova.**

## 4. Visão dos componentes

**Páginas e rota (`src/app`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/app/page.tsx` | Modificado | Vitrine pública | `force-dynamic`; `<h1>Eventos à venda</h1>`; lista de `listStorefrontEvents(prisma)` em `<ul>`; cada item `<li data-evento="{id}" data-vagas="{n}">` (sem `<li>` aninhado) com o link `<a href="/eventos/{id}">{nome}</a>` e os textos `Data: {formatDateTime}`, `Local: {local}`, `Preço: {formatBRL}`, `Vagas disponíveis: {n}` e, com 0 vagas, `Ingressos esgotados`; lista vazia → "Nenhum evento à venda no momento." |
| `src/app/eventos/[id]/page.tsx` | Novo | Página do evento | `force-dynamic`; `getStorefrontEvent` (nulo → `notFound()`); `getCurrentUser`; cabeçalho `<h1>{nome}</h1>` e os mesmos 4 textos da vitrine; faixa `role="alert"` com a mensagem de `?erro=` conhecido; seção de compra por `purchaseModeFor`: `Ingressos esgotados` / `Compras disponíveis apenas para participantes` / `<form method="post" action="/eventos/{id}/comprar">` com o rótulo "Número do cartão", `<input name="cardNumber">` e o botão "Comprar ingresso" |
| `src/app/eventos/[id]/not-found.tsx` | Novo | 404 do segmento | `<h1>Evento indisponível</h1>` e um link para a vitrine; nenhum dado do evento |
| `src/app/eventos/[id]/comprar/route.ts` | Novo | Compra (PRG) | `force-dynamic`; `POST`: `authorizePurchase` → `readForm` → `buyAsParticipant` → `redirect303` (fluxo da seção 2); `GET`: `303 /eventos/{id}`. Nunca usa `NextResponse.redirect` nem `req.url` |
| `src/app/meus-ingressos/page.tsx` | Novo | "Meus ingressos" | `force-dynamic`; `requireParticipant("/meus-ingressos")`; mensagem de `?ok=compra` com `role="status"`; tabela com cabeçalho Evento, Data, Status, Código e uma linha `<tr data-codigo="{código}" data-status="{status}">` por ingresso, com exatamente 4 células de texto simples: nome do evento, `formatDateTime(startsAt)`, rótulo em português e código; lista vazia → "Você ainda não tem ingressos." |

**Domínio da vitrine (`src/server/storefront`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/server/storefront/messages.ts` | Novo | Textos da vitrine | `TICKET_STATUS_LABELS: Record<TicketStatus, string>` = `pending: "pendente"`, `confirmed: "confirmado"`, `declined: "recusado"`, `cancelled: "cancelado"`, `refunded: "estornado"`; `SOLD_OUT_TEXT = "Ingressos esgotados"`; `ORGANIZER_NOTICE = "Compras disponíveis apenas para participantes"`; `EVENT_UNAVAILABLE_TEXT = "Evento indisponível"`; `PURCHASE_SUCCESS_MESSAGE = "Compra registrada! Aguardando confirmação do pagamento."`; `STOREFRONT_ERROR_MESSAGES` (tabela da premissa 9) e `storefrontErrorMessage(code)` → mensagem ou `null` |
| `src/server/storefront/catalog.ts` | Novo | Consultas da vitrine | `listStorefrontEvents(db)` → `StorefrontEvent[]` (só `PUBLISHED`, ordem da premissa 6); `getStorefrontEvent(db, id)` → `StorefrontEvent \| null` (nulo se inexistente ou não `PUBLISHED`); `purchaseModeFor({ availableSeats, role })` → `"sold_out" \| "organizer" \| "form"` (premissa 4). Vagas sempre por `countOccupiedSeats` + `computeAvailableSeats` |
| `src/server/storefront/my-tickets.ts` | Novo | "Meus ingressos" | `listMyTickets(db, userId)` → `MyTicketRow[]` a partir de `listUserTickets` do F03, com `statusLabel` |
| `src/server/storefront/http.ts` | Novo | Caminhos e autorização | `storefrontEventPath(id)` = `/eventos/${encodeURIComponent(id)}`; `authorizePurchase(req, eventId)` → `{ user }` ou `{ response }` (visitante ou sessão expirada: `303 /entrar?next=…`; organizador: `303 {evento}?erro=apenas_participantes`) |
| `src/server/storefront/purchase.ts` | Novo | Compra pela vitrine | `buyAsParticipant(user, eventId, cardNumber)` chama `purchaseTicket({ eventId, buyerEmail: user.email, cardNumber, channel: "web", userId: user.id })` (canal como literal); `storefrontErrorCode(err)` → `"invalid_card" \| "sold_out" \| "event_not_available" \| "falha_compra" \| null` (premissa 9; `null` = relançar); `purchaseRedirect(eventId, err)` monta o `redirect303` ou relança |

**Banco:** nenhuma migração.

## 5. Contratos de interface

### 5.1 `POST /eventos/{id}/comprar`

- **Autenticação:** cookie de sessão `catraca_session` de um **participante**.
- **Corpo:** formulário (`application/x-www-form-urlencoded` ou `multipart/form-data`), enviado pelo formulário nativo da página do evento.

| Campo | Tipo | Obrigatório | Validação | Descrição |
|---|---|---|---|---|
| `cardNumber` | `string` | Sim | `trim()` e exatamente 16 dígitos (regra do F03); senão `invalid_card` | Número do cartão; só o final decide o gateway simulado |

Qualquer outro campo (ex.: `buyerEmail`, `userId`, `channel`) é ignorado.

**Exemplo de requisição:**
```
POST /eventos/evt_8f2kq3m7x2ab/comprar
Cookie: catraca_session=…
Content-Type: application/x-www-form-urlencoded

cardNumber=4000000000000001
```

**Respostas (todas `303`, com `Location` relativo e corpo vazio):**

| Situação | `Location` | Efeito |
|---|---|---|
| Participante, compra aceita | `/meus-ingressos?ok=compra` | ingresso `pending`, canal `web`, e-mail e id da conta, preço vigente |
| Sem sessão ou sessão expirada | `/entrar?next=%2Feventos%2F{id}` | nenhum ingresso |
| Organizador | `/eventos/{id}?erro=apenas_participantes` | nenhum ingresso |
| `invalid_card` | `/eventos/{id}?erro=invalid_card` | nenhum ingresso |
| `sold_out` | `/eventos/{id}?erro=sold_out` | nenhum ingresso |
| `event_not_available` (rascunho, cancelado, inexistente) | `/eventos/{id}?erro=event_not_available` | nenhum ingresso |
| `invalid_buyer_email`, `invalid_channel`, `ticket_code_exhausted` | `/eventos/{id}?erro=falha_compra` | nenhum ingresso; log com o código |

O `{id}` do `Location` passa por `encodeURIComponent`. `GET /eventos/{id}/comprar` → `303 /eventos/{id}`.

**Exemplo de resposta:**
```
HTTP/1.1 303 See Other
Location: /meus-ingressos?ok=compra
```

### 5.2 Páginas

| Página | Quem | Status | Conteúdo verificável |
|---|---|---|---|
| `GET /` | todos | 200 | `Eventos à venda`; um `<li data-evento data-vagas>` por evento `PUBLISHED`, na ordem da premissa 6; `Data: DD/MM/AAAA HH:MM`, `Local: …`, `Preço: R$ 1.234,56`, `Vagas disponíveis: N`; `Ingressos esgotados` com N = 0; lista vazia → `Nenhum evento à venda no momento.` |
| `GET /eventos/{id}` (publicado) | todos | 200 | nome, os 4 textos, faixa de `?erro=` e a seção de compra (formulário, `Ingressos esgotados` ou `Compras disponíveis apenas para participantes`) |
| `GET /eventos/{id}` (rascunho, cancelado ou inexistente) | todos | 404 | `Evento indisponível`, sem nome, data, local, preço ou formulário |
| `GET /meus-ingressos` | participante | 200 | `Meus ingressos`; `?ok=compra` → `Compra registrada! Aguardando confirmação do pagamento.`; linhas `<tr data-codigo data-status>` (evento, data, rótulo, código) do mais recente para o mais antigo; vazia → `Você ainda não tem ingressos.` |
| `GET /meus-ingressos` | visitante | 307 | `Location: /entrar?next=%2Fmeus-ingressos` |
| `GET /meus-ingressos` | organizador | 307 | `Location: /organizador` |

Exemplo de item da vitrine e de linha de "Meus ingressos" (HTML renderizado, formatação ilustrativa):
```html
<li data-evento="evt_8f2kq3m7x2ab" data-vagas="2"><a href="/eventos/evt_8f2kq3m7x2ab">Show F04 Vitrine</a>
  <span>Data: 05/12/2030 21:00</span><span>Local: Bar da Vitrine</span><span>Preço: R$ 100,00</span><span>Vagas disponíveis: 2</span></li>

<tr data-codigo="K7M2Q9XP" data-status="pending"><td>Show F04 Vitrine</td><td>05/12/2030 21:00</td><td>pendente</td><td>K7M2Q9XP</td></tr>
```

### 5.3 Interface TypeScript do módulo `src/server/storefront`

`StorefrontEvent`:

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | `string` | `evt_…` |
| `name` | `string` | Nome (F02) |
| `startsAt` | `Date` | Início (F02) |
| `venue` | `string` | Local (F02) |
| `priceCents` | `number` | Preço vigente em centavos (F02) |
| `capacity` | `number` | Lotação (F02) |
| `availableSeats` | `number` | `computeAvailableSeats` do F01 no momento da leitura |

`MyTicketRow`: `{ id, code, status: TicketStatus, statusLabel, createdAt, event: { id, name, startsAt, venue } }`.

| Função | Retorno | Observação |
|---|---|---|
| `listStorefrontEvents(db)` | `Promise<StorefrontEvent[]>` | só `PUBLISHED`; ordem `startsAt`, `createdAt`, `id` |
| `getStorefrontEvent(db, id)` | `Promise<StorefrontEvent \| null>` | `null` para inexistente, `DRAFT` ou `CANCELLED` |
| `purchaseModeFor({ availableSeats, role })` | `"sold_out" \| "organizer" \| "form"` | `role` = `UserRole \| null` (visitante) |
| `listMyTickets(db, userId)` | `Promise<MyTicketRow[]>` | ordem de `listUserTickets` |
| `authorizePurchase(req, eventId)` | `Promise<{ user: SessionUser } \| { response: NextResponse }>` | lê o cookie da requisição |
| `buyAsParticipant(user, eventId, cardNumber)` | `Promise<PurchasedTicket>` | canal `web`; propaga os erros do F03 |
| `storefrontErrorCode(err)` | código de `?erro=` ou `null` | premissa 9 |
| `storefrontErrorMessage(code)` | `string \| null` | catálogo; código desconhecido → `null` |

## 6. Modelo de dados

Sem migração e sem escrita direta: o único ponto de escrita é o `purchaseTicket` do F03.

**Leituras do F04**

| Consulta | Tabela | Filtro e ordem | Índice usado |
|---|---|---|---|
| Eventos à venda | `events` | `status = 'PUBLISHED'`, `ORDER BY starts_at, created_at, id` | `events_status_starts_at_idx` |
| Evento da vitrine | `events` | `id = $1 AND status = 'PUBLISHED'` | chave primária |
| Vagas ocupadas (por evento) | `tickets` | `countOccupiedSeats` do F01 (`event_id`, `status IN (pending, confirmed)`) | `tickets_event_id_status_idx` |
| Meus ingressos | `tickets` + `events` | `listUserTickets` do F03 (`user_id = $1`, `created_at DESC, id DESC`) | `tickets_user_id_created_at_idx` |

**Colunas gravadas pelo `purchaseTicket` numa compra da vitrine:** `channel = 'web'`, `buyer_email` = e-mail da conta, `user_id` = id do participante, `status = 'pending'`, `price_paid_cents` = preço vigente; as demais conforme a spec do F03.

## 7. Estratégia de testes

Os testes rodam em `./scripts/gates.sh` (em worktree paralela, `GATES_PROJECT=catraca-test-f04 ./scripts/gates.sh`), com PostgreSQL real e `GATEWAY_DELAY_SCALE=0.01`. Integração usa `resetDb` e as fábricas de `tests/helpers/db.ts`, os helpers de requisição de `tests/helpers/events.ts` e, na concorrência, `createSignal` de `tests/helpers/async.ts` (sem `sleep` curto como sincronização). As páginas (React Server Components) são verificadas no contrato por `curl`; a lógica delas está no módulo `storefront`, coberto aqui.

| Arquivo | Tipo | Alvo |
|---|---|---|
| `tests/unit/storefront-messages.test.ts` | Unitário | `messages.ts`, `purchaseModeFor`, `storefrontErrorCode`, `storefrontEventPath` |
| `tests/integration/storefront.catalog.test.ts` | Integração | `listStorefrontEvents`, `getStorefrontEvent`, `listMyTickets` |
| `tests/integration/storefront.routes.test.ts` | Integração | `POST`/`GET /eventos/{id}/comprar` |
| `tests/integration/storefront.flow.test.ts` | Integração | fluxos cross-feature (cadastro → compra → worker → "Meus ingressos"; `sold_out` por pendente de parceiro; corrida) |

**Funções de teste**

| Teste | Descrição | Asserções |
|---|---|---|
| `messages: rótulos de status` | os 5 `TicketStatus` | `pendente`, `confirmado`, `recusado`, `cancelado`, `estornado`; nenhum status sem rótulo |
| `messages: textos exatos` | catálogo | `Ingressos esgotados`, `Evento indisponível`, `Compras disponíveis apenas para participantes`, `Compra registrada! Aguardando confirmação do pagamento.`, `O número do cartão deve ter 16 dígitos`; código desconhecido → `null` |
| `modo de compra: precedência` | `availableSeats` 0 e > 0 × papel `null`, `PARTICIPANT`, `ORGANIZER` | 0 → `sold_out` para os três; > 0 → `organizer` só para organizador, `form` para visitante e participante |
| `erros: mapeamento` | `InvalidCardError`, `SoldOutError`, `EventNotAvailableError`, `ValidationError({…}, "invalid_buyer_email")`, `ValidationError({…}, "invalid_channel")`, `DomainError("ticket_code_exhausted", …)`, `Error` genérico | `invalid_card`, `sold_out`, `event_not_available`, `falha_compra` ×3, `null` |
| `caminho do evento` | id com caracteres especiais | `encodeURIComponent` aplicado; sempre começa com `/eventos/` |
| `catálogo: só publicados (CA01, CF-04)` | eventos `DRAFT`, `PUBLISHED` e `CANCELLED` | só o publicado é listado; `getStorefrontEvent` devolve `null` para rascunho, cancelado e id inexistente |
| `catálogo: rascunho aparece depois de publicado (CF-04)` | evento `DRAFT` muda para `PUBLISHED` | ausente antes, presente depois, com nome, início, local e preço iguais aos da linha |
| `catálogo: ordem por data` | 3 eventos com datas fora de ordem e um empate | ordem `startsAt`, depois `createdAt`/`id` |
| `catálogo: vagas pela regra do F01 (CA01)` | lotação 5 com ingressos `pending`, `confirmed`, `declined`, `cancelled` e `refunded` (`makeTicket`) | `availableSeats = 3` (só pendente e confirmado ocupam), igual a `getSeatSummary(...).available` |
| `meus ingressos: só do participante e mais recente primeiro (CA07)` | dois participantes com ingressos em dois eventos | cada um vê só os seus, em `createdAt` decrescente, com `statusLabel` e dados do evento |
| `rota: visitante vai para o login (CA02)` | `POST` sem cookie e com cookie de sessão inexistente | `303`, `Location` = `/entrar?next=%2Feventos%2F{id}`; 0 ingressos |
| `rota: organizador não compra` | sessão de organizador | `303 /eventos/{id}?erro=apenas_participantes`; 0 ingressos |
| `rota: compra aceita (CA03)` | participante, evento publicado de 10000 centavos, cartão `4000000000000001` | `303 /meus-ingressos?ok=compra`; 1 ingresso `pending`, `channel = web`, `userId` e `buyerEmail` da conta, `pricePaidCents = 10000`; campos forjados (`buyerEmail`, `channel`, `userId`) ignorados |
| `rota: Location relativo` | requisição com `req.url` em `http://0.0.0.0:3000` (`BASE`) | nenhum `Location` contém `0.0.0.0` nem `http` |
| `rota: cartão inválido (CA06)` | 15 e 17 dígitos, letras, hífens, vazio, campo ausente | `303 /eventos/{id}?erro=invalid_card`; `Location` sem o número; 0 ingressos |
| `rota: esgotado (CA05)` | lotação 1 com um pendente | `303 /eventos/{id}?erro=sold_out`; continua 1 ingresso |
| `rota: evento indisponível` | rascunho, cancelado, inexistente | `303 /eventos/{id}?erro=event_not_available`; 0 ingressos |
| `rota: falha inesperada do domínio` | participante cuja conta tem e-mail vazio (fábrica `makeUser({ email: "" })`) | `303 /eventos/{id}?erro=falha_compra`; 0 ingressos |
| `rota: GET volta ao evento` | `GET /eventos/{id}/comprar` | `303 /eventos/{id}` |
| `fluxo: cadastro, compra e confirmação (CF-05, CF-19)` | `registerParticipant` (F01) → sessão → `POST` com `4000000000000001` → `applyDueGatewayResponses(prisma, agora + 60 s)` | antes do worker, `listMyTickets` mostra `pending`/"pendente"; depois, `confirmed`/"confirmado" com o mesmo código; outro participante não vê o ingresso |
| `fluxo: recusa (CA04)` | compra com `4000000000000002` e o worker aplicado | `declined`/"recusado"; `availableSeats` volta a subir |
| `fluxo: sold_out por pendente de parceiro (CF-06)` | lotação 1; `purchaseTicket` canal `partner` deixa um `pending`; participante tenta pela rota | `303 …?erro=sold_out`; `getStorefrontEvent(...).availableSeats = 0` e `purchaseModeFor` → `sold_out` |
| `fluxo: corrida pela última vaga (CA05)` | lotação 1; dois participantes com `POST` presos atrás de um `createSignal` e liberados juntos | exatamente um `303 /meus-ingressos?ok=compra` e um `303 …?erro=sold_out`; 1 ingresso no banco |
| `fluxo: status atual após cancelamento (CF-16, lado provedor)` | ingresso confirmado e outro pendente; evento e ingressos mudados por SQL para `CANCELLED`/`refunded`/`cancelled` | o evento sai de `listStorefrontEvents`; `getStorefrontEvent` → `null`; `listMyTickets` mostra "estornado" e "cancelado" |

**Rastreabilidade com o PRD:**
- **Testes de aceite:**
  - F04-CA01: `catálogo: só publicados`, `catálogo: vagas pela regra do F01`, `catálogo: ordem por data`
  - F04-CA02: `rota: visitante vai para o login`
  - F04-CA03: `rota: compra aceita`, `fluxo: cadastro, compra e confirmação`
  - F04-CA04: `fluxo: recusa`
  - F04-CA05: `rota: esgotado`, `modo de compra: precedência`, `fluxo: corrida pela última vaga`
  - F04-CA06: `rota: cartão inválido`
  - F04-CA07: `meus ingressos: só do participante…`, `fluxo: cadastro, compra e confirmação`
- **Integração (critérios cross-feature):**
  - CF-04 (F02 → F04), **verificação completa no contrato do F04:** `catálogo: só publicados`, `catálogo: rascunho aparece depois de publicado`; no ambiente real, o evento é criado e publicado pelas rotas do F02.
  - CF-05 (F03 → F04), **verificação completa no contrato do F04:** `rota: compra aceita`, `fluxo: cadastro, compra e confirmação`; no ambiente real, confirmação pelo worker em até 5 s.
  - CF-06 (F03 → F04), **verificação completa no contrato do F04:** `fluxo: sold_out por pendente de parceiro`, `fluxo: corrida pela última vaga`; no ambiente real, pendente de parceiro criado por `scripts/compra.ts`.
  - CF-19 (F01 → F04), **verificação completa no contrato do F04:** `fluxo: cadastro, compra e confirmação`, `rota: visitante vai para o login`; no ambiente real, conta criada por `/api/auth/register`.
  - CF-16 (F04 → F07), **lado provedor:** `fluxo: status atual após cancelamento`. Verificação completa (cancelamento real) no contrato do F07.
