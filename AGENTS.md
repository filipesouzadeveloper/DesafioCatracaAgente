# AGENTS.md — porta de entrada dos agentes

Este é o ponto de partida de qualquer agente (implementador ou avaliador) que trabalhe no **Catraca**, o MVP de venda de ingressos para eventos pequenos construído em modo agente (SDD). Leia este arquivo inteiro antes de mexer em qualquer coisa. O enunciado original está em [docs/brief.md](docs/brief.md) e o PRD em [docs/PRD.md](docs/PRD.md).

## Pré-requisitos

- Linux, macOS ou WSL, com **Docker e Compose v2.20+** (o `up.sh` usa `--wait-timeout`), Git, bash e curl.
- **Não há Node no host.** Node, PostgreSQL e testes rodam em container. Para rodar npm, use `./scripts/npm.sh <args>`.
- A porta 3000 precisa estar livre.

## Comandos

| Comando | O que faz |
|---|---|
| `./scripts/up.sh` | Sobe tudo (banco + app) a partir de um clone limpo: build, migrações, seed e healthcheck. Espera ficar saudável. |
| `./scripts/down.sh` | Derruba tudo que o `up.sh` iniciou (containers e rede). `./scripts/down.sh --volumes` apaga também os dados. |
| `./scripts/gates.sh` | Gates do projeto: lint (ESLint), typecheck (`tsc --noEmit`) e testes automatizados (Vitest, unitários e de integração com PostgreSQL real), num ambiente isolado (projeto `catraca-test`, ou o valor de `GATES_PROJECT`) que é sempre derrubado ao final. Sai com código diferente de 0 se algo falhar. |
| `./scripts/npm.sh <args>` | Roda `npm` num container Node 22 com o repositório montado (ex.: `./scripts/npm.sh install zod`). |

Para inspecionar o banco do produto: `docker compose exec db psql -U catraca -d catraca`.

O `up.sh` sobe também o serviço **`worker`** (F03, mesma imagem do app), que aplica as respostas do gateway simulado a cada 250 ms; ele só fica saudável depois de gravar o heartbeat. Logs: `docker compose logs worker` (`worker do gateway iniciado (intervalo 250 ms, escala 1)` na partida e uma linha por ciclo que alterou ingressos).

Para comprar e inspecionar ingressos sem tela nem API, use o utilitário de compra do F03 (uma linha JSON por chamada; exit 0 sucesso, 2 erro de domínio, 1 uso incorreto):
```bash
docker compose exec -T app npx tsx scripts/compra.ts comprar --evento <id> --email <e-mail> --cartao <16 dígitos> [--canal web|partner] [--participante <usr_id>]
docker compose exec -T app npx tsx scripts/compra.ts ingresso --id <tkt_id>
docker compose exec -T app npx tsx scripts/compra.ts vagas --evento <id>
docker compose exec -T app npx tsx scripts/compra.ts rajada --evento <id> [--compras 30] [--cartao 4000000000000001]
```

Para criar uma migração nova (o schema é completo desde o F01; evite se puder):
```bash
docker compose -f docker-compose.test.yml up -d --wait db-test
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/app -w /app -e HOME=/tmp --network catraca-test_default \
  -e DATABASE_URL=postgresql://catraca:catraca@db-test:5432/catraca_test \
  node:22-bookworm-slim npx prisma migrate dev --name <nome> --create-only --skip-generate
docker compose -f docker-compose.test.yml down -v
```

## Endereços e credenciais

- Produto (`$WEB`): http://localhost:3000
- API de parceiros (`$API`): http://localhost:3000, rotas em `/api/partner/*`; chave padrão `catraca-parceiro-dev` no cabeçalho `X-Api-Key`.
- Contas da seed (senha `Catraca@123`): organizador A `orga@catraca.dev`, organizador B `orgb@catraca.dev`, participante `participante@catraca.dev`.

## Regras do projeto

**Processo**
- Tudo em **PT-BR**: documentos, mensagens da interface, commits e PRs.
- **Uma feature por vez**, na ordem das waves do PRD, e **sempre com autorização do usuário** antes de cada passo (spec, implementação de cada etapa, commit, push, PR, avaliação, merge). Mostre o diff antes de cada commit.
- Cada feature é implementada na branch `feat/FXX-<nome>`, com um commit por etapa do `plan.md`, e integrada por **PR aberto como rascunho** (`gh pr create --draft`).
- **Rode os gates ao fim de cada etapa** (`./scripts/gates.sh`) e mostre a saída.
- **Em worktrees paralelas, rode os gates com `GATES_PROJECT=catraca-test-<feature>`** (ex.: `GATES_PROJECT=catraca-test-f02 ./scripts/gates.sh`). **Só uma worktree sobe o produto (`up.sh`) por vez**, porque o projeto `catraca` e a porta 3000 são compartilhados: antes de subir, confira `docker ps` e combine com o usuário. Antes de dar uma feature como pronta, rode de verdade `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh`.
- **Depois que a implementação de uma feature começa, qualquer mudança no `contract.md` precisa de autorização do usuário antes do commit** e é listada no corpo do PR com o commit e o motivo (se veio de uma avaliação reprovada, registre o histórico: eval reprovado → correção → nova avaliação).
- **Quem implementou não avalia.** A avaliação é feita por um subagente novo (contexto vazio) ou por outra sessão, que recebe **só** o caminho do `contract.md` e o hash do commit.
- **Relatórios imutáveis:** cada avaliação gera um arquivo novo em `docs/features/FXX-*/reports/AAAA-MM-DD-eval-NN.md`, commitado sozinho e nunca editado. Item reprovado volta para correção e gera um relatório novo.
- `project-state.json` é a memória do projeto: atualize a cada mudança de status. Uma feature só vai para `done` quando o relatório mais recente aprova todos os itens; antes disso fica `in_review`.

**Técnicas**
- **Toda página ou rota que lê o banco declara `export const dynamic = 'force-dynamic'`.** O `next build` roda no build da imagem, sem banco.
- **Toda operação que pode ocupar vagas, ou que decide com base nelas, usa `withEventLock`** ([src/server/event-lock.ts](src/server/event-lock.ts)) e calcula as vagas com `countOccupiedSeats(tx, …)` dentro da mesma transação. Isso vale para compra, edição de lotação, publicação e cancelamento, e é o que garante R07. Única exceção: o worker do gateway (F03), que nunca aumenta a ocupação e só aplica um `UPDATE … WHERE status = 'pending'` atômico; o lock de linha do Postgres faz esse `UPDATE` esperar um cancelamento em andamento e deixar de casar com ingressos `cancelled`/`refunded` (R11).
- A regra de vagas (R05) existe só em [src/server/seats.ts](src/server/seats.ts): ocupadas = `pending` + `confirmed`; disponíveis = lotação − ocupadas, ou 0 em evento cancelado. Não recalcule em outro lugar.
- **Toda compra passa por `purchaseTicket`** (importado de `@/server/purchase`, que também expõe os erros `invalid_card`/`event_not_available`/`sold_out` e as consultas `getTicket`/`listEventTickets`/`listUserTickets`). Nunca insira ingressos por conta própria: o serviço já valida o cartão, usa `withEventLock` + `countOccupiedSeats`, congela o preço e gera o código único. O status `pending` → `confirmed`/`declined` é responsabilidade exclusiva do `worker`.
- **Mutações da UI seguem o padrão PRG:** formulário HTML nativo (`method="post"`) → Route Handler → `redirect303(path)` ([src/server/http.ts](src/server/http.ts)) com **`Location` relativo** (ex.: `/organizador`). Nunca use `NextResponse.redirect` nem URL montada a partir de `req.url`: com `next start -H 0.0.0.0` o host sai como `0.0.0.0`. Erros voltam por query string (`?erro=<código>`).
- Autorização: páginas usam `requireOrganizer` / `requireParticipant` / `getCurrentUser`; Route Handlers usam `authorizeRequest(req, papel)` ([src/server/auth/guards.ts](src/server/auth/guards.ts)). Evento de outro organizador responde como inexistente (404).
- O compose oficial fixa `GATEWAY_DELAY_SCALE: "1"` (modo do avaliador). Para rodar o produto com atrasos curtos localmente, use um `docker-compose.override.yml` (ignorado pelo git); nunca altere o compose oficial para isso. Os gates já usam `0.01`.
- **Comandos de verificação nos contratos** (lições das emendas de contrato das Waves 3 e 4):
  - **Payload RSC:** o Next repete o texto renderizado dentro de `self.__next_f.push(...)` no mesmo HTML. Conte a tag HTML (ex.: `grep -o '<p>Texto\.</p>'`) ou exija só presença; nunca a contagem da string solta.
  - **Ordenação de enum:** `order by` numa coluna enum do Postgres segue a ordem de declaração do enum, não a alfabética. Use `order by coluna::text`.
  - **Não corte a saída** com `head -N` quando o esperado depende de linhas de vários arquivos (causou a reprovação do C17 da F06); prefira `grep -oh … | sort -u` ou `grep -c` por arquivo.
  - **Ordem dos atributos de `<form>`:** o React 19 (inclusive o embutido no Next 15) sempre escreve `<form action="…" method="…">`, com `action` antes de `method`, qualquer que seja a ordem no JSX. Busque a tag nessa ordem, ou cada atributo separado; nunca `method` antes de `action` (causou a emenda do C05 da F07, commit `2baa172`).
- Datas no fuso fixo `America/Sao_Paulo` (−03:00) via [src/lib/time.ts](src/lib/time.ts); dinheiro em centavos, exibido com `formatBRL` ([src/lib/format.ts](src/lib/format.ts)).

## Convenções de código

- Next.js 15 (App Router) + TypeScript estrito, Prisma 6, PostgreSQL 16, Zod, Vitest. Alias `@/*` → `src/*`.
- Lógica de domínio em `src/server/` (testável sem servidor); páginas e rotas em `src/app/`; utilitários puros em `src/lib/`.
- IDs com prefixo gerados por `newId` (`usr_`, `ses_`, `evt_`, `tkt_`); erros de domínio em `src/server/errors.ts`.
- Testes em `tests/unit/` e `tests/integration/`; use `resetDb` e as fábricas de [tests/helpers/db.ts](tests/helpers/db.ts). Sincronize testes concorrentes com sinais explícitos, não com `sleep` curto.
- Commits: `feat(FXX): …`, `fix(FXX): …`, `test(FXX): …`, `docs(FXX): …`.

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| Enunciado do desafio | [docs/brief.md](docs/brief.md) |
| Plano de execução | [docs/plano-execucao.md](docs/plano-execucao.md) |
| PRD (features, dependências, waves, critérios) | [docs/PRD.md](docs/PRD.md) |
| Pasta de cada feature (spec, plano, contrato, relatórios) | `docs/features/FXX-<nome>/` — ex.: [docs/features/F01-fundacao/](docs/features/F01-fundacao/) com `spec.md`, `plan.md`, `contract.md` e `reports/` |
| Estado do projeto | [project-state.json](project-state.json) |
| Relatório da validação final (Fluxo do avaliador na `main`) | [docs/reports/](docs/reports/) → [2026-12-02-validacao-final.md](docs/reports/2026-12-02-validacao-final.md) |
| Scripts do harness | [scripts/](scripts/) (`up.sh`, `down.sh`, `gates.sh`, `npm.sh`, `docker-entrypoint.sh`; com o produto no ar: `fluxo-avaliador.sh`, que executa os passos 2 a 16 do Fluxo do avaliador por HTTP e sai com 0 só se todas as verificações passarem, e `rajada.sh [rodadas]`, que repete a rajada do passo 15) |
| Compose do produto / dos gates | [docker-compose.yml](docker-compose.yml) / [docker-compose.test.yml](docker-compose.test.yml) |
| Schema e migrações / seed | [prisma/](prisma/) / [src/server/seed.ts](src/server/seed.ts) |
| README (para humanos) | [README.md](README.md) |
