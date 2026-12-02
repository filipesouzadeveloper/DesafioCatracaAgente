# Spec técnica — F07. Cancelamento de evento

**Complexidade:** média (um módulo de domínio com uma transação crítica, uma rota de mutação, uma seção de página e várias integrações a verificar; nenhuma migração, nenhuma dependência nova).

## 1. Visão técnica

**O quê.** Preencher a área reservada "Cancelamento" da página de gestão `/organizador/eventos/{id}` (F02) com o cancelamento irreversível de um evento **publicado**:
- **Confirmação na própria página, sem JavaScript:** o botão "Cancelar evento" é um formulário `GET` que recarrega a gestão com `?cancelar=confirmar`; a seção então mostra "Esta ação é irreversível. Confirmar cancelamento?" e um formulário `POST /organizador/eventos/{id}/cancelar` com o botão "Confirmar cancelamento". Nada muda no banco antes do `POST`.
- **Transação única (R11):** o serviço `cancelEvent` roda dentro de `withEventLock`: confere dono e status, muda os ingressos com **um único `UPDATE`** (`confirmed` → `refunded`, `pending` → `cancelled`) e marca o evento como `CANCELLED` com `cancelled_at`. Tudo síncrono; a resposta só sai depois do commit.
- **Resultado por PRG:** `303` com `Location` relativo `/organizador/eventos/{id}?cancelamento=ok|rascunho|ja_cancelado`; a seção mostra a mensagem correspondente. O topo da página (F02) já mostra "Status: Cancelado" e já esconde a edição e o "Publicar" quando o evento está cancelado.

**Por quê.** É a feature que fecha a falha relatada no brief ("Evento cancelado continuava deixando gente entrar, o painel somava estorno como receita", "uma resposta atrasada do gateway reativou um ingresso"). Todas as outras features já leem o status do evento e do ingresso a cada requisição (vitrine, API, compra, check-in, painel, worker); o F07 só precisa produzir o estado final certo, de uma vez, sem janela em que um ingresso fique `confirmed` ou `pending` num evento cancelado.

**Escopo.**

*Incluído (o PRD não separa Core e Full Scope para F07: escopo completo):*
- **Domínio** (`src/server/cancellation/`): erros, mensagens e leitura segura da query, serviço `cancelEvent` com a transação única e repetição em caso de deadlock.
- **Rota PRG** `src/app/organizador/eventos/[id]/cancelar/route.ts` (`POST` cancela; `GET` só redireciona o dono para a gestão).
- **Seção** `_secoes/CancelamentoSection.tsx`, substituindo o conteúdo provisório da F02.
- **Testes** unitários e de integração, inclusive a janela com o worker (determinística), a concorrência com compras, o rollback e as integrações CF-14 a CF-18.

*Contratos de entrada (Consome, do PRD):*
- **F02:** página de gestão restrita ao dono com a área reservada `_secoes/CancelamentoSection.tsx` (`SectionProps = { event, searchParams }`); `authorizeOwnedEventRequest`, `eventManagePath` (`src/server/events/guards.ts`); `eventNotFoundResponse` (`src/server/events/http.ts`); status do evento; regra de bloqueio de edição e publicação de evento cancelado (`EventCancelledError`, "Evento cancelado não pode ser editado"), já aplicada por `updateEvent`/`publishEvent` e pela página.
- **F03:** ingressos do evento com status; regra do worker de só alterar `pending` (`applyDueGatewayResponses`: `UPDATE … WHERE status = 'pending'`); `purchaseTicket` devolvendo `event_not_available` para evento não publicado.
- **F04:** vitrine e `/eventos/{id}` filtradas por `PUBLISHED`; "Meus ingressos" com o rótulo do status atual ("estornado", "cancelado").
- **F05:** listagem e compra da API filtradas por `PUBLISHED` (`404 event_not_available`); `GET /api/partner/tickets/{id}` com `status` e `checkedIn`.
- **F06:** check-in que responde "Evento cancelado" para código do evento cancelado; painel que conta só `confirmed` na receita e `refunded` em Estornados, com vagas por `seats.ts` (0 em cancelado).
- **F01:** `withEventLock` (`src/server/event-lock.ts`), `EventNotFoundError`/`DomainError` (`src/server/errors.ts`), `redirect303`/`withQuery` (`src/server/http.ts`), `authorizeRequest`, `prisma`.

*Contratos de saída (Provê, do PRD):* nenhum. F07 é a última feature do grafo.

*Fora do F07:*
- reabrir, republicar ou editar evento cancelado (irreversível por regra do PRD);
- reembolso real no gateway (o estorno é só o status `refunded`);
- notificação aos compradores.

### Arquivos fora da pasta da feature

A pasta da feature é `src/server/cancellation/**`, `src/app/organizador/eventos/[id]/cancelar/**`, `tests/unit/cancellation-*.test.ts`, `tests/integration/cancellation.*.test.ts` e `docs/features/F07-cancelamento/**`. F07 cria ou altera **só estes** arquivos fora dela:

| Arquivo | Operação | Justificativa |
|---|---|---|
| `src/app/organizador/eventos/[id]/_secoes/CancelamentoSection.tsx` | Modificado | Área reservada pela F02 **para a F07** (o próprio arquivo diz "F07 substitui o conteúdo deste arquivo"). Mantém a assinatura `({ event, searchParams }: SectionProps)` e o `<section id="cancelamento">` com o título "Cancelamento" |
| `project-state.json` | Modificado (processo) | O AGENTS.md exige atualizar o estado a cada mudança de status. F07 altera **somente a chave `features.F07`** |

**Não são tocados:**
- `src/app/organizador/eventos/[id]/page.tsx` (já renderiza a seção com `event` e a query inteira, já mostra "Status: Cancelado" e já esconde edição e "Publicar" em evento cancelado), `_secoes/types.ts`, `CheckinSection.tsx`, `PainelSection.tsx`;
- `src/server/events/**` (a regra "Evento cancelado não pode ser editado" já existe), `src/server/purchase/**`, `src/server/gateway/**`, `src/server/storefront/**`, `src/server/partner/**`, `src/server/checkin/**`, `src/server/dashboard/**`, `src/server/auth/**`, `src/server/errors.ts`, `src/server/seats.ts`, `src/server/event-lock.ts`, `worker/**`;
- `src/app/api/**`, `src/app/page.tsx`, `src/app/eventos/**`, `src/app/meus-ingressos/**`, `src/app/layout.tsx`;
- `docker-compose*.yml`, `Dockerfile`, `package*.json`, `prisma/**` (o schema do F01 já tem `events.cancelled_at` e os status `cancelled`/`refunded`), `scripts/**`;
- `tests/helpers/**` (só importados);
- `AGENTS.md`, `README.md`.

## 2. Impacto na arquitetura

```mermaid
graph TD
    U[Navegador do organizador] -->|"GET /organizador/eventos/{id}?cancelar=confirmar"| PG["page.tsx (F02, inalterada)"]
    PG --> CS["_secoes/CancelamentoSection.tsx"]
    CS --> MSG["src/server/cancellation/messages.ts"]
    U -->|"POST (Confirmar cancelamento)"| RT["src/app/organizador/eventos/[id]/cancelar/route.ts"]
    RT -->|"authorizeRequest (F01)"| AUTH["src/server/auth/guards.ts"]
    RT --> SV["src/server/cancellation/service.ts (cancelEvent)"]
    SV -->|"withEventLock (F01)"| LOCK["SELECT ... FOR UPDATE em events"]
    SV -->|"UPDATE único: confirmed para refunded, pending para cancelled"| DB[("PostgreSQL: events, tickets")]
    SV -->|"events.status = CANCELLED, cancelled_at"| DB
    RT -->|"303 ?cancelamento=ok"| U
    W["worker do gateway (F03)"] -->|"UPDATE ... WHERE status = 'pending'"| DB
    P["purchaseTicket (F03), mesma trava"] --> LOCK
    VIT["vitrine F04 / API F05 / check-in e painel F06"] -->|"leem status a cada requisição"| DB
```

**Fluxo da página (dono):**
- evento `PUBLISHED`, sem `?cancelar`: formulário `GET` com `cancelar=confirmar` e o botão "Cancelar evento";
- evento `PUBLISHED` com `?cancelar=confirmar`: "Esta ação é irreversível. Confirmar cancelamento?", formulário `POST …/cancelar` com o botão "Confirmar cancelamento" e o link "Voltar";
- evento `DRAFT`: sem botão; o texto "O cancelamento fica disponível depois que o evento for publicado.";
- evento `CANCELLED`: "Este evento foi cancelado." (sem botão);
- em qualquer status, um `?cancelamento=<resultado>` conhecido mostra a faixa de resultado antes do conteúdo acima.

**Fluxo do cancelamento (PRG):** `POST /organizador/eventos/{id}/cancelar` → `authorizeRequest(req, "ORGANIZER", gestão)` (visitante → `303 /entrar?next=<gestão>`; participante → `403`) → `cancelEvent(ownerId, eventId)`, que tenta até **3 vezes** a transação abaixo (só repete em deadlock ou falha de serialização):
1. `withEventLock(eventId)`: trava a linha do evento (`SELECT … FOR UPDATE`); inexistente → `EventNotFoundError`;
2. dono diferente → `EventNotFoundError` (a rota responde 404 "Evento não encontrado");
3. `CANCELLED` → `EventAlreadyCancelledError` ("Este evento já foi cancelado"), sem escrita;
4. `DRAFT` → `EventNotPublishedError` ("Apenas eventos publicados podem ser cancelados"), sem escrita;
5. **um único** `UPDATE tickets` que muda `confirmed` → `refunded` e `pending` → `cancelled` (seção 6), devolvendo os status novos para a contagem;
6. `UPDATE events SET status = 'CANCELLED', cancelled_at = agora`;
7. commit → `{ refunded, cancelled }`.

→ `redirect303(withQuery(gestão, { cancelamento: "ok" }))`; erros de domínio → `…?cancelamento=rascunho` ou `…?cancelamento=ja_cancelado`; `EventNotFoundError` → `eventNotFoundResponse()`.

**Por que um único `UPDATE` (correção obrigatória).** O worker do F03 confirma ingressos **sem** a trava do evento. Com dois comandos ("estornar confirmados" e depois "cancelar pendentes"), em READ COMMITTED existe uma janela:
1. o cancelamento executa o primeiro `UPDATE` (estorna os `confirmed`);
2. o worker confirma um ingresso `pending` e faz commit;
3. o cancelamento executa o segundo `UPDATE … WHERE status = 'pending'`: o ingresso agora é `confirmed` e fica de fora.

Resultado: um ingresso `confirmed` num evento cancelado, sem estorno (exatamente a classe de bug que derrubou a primeira tentativa do desafio). Com **um** comando (`WHERE event_id = $1 AND status IN ('pending','confirmed')`, `SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END`), se o worker tiver a linha travada, o Postgres espera o commit dele, relê a versão nova (`confirmed`), reavalia o `WHERE` (continua casando) e recalcula o `CASE` (dá `refunded`). Se o cancelamento travar a linha primeiro, o `UPDATE` do worker espera e, depois do commit, não casa mais com `status = 'pending'` (R11). Um só comando também deixa uma única fonte possível de deadlock com o worker.

**Por que a compra não cria ingresso depois do cancelamento.** `purchaseTicket` usa a mesma `withEventLock` e confere `PUBLISHED` dentro dela: uma compra que chega durante o cancelamento espera a trava e, depois do commit, vê `CANCELLED` e devolve `event_not_available`; uma compra que pegou a trava antes termina primeiro, e o ingresso `pending` dela é cancelado pelo `UPDATE` do cancelamento. Em nenhum caso sobra `pending` ou `confirmed` depois do commit do cancelamento (F07-CA05).

## 3. Decisões técnicas

| Decisão | Escolha | Alternativa considerada | Trade-off aceito |
|---|---|---|---|
| Atualização dos ingressos | **Um único** `UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded'::ticket_status ELSE 'cancelled'::ticket_status END, updated_at = now() WHERE event_id = $1 AND status IN ('pending','confirmed') RETURNING status::text` via `tx.$queryRaw`, no mesmo estilo do worker | Dois `updateMany` (um por status) | SQL cru numa linha (tipado pelo `RETURNING`). Elimina a janela com o worker descrita na seção 2 |
| Ordem dentro da transação | Ingressos primeiro, evento depois | Evento primeiro | Indiferente para a atomicidade (é tudo uma transação), mas permite provar o rollback com um trigger que falha no `UPDATE` do evento, depois que os ingressos já mudaram |
| Trava | `withEventLock` (F01) | `UPDATE events … WHERE status = 'PUBLISHED'` sem trava | É a regra do AGENTS.md para operações que decidem com base em vagas/status; serializa com `purchaseTicket` e com a edição de lotação |
| Deadlock com o worker | `cancelEvent` repete a transação inteira até 3 vezes quando o erro é de deadlock (`40P01`) ou serialização (`40001`, Prisma `P2034`); outros erros sobem na primeira | Não repetir | Raríssimo (o worker e o cancelamento podem travar as mesmas linhas em ordem diferente), mas sem repetição o organizador veria um 500. O worker já tem `try/catch` no laço e repete no ciclo seguinte se for a vítima |
| Confirmação | `GET ?cancelar=confirmar` mostra a confirmação; só o `POST` cancela | `<details>` nativo; `POST` em duas etapas | Sem JavaScript, testável por `curl`, nada muda no banco antes do `POST`. Um `POST` forjado sem passar pela confirmação cancela (a sessão de organizador dono é a proteção, como nas outras mutações do projeto) |
| Módulo | `src/server/cancellation/` próprio | Estender `src/server/events/` | Não altera arquivos da F02 já avaliados; mesmo padrão do `src/server/checkin/` da F06 |
| Parâmetro de query do resultado | `cancelamento` (`ok`, `rascunho`, `ja_cancelado`) | `ok`/`erro` da F02 | Não colide com `ok`, `erro`, `ocupadas`, os campos ecoados (F02), `checkin` (F06) nem `cancelar` (etapa de confirmação) |
| Autorização na rota | `authorizeRequest(req, "ORGANIZER", gestão)` e dono conferido **dentro da trava** pelo serviço (como `publishEvent` da F02) | `authorizeOwnedEventRequest` antes do serviço | Uma consulta a menos; o dono é conferido na mesma transação que decide, e evento de outro organizador responde 404 sem nenhuma escrita |
| Contagens devolvidas | `{ refunded, cancelled }` a partir do `RETURNING` | Recontar depois | Usadas nos testes e no log de auditoria |
| Prova do rollback | Teste de integração cria um trigger temporário que lança erro no `UPDATE` do evento para `CANCELLED`; remove no `finally` | Gancho de teste no serviço | Nenhum código só de teste na assinatura de produção |
| Prova da janela com o worker | Teste determinístico com uma transação que roda `applyDueGatewayResponses(tx, …)` do worker e segura a linha do ingresso até o `UPDATE` do cancelamento aparecer bloqueado em `pg_stat_activity` | Só o teste probabilístico de rajada | Prova exatamente a janela da seção 2 (um teste com dois `UPDATE`s reprovaria) |
| Marcação HTML verificável | Resultado em `<p data-cancelamento-resultado="<código>">`; confirmação em `<p role="alert" data-cancelamento-confirmacao="">` | Só texto | Atributos estáveis para o contrato (contagem da tag, não da string solta, por causa do payload RSC) |

**Premissas** (o PRD não responde; revisáveis):
1. **Textos exatos:** botão "Cancelar evento"; confirmação "Esta ação é irreversível. Confirmar cancelamento?"; botão "Confirmar cancelamento"; link "Voltar"; sucesso "Evento cancelado. Ingressos confirmados foram estornados e pendentes foram cancelados."; rascunho "Apenas eventos publicados podem ser cancelados"; já cancelado "Este evento já foi cancelado"; texto em rascunho "O cancelamento fica disponível depois que o evento for publicado."; texto em cancelado "Este evento foi cancelado.".
2. **Faixas:** `ok` usa `role="status"`; `rascunho` e `ja_cancelado` usam `role="alert"`. Códigos desconhecidos em `?cancelamento=` são ignorados.
3. **`?cancelar=confirmar` fora de `PUBLISHED`:** ignorado (a seção mostra o texto do status atual).
4. **Ingressos `declined`, já `cancelled` ou já `refunded`:** não são tocados. `checked_in` e `checked_in_at` também não (um ingresso estornado continua com o registro do check-in feito antes; o painel não o conta em Check-ins porque só conta `confirmed`).
5. **`cancelled_at`:** instante do servidor no commit; `updated_at` do evento pelo `@updatedAt` do Prisma; `updated_at` dos ingressos por `now()` no `UPDATE` (como o worker).
6. **GET na rota de cancelamento:** como as rotas irmãs da F02, o dono é redirecionado (303) para a gestão; visitante, participante e outro organizador recebem login, 403 e 404.
7. **Log:** sucesso registra uma linha `[cancelamento] evento <id> cancelado: <n> estornados, <m> cancelados`; nenhum dado de comprador no log.
8. **Erro inesperado** (banco fora, 3 tentativas esgotadas): não é tratado; a rota responde 500 e a transação é desfeita.
9. **Sem migração e sem dependência nova.**

## 4. Visão dos componentes

**Backend (`src/server/cancellation/`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/server/cancellation/errors.ts` | Novo | Erros de domínio | `EventNotPublishedError` (código `rascunho`) e `EventAlreadyCancelledError` (código `ja_cancelado`), ambos `DomainError` com as mensagens exatas |
| `src/server/cancellation/messages.ts` | Novo | Catálogo (puro) | `CANCELLATION_RESULTS` (`ok`, `rascunho`, `ja_cancelado`) e o tipo `CancellationResult`; `CANCELLATION_MESSAGES`; `CANCELLATION_TEXTS` (botões, confirmação, textos por status); `cancellationResultFromQuery(value)` (primeiro valor; desconhecido → `null`); `isConfirmStep(value)` (`"confirmar"`) |
| `src/server/cancellation/service.ts` | Novo | Caso de uso | `cancelEvent(ownerId, eventId): Promise<{ refunded: number; cancelled: number }>` com o fluxo da seção 2; `isRetryableTransactionError(err): boolean` (deadlock/serialização); `MAX_CANCEL_ATTEMPTS = 3` |
| `src/server/cancellation/index.ts` | Novo | Interface pública | Reexporta o serviço, os erros e o catálogo |

**Frontend e rota (`src/app/organizador/eventos/[id]/`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/app/organizador/eventos/[id]/cancelar/route.ts` | Novo | Rota PRG | `export const dynamic = "force-dynamic"`; `POST`: `authorizeRequest` → `cancelEvent` → `redirect303(withQuery(gestão, { cancelamento }))`; `EventNotFoundError` → `eventNotFoundResponse()`; `GET`: `authorizeOwnedEventRequest` → 303 para a gestão |
| `src/app/organizador/eventos/[id]/_secoes/CancelamentoSection.tsx` | Modificado | Área de cancelamento | `<section id="cancelamento">` com `<h2>Cancelamento</h2>`, a faixa de resultado e o conteúdo por status (seção 5.3) |

**Banco:** nenhuma migração. Colunas usadas: `events.status`, `events.cancelled_at`, `events.owner_id`; `tickets.event_id`, `tickets.status`, `tickets.updated_at`.

**Outros:** `project-state.json` (só a chave `F07`, processo).

## 5. Contratos de API

### 5.1 `POST /organizador/eventos/{id}/cancelar`

- **Autenticação:** cookie de sessão de organizador **dono** do evento. Corpo vazio (`-d ''`).

```
curl -i -b jar_a -d '' http://localhost:3000/organizador/eventos/evt_k3m9q2x7ab4c/cancelar
HTTP/1.1 303 See Other
location: /organizador/eventos/evt_k3m9q2x7ab4c?cancelamento=ok
```

| Situação | Status | Corpo / `Location` | Efeito no banco |
|---|---|---|---|
| Publicado | 303 | `/organizador/eventos/{id}?cancelamento=ok` | evento `CANCELLED` + `cancelled_at`; `confirmed` → `refunded`; `pending` → `cancelled` (uma transação) |
| Rascunho | 303 | `…?cancelamento=rascunho` | nenhum |
| Já cancelado | 303 | `…?cancelamento=ja_cancelado` | nenhum |
| Visitante | 303 | `/entrar?next=%2Forganizador%2Feventos%2F{id}` | nenhum |
| Participante | 403 | `text/plain` "Acesso restrito a organizadores" | nenhum |
| Outro organizador ou evento inexistente | 404 | `text/plain; charset=utf-8` "Evento não encontrado" | nenhum |
| Falha no meio da transação | 500 | — | nenhum (rollback completo) |

Retorno do domínio (equivalente JSON de `cancelEvent`):
```json
{ "refunded": 2, "cancelled": 1 }
```

### 5.2 `GET /organizador/eventos/{id}/cancelar`

| Situação | Resposta |
|---|---|
| Dono | `303`, `Location: /organizador/eventos/{id}` |
| Visitante / participante / outro organizador | `303 /entrar?next=…` / `403` / `404 "Evento não encontrado"` |

### 5.3 Seção na página de gestão

O React 19 escreve `action` antes de `method` na tag `<form>`, qualquer que seja a ordem no JSX; os exemplos abaixo seguem o HTML real.

Evento publicado, `GET /organizador/eventos/{id}`:
```html
<section id="cancelamento">
  <h2>Cancelamento</h2>
  <form action="/organizador/eventos/evt_k3m9q2x7ab4c" method="get">
    <input type="hidden" name="cancelar" value="confirmar"/>
    <button type="submit">Cancelar evento</button>
  </form>
</section>
```

Evento publicado, `GET …?cancelar=confirmar`:
```html
<section id="cancelamento">
  <h2>Cancelamento</h2>
  <p role="alert" data-cancelamento-confirmacao="">Esta ação é irreversível. Confirmar cancelamento?</p>
  <form action="/organizador/eventos/evt_k3m9q2x7ab4c/cancelar" method="post">
    <button type="submit">Confirmar cancelamento</button>
  </form>
  <a href="/organizador/eventos/evt_k3m9q2x7ab4c">Voltar</a>
</section>
```

Depois do cancelamento, `GET …?cancelamento=ok` (o topo da F02 mostra "Status: Cancelado" e "Este evento foi cancelado e não pode mais ser editado.", sem formulário de edição nem "Publicar"):
```html
<section id="cancelamento">
  <h2>Cancelamento</h2>
  <p role="status" data-cancelamento-resultado="ok">Evento cancelado. Ingressos confirmados foram estornados e pendentes foram cancelados.</p>
  <p>Este evento foi cancelado.</p>
</section>
```

Rascunho: `<p>O cancelamento fica disponível depois que o evento for publicado.</p>`, sem formulário; com `?cancelamento=rascunho`, antes dele `<p role="alert" data-cancelamento-resultado="rascunho">Apenas eventos publicados podem ser cancelados</p>`. Já cancelado com `?cancelamento=ja_cancelado`: `<p role="alert" data-cancelamento-resultado="ja_cancelado">Este evento já foi cancelado</p>`.

### 5.4 Efeitos observáveis nas outras features (só verificados; nenhum código delas muda)

| Onde | Depois do cancelamento |
|---|---|
| Vitrine `/` (F04) | o evento some da lista |
| `/eventos/{id}` (F04) | `404` com "Evento indisponível"; compra pela vitrine → `303 /eventos/{id}?erro=event_not_available` |
| "Meus ingressos" (F04) | o ingresso confirmado aparece como "estornado"; o pendente como "cancelado" |
| `GET /api/partner/events` (F05) | o evento some |
| `POST /api/partner/events/{id}/purchases` (F05) | `404 {"error":"event_not_available"}` |
| `GET /api/partner/tickets/{id}` (F05) | `refunded` para o confirmado, `cancelled` para o pendente; `checkedIn` preservado |
| Check-in (F06) | código do evento → "Evento cancelado" |
| Painel (F06) | Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00, Estornados = nº de estornados |
| Compra (F03) | `event_not_available` |
| Worker (F03) | resposta tardia não altera `cancelled`/`refunded` |
| Edição e publicação (F02) | `303 …?erro=cancelado` ("Evento cancelado não pode ser editado"), sem alteração |

## 6. Modelo de dados

Nenhuma mudança de schema. Escritas do F07, todas dentro de uma única transação com a linha do evento travada:

```sql
-- 1. trava (withEventLock, F01)
SELECT id, owner_id, status::text AS status, capacity, price_cents FROM events WHERE id = $1 FOR UPDATE;

-- 2. ingressos: UM comando só (nunca dois)
UPDATE tickets
   SET status = CASE status WHEN 'confirmed' THEN 'refunded'::ticket_status
                            ELSE 'cancelled'::ticket_status END,
       updated_at = now()
 WHERE event_id = $1 AND status IN ('pending', 'confirmed')
RETURNING status::text AS status;

-- 3. evento
UPDATE events SET status = 'CANCELLED', cancelled_at = $agora, updated_at = $agora WHERE id = $1;
```

| Tabela.coluna | Antes | Depois |
|---|---|---|
| `events.status` | `PUBLISHED` | `CANCELLED` |
| `events.cancelled_at` | `NULL` | instante do commit |
| `tickets.status` | `confirmed` | `refunded` |
| `tickets.status` | `pending` | `cancelled` |
| `tickets.status` | `declined`, `cancelled`, `refunded` | inalterado |

Índice usado: `tickets_event_id_status_idx` (`event_id`, `status`).

## 7. Estratégia de testes

Os testes rodam em `./scripts/gates.sh` (Postgres real, um arquivo por vez, `GATEWAY_DELAY_SCALE=0.01`). Usam `resetDb`, `makeOrganizer`, `makeUser`, `makeEvent`, `makeTicket` (`tests/helpers/db.ts`), `formRequest`/`getRequest`/`sessionFor`/`BASE` (`tests/helpers/events.ts`) e `createSignal`/`waitFor` (`tests/helpers/async.ts`), sem alterá-los. Ingressos reais vêm de `purchaseTicket` (`channel: "web"`/`"partner"`); confirmações vêm de `applyDueGatewayResponses` do worker. Concorrência sincronizada por sinais explícitos e por `pg_stat_activity`, nunca por `sleep`.

| Arquivo de teste | Tipo | Alvo |
|---|---|---|
| `tests/unit/cancellation-messages.test.ts` | Unitário | `messages.ts`, `isRetryableTransactionError` |
| `tests/integration/cancellation.service.test.ts` | Integração | `cancelEvent` (transições, erros, isolamento, rollback, repetição) |
| `tests/integration/cancellation.concurrency.test.ts` | Integração | janela com o worker, trava do evento, rajada com cancelamento |
| `tests/integration/cancellation.routes.test.ts` | Integração | `cancelar/route.ts` (PRG, guards, `Location` relativo) |
| `tests/integration/cancellation.cross.test.ts` | Integração | CF-14 a CF-18 e check-in → `GET /api/partner/tickets/{id}` com `checkedIn: true` |

**`tests/unit/cancellation-messages.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `mensagens exatas` | os 3 resultados e os textos da premissa 1 | textos exatos |
| `resultado da query` | `"ok"`, `["ja_cancelado","x"]`, `"desconhecido"`, `undefined` | `ok`, `ja_cancelado`, `null`, `null` |
| `etapa de confirmação` | `"confirmar"`, `"sim"`, `undefined` | `true`, `false`, `false` |
| `erros repetíveis` | Prisma `P2034`; `P2010` com `meta.code` `40P01` e `40001`; `EventNotFoundError`; `Error` comum | `true`, `true`, `true`, `false`, `false` |

**`tests/integration/cancellation.service.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `publicado: estorna e cancela (CA01, CA03)` | evento `PUBLISHED` com `makeTicket` `confirmed` ×2 (um com check-in), `pending` ×1, `declined`, `cancelled` e `refunded` ×1 cada | retorno `{ refunded: 2, cancelled: 1 }`; evento `CANCELLED` com `cancelled_at`; os 2 `confirmed` → `refunded` (check-in preservado); `pending` → `cancelled`; `declined`/`cancelled`/`refunded` originais inalterados (inclusive `updated_at`) |
| `rascunho recusado (CA01)` | evento `DRAFT` com um ingresso artificial | `EventNotPublishedError` com a mensagem exata; evento e ingresso inalterados |
| `já cancelado` | cancelar duas vezes | segunda chamada → `EventAlreadyCancelledError`; nada muda (`updated_at` e `cancelled_at` iguais aos da primeira) |
| `outro dono (CA06)` | `cancelEvent(B, E_de_A)` | `EventNotFoundError`; evento `PUBLISHED`; ingressos inalterados |
| `inexistente` | id aleatório | `EventNotFoundError` |
| `só o próprio evento` | ingressos `confirmed`/`pending` em outro evento | inalterados |
| `rollback completo` | trigger temporário `BEFORE UPDATE ON events … WHEN (NEW.status = 'CANCELLED')` que lança erro; evento com `confirmed` e `pending` | `cancelEvent` rejeita; evento `PUBLISHED` com `cancelled_at` nulo; ingressos com status e `updated_at` originais; trigger removido no `finally` |
| `repete em deadlock` | trigger temporário que lança `40P01` (`RAISE … USING ERRCODE = '40P01'`) só na primeira execução, contando por uma sequência (`nextval` não é desfeito pelo rollback) | `cancelEvent` conclui na segunda tentativa; estado final correto |
| `não repete outros erros` | trigger que sempre lança erro comum | rejeita depois de **uma** tentativa (sequência avançou 1 vez) |

**`tests/integration/cancellation.concurrency.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `janela do worker: confirmação durante o cancelamento termina refunded` | ingresso `pending` com resposta aprovada já vencida. T1 = `prisma.$transaction(tx => applyDueGatewayResponses(tx, futuro))`: confirma o ingresso **sem commit** e sinaliza; o cancelamento é disparado (trava o evento e chega ao `UPDATE` dos ingressos, que fica bloqueado na linha); quando `waitFor` observa em `pg_stat_activity` o `UPDATE tickets` do cancelamento com `wait_event_type = 'Lock'`, T1 faz commit | ingresso final `refunded` (nunca `confirmed`); evento `CANCELLED`; ordem registrada `t1:commit` → `cancelamento:fim`. Um serviço com dois `UPDATE`s deixaria o ingresso `confirmed` e reprovaria este teste |
| `janela do worker: cancelamento primeiro, worker não reativa (R11)` | ingresso `pending` com resposta vencida; cancela; depois `applyDueGatewayResponses(prisma, futuro)` | ingresso continua `cancelled`; o worker devolve 0 confirmados |
| `cancelamento espera a trava do evento` | T1 abre `withEventLock(E)` e sinaliza; o cancelamento é disparado; T1 só confirma depois que `waitFor` observa o cancelamento esperando lock | o cancelamento termina depois do commit de T1 (ordem `t1:commit` → `cancelamento:fim`) |
| `rajada com cancelamento no meio (CA05)` | 5 rodadas; cada uma num evento novo `PUBLISHED`, lotação 5, com 30 `purchaseTicket` e 1 `cancelEvent` liberados pelo mesmo `createSignal` | cada compra termina em sucesso, `sold_out` ou `event_not_available`; sucessos ≤ 5; depois do cancelamento, 0 ingressos `pending`/`confirmed` no evento; nº de ingressos `cancelled` = nº de sucessos |
| `compra depois do commit` | cancela; depois `purchaseTicket` | `event_not_available`; nenhum ingresso novo |

**`tests/integration/cancellation.routes.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `dono: 303 ok` | `formRequest(".../cancelar", {})` com sessão do dono num evento publicado | 303; `location` exatamente `/organizador/eventos/{id}?cancelamento=ok`; evento `CANCELLED` |
| `rascunho: 303 rascunho` | evento `DRAFT` | `?cancelamento=rascunho`; evento `DRAFT` |
| `já cancelado: 303 ja_cancelado` | segundo `POST` | `?cancelamento=ja_cancelado` |
| `outro organizador: 404 (CA06)` | B posta no evento de A | 404; corpo exatamente "Evento não encontrado"; evento `PUBLISHED` |
| `participante e visitante` | cookie de participante; sem cookie | 403 "Acesso restrito a organizadores"; 303 `/entrar?next=%2Forganizador%2Feventos%2F{id}`; nada muda |
| `evento inexistente` | id aleatório | 404 |
| `GET na rota` | dono, B, participante, visitante | 303 gestão; 404; 403; 303 `/entrar…` |
| `location sempre relativo` | requisições em `http://0.0.0.0:3000` | todo `location` começa com `/` e não contém `://` nem `0.0.0.0` |

**`tests/integration/cancellation.cross.test.ts`**

| Teste | Descrição | Asserções |
|---|---|---|
| `F02 recusa edição e publicação depois (CF-14, CA02)` | cancela; `POST` de edição e de publicação pelas rotas da F02 com sessão do dono | `303 …?erro=cancelado`; campos do evento inalterados |
| `compra e worker do F03 (CF-15)` | `purchaseTicket` `pending` (cartão 0003) e `confirmed`; cancela; `purchaseTicket` de novo; `applyDueGatewayResponses(prisma, futuro)` | `event_not_available`; `cancelled` e `refunded` mantidos |
| `vitrine e Meus ingressos (CF-16)` | participante com ingresso `confirmed` (`purchaseTicket` `web`); cancela | `listStorefrontEvents` sem o evento; `getStorefrontEvent` nulo; `listMyTickets` com o rótulo "estornado" |
| `API de parceiros (CF-17)` | ingresso `confirmed` e `pending`; cancela; rotas da F05 chamadas com a chave | `GET /events` sem o evento; `POST …/purchases` → `404 event_not_available`; `GET /tickets/{id}` → `refunded` e `cancelled` |
| `check-in e painel (CF-18)` | 1 ingresso `confirmed`; cancela | `checkInTicket` → `evento_cancelado`; `getEventDashboard` → `{ confirmed 0, pending 0, checkedIn 0, available 0, revenueCents 0, refunded 1 }` |
| `check-in aparece na API (nota do project-state)` | ingresso `confirmed` (`purchaseTicket` + worker); `GET /api/partner/tickets/{id}`; `checkInTicket` do dono; `GET` de novo; cancela; `GET` de novo | `checkedIn: false`; `liberada`; `checkedIn: true` com `status: "confirmed"`; depois do cancelamento, `status: "refunded"` e `checkedIn: true` |

**Rastreabilidade com o PRD**

- **Testes de aceite (F07):**
  - F07-CA01: `publicado: estorna e cancela`, `rascunho recusado`, `dono: 303 ok`, `rascunho: 303 rascunho`
  - F07-CA02: `F02 recusa edição e publicação depois`
  - F07-CA03: `publicado: estorna e cancela` (síncrono, dentro da resposta)
  - F07-CA04: `janela do worker: cancelamento primeiro, worker não reativa`, `compra e worker do F03` (o contrato confere os 45 s no ambiente real)
  - F07-CA05: `rajada com cancelamento no meio`, `janela do worker: confirmação durante o cancelamento termina refunded`, `cancelamento espera a trava do evento`, `compra depois do commit`
  - F07-CA06: `outro dono`, `outro organizador: 404`
- **Cross-feature em que F07 é consumidora (verificação completa no contrato do F07):** CF-14 a CF-18 (`cancellation.cross.test.ts`), cada uma também verificada separadamente no ambiente real.
- **Nota do `project-state.json`:** `check-in aparece na API`.
