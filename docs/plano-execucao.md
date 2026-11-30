> Plano aprovado pelo usuário em 2026-11-30. Status: **Etapa 0 concluída** (repositório criado e clonado no WSL Ubuntu em `~/DesafioCatracaAgente`). Próximo passo: **Etapa 1 (PRD)**. O enunciado completo está em [`docs/brief.md`](brief.md).

# Plano — Catraca: do brief ao produto em modo agente

## Contexto
Trabalho da Pós (módulo "Desenvolvimento em modo agente"). Precisamos entregar, num repositório público no GitHub, o MVP da Catraca (venda de ingressos) construído por agentes com SDD: PRD com features, dependências e waves; spec, plano e contrato por feature; relatórios de avaliação feitos por um agente independente; arquivo de estado; harness (subir, derrubar, gates, seed, AGENTS.md); uma wave em paralelo integrada por PRs; e README. A pasta atual está vazia: começamos do zero.

**Forma de trabalho combinada:** tudo em PT-BR; implementamos **uma feature por vez** e **eu peço sua autorização antes de cada etapa** (PRD → specs → cada feature → cada avaliação → cada PR/merge).

## Decisões já tomadas
- **Stack:** Next.js (App Router, TypeScript) + Prisma + PostgreSQL, tudo em Docker Compose. Um único app serve a UI (SSR, server actions) e a API de parceiros (`/api/partner/*`). Um container `worker` (mesma imagem) processa as respostas do gateway.
- **Ambiente:** WSL (Ubuntu) + Docker Desktop. O repositório fica no filesystem do WSL (ex.: `~/catraca`), com scripts bash e quebras de linha LF (`.gitattributes`). Recomendo reabrir o Claude Code dentro do WSL nessa pasta antes de começar a codar.
- **Wave paralela:** git worktrees + 2 sessões do Claude Code rodando ao mesmo tempo (tmux ou dois terminais), uma por branch, com PRs separados.
- **GitHub:** `gh` autenticado; eu crio o repo público e abro os PRs (sempre confirmando com você antes).

## Arquitetura técnica (resumo)
- **Endereços:** `$WEB = $API = http://localhost:3000`. Postgres só na rede interna do compose (ou numa porta alternativa).
- **Modelo:** `User` (role: ORGANIZER | PARTICIPANT, senha com bcrypt), `Event` (status DRAFT | PUBLISHED | CANCELLED, capacity, priceCents, startsAt, ownerId), `Ticket` (status pending | confirmed | declined | cancelled | refunded, code único de 8 caracteres, priceCents congelado na compra, checkedIn, channel web | partner, buyerEmail, userId opcional, gatewayResult e gatewayDueAt).
- **R07 sob concorrência:** a compra roda numa transação com `SELECT … FROM events WHERE id = $1 FOR UPDATE`, conta as vagas ocupadas (pendentes + confirmados), insere o ingresso ou responde sold_out. Edição de lotação e cancelamento usam o mesmo lock, então a ordem entre eles fica serializada. **Prova:** um teste de integração dispara 30 compras simultâneas, várias rodadas, em eventos novos (roda nos gates), mais o script `scripts/rajada.sh`, que repete o passo 15 do fluxo do avaliador.
- **Gateway assíncrono:** na compra, o simulador decide o resultado e o momento da resposta a partir do final do cartão (atraso multiplicado por `GATEWAY_DELAY_SCALE`, que vale 1 no modo padrão) e grava isso no ingresso. O `worker` faz polling a cada ~500 ms e aplica `UPDATE … WHERE status = 'pending'`. Assim a compra responde na hora (202 com pending) e uma resposta que chega depois do cancelamento não muda nada (R11). Como tudo fica persistido, sobrevive a um restart.
- **Cancelamento:** numa única transação com o lock, o evento vira CANCELLED, os confirmados viram refunded e os pendentes viram cancelled, tudo síncrono (bem dentro do limite de 10 s).
- **Check-in:** segue a ordem de R10, com um `UPDATE … WHERE checked_in = false` atômico para impedir entrada dupla.
- **Painel:** contagens agregadas; a receita soma o `priceCents` congelado dos confirmados.
- **Acesso (R13):** toda consulta da área de organizador filtra por `ownerId = sessão`; evento de outro organizador cai no mesmo 404 de evento inexistente; um middleware bloqueia participante e visitante.

## Divisão em features (proposta para o PRD)
| ID | Feature | Provê | Consome | Wave |
|---|---|---|---|---|
| F01 | Fundação e harness: compose, scripts, schema Prisma completo, auth (cadastro, login e logout de participante, login de organizador), seed, AGENTS.md, módulo de vagas (R05) e helper de lock | DB, sessão e papéis, `seats.ts`, `lockEvent()` | — | 1 |
| F02 | Gestão de eventos do organizador: criar, editar, publicar, página de gestão com URL própria, isolamento por dono (R01–R04, R13) | Eventos publicados, página de gestão `/organizador/eventos/[id]` | F01 | 2 ‖ |
| F03 | Motor de compra e gateway simulado: serviço de compra com lock, códigos, worker (R05–R09) | `purchaseTicket()`, ciclo de vida do ingresso | F01 | 2 ‖ |
| F04 | Vitrine e Meus ingressos: vitrine pública, compra pelo participante, "Ingressos esgotados" (R02, R06, R07, R09) | UI do participante | F02, F03 | 3 |
| F05 | API de parceiros: as 3 rotas do contrato fixo e a chave | `/api/partner/*` | F02, F03 | 3 |
| F06 | Check-in e painel (R10, R12) | Check-in e painel na página de gestão | F02, F03 | 3 |
| F07 | Cancelamento de evento (R11) | Cancelamento irreversível com estornos | F02, F03, F04, F05, F06 | 4 |

- **Wave paralela obrigatória:** Wave 2 (F02 ‖ F03), em worktrees e com 2 sessões. A Wave 3 pode ser feita em paralelo também, se der tempo; senão, fica sequencial.
- Cada aresta do grafo ganha pelo menos um critério cross-feature no PRD (ex.: "compra pela API aparece no painel do F06", "evento cancelado no F07 some da vitrine do F04 e da API do F05"). R01–R13 ficam todas citadas.

## Estrutura de artefatos no repositório
```
AGENTS.md                      # porta de entrada dos agentes (comandos, regras, mapa)
CLAUDE.md                      # aponta para AGENTS.md
README.md
project-state.json             # status por feature e caminho do relatório mais recente
docs/PRD.md
docs/features/F0X-<nome>/spec.md | plan.md | contract.md | reports/AAAA-MM-DD-eval-NN.md
scripts/up.sh | down.sh | gates.sh | rajada.sh | fluxo-avaliador.sh
docker-compose.yml | docker-compose.test.yml | Dockerfile
prisma/schema.prisma | prisma/seed.ts (idempotente, com upsert)
src/...                        # app Next.js
worker/...                     # loop do gateway
```
- `up.sh`: `docker compose up -d --build --wait`. O entrypoint do app roda `prisma migrate deploy` e a seed. O healthcheck garante que a página responde.
- `down.sh`: `docker compose down --remove-orphans`.
- `gates.sh`: num compose de testes isolado, roda lint, typecheck e vitest (unitário + integração com Postgres real, incluindo a rajada de concorrência com `GATEWAY_DELAY_SCALE` baixo), depois derruba esse compose.
- **Seed:** organizador A (`orgA@catraca.dev`), organizador B, participante; senhas e chave de parceiro (`PARTNER_API_KEY`, com valor padrão no compose) documentadas no README.

## Etapas de execução (cada uma pede sua autorização)
0. **Setup:** pasta no WSL, `git init`, `.gitattributes`, `gh repo create` (público), commit inicial.
1. **PRD:** gerar `docs/PRD.md` com a skill `prd-writer`, a partir do brief e da tabela acima. Você revisa.
2. **Specs da Wave 1:** spec, plano e contrato do F01 com a skill `spec-writer`. Você revisa.
3. **Implementar F01** (skill `implement-feature`, um commit por fase) → PR → **avaliação independente**: um subagente novo, sem contexto, recebe só o contrato e o commit, executa os itens e escreve um relatório novo em `reports/`, com data, commit, ferramenta e modelo, e veredito com evidência por item. Se algo reprovar: correção feita por quem implementou, depois um novo relatório `eval-02` (os relatórios antigos nunca são editados) → merge → atualizar `project-state.json`.
4. **Wave 2 em paralelo:** specs F02 e F03 (modo batch) → crio os 2 worktrees/branches → você abre 2 sessões do Claude Code (eu passo os comandos exatos) → implementação simultânea → 2 PRs → avaliação de cada um → resolver conflitos → merge.
5. **Wave 3:** F04, F05 e F06, seguindo o mesmo ciclo spec → implementação → avaliação → PR.
6. **Wave 4:** F07, mesmo ciclo.
7. **Fechamento:** `fluxo-avaliador.sh` (passos 2–16 via API/curl, com a parte da UI verificada pelo avaliador) contra a main, **a partir de um clone limpo**; rajada repetida várias vezes; README completo (como rodar, endereços, credenciais, mapa, links dos PRs da wave paralela, decisões); conferir `project-state.json` e garantir que cada relatório aparece em um único commit.

## Rastreabilidade com o enunciado (checklist)

### Tecnologias e restrições
- Agente: Claude Code em todas as etapas (implementador, avaliador e as 2 sessões da wave paralela). Git + GitHub com PRs. Docker.
- A máquina do avaliador tem **só Linux/macOS, Docker, Git e Node LTS**. Por isso:
  - os scripts são bash puro + `docker compose` + `curl`, sem `make`, `jq` ou npm no host;
  - Node, Postgres e testes rodam **todos em container**, inclusive os gates. Nenhum runtime além do Node fica fora de container (nem mesmo `npm install` no host).
- Desenvolvimento no WSL (exigência do enunciado para Windows), arquivos em LF e scripts com permissão de execução (`git update-index --chmod=+x`).
- O compose usa um nome de projeto fixo (`name: catraca`), para o `down` encontrar tudo o que o `up` criou.

### Restrições não negociáveis (os pontos que derrubaram a 1ª tentativa)
- **Quem implementou não avalia.** O avaliador é sempre um subagente novo (contexto vazio) ou outra sessão. Ele recebe só o caminho do contrato e o commit, e registra ferramenta e modelo.
- **Relatórios imutáveis:** cada avaliação gera um arquivo novo (`eval-01`, `eval-02`, …), commitado sozinho e nunca editado. Correções geram um novo relatório.
- **Features que se encontram:** os critérios cross-feature do PRD cobrem cada aresta do grafo (F02→F01, F03→F01, F04→F02/F03, F05→F02/F03, F06→F02/F03, F07→F02…F06). Cada um aparece no mapeamento de pelo menos um contrato. Os três bugs da 1ª tentativa viram critérios explícitos: evento cancelado → check-in "Evento cancelado"; estorno nunca conta na receita; lotação sob concorrência.
- **Estado do projeto:** `project-state.json` é atualizado a cada merge e confere com a realidade na entrega.

### Fora de escopo (não faremos; vai para a seção do PRD)
Deploy e ambientes não locais; gateway real, e-mail e notificações; app mobile e acabamento visual (UI simples e funcional); cadastro de organizador pelo produto; mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência pelo participante; tempo real (basta recarregar); fusos múltiplos (fuso fixo `America/Sao_Paulo`, com `startsAt` em ISO e offset `-03:00`).

### Dicas finais incorporadas
- **Atraso configurável:** `GATEWAY_DELAY_SCALE` (padrão 1 = tempos do brief, usado pelo avaliador; nos testes, ex.: 0.01). O compose padrão nunca altera esse valor.
- **Concorrência provada várias vezes:** o teste de integração roda N rodadas (ex.: 10) de 30 compras em eventos novos, e `scripts/rajada.sh` repete o passo 15 em K eventos novos. Pool de conexões do Prisma ajustado (`connection_limit`/`pool_timeout`) para 30 requisições simultâneas não estourarem timeout, com `next start` (build de produção, não dev).
- **Fluxo completo contra a main a partir de um clone limpo** depois do último merge (etapa 7), não só os relatórios.

### Fluxo do avaliador × features (o que cada passo exige do produto)
| Passo | Exigência | Feature |
|---|---|---|
| 1, 17 | `up` num clone limpo com seed; `down` sem containers nem porta; subir de novo; seed idempotente; gates passam | F01 |
| 2–4 | Rascunho invisível na vitrine e na API; data de ontem rejeitada; publicar → `availableSeats 2`, `priceCents 10000` | F02, F04, F05 |
| 5 | Cadastro de participante pela UI; compra na vitrine com cartão de 16 dígitos; "Meus ingressos" mostra pendente → confirmado em ≤5 s (recarregando), com evento, status e código | F01, F03, F04 |
| 6–8 | 202 pending; vaga ocupada enquanto pendente; 409 sold_out na API e "Ingressos esgotados" na vitrine; recusa lenta (0004) libera a vaga em ~30–40 s | F03, F04, F05 |
| 9 | Reduzir lotação abaixo das ocupadas → rejeitado; preço R$ 150,00 (aceitar "150,00" e "150") + lotação 3 → aceito; painel 3/0/0/0/R$ 350,00/0 | F02, F06 |
| 10 | 4 mensagens exatas de check-in; Check-ins 1; URL própria da gestão | F06 |
| 11 | B não vê E1 nem pela lista nem pela URL; participante e visitante bloqueados; código de outro evento → "Ingresso inválido para este evento" | F02, F06, F05 |
| 12–14 | Cancelar a partir da página já aberta; sai da vitrine e da API; 404 event_not_available; T6 refunded e T5 cancelled em ≤10 s; T5 continua cancelled depois da resposta tardia do gateway; formulário de edição indisponível (e servidor rejeita); check-in → "Evento cancelado"; painel 0/0/0/0/R$ 0,00/1 | F07 |
| 15 | 30 simultâneas → exatamente 5×202 e 25×409, duas vezes; painel Confirmados 5 em ≤10 s | F03, F05, F06 |
| 16 | 401 unauthorized nas 3 rotas (sem chave e com chave errada), também em GET de ticket; ordem dos erros 422 → 404 → 409; ticket_not_found | F05 |
| 18 | Artefatos, relatórios em commit único, PRs da wave paralela | Etapas 1–7 |

### Critérios de aceite do enunciado → onde são atendidos
- **Ambiente e harness:** F01 + etapa 7 (verificação em clone limpo). Modo simulado sem chave de pagamento: não existe variável de chave real.
- **Produto e API de parceiros:** F02–F07, conforme a tabela acima; o contrato de cada feature tem itens via curl/teste que reproduzem os passos.
- **Especificação:** PRD (≥5 features: temos 7, com provê/consome, grafo, waves, fora de escopo, critérios cross-feature por aresta, R01–R13 citadas) + spec/plan/contract por feature com mapeamento critério→item.
- **Avaliação e estado:** relatórios com data, commit, ferramenta e modelo, e veredito com evidência por item; o mais recente de cada feature aprova tudo; `project-state.json` com todas as features `done` e caminhos que existem (verificado por um teste/gate simples).
- **Paralelismo:** Wave 2 em 2 worktrees, com 2 sessões simultâneas. Para garantir a prova ("o 1º commit de cada PR é anterior ao último commit do outro"), as duas sessões fazem e enviam o 1º commit (fase 1) antes de qualquer uma terminar; eu confiro as datas dos commits antes do merge. Merge com **merge commit** (sem squash), para preservar o histórico; os links dos PRs vão no README.

### Regras de entrega
- Repositório **público**, **um projeto só**, tudo na **main**; os PRs da wave paralela continuam visíveis (as branches podem ser apagadas depois).
- README com as seções obrigatórias: **Como rodar** (pré-requisitos e comandos), **Endereços** ($WEB, $API), **Credenciais** (A, B, participante, chave), **Mapa dos artefatos** (PRD, pastas das features, estado, AGENTS.md, links dos PRs) e **Decisões** (stack e por quê, R07 sob concorrência, gateway assíncrono, isolamento da avaliação).
- Esforço de referência: 8–12 h. Wave 3 em paralelo só se sobrar tempo.

## Verificação
- `./scripts/gates.sh` passa na main (testes automatizados incluídos).
- Num clone limpo: `./scripts/up.sh` → produto em http://localhost:3000 com seed; `./scripts/down.sh` → `docker ps` vazio e porta 3000 sem resposta; subir de novo funciona.
- `scripts/fluxo-avaliador.sh` executa os passos do fluxo público via curl, incluindo a rajada 30→5×202 / 25×409 em E4 e E5.
- Verificação manual na UI: vitrine, "Meus ingressos", página de gestão, mensagens de check-in, acesso cruzado entre A, B, participante e visitante.
- `git log --format="%h %ad" -- docs/features/*/reports/*.md` mostra um único commit por relatório.
