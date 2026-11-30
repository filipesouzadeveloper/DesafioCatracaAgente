# Spec técnica — F01. Fundação e harness

**Complexidade:** complexa (scaffolding greenfield, schema completo, autenticação, infraestrutura Docker e harness).

## 1. Visão técnica

**O quê.** Criar do zero a base do produto Catraca e o harness para agentes e avaliadores:
- app Next.js 15 (App Router, TypeScript) com Prisma 6 e PostgreSQL 16, empacotado em Docker;
- comandos `up`, `down` e `gates`;
- schema completo do domínio (usuários, sessões, eventos e ingressos);
- autenticação própria com sessão no banco (cadastro de participante, login e logout dos dois papéis);
- seed idempotente;
- dois módulos de domínio compartilhados pelas features seguintes: o cálculo de vagas (R05) e a trava por evento;
- os arquivos de agente (`AGENTS.md`, `CLAUDE.md`) e o arquivo de estado (`project-state.json`).

**Por quê.** Todas as features seguintes dependem desta base. Três decisões ficam centralizadas aqui para que F02 e F03 (que rodam em paralelo na Wave 2) não as reinventem nem disputem os mesmos arquivos:
- o schema completo, para que nenhuma feature da Wave 2 precise migrar tabelas de outra;
- a regra única de vagas;
- a trava `SELECT … FOR UPDATE`, que é a base da garantia de R07.

**Escopo.**

*Incluído:*
- **Infraestrutura:** scaffolding, configurações (TS, ESLint, Vitest), Dockerfile, `docker-compose.yml` (produto) e `docker-compose.test.yml` (gates).
- **Scripts:** `scripts/up.sh`, `down.sh`, `gates.sh` e `npm.sh` (npm em container, porque o host não tem Node).
- **Banco:** schema Prisma completo e migração inicial, com CHECKs.
- **Autenticação:** senha com bcryptjs, sessão em banco com cookie HTTP-only, rotas de cadastro, login e logout, guards de papel e as páginas `/cadastro` e `/entrar`.
- **Páginas provisórias:** cabeçalho com estado de sessão e as páginas `/` (vitrine) e `/organizador`, depois substituídas por F04 e F02.
- **Módulos compartilhados:** `seats`, `event-lock`, `ids`, `time`, `format`, além de `/api/health`.
- **Seed:** idempotente, com 2 organizadores e 1 participante.
- **Documentação e estado:** `AGENTS.md`, `CLAUDE.md`, `project-state.json` e README inicial (como rodar, endereços, credenciais).

*Contratos de saída (Provê, do PRD):*
- o modelo de dados de usuário, evento e ingresso, usado por F02 e F03;
- o cálculo de vagas, usado por F02 e F03;
- a trava por evento, usada por F02 e F03;
- as contas de organizador da seed, usadas por F02;
- autenticação, sessão e papéis (`getCurrentUser`, `requireOrganizer`, `requireParticipant`, `authorizeRequest`), usados por F02 e F04.

*Contratos de entrada (Consome):* nenhum.

*Fora do F01, feito em outras features:*
- worker do gateway e serviço `worker` no compose: F03
- telas de eventos: F02
- vitrine real e "Meus ingressos": F04
- rotas `/api/partner/*`: F05
- geração de códigos de ingresso: F03

## 2. Impacto na arquitetura

Projeto novo. Diagrama de componentes e do fluxo de autenticação:

```mermaid
graph TD
    U[Navegador] -->|"GET páginas"| P["src/app (RSC)"]
    U -->|"POST form"| RH["Route Handlers /api/auth/*"]
    RH --> AS["src/server/auth/service.ts"]
    RH --> SS["src/server/auth/session.ts"]
    P --> G["src/server/auth/guards.ts"]
    G --> SS
    AS --> DB[(PostgreSQL 16)]
    SS --> DB
    SEATS["src/server/seats.ts"] --> DB
    LOCK["src/server/event-lock.ts"] --> DB
    F02["F02 / F03 (futuro)"] -.-> SEATS
    F02 -.-> LOCK
    H["/api/health"] --> DB
    subgraph Docker Compose catraca
      APP["app :3000 (next start)"]
      DBC["db (postgres:16, sem porta no host)"]
    end
    subgraph Docker Compose catraca-test
      T["tests (lint, tsc, vitest)"]
      DBT["db-test (tmpfs)"]
    end
```

**Fluxo de subida (`up.sh`):** `docker compose up -d --build --wait` → `db` fica healthy → o entrypoint do `app` roda `prisma migrate deploy`, depois `prisma db seed` e depois `next start` → o healthcheck do app (`/api/health` = 200) fica verde → `--wait` retorna.

**Fluxo dos gates (`gates.sh`):** build da imagem alvo `dev` → `db-test` em tmpfs → no container `tests`: `prisma migrate deploy`, `eslint`, `tsc --noEmit` e `vitest run` → `down -v` do projeto `catraca-test` sempre, via `trap`. A saída do script é o código de saída do container `tests`.

## 3. Decisões técnicas

| Decisão | Escolha | Alternativa considerada | Trade-off aceito |
|---|---|---|---|
| Autenticação | Sessão própria: token aleatório de 32 bytes (base64url) no cookie `catraca_session`; no banco, só o SHA-256 do token; senha com `bcryptjs` (custo 10) | Auth.js Credentials | Mais código próprio (cerca de 3 módulos), em troca de logout que invalida a sessão no servidor e testes simples |
| Mutações da UI | Formulários HTML nativos (`method="post"`) para **Route Handlers** que respondem `303` com redirecionamento (padrão PRG); erros voltam por query string (`?erro=<código>`) | Server Actions (previstas no plano) | Um pouco menos de ergonomia React, mas tudo funciona sem JS e é **verificável por `curl` com cookie jar**, o que viabiliza contratos e o `fluxo-avaliador.sh`. Esse padrão vale para F02–F07 |
| Leitura de sessão | Route Handlers leem `request.cookies` e escrevem em `response.cookies` (testáveis chamando o handler direto); páginas RSC usam `cookies()` de `next/headers` | `next/headers` em tudo | Dois adaptadores finos sobre o mesmo núcleo (`session.ts`) |
| 403 em páginas | `forbidden()` do Next 15 com `experimental.authInterrupts: true` e `src/app/forbidden.tsx` ("Acesso restrito a organizadores"); visitante recebe `redirect('/entrar?next=…')` | Middleware, que roda no edge e não acessa o Prisma | Depende de uma flag experimental estável no Next 15. Fallback documentado: renderizar a mensagem com status 200, se a flag falhar |
| Trava por evento | `prisma.$transaction` interativa com `SELECT id FROM events WHERE id = $1 FOR UPDATE` via `$queryRaw`, isolamento READ COMMITTED, `timeout` 15 s e `maxWait` 15 s | Isolamento SERIALIZABLE com retry; contador atômico | Serializa as operações por evento (sem disputa entre eventos diferentes). Simples de provar com teste de concorrência |
| IDs | Prefixo e 12 caracteres aleatórios base32 minúsculos (`usr_`, `evt_`, `tkt_`, `ses_`), gerados na aplicação | UUID, cuid | Formato legível na API (`evt_8f2k…`) e sem dependência extra |
| Fuso e datas | Fuso fixo `America/Sao_Paulo` com offset `-03:00` (o Brasil não tem horário de verão desde 2019); `timestamptz` no banco; `src/lib/time.ts` converte `datetime-local` ↔ `Date` ↔ ISO com offset | Biblioteca de timezone (date-fns-tz) | Não trata outros fusos (fora de escopo no PRD) |
| Formatação compartilhada | `src/lib/format.ts` (`formatBRL`, `formatDateTime`) já no F01 | Cada feature cria o seu | Evita conflito de arquivo entre F02 e F03 na wave paralela |
| Node no host | Nenhum. `scripts/npm.sh` roda `npm` num container `node:22-bookworm-slim` com o repositório montado e o UID/GID do usuário | Exigir Node no host | Comandos de desenvolvimento um pouco mais lentos; o ambiente fica igual para todos |
| Imagem | Dockerfile multi-stage: `base` (node 22 slim + openssl) → `deps` (`npm ci`) → `dev` (código + `prisma generate`, usado nos gates) → `runner` (`next build`, roda com `next start`) | Saída `standalone` do Next | Imagem maior (traz node_modules completo, inclusive `tsx` e o CLI do Prisma para migração e seed), em troca de simplicidade |
| Testes | Vitest: unitários e de integração com PostgreSQL real no compose de testes, `fileParallelism: false` e banco limpo (`TRUNCATE … CASCADE`) antes de cada teste de integração | Playwright E2E | A UI fica coberta por itens `curl` no contrato, não por browser |

**Premissas:**
- Credenciais da seed (do PRD): `orga@catraca.dev`, `orgb@catraca.dev` e `participante@catraca.dev`, todas com a senha `Catraca@123`. A seed não cria eventos.
- `PARTNER_API_KEY` tem padrão `catraca-parceiro-dev` no compose (usada só a partir de F05; já declarada no F01).
- `GATEWAY_DELAY_SCALE` tem padrão `1` no compose do produto e `0.01` no compose de testes. Nenhuma variável de chave de pagamento existe.
- Pool do Prisma: `connection_limit=40&pool_timeout=20` na `DATABASE_URL` do produto (preparando as 30 compras simultâneas de R07).
- O Postgres do produto não publica porta no host (só a rede interna do compose). Para inspeção, use `docker compose exec db psql -U catraca`.
- A imagem `node:22-bookworm-slim` não tem `curl` nem `wget`. O healthcheck do serviço `app` no compose usa o `fetch` nativo do Node: `node -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"` (intervalo 3 s, timeout 3 s, 40 tentativas, `start_period` 20 s).
- `down.sh` mantém o volume do banco (para provar que a seed é idempotente ao subir de novo). `down.sh --volumes` (ou `-v`) zera os dados.

## 4. Visão dos componentes

**Raiz e infraestrutura**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `package.json` / `package-lock.json` | Novo | Dependências e scripts | Scripts `dev`, `build`, `start`, `lint`, `typecheck`, `test`, `gates`; `prisma.seed = "tsx prisma/seed.ts"` |
| `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts` | Novo | Configuração | Alias `@/*` → `src/*`; `experimental.authInterrupts`; ESLint `next/core-web-vitals` + `next/typescript`; Vitest em ambiente node, `fileParallelism: false`, reporter `verbose` |
| `Dockerfile`, `.dockerignore` | Novo | Imagem única (alvos `dev` e `runner`) | Instala openssl; `npm ci`; `prisma generate`; `next build` |
| `docker-compose.yml` | Novo | Produto (`name: catraca`) | Serviços `db` (postgres:16-alpine, volume `catraca-db`, healthcheck `pg_isready`) e `app` (porta `3000:3000`, `depends_on` db healthy, healthcheck em `/api/health` via `node -e`, porque a imagem slim não tem curl nem wget; veja Premissas) |
| `docker-compose.test.yml` | Novo | Gates (`name: catraca-test`) | `db-test` em tmpfs; `tests` (alvo `dev`) roda migrate e `npm run gates` |
| `scripts/docker-entrypoint.sh` | Novo | Entrypoint do app | `prisma migrate deploy` → `prisma db seed` → `exec next start -H 0.0.0.0 -p 3000` |
| `scripts/up.sh` | Novo | Subir | `docker compose up -d --build --wait`; em caso de falha, mostra `logs --tail=100` e sai com 1; em caso de sucesso, imprime URLs e credenciais |
| `scripts/down.sh` | Novo | Derrubar | `docker compose down --remove-orphans` (`--volumes` opcional) |
| `scripts/gates.sh` | Novo | Gates | Sobe o compose de testes, roda o container `tests`, propaga o código de saída e sempre faz `down -v` via `trap` |
| `scripts/npm.sh` | Novo | npm sem Node no host | `docker run --rm -u UID:GID -v "$PWD":/app -w /app -e HOME=/tmp node:22-bookworm-slim npm "$@"` |
| `.gitattributes` | Modificado | LF | Garante `*.sh text eol=lf` |
| `AGENTS.md` | Novo | Porta de entrada dos agentes | Comandos (up, down, gates, npm.sh); regras (PT-BR, uma feature por vez, avaliador independente, relatórios imutáveis, sem Node no host, padrão PRG); mapa dos artefatos; credenciais; convenções de código |
| `CLAUDE.md` | Novo | Ponteiro | Uma linha remetendo ao AGENTS.md e `@AGENTS.md` |
| `project-state.json` | Novo | Estado do projeto | `features.F01..F07` com `name`, `status` (`pending`, `spec_ready`, `in_progress`, `in_review`, `done`), `branch`, `latestReport` (caminho ou `null`) |
| `README.md` | Modificado | Entrada humana | Seções Como rodar, Endereços e Credenciais (o mapa completo e as decisões chegam no fechamento) |

**Backend (`src/server`, `src/lib`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/server/db.ts` | Novo | Cliente Prisma | Singleton (reaproveitado em dev via `globalThis`) |
| `src/server/ids.ts` | Novo | IDs | `newId(prefix)` gera prefixo e 12 caracteres base32 minúsculos com `crypto.randomBytes` |
| `src/server/seats.ts` | Novo | Regra de vagas (R05) | Função pura `computeAvailableSeats({capacity, occupied, eventStatus})`; `countOccupiedSeats(tx, eventId)` conta ingressos `pending` + `confirmed`; `getSeatSummary(tx, eventId)` devolve `{capacity, occupied, available}` |
| `src/server/event-lock.ts` | Novo | Trava por evento | `withEventLock(eventId, fn)`: abre a transação, executa `SELECT … FOR UPDATE`, lança `EventNotFoundError` se não houver linha e chama `fn(tx, lockedEvent)`; repassa as opções `timeout`/`maxWait` |
| `src/server/errors.ts` | Novo | Erros de domínio | `DomainError` base com `code`; `EventNotFoundError`, `ValidationError` (com mapa de campo para mensagem), `InvalidCredentialsError`, `EmailInUseError` |
| `src/server/auth/password.ts` | Novo | Hash de senha | `hashPassword` e `verifyPassword` (bcryptjs, custo 10) |
| `src/server/auth/schemas.ts` | Novo | Validação | Schemas Zod de cadastro (nome 1–100 caracteres após trim, e-mail válido até 254 caracteres normalizado em minúsculas, senha 8–72 caracteres) e de login, com as mensagens em PT-BR do PRD |
| `src/server/auth/service.ts` | Novo | Casos de uso | `registerParticipant(input)` sempre cria `PARTICIPANT` e ignora qualquer campo de papel; `authenticate(email, senha)` |
| `src/server/auth/session.ts` | Novo | Sessão | `createSession(userId)` devolve token e expiração (7 dias); `getUserBySessionToken(token)` ignora sessão expirada; `destroySession(token)`; constantes do cookie |
| `src/server/auth/guards.ts` | Novo | Autorização | Páginas: `getCurrentUser()`, `requireUser(next)`, `requireOrganizer(next)` (visitante → redirect `/entrar?next=`; participante → `forbidden()`), `requireParticipant(next)`. Route Handlers: `authorizeRequest(req, role)` devolve o usuário ou uma `Response` (`303` para `/entrar` ou `403` com a mensagem) |
| `src/server/http.ts` | Novo | Utilitários HTTP | `redirect303(path)`: devolve `NextResponse` com status 303 e header `Location` **relativo** (ex.: `/organizador`, `/cadastro?erro=…`), sem `NextResponse.redirect` e sem montar URL absoluta a partir de `req.url`, porque com `next start -H 0.0.0.0` o host sairia como `0.0.0.0` e quebraria no navegador; cookies são definidos em `response.cookies`. Também faz leitura de `formData` com tolerância a campos ausentes e `safeNext(next)` (só aceita caminho relativo que começa com `/` e não com `//`) |
| `src/lib/time.ts` | Novo | Datas | `parseLocalDateTime("2026-12-05T21:00")` → `Date` em −03:00; `toIsoWithOffset(date)` → `"2026-12-05T21:00:00-03:00"`; `toLocalInputValue(date)` |
| `src/lib/format.ts` | Novo | Formatação | `formatBRL(35000)` → `"R$ 350,00"`; `formatDateTime(date)` → `"05/12/2026 21:00"` |

**Frontend e rotas (`src/app`)**

| Arquivo | Novo/Modificado | Propósito | Responsabilidades |
|---|---|---|---|
| `src/app/layout.tsx` | Novo | Layout raiz | `<html lang="pt-BR">`; cabeçalho: "Catraca" (link para `/`); visitante vê "Entrar" e "Criar conta"; logado vê o nome, "Meus ingressos" (participante) ou "Meus eventos" (organizador) e o form `POST /api/auth/logout` com o botão "Sair" |
| `src/app/page.tsx` | Novo (provisório) | Vitrine provisória | Título "Eventos à venda" e "Nenhum evento à venda no momento." (F04 substitui) |
| `src/app/cadastro/page.tsx` | Novo | Cadastro | Form `POST /api/auth/register` com Nome, E-mail e Senha e o botão "Criar conta"; mostra a mensagem do `?erro=` e preenche nome e e-mail com os valores de volta |
| `src/app/entrar/page.tsx` | Novo | Login | Form `POST /api/auth/login` com E-mail, Senha e `next` oculto e o botão "Entrar"; mostra a mensagem do `?erro=` |
| `src/app/organizador/page.tsx` | Novo (provisório) | Área do organizador | `requireOrganizer`; título "Meus eventos" e "Nenhum evento ainda." (F02 substitui) |
| `src/app/forbidden.tsx` | Novo | 403 | "Acesso restrito a organizadores" |
| `src/app/not-found.tsx` | Novo | 404 genérico | "Página não encontrada" |
| `src/app/api/health/route.ts` | Novo | Health | `GET` executa `SELECT 1` → `200 {"status":"ok"}`; se falhar → `503 {"status":"db_unavailable"}`; `dynamic = 'force-dynamic'` |
| `src/app/api/auth/register/route.ts` | Novo | Cadastro | `POST` (form): valida, cria o participante, cria a sessão, define o cookie → `303 /`; em caso de erro → `303 /cadastro?erro=<código>&nome=…&email=…` |
| `src/app/api/auth/login/route.ts` | Novo | Login | `POST`: autentica → cookie; organizador → `303 /organizador`; participante → `303 safeNext(next) ?? /`; em caso de erro → `303 /entrar?erro=credenciais&email=…&next=…` |
| `src/app/api/auth/logout/route.ts` | Novo | Logout | `POST`: apaga a sessão no banco, expira o cookie → `303 /` |

**Mensagens por código de erro** (mapeadas em `src/server/auth/messages.ts`):

| `erro` | Mensagem |
|---|---|
| `email_em_uso` | E-mail já cadastrado |
| `nome` | Informe seu nome |
| `email` | Informe um e-mail válido |
| `senha_curta` | A senha deve ter pelo menos 8 caracteres |
| `credenciais` | E-mail ou senha inválidos |

**Banco**

| Migração | Tabelas | Operação | Notas |
|---|---|---|---|
| `prisma/migrations/<timestamp>_init/migration.sql` | `users`, `sessions`, `events`, `tickets` e os enums | CREATE | Gerada por `prisma migrate dev` em container e editada para incluir os CHECKs |
| `prisma/seed.ts` | `users` | UPSERT | Idempotente por e-mail; atualiza nome, papel e hash da senha |

## 5. Contratos de API

O F01 não expõe API JSON de domínio. As rotas abaixo são o contrato HTTP que o avaliador exercita com `curl` e que as features seguintes reaproveitam.

**`GET /api/health`** (sem autenticação)

| Status | Corpo |
|---|---|
| 200 | `{"status":"ok"}` |
| 503 | `{"status":"db_unavailable"}` |

**`POST /api/auth/register`** (sem autenticação; `application/x-www-form-urlencoded`)

| Campo | Tipo | Obrigatório | Validação |
|---|---|---|---|
| `name` | string | Sim | 1–100 caracteres após trim |
| `email` | string | Sim | e-mail válido, ≤ 254 caracteres; normalizado com trim e minúsculas |
| `password` | string | Sim | 8–72 caracteres |

```
curl -i -c jar -d 'name=Ana&email=Ana@Example.com&password=segredo123' http://localhost:3000/api/auth/register
HTTP/1.1 303 See Other
location: /
set-cookie: catraca_session=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800
```

| Erro | Resposta |
|---|---|
| e-mail já existe (sem diferenciar maiúsculas e minúsculas) | `303` → `/cadastro?erro=email_em_uso&nome=Ana&email=ana%40example.com` |
| nome vazio | `303` → `/cadastro?erro=nome&…` |
| e-mail inválido | `303` → `/cadastro?erro=email&…` |
| senha < 8 caracteres | `303` → `/cadastro?erro=senha_curta&…` |

Um campo extra `role` é ignorado: o usuário criado é sempre `PARTICIPANT`.

Todos os redirects das rotas usam `Location` relativo (`location: /`, nunca `http://0.0.0.0:3000/`).

**`POST /api/auth/login`** (form: `email`, `password`, `next` opcional)

| Situação | Resposta |
|---|---|
| organizador válido | `303` → `/organizador` + `set-cookie` |
| participante válido | `303` → `safeNext(next)` ou `/` + `set-cookie` |
| credenciais inválidas | `303` → `/entrar?erro=credenciais&email=…&next=…`, sem cookie |

**`POST /api/auth/logout`** (cookie opcional): apaga a sessão se existir → `303 /` com `set-cookie: catraca_session=; Max-Age=0`.

**Comportamento de guarda em `/organizador/**`** (o F01 entrega a página raiz; F02 herda o guard):

| Quem | Resposta |
|---|---|
| visitante | `307` → `/entrar?next=%2Forganizador` |
| participante | `403` com "Acesso restrito a organizadores" |
| organizador | `200` |

## 6. Modelo de dados

Prisma com `@@map`/`@map` em snake_case. Os enums do Postgres guardam os valores exatos da API para o status do ingresso.

**Enums:** `user_role` (`ORGANIZER`, `PARTICIPANT`); `event_status` (`DRAFT`, `PUBLISHED`, `CANCELLED`); `ticket_status` (`pending`, `confirmed`, `declined`, `cancelled`, `refunded`); `ticket_channel` (`web`, `partner`); `gateway_outcome` (`approved`, `declined`).

**Tabela `users`**

| Coluna | Tipo | Nulo | Padrão | Descrição |
|---|---|---|---|---|
| `id` | `text` | Não | app (`usr_…`) | PK |
| `name` | `varchar(100)` | Não | — | Nome |
| `email` | `varchar(254)` | Não | — | Sempre em minúsculas |
| `password_hash` | `text` | Não | — | bcrypt |
| `role` | `user_role` | Não | `PARTICIPANT` | Papel |
| `created_at` | `timestamptz` | Não | `now()` | — |

**Tabela `sessions`**

| Coluna | Tipo | Nulo | Padrão | Descrição |
|---|---|---|---|---|
| `id` | `text` | Não | app (`ses_…`) | PK |
| `token_hash` | `char(64)` | Não | — | SHA-256 hex do token do cookie |
| `user_id` | `text` | Não | — | FK `users` (ON DELETE CASCADE) |
| `expires_at` | `timestamptz` | Não | — | criação + 7 dias |
| `created_at` | `timestamptz` | Não | `now()` | — |

**Tabela `events`**

| Coluna | Tipo | Nulo | Padrão | Descrição |
|---|---|---|---|---|
| `id` | `text` | Não | app (`evt_…`) | PK |
| `owner_id` | `text` | Não | — | FK `users` (organizador) |
| `name` | `varchar(120)` | Não | — | — |
| `venue` | `varchar(200)` | Não | — | Local |
| `starts_at` | `timestamptz` | Não | — | Início |
| `capacity` | `integer` | Não | — | Lotação |
| `price_cents` | `integer` | Não | — | Preço vigente |
| `status` | `event_status` | Não | `DRAFT` | — |
| `published_at` | `timestamptz` | Sim | — | — |
| `cancelled_at` | `timestamptz` | Sim | — | — |
| `created_at` / `updated_at` | `timestamptz` | Não | `now()` | `updated_at` via `@updatedAt` |

**Tabela `tickets`**

| Coluna | Tipo | Nulo | Padrão | Descrição |
|---|---|---|---|---|
| `id` | `text` | Não | app (`tkt_…`) | PK |
| `event_id` | `text` | Não | — | FK `events` |
| `code` | `char(8)` | Não | — | Código do check-in (gerado em F03) |
| `status` | `ticket_status` | Não | `pending` | — |
| `price_paid_cents` | `integer` | Não | — | Preço congelado na compra |
| `checked_in` | `boolean` | Não | `false` | — |
| `checked_in_at` | `timestamptz` | Sim | — | — |
| `channel` | `ticket_channel` | Não | — | `web` ou `partner` |
| `buyer_email` | `varchar(254)` | Não | — | — |
| `user_id` | `text` | Sim | — | FK `users` (ON DELETE SET NULL); nulo nas compras de parceiro |
| `gateway_outcome` | `gateway_outcome` | Não | — | Decidido na compra (F03) |
| `gateway_respond_at` | `timestamptz` | Não | — | Momento em que o worker aplica o resultado (F03) |
| `created_at` / `updated_at` | `timestamptz` | Não | `now()` | — |

**Índices**

| Nome | Colunas | Tipo | Propósito |
|---|---|---|---|
| `users_email_key` | `users(email)` | unique | Login e e-mail único |
| `sessions_token_hash_key` | `sessions(token_hash)` | unique | Busca da sessão |
| `sessions_user_id_idx` | `sessions(user_id)` | btree | Limpeza por usuário |
| `events_owner_id_idx` | `events(owner_id)` | btree | Lista do organizador (R13) |
| `events_status_starts_at_idx` | `events(status, starts_at)` | btree | Vitrine e API |
| `tickets_code_key` | `tickets(code)` | unique | Unicidade (R09) e check-in |
| `tickets_event_id_status_idx` | `tickets(event_id, status)` | btree | Vagas ocupadas e painel |
| `tickets_status_gateway_respond_at_idx` | `tickets(status, gateway_respond_at)` | btree | Varredura do worker |
| `tickets_user_id_created_at_idx` | `tickets(user_id, created_at)` | btree | "Meus ingressos" |

**Constraints adicionais (SQL manual na migração)**

| Constraint | Tipo | Definição |
|---|---|---|
| `events_capacity_check` | CHECK | `capacity >= 1` |
| `events_price_cents_check` | CHECK | `price_cents > 0` |
| `tickets_price_paid_cents_check` | CHECK | `price_paid_cents > 0` |

**Trava (referência para F02, F03 e F07):** `SELECT id, status, capacity, price_cents FROM events WHERE id = $1 FOR UPDATE`, dentro da transação de `withEventLock`. Quem altera vagas (compra, edição de lotação, cancelamento) **precisa** usar `withEventLock` e calcular as vagas com `countOccupiedSeats` dentro da mesma transação.

## 7. Estratégia de testes

Os testes rodam em `./scripts/gates.sh` (compose `catraca-test`, Postgres real, `GATEWAY_DELAY_SCALE=0.01`). Os testes de integração usam `tests/helpers/db.ts` (`resetDb()` com `TRUNCATE users, sessions, events, tickets RESTART IDENTITY CASCADE`, e fábricas `makeUser`, `makeEvent`, `makeTicket`, que F02 e F03 vão reaproveitar).

| Arquivo | Tipo | Alvo |
|---|---|---|
| `tests/unit/seats.test.ts` | Unitário | `computeAvailableSeats` |
| `tests/unit/password.test.ts` | Unitário | `password.ts` |
| `tests/unit/auth-schemas.test.ts` | Unitário | `schemas.ts` |
| `tests/unit/time-format.test.ts` | Unitário | `time.ts`, `format.ts` |
| `tests/unit/ids.test.ts` | Unitário | `ids.ts` |
| `tests/unit/http.test.ts` | Unitário | `safeNext` |
| `tests/unit/project-state.test.ts` | Unitário | `project-state.json` |
| `tests/integration/seats.db.test.ts` | Integração | `countOccupiedSeats`, `getSeatSummary` |
| `tests/integration/event-lock.test.ts` | Integração | `withEventLock` |
| `tests/integration/auth.service.test.ts` | Integração | `service.ts`, `session.ts` |
| `tests/integration/auth.routes.test.ts` | Integração | Handlers `register`, `login`, `logout` chamados com `Request` |
| `tests/integration/seed.test.ts` | Integração | `prisma/seed.ts` |

**Funções de teste**

| Teste | Descrição | Asserções |
|---|---|---|
| `seats: disponíveis = lotação − ocupadas` | capacity 5, occupied 2, PUBLISHED | 3 |
| `seats: evento cancelado tem 0 vagas` | capacity 5, occupied 0, CANCELLED | 0 |
| `seats: nunca negativo` | capacity 1, occupied 1 | 0 |
| `seats.db: só pending e confirmed ocupam vaga` | 1 de cada status | ocupadas = 2; disponíveis = capacity − 2 |
| `seats.db: resumo de evento cancelado` | evento CANCELLED com 1 confirmed | available 0 |
| `event-lock: serializa transações do mesmo evento` | T1 trava, espera 300 ms e grava um marcador; T2 inicia 50 ms depois | T2 só entra depois do commit de T1 e enxerga o marcador; a ordem de entrada é T1 → T2 |
| `event-lock: eventos diferentes não se bloqueiam` | duas travas em eventos distintos | tempo total < 2 × o atraso |
| `event-lock: evento inexistente` | id aleatório | lança `EventNotFoundError` |
| `event-lock: rollback em erro` | `fn` lança erro após um update | update desfeito |
| `password: hash e verificação` | — | hash ≠ texto; verify true/false |
| `auth-schemas: mensagens` | nome vazio, e-mail inválido, senha de 7 caracteres | mensagens exatas do PRD |
| `auth.service: cadastro cria PARTICIPANT com e-mail em minúsculas` | `Ana@Example.com` | role PARTICIPANT, e-mail `ana@example.com` |
| `auth.service: e-mail duplicado em outra caixa` | `ANA@example.com` depois | `EmailInUseError` |
| `auth.service: credenciais inválidas` | senha errada; e-mail inexistente | `InvalidCredentialsError` nos dois casos |
| `session: ciclo de vida` | criar → buscar → destruir | usuário encontrado e depois `null` |
| `session: expirada` | `expires_at` no passado | `null` |
| `auth.routes: register 303 + cookie` | form válido | status 303, location `/`, `set-cookie` com HttpOnly |
| `auth.routes: location sempre relativo` | requests com `req.url` em `http://0.0.0.0:3000/...` para register (sucesso e erro), login (organizador, participante, erro) e logout | todo header `Location` começa com `/` e não contém `://` nem `0.0.0.0` (ex.: exatamente `/organizador`) |
| `auth.routes: register ignora role` | `role=ORGANIZER` | usuário PARTICIPANT |
| `auth.routes: register duplicado` | — | 303 para `/cadastro?erro=email_em_uso…` |
| `auth.routes: login do organizador` | orgA | 303 para `/organizador` |
| `auth.routes: login do participante com next` | `next=/eventos/x` | 303 para `/eventos/x`; `next=//evil.com` → `/` |
| `auth.routes: login inválido` | — | 303 para `/entrar?erro=credenciais…`, sem cookie |
| `auth.routes: logout invalida a sessão` | — | sessão removida do banco; cookie com Max-Age=0 |
| `authorizeRequest` | visitante, participante, organizador contra o papel ORGANIZER | 303 para `/entrar`, 403, usuário |
| `seed: idempotente` | roda a seed 2× | exatamente 3 usuários da seed; papéis corretos; `authenticate` funciona com `Catraca@123` |
| `project-state: estrutura e caminhos` | lê o JSON | F01–F07 presentes, status válidos, todo `latestReport` não nulo existe no disco |
| `time-format` | — | `formatBRL(35000) = "R$ 350,00"`; `toIsoWithOffset` termina em `-03:00`; ida e volta de `parseLocalDateTime` |

**Rastreabilidade com o PRD:**
- **Testes de aceite:**
  - F01-CA07: `auth.service`, `auth.routes`
  - F01-CA08: `auth.routes`, `session`
  - F01-CA09: `auth.routes` (login do organizador, `role` ignorado)
  - F01-CA10: `seats`, `seats.db`
  - F01-CA11: `event-lock`
  - F01-CA03: `seed`
- **Lado provedor dos critérios cross-feature:**
  - CF-01: `seats.db` e as fábricas de teste, que F02 reaproveita
  - CF-02: `authorizeRequest` e o guard `requireOrganizer`
  - CF-03: `event-lock` e `seats.db`
  - CF-19: `auth.routes` (cadastro com sessão) e `authorizeRequest` / `requireParticipant`

  A verificação completa de CF-01 e CF-02 fica no contrato do F02, a de CF-03 no do F03 e a de CF-19 no do F04.
- **Infraestrutura:** F01-CA01 a CA06 são verificados por comandos no contrato (sem teste automatizado equivalente).
