# Catraca

MVP de venda de ingressos para eventos pequenos (shows em bar, workshops, meetups), construído em modo agente com SDD: PRD com features, dependências e waves; spec, plano e contrato por feature; avaliação independente de cada feature; entrega em waves, com waves em paralelo integradas por PRs.

## Como rodar

**Pré-requisitos:** Linux, macOS ou WSL, com **Docker e Compose v2.20+**, Git, bash e curl. Não é preciso ter Node instalado: app, worker, banco e testes rodam em container. A porta 3000 precisa estar livre.

| Ação | Comando |
|---|---|
| Subir (a partir de um clone limpo, com a seed carregada) | `./scripts/up.sh` |
| Derrubar (tudo que a subida iniciou) | `./scripts/down.sh` (apagar também os dados: `./scripts/down.sh --volumes`) |
| Gates (lint, typecheck e testes automatizados com PostgreSQL real) | `./scripts/gates.sh` |

- A primeira subida baixa as imagens e faz o build, o que leva alguns minutos. O `up.sh` aplica as migrações, roda a seed (que pode rodar de novo sem erro) e só termina quando `app`, `db` e `worker` estão saudáveis.
- O produto sobe no modo padrão: gateway de pagamento simulado, com os tempos de resposta do brief, sem nenhuma chave real.
- Os gates sobem um ambiente isolado (projeto compose `catraca-test`), que é sempre derrubado ao final, e saem com código diferente de 0 se algo falhar.
- Fluxo do avaliador automatizado, com o produto no ar: `./scripts/fluxo-avaliador.sh`. Executa os passos 2 a 16 do fluxo público (docs/brief.md) só por HTTP, pelos mesmos formulários que o navegador envia e pelas rotas da API de parceiros, sem acessar banco nem containers. Imprime uma linha `OK`/`FALHOU` por verificação e sai com 0 só se todas passarem. Leva cerca de 2 minutos, porque espera os 45 s do gateway lento duas vezes. Cria eventos e uma conta novos a cada execução, então pode rodar de novo sem derrubar. Os passos 1, 17 e 18 (subir de um clone limpo; gates, derrubar e subir de novo; artefatos) ficam com o avaliador.
- Rajada de compras simultâneas (passo 15 do Fluxo do avaliador, repetido em eventos novos), com o produto no ar: `./scripts/rajada.sh [rodadas]`. Cada rodada cria e publica um evento de lotação 5 e dispara 30 compras pela API; sai com 0 só se todas as rodadas tiverem exatamente 5 × 202 e 25 × 409.

## Endereços

- Produto (`$WEB`): http://localhost:3000
- API de parceiros (`$API`): http://localhost:3000, rotas em `/api/partner/*`

## Credenciais

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `orga@catraca.dev` | `Catraca@123` |
| Organizador B | `orgb@catraca.dev` | `Catraca@123` |
| Participante (seed) | `participante@catraca.dev` | `Catraca@123` |

Chave de parceiro (`$KEY`, cabeçalho `X-Api-Key`): `catraca-parceiro-dev`

## Mapa dos artefatos

| Artefato | Onde está |
|---|---|
| Enunciado do desafio | [docs/brief.md](docs/brief.md) |
| Plano de execução | [docs/plano-execucao.md](docs/plano-execucao.md) |
| PRD (features, Consumes/Provides, grafo de dependências, waves, critérios de aceite e cross-feature, fora de escopo) | [docs/PRD.md](docs/PRD.md) |
| Porta de entrada dos agentes (comandos, regras, mapa) | [AGENTS.md](AGENTS.md) (o [CLAUDE.md](CLAUDE.md) aponta para ele) |
| Estado do projeto (status e relatório mais recente de cada feature) | [project-state.json](project-state.json) |
| Relatório da validação final (Fluxo do avaliador na `main`, a partir de um clone limpo) | [docs/reports/](docs/reports/) → [2026-12-02-validacao-final.md](docs/reports/2026-12-02-validacao-final.md) |
| Scripts do harness | [scripts/](scripts/) (`up.sh`, `down.sh`, `gates.sh`, `npm.sh`, `fluxo-avaliador.sh`, `rajada.sh`, `compra.ts`) |
| Seed / schema e migrações | [src/server/seed.ts](src/server/seed.ts) / [prisma/](prisma/) |

**Features** (cada pasta tem `spec.md`, `plan.md`, `contract.md` e `reports/`):

| Feature | Wave | Pasta | Relatório mais recente | PR |
|---|---|---|---|---|
| F01. Fundação e harness | 1 | [F01-fundacao](docs/features/F01-fundacao/) | [eval-01](docs/features/F01-fundacao/reports/2026-11-30-eval-01.md) | [#1](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/1) |
| F02. Gestão de eventos do organizador | 2 | [F02-eventos](docs/features/F02-eventos/) | [eval-02](docs/features/F02-eventos/reports/2026-11-30-eval-02.md) (eval-01 reprovou o C24) | [#3](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/3) |
| F03. Motor de compra e gateway simulado | 2 | [F03-compra](docs/features/F03-compra/) | [eval-01](docs/features/F03-compra/reports/2026-11-30-eval-01.md) | [#2](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/2) |
| F04. Vitrine e Meus ingressos | 3 | [F04-vitrine](docs/features/F04-vitrine/) | [eval-01](docs/features/F04-vitrine/reports/2026-12-01-eval-01.md) | [#4](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/4) |
| F05. API de parceiros | 3 | [F05-api-parceiros](docs/features/F05-api-parceiros/) | [eval-01](docs/features/F05-api-parceiros/reports/2026-12-01-eval-01.md) | [#5](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/5) |
| F06. Check-in e painel | 3 | [F06-checkin-painel](docs/features/F06-checkin-painel/) | [eval-02](docs/features/F06-checkin-painel/reports/2026-12-01-eval-02.md) (eval-01 reprovou o C17) | [#6](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/6) |
| F07. Cancelamento de evento | 4 | [F07-cancelamento](docs/features/F07-cancelamento/) | [eval-01](docs/features/F07-cancelamento/reports/2026-12-02-eval-01.md) | [#7](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/7) |

**PRs das waves paralelas** (cada feature na sua branch e na sua worktree, com sessões de agente simultâneas, integradas à `main` por merge commit). Horários dos commits em UTC, como a API do GitHub devolve (`gh api repos/filipesouzadeveloper/DesafioCatracaAgente/pulls/<n>/commits`), com o equivalente em −03:00 ao lado:

| Wave | PR | 1º commit | Último commit |
|---|---|---|---|
| 2 | [#2 F03. Motor de compra](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/2) | `2039137` 2026-11-30T21:57:28Z (2026-11-30 18:57:28 −03:00) | `92dd39f` 2026-12-01T00:01:40Z (2026-11-30 21:01:40 −03:00) |
| 2 | [#3 F02. Gestão de eventos](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/3) | `d83681b` 2026-11-30T21:59:05Z (2026-11-30 18:59:05 −03:00) | `6e3b86a` 2026-12-01T00:05:54Z (2026-11-30 21:05:54 −03:00) |
| 3 | [#4 F04. Vitrine e Meus ingressos](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/4) | `d1bbd83` 2026-12-01T14:00:09Z (2026-12-01 11:00:09 −03:00) | `1fb3a94` 2026-12-01T15:41:58Z (2026-12-01 12:41:58 −03:00) |
| 3 | [#5 F05. API de parceiros](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/5) | `f9be6ba` 2026-12-01T14:01:08Z (2026-12-01 11:01:08 −03:00) | `fccb288` 2026-12-01T15:35:37Z (2026-12-01 12:35:37 −03:00) |
| 3 | [#6 F06. Check-in e painel](https://github.com/filipesouzadeveloper/DesafioCatracaAgente/pull/6) | `983c65e` 2026-12-01T14:02:52Z (2026-12-01 11:02:52 −03:00) | `709683c` 2026-12-01T15:39:12Z (2026-12-01 12:39:12 −03:00) |

Em cada wave, o primeiro commit de cada PR é anterior ao último commit dos outros. O corpo de cada PR lista as emendas de contrato feitas depois do início da implementação, com o commit e o motivo, e o histórico das avaliações reprovadas.

## Decisões

**Stack e por quê.** Next.js 15 (App Router) com TypeScript estrito, Prisma 6, PostgreSQL 16, Zod e Vitest, tudo em Docker Compose (`db`, `app` e `worker`).
- Um único runtime (Node, o mesmo da máquina do avaliador) e uma única base de código servem as páginas, as rotas da API de parceiros e o worker do gateway, com a lógica de domínio em `src/server/` testável sem servidor.
- As telas são renderizadas no servidor, com formulários HTML nativos no padrão PRG (POST → Route Handler → `303` com `Location` relativo). Isso dispensa estado no cliente e deixa cada efeito verificável com `curl`.
- O PostgreSQL dá transações com trava de linha, a base de R07 e R11. O Prisma cuida do schema e das migrações, e o SQL cru entra onde a atomicidade importa.
- Os testes de integração rodam contra um PostgreSQL real, nunca contra mocks, porque é ali que a concorrência acontece.

**Como R07 foi garantida sob concorrência.**
- Toda operação que ocupa vagas ou decide com base nelas (compra pela vitrine e pela API, edição de lotação, publicação, cancelamento) passa por `withEventLock` ([src/server/event-lock.ts](src/server/event-lock.ts)). Ele abre uma transação e trava a linha do evento com `SELECT … FOR UPDATE`.
- Dentro da mesma transação, as vagas são contadas por `countOccupiedSeats` ([src/server/seats.ts](src/server/seats.ts), o único lugar com a regra R05: ocupadas = `pending` + `confirmed`) antes de inserir o ingresso.
- Compras simultâneas do mesmo evento são serializadas pelo banco: a 6ª compra num evento de lotação 5 só lê as vagas depois do commit da 5ª e recebe `sold_out`. Eventos diferentes não disputam a mesma trava.
- Toda compra passa por `purchaseTicket`. Nenhum outro código insere ingressos.
- A prova é repetida em várias camadas:
  - testes de rajada com chamadas simultâneas sincronizadas por sinais explícitos, sem `sleep` ([purchase.burst](tests/integration/purchase.burst.test.ts) com 10 rodadas de 30 compras em eventos novos de lotação 5, [partner.burst](tests/integration/partner.burst.test.ts) com 5 rodadas pela rota da API, [cancellation.concurrency](tests/integration/cancellation.concurrency.test.ts), este com 5 rodadas de 30 compras e um cancelamento no meio);
  - o `scripts/rajada.sh`, que repete o passo 15 do fluxo contra o produto real em eventos novos;
  - os contratos, que exigem rodar os testes de concorrência mais de uma vez.

**Como a resposta assíncrona do gateway foi implementada.**
- Na compra, o gateway simulado ([src/server/gateway/simulator.ts](src/server/gateway/simulator.ts)) decide o resultado e o atraso pelo final do cartão, conforme a tabela do brief.
- O ingresso é gravado como `pending`, com o resultado (`gateway_outcome`) e o instante da resposta (`gateway_respond_at`). A compra responde na hora (`202` na API, redirecionamento na vitrine), sem esperar o gateway.
- O serviço `worker` ([src/server/gateway/worker.ts](src/server/gateway/worker.ts)), com a mesma imagem do app, roda a cada 250 ms um único `UPDATE` atômico. Esse `UPDATE` só casa ingressos ainda `pending` com resposta vencida: aprovado → `confirmed`, recusado → `declined`, o que libera a vaga.
- **Resposta que chega depois de um cancelamento não muda nada (R11).**
  - O cancelamento trava o evento e muda todos os ingressos ativos com um único `UPDATE … SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END`.
  - Se o worker estiver no meio de um ciclo, um dos dois espera a trava de linha do outro.
  - Em READ COMMITTED, o `UPDATE` que esperou reavalia o `WHERE` e não casa mais o que o outro mudou. Um teste determinístico prova a janela: o worker confirma um ingresso enquanto o cancelamento espera, e o ingresso termina `refunded`.
  - Dois `UPDATE`s separados (estornos e cancelamentos) deixariam essa janela aberta.
- Os atrasos do gateway são configuráveis por `GATEWAY_DELAY_SCALE`:
  - o compose oficial fixa `1`, o modo do avaliador;
  - os gates usam `0.01`;
  - para encurtar os atrasos localmente, usa-se um `docker-compose.override.yml` ignorado pelo git.

**Como a avaliação foi isolada do implementador.**
- Quem implementou não avalia. Cada feature foi avaliada por uma sessão nova do Claude Code, aberta numa pasta separada e sem o contexto da implementação.
- O avaliador recebe só o caminho do `contract.md` e o hash do commit. Ele faz um clone limpo do repositório nesse commit e executa os comandos do contrato na ordem, sem alterar código, testes, scripts ou documentos.
- Cada avaliação gera um relatório novo em `docs/features/FXX-*/reports/AAAA-MM-DD-eval-NN.md`, com:
  - data e hora;
  - o commit avaliado;
  - a ferramenta e o modelo usados;
  - os pré-requisitos conferidos;
  - o veredito de cada item com a evidência (saída real dos comandos).
- O relatório é commitado sozinho e nunca editado: cada um aparece num único commit (`git log --format="%h %ad" --date=iso -- <relatório>`).
- Item reprovado volta para correção e para uma nova avaliação, com relatório novo:
  - F02: o eval-01 reprovou o C24, porque o teste de concorrência citava colunas do gateway, que o contrato pedia para não aparecerem; o teste foi ajustado (`44a7475`), sem mudança no código do produto, e o eval-02 aprovou;
  - F06: o eval-01 reprovou o C17 por um erro no comando do contrato, que foi corrigido sem mudança de código, e o eval-02 aprovou.
- Depois que a implementação começa, qualquer mudança no contrato precisa de autorização do usuário e fica listada no PR.
- Uma feature só vai para `done` no `project-state.json` quando o relatório mais recente aprova todos os itens.

### Melhorias futuras

Ficaram de fora, de propósito, para não colocar na `main` código que nenhum avaliador verificou depois das avaliações:
- Unificar os dois helpers de sinal dos testes concorrentes (`deferred` em `tests/helpers/events.ts` e `createSignal` em `tests/helpers/async.ts`).
- Migrar a configuração `package.json#prisma` (seed) para `prisma.config.ts`, já que o Prisma 6 marca a configuração no `package.json` como obsoleta e a remove no Prisma 7.
