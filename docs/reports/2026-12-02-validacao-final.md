# Relatório da validação final: Fluxo do avaliador na main

- **Data e hora:** 2026-12-02, das 10:30:42 às 10:39:02 (−03:00, America/Sao_Paulo)
- **Commit avaliado:** `9e8c68141f1602754779667648578f9155a96a75` (topo de `origin/main`: `git ls-remote origin main` → `9e8c68141f1602754779667648578f9155a96a75	refs/heads/main`)
- **Ferramenta e modelo do avaliador:** Claude Code (extensão VS Code), modelo Claude Opus 5.5 (`claude-opus-5-5`). Agente sem participação na implementação, com contexto separado
- **Enunciado:** `docs/brief.md`, seções "Critérios de aceite", "Fluxo do avaliador" e "Entregável"
- **Local de execução:** clone limpo em `/tmp/catraca-final` (pasta apagada antes do clone), WSL2 (`Linux 6.6.87.2-microsoft-standard-WSL2`); Docker 29.9.3, Docker Compose v5.7.0, git 2.53.0
- **Método:** todos os comandos rodaram em sequência, a partir da raiz do clone. Nenhum código, teste, script ou documento do projeto foi alterado. O único arquivo novo é este relatório.

## Pré-requisitos conferidos

| Pré-requisito | Situação | Evidência |
|---|---|---|
| GNU grep | OK | `unset -f grep; unalias grep` → `type grep`: `grep is /usr/bin/grep`; `grep (GNU grep) 3.12` |
| Nenhum container `catraca` / `catraca-test` rodando | OK | `docker ps --format '{{.Names}}\t{{.Status}}'` → saída vazia |
| Porta 3000 livre | OK | `curl -sS -m 5 http://localhost:3000` → `curl: (7) Failed to connect to localhost port 3000 after 0 ms`; `exit=7` |
| Clone limpo no commit avaliado | OK | `rm -rf /tmp/catraca-final && git clone … && git checkout 9e8c681…` → `git rev-parse HEAD` = `9e8c68141f1602754779667648578f9155a96a75` = `origin/main` |
| Banco zerado antes de subir | OK | `./scripts/down.sh --volumes` → `Catraca derrubado.` |

## Verificação do script `scripts/fluxo-avaliador.sh` contra o brief

Li o script inteiro (359 linhas) antes de rodá-lo. Ele exercita o produto só por HTTP: os formulários das telas com curl e cookies, e as três rotas da API de parceiros. Cada verificação corresponde ao passo do brief com os mesmos valores, mensagens e prazos:

| Passo | O que o brief pede | O que o script confere |
|---|---|---|
| 2 | E1 lotação 2, R$ 100,00, data no mês seguinte, sem publicar; fora da vitrine deslogada e da API | cria E1 com `capacity=2`, `price=100,00`, data +30 dias; `303 …?ok=criado`; vitrine sem `data-evento="$E1"`; listagem da API sem o id |
| 3 | data de ontem rejeitada | data −1 dia → `303 /organizador/eventos/novo?erro=data_passada` |
| 4 | publicado aparece na vitrine e na API com `availableSeats` 2 e `priceCents` 10000 | `?ok=publicado`; presente na vitrine; `"2 10000"` |
| 5 | conta nova pela interface; compra na vitrine com final 0001; pendente e, em até 5 s, confirmado em "Meus ingressos" com evento, status e código | `POST /api/auth/register` → `303 /`; compra → `303 /meus-ingressos?ok=compra`; `data-status="pending"` + nome do evento + código; laço até 5000 ms por `confirmed` e rótulo `confirmado` |
| 6 | compra API final 0004 → 202 pending; `availableSeats` 0 | `"202 pending"`; `availableSeats` 0 |
| 7 | antes de 30 s: 409 sold_out na API e "Ingressos esgotados" na vitrine para o participante | `409 {"error":"sold_out"}`; texto `Ingressos esgotados` na página com o cookie do participante; tempo < 30000 ms |
| 8 | 45 s após o passo 6: T2 declined, `availableSeats` 1; T3 (0001) confirmed em até 5 s | espera até t6 + 45000 ms; `declined`; `1`; T3 confirmado com limite 5000 ms |
| 9 | lotação 1 rejeitada; R$ 150,00 e lotação 3 aceitos; T4; painel 3/0/0/0/R$ 350,00/0 | `?erro=lotacao_ocupadas`; `?ok=atualizado`; T4 confirmado; painel `confirmados=3 pendentes=0 checkins=0 vagas=0 receita=R$ 350,00 estornados=0` |
| 10 | C1 → Entrada liberada; C1 → Ingresso já utilizado; C2 → Ingresso não confirmado; ZZZZZZZZ → Ingresso inválido para este evento; Check-ins 1 | as quatro mensagens exatas do brief; `checkins=1` |
| 11 | B não vê E1 na lista nem pelo endereço; B cria e publica E2 (1, R$ 20,00), compra pela API (C3); participante da seed e visitante sem dados de E1; C3 no check-in de E1 → inválido | lista de B sem nome nem id; endereço → 404 "Evento não encontrado" sem nome, painel nem C1; E2 na listagem; compra 202; participante → 403 sem dados; visitante → 3xx para `/entrar` sem dados; C3 → `Ingresso inválido para este evento` |
| 12 | E3 (5, R$ 50,00); T5 (0003) e T6 (0001); T6 confirmed; cancelar antes de 30 s de T5 | T6 `confirmed`; T5 ainda `pending`; cancelamento `?cancelamento=ok` com tempo < 30000 ms |
| 13 | fora da vitrine e da API; compra 404 event_not_available; em até 10 s T6 refunded e T5 cancelled; gestão não permite editar | ausente da vitrine e da API; `404 {"error":"event_not_available"}`; T6 `refunded` com limite 10000 ms; T5 `cancelled`; sem formulários de editar/publicar; edição forjada → `?erro=cancelado` |
| 14 | 45 s após T5: T5 cancelled; C6 → Evento cancelado; painel 0/0/0/0/R$ 0,00/1 | espera até t5 + 45000 ms; `cancelled`; `Evento cancelado`; painel exato |
| 15 | E4 e E5 (5, R$ 10,00): 30 compras simultâneas → 5×202 e 25×409; em até 10 s Confirmados 5 e Vagas 0 | `seq 30 \| xargs -P 30` com o mesmo curl do brief; `5×202 25×409`; painel `confirmados=5 vagas=0` com laço até 10000 ms |
| 16 | três rotas sem chave e com chave errada → 401 unauthorized; cartão `123` → 422 invalid_request; ticketId inexistente → 404 ticket_not_found | as três rotas, cada uma sem cabeçalho e com `X-Api-Key: chave-errada`; corpos e status exatos |

Ressalva sem impacto no veredito: o passo 12 do brief pede para "deixar a página de gestão de E3 aberta". Num fluxo por HTTP isso não tem equivalente, mas o passo 13 do script carrega a página de gestão depois do cancelamento e confere que ela não tem os formulários de edição nem de publicação.

## Resultados

| Item | Veredito | Evidência |
|---|---|---|
| Passo 1. Subida a partir de um clone limpo | APROVADO | `./scripts/up.sh` → `up exit=0 tempo=50s`; `Container catraca-db-1 Healthy` / `Container catraca-app-1 Healthy` / `Container catraca-worker-1 Healthy`; `docker compose ps` → `app Up 12 seconds (healthy)`, `db Up 14 seconds (healthy)`, `worker Up 5 seconds (healthy)`; `curl /api/health` → `{"status":"ok"}` `HTTP 200` |
| Passos 2 a 16, 1ª execução de `./scripts/fluxo-avaliador.sh` | APROVADO | `exit=0 tempo=110s`; `resumo: 66 verificações, todas OK (passos 2 a 16)`. Linhas completas no Anexo A |
| Passos 2 a 16, 2ª execução seguida, sem derrubar | APROVADO | `exit=0 tempo=111s`; `resumo: 66 verificações, todas OK (passos 2 a 16)`. Linhas completas no Anexo B |
| Passo 2. Rascunho fora da vitrine e da API (R02) | APROVADO | 1ª: `passo 2 OK      vitrine deslogada não mostra o rascunho E1` / `passo 2 OK      listagem da API não mostra o rascunho E1`; 2ª: idem |
| Passo 3. Data no passado rejeitada (R01) | APROVADO | `passo 3 OK      evento com a data de ontem é rejeitado` (nas duas execuções; ontem = `2026-12-01T20:00`) |
| Passo 4. Publicado na vitrine e na API (R02) | APROVADO | `passo 4 OK      E1 na API com availableSeats 2 e priceCents 10000` (nas duas) |
| Passo 5. Compra na vitrine, pendente e confirmada em até 5 s (R06, R08, R09) | APROVADO | 1ª: `Meus ingressos mostra o ingresso pendente, com o evento e o código C1=6AKRSFER` / `confirmado em Meus ingressos em 2944 ms (limite 5000)`; 2ª: `C1=5PTCUESP` / `2602 ms` |
| Passo 6. Compra pela API 202 pending, vaga ocupada (R05, R06) | APROVADO | `compra pela API (final 0004) responde 202 pending (T2=tkt_m4irk6px3dfe, C2=MY2ESGQP)` / `E1 na API com availableSeats 0` |
| Passo 7. Esgotado: 409 sold_out e "Ingressos esgotados" (R07) | APROVADO | `compra pela API com E1 lotado responde 409 sold_out` / `a vitrine exibe Ingressos esgotados para o participante` / `verificações feitas 126 ms depois do passo 6` (2ª: `106 ms`) |
| Passo 8. Recusa libera a vaga; T3 confirmado em até 5 s (R08) | APROVADO | `T2 está declined depois de 45 s` / `E1 volta a ter availableSeats 1` / `T3 confirmed em 3093 ms (limite 5000)` (2ª: `3929 ms`) |
| Passo 9. Lotação abaixo das ocupadas rejeitada, aumento aceito, receita com preço vigente (R03, R12) | APROVADO | `reduzir a lotação de E1 para 1 é rejeitado` / `preço R$ 150,00 e lotação 3 são aceitos` / `passo 9 OK      painel de E1` (esperado `confirmados=3 pendentes=0 checkins=0 vagas=0 receita=R$ 350,00 estornados=0`) |
| Passo 10. Mensagens de check-in de R10 | APROVADO | `check-in de C1` (Entrada liberada) / `check-in de C1 de novo` (Ingresso já utilizado) / `check-in de C2` (Ingresso não confirmado) / `check-in de ZZZZZZZZ` (Ingresso inválido para este evento) / `painel de E1 mostra Check-ins 1` |
| Passo 11. Isolamento entre organizadores e papéis (R13) | APROVADO | `lista de eventos de B não mostra E1 (status, nome, id)` / `B no endereço de E1: 404 sem dados de E1` / `participante da seed no endereço de E1: 403 sem dados de E1` / `visitante no endereço de E1: redirecionado (3xx) para /entrar sem dados de E1` / `A: C3 (de E2) no check-in de E1` |
| Passo 12. Cancelamento com T5 pendente e T6 confirmado (R11) | APROVADO | `T6 confirmed (C6=XUVFYV7T) 3432 ms depois da compra de T5` / `T5 ainda pending antes do cancelamento` / `E3 cancelado 3478 ms depois da compra de T5` (2ª: `2597 ms` / `2641 ms`) |
| Passo 13. Evento cancelado fora da vitrine e da API, 404, estorno e cancelamento em até 10 s, sem edição (R11) | APROVADO | `E3 sai da vitrine` / `E3 sai da listagem da API` / `compra de E3 pela API responde 404 event_not_available` / `T6 refunded em 77 ms depois do cancelamento (limite 10000)` / `T5 cancelled` / `a gestão de E3 não tem o formulário de edição nem o de publicação` / `edição forjada de E3 é recusada` |
| Passo 14. Resposta tardia do gateway não muda o status; painel de E3 (R11, R12) | APROVADO | `T5 continua cancelled depois de 45 s` / `T6 continua refunded` / `check-in de C6 em E3` (Evento cancelado) / `painel de E3` (esperado `confirmados=0 pendentes=0 checkins=0 vagas=0 receita=R$ 0,00 estornados=1`) |
| Passo 15. 30 compras simultâneas em lotação 5, duas rodadas por execução (R07) | APROVADO | 1ª: `E4: 30 compras simultâneas pela API` (`5×202 25×409`) / `painel com Confirmados 5 e Vagas disponíveis 0 em até 10 s (4670 ms)` / `E5: …` `(3990 ms)`; 2ª: `(5085 ms)` / `(4047 ms)` |
| Passo 15 extra. `./scripts/rajada.sh 3` | APROVADO | `rodada 1 evt_jrl4c45zcp6v 202=5 409=25 outros=0 OK` / `rodada 2 evt_3wabqldxkmgj 202=5 409=25 outros=0 OK` / `rodada 3 evt_x32owjrytu3p 202=5 409=25 outros=0 OK`; `rajada exit=0`. Somando o fluxo, foram 7 rajadas em eventos novos, todas com 5×202 e 25×409 |
| Passo 16. 401 unauthorized nas três rotas, 422 e 404 | APROVADO | `GET /api/partner/events sem chave e com chave errada` / `POST /api/partner/events/evt_wqzbfvua37fb/purchases sem chave e com chave errada` / `GET /api/partner/tickets/tkt_qfwebtwcecho sem chave e com chave errada` / `compra com cardNumber 123 responde 422 invalid_request` / `ticketId inexistente responde 404 ticket_not_found` |
| Passo 17a. Gates | APROVADO | `./scripts/gates.sh` → `gates exit=0 tempo=52s`; `> npm run lint && npm run typecheck && npm run test`; `Test Files  44 passed (44)` / `Tests  354 passed (354)` / `Duration  35.70s`; `GATES: OK` |
| Passo 17b. Derrubar | APROVADO | `./scripts/down.sh` → `Network catraca_default Removed` / `Catraca derrubado.` (`exit=0`); `curl http://localhost:3000` → `curl: (7) Failed to connect … exit=7`; `docker ps` → vazio (o volume `catraca_catraca-db` foi mantido, como esperado sem `--volumes`) |
| Passo 17c. Subir de novo e credenciais da seed | APROVADO | `./scripts/up.sh` → `up exit=0 tempo=16s`, sem linhas de erro; app, db e worker `(healthy)`; log do app: `Seed concluída: orga@catraca.dev, orgb@catraca.dev, participante@catraca.dev` (seed rodou de novo sobre o banco existente); `POST /api/auth/login`: `orga@catraca.dev -> 303 http://localhost:3000/organizador`, `orgb@catraca.dev -> 303 http://localhost:3000/organizador`, `participante@catraca.dev -> 303 http://localhost:3000/`. Controle: senha errada → `303 http://localhost:3000/entrar?erro=credenciais&…`, ou seja, o destino do 303 distingue sucesso de falha |
| Passo 18 / Entregável. README com as 5 seções | APROVADO | `grep '^## ' README.md` → `## Como rodar`, `## Endereços`, `## Credenciais`, `## Mapa dos artefatos`, `## Decisões`. Decisões cobre stack e motivo, R07 (`withEventLock`, `SELECT … FOR UPDATE`), gateway assíncrono (worker com `UPDATE` atômico) e isolamento da avaliação. Os 48 links locais do README e do AGENTS.md existem |
| Especificação. PRD com ≥ 5 features com ID, Provê/Consome, grafo, waves, fora de escopo | APROVADO | `docs/PRD.md`: F01 a F07; `**Provê:**`/`**Consome:**` por feature (F01 só Provê, porque não tem dependências; F07 só Consome, porque é a folha do grafo e nenhuma feature depende dela); `## 8. Grafo de dependências` com tabela e mermaid; `Wave 2: F02, F03`, `Wave 3: F04, F05, F06`; `## 7. Fora de escopo` |
| Especificação. Cross-feature por dependência do grafo | APROVADO | Há 14 arestas, todas cobertas: F01→F02 (CF-01, CF-02), F01→F03 (CF-03), F01→F04 (CF-19), F02→F04 (CF-04), F03→F04 (CF-05, CF-06), F02→F05 (CF-07), F03→F05 (CF-08, CF-09), F02→F06 (CF-10, CF-11), F03→F06 (CF-12, CF-13), F02→F07 (CF-14), F03→F07 (CF-15), F04→F07 (CF-16), F05→F07 (CF-17), F06→F07 (CF-18) |
| Especificação. R01 a R13 citadas em critérios | APROVADO | Contagem de critérios (`**Fxx-CAyy**` ou `**CF-nn**`) que citam cada regra: `R01:3 R02:5 R03:4 R04:1 R05:8 R06:5 R07:6 R08:6 R09:4 R10:5 R11:6 R12:3 R13:4`. A tabela de rastreio do PRD tem as 13 regras |
| Especificação. Spec, plano e contrato por feature; contrato mapeia cada critério | APROVADO | As 7 pastas têm `spec.md`, `plan.md`, `contract.md` e `reports/`; cada contrato tem `## Mapeamento critério → itens`. Critérios do PRD ausentes do contrato: `F01: 11 critérios, faltando nenhum`, `F02: 9, nenhum`, `F03: 11, nenhum`, `F04: 7, nenhum`, `F05: 8, nenhum`, `F06: 9, nenhum`, `F07: 6, nenhum` |
| Especificação. Cada CF em pelo menos um contrato | APROVADO | CF no PRD: `CF-01 … CF-19`; união dos CF nos contratos: `CF-01 … CF-19` (conjuntos idênticos) |
| Avaliação. Relatório com data, commit, ferramenta e modelo e veredito por item com evidência | APROVADO | Os 9 relatórios têm `Data e hora`, `Commit avaliado` (hash completo), `Claude Code … Claude Opus 5.5 (claude-opus-5-5)` e tabela item, veredito e evidência |
| Avaliação. O relatório mais recente aprova todos os itens do contrato | APROVADO | Itens do contrato × linhas `APROVADO` no `latestReport`: `F01 21/21`, `F02 25/25`, `F03 23/23`, `F04 19/19`, `F05 23/23`, `F06 18/18`, `F07 20/20`, sem pendências. Os vereditos finais são todos `**APROVADO**`. O único "FALHOU" no F01 eval-01 é a evidência do teste negativo C07 (`GATES: FALHOU (código 1)` com teste quebrado de propósito), aprovado |
| Avaliação. Nenhum relatório alterado após o commit que o criou | APROVADO | `git log --format="%h %ad" --date=iso -- <relatório>` dá uma linha por relatório: F01 eval-01 `bc5f20e 2026-11-30 18:11:58 -0300`; F02 eval-01 `cfb7158 2026-11-30 20:45:52 -0300`; F02 eval-02 `604f5cf 2026-11-30 20:57:30 -0300`; F03 eval-01 `a242e6c 2026-11-30 20:40:01 -0300`; F04 eval-01 `f274b3b 2026-12-01 12:29:26 -0300`; F05 eval-01 `ddf1256 2026-12-01 12:12:25 -0300`; F06 eval-01 `f84cf49 2026-12-01 12:00:48 -0300`; F06 eval-02 `83e1a63 2026-12-01 12:20:59 -0300`; F07 eval-01 `ad796e5 2026-12-02 08:33:04 -0300` |
| Estado. `project-state.json` | APROVADO | `F01` a `F07` com `"status": "done"`. Para todas: `latest_exists= True is_most_recent= True` (o `latestReport` existe e é o último arquivo de `reports/`): F02 → eval-02, F06 → eval-02, as demais → eval-01 |
| Paralelismo. PRs das waves paralelas mergeados e listados no README | APROVADO | README lista #2 e #3 (wave 2) e #4, #5 e #6 (wave 3). API do GitHub: `PR #2 … merged=true merged_at=2026-12-01T00:03:10Z`, `#3 merged=true 2026-12-01T00:07:21Z`, `#4 merged=true 2026-12-01T15:43:08Z`, `#5 merged=true 2026-12-01T15:36:53Z`, `#6 merged=true 2026-12-01T15:40:23Z`. Os merge commits estão na main (`git merge-base --is-ancestor`): `ca5ab96`, `f154a69`, `802b781`, `ef15181`, `c4a1c8e` |
| Paralelismo. O 1º commit de cada PR é anterior ao último dos outros | APROVADO | `gh api …/pulls/<n>/commits`. Wave 2: #2 primeiro `2039137 2026-11-30T21:57:28Z`, último `92dd39f 2026-12-01T00:01:40Z`; #3 primeiro `d83681b 2026-11-30T21:59:05Z`, último `6e3b86a 2026-12-01T00:05:54Z` (21:57:28 < 00:05:54 e 21:59:05 < 00:01:40). Wave 3: primeiros `d1bbd83 14:00:09Z`, `f9be6ba 14:01:08Z`, `983c65e 14:02:52Z` (2026-12-01); últimos `1fb3a94 15:41:58Z`, `fccb288 15:35:37Z`, `709683c 15:39:12Z`. O maior primeiro (14:02:52) é anterior ao menor último (15:35:37). Os valores batem com a tabela do README |
| Harness. AGENTS.md e CLAUDE.md | APROVADO | `AGENTS.md`: `## Comandos` com `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh`, `## Regras do projeto` e `## Mapa dos artefatos`. `CLAUDE.md`: "As instruções deste projeto ficam no [AGENTS.md](AGENTS.md)…" e `@AGENTS.md` |
| Harness. Modo simulado sem chave de pagamento | APROVADO | `docker-compose.yml`: `GATEWAY_DELAY_SCALE: "1"` no app e no worker, sem nenhuma variável de chave de pagamento; o fluxo comprou e confirmou nesse modo |
| Encerramento. `./scripts/down.sh --volumes` | APROVADO | `Catraca derrubado.`; `docker ps -q \| wc -l` → `0`; volumes `catraca`: `0`; `curl http://localhost:3000` → `exit=7`. Nenhum container `catraca-test` restou dos gates |

## Veredito final

**APROVADO.** Todos os passos 1 a 18 do Fluxo do avaliador e todos os critérios conferidos (Ambiente e harness, Produto, API de parceiros, Especificação, Avaliação e estado, Paralelismo e entrega) passaram no commit `9e8c68141f1602754779667648578f9155a96a75`. O fluxo automatizado rodou duas vezes seguidas sem derrubar, com 66/66 verificações em cada execução, e houve 7 rajadas de concorrência, todas com exatamente 5×202 e 25×409.

## Anexo A: 1ª execução de `./scripts/fluxo-avaliador.sh` (exit=0, 110 s)

```
Fluxo do avaliador contra http://localhost:3000 (API http://localhost:3000), execução 179621831965499
datas: mês seguinte 2027-01-01T20:00, ontem 2026-12-01T20:00
passo 2 OK      login do organizador A
passo 2 OK      E1 criado como rascunho (evt_wqzbfvua37fb)
passo 2 OK      vitrine deslogada não mostra o rascunho E1
passo 2 OK      listagem da API não mostra o rascunho E1
passo 3 OK      evento com a data de ontem é rejeitado
passo 4 OK      E1 publicado
passo 4 OK      E1 aparece na vitrine
passo 4 OK      E1 na API com availableSeats 2 e priceCents 10000
passo 5 OK      cadastro de participante novo pela interface
passo 5 OK      compra de E1 na vitrine (cartão final 0001)
passo 5 OK      Meus ingressos mostra o ingresso pendente, com o evento e o código C1=6AKRSFER
passo 5 OK      confirmado em Meus ingressos em 2944 ms (limite 5000), com o rótulo confirmado
passo 6 OK      compra pela API (final 0004) responde 202 pending (T2=tkt_m4irk6px3dfe, C2=MY2ESGQP)
passo 6 OK      E1 na API com availableSeats 0
passo 7 OK      compra pela API com E1 lotado responde 409 sold_out
passo 7 OK      a vitrine exibe Ingressos esgotados para o participante
passo 7 OK      verificações feitas 126 ms depois do passo 6 (antes de 30 s)
        … esperando 45 s desde o passo 6 (gateway lento)
passo 8 OK      T2 está declined depois de 45 s
passo 8 OK      E1 volta a ter availableSeats 1
passo 8 OK      compra de T3 pela API responde 202
passo 8 OK      T3 confirmed em 3093 ms (limite 5000)
passo 9 OK      reduzir a lotação de E1 para 1 é rejeitado
passo 9 OK      preço R$ 150,00 e lotação 3 são aceitos
passo 9 OK      T4 confirmed em 3413 ms
passo 9 OK      painel de E1
passo 10 OK      check-in de C1
passo 10 OK      check-in de C1 de novo
passo 10 OK      check-in de C2
passo 10 OK      check-in de ZZZZZZZZ
passo 10 OK      painel de E1 mostra Check-ins 1
passo 11 OK      login do organizador B
passo 11 OK      lista de eventos de B não mostra E1 (status, nome, id)
passo 11 OK      B no endereço de E1: 404 sem dados de E1 (Evento não encontrado, nome, painel, C1)
passo 11 OK      B publica E2 (evt_2z2opyik2y2s)
passo 11 OK      E2 aparece na listagem da API
passo 11 OK      compra de E2 pela API responde 202 (C3=JB6QCDQC)
passo 11 OK      participante da seed no endereço de E1: 403 sem dados de E1
passo 11 OK      visitante no endereço de E1: redirecionado (3xx) para /entrar sem dados de E1
passo 11 OK      A: C3 (de E2) no check-in de E1
passo 12 OK      E3 publicado (evt_nmy536nkugj7)
passo 12 OK      T6 confirmed (C6=XUVFYV7T) 3432 ms depois da compra de T5
passo 12 OK      T5 ainda pending antes do cancelamento
passo 12 OK      E3 cancelado 3478 ms depois da compra de T5
passo 12 OK      cancelamento antes de 30 s da compra de T5
passo 13 OK      E3 sai da vitrine
passo 13 OK      E3 sai da listagem da API
passo 13 OK      compra de E3 pela API responde 404 event_not_available
passo 13 OK      T6 refunded em 77 ms depois do cancelamento (limite 10000)
passo 13 OK      T5 cancelled
passo 13 OK      a gestão de E3 não tem o formulário de edição nem o de publicação
passo 13 OK      edição forjada de E3 é recusada
        … esperando 45 s desde a compra de T5 (gateway lento)
passo 14 OK      T5 continua cancelled depois de 45 s
passo 14 OK      T6 continua refunded
passo 14 OK      check-in de C6 em E3
passo 14 OK      painel de E3
passo 15 OK      E4 publicado (evt_qiqh73jlvmjq)
passo 15 OK      E4: 30 compras simultâneas pela API
passo 15 OK      E4: painel com Confirmados 5 e Vagas disponíveis 0 em até 10 s (4670 ms)
passo 15 OK      E5 publicado (evt_cjhahgxucjwg)
passo 15 OK      E5: 30 compras simultâneas pela API
passo 15 OK      E5: painel com Confirmados 5 e Vagas disponíveis 0 em até 10 s (3990 ms)
passo 16 OK      GET /api/partner/events sem chave e com chave errada
passo 16 OK      POST /api/partner/events/evt_wqzbfvua37fb/purchases sem chave e com chave errada
passo 16 OK      GET /api/partner/tickets/tkt_qfwebtwcecho sem chave e com chave errada
passo 16 OK      compra com cardNumber 123 responde 422 invalid_request
passo 16 OK      ticketId inexistente responde 404 ticket_not_found

resumo: 66 verificações, todas OK (passos 2 a 16)
```

## Anexo B: 2ª execução seguida, sem derrubar (exit=0, 111 s)

```
Fluxo do avaliador contra http://localhost:3000 (API http://localhost:3000), execução 179621843767665
datas: mês seguinte 2027-01-01T20:00, ontem 2026-12-01T20:00
passo 2 OK      login do organizador A
passo 2 OK      E1 criado como rascunho (evt_2uvq3htiiku5)
passo 2 OK      vitrine deslogada não mostra o rascunho E1
passo 2 OK      listagem da API não mostra o rascunho E1
passo 3 OK      evento com a data de ontem é rejeitado
passo 4 OK      E1 publicado
passo 4 OK      E1 aparece na vitrine
passo 4 OK      E1 na API com availableSeats 2 e priceCents 10000
passo 5 OK      cadastro de participante novo pela interface
passo 5 OK      compra de E1 na vitrine (cartão final 0001)
passo 5 OK      Meus ingressos mostra o ingresso pendente, com o evento e o código C1=5PTCUESP
passo 5 OK      confirmado em Meus ingressos em 2602 ms (limite 5000), com o rótulo confirmado
passo 6 OK      compra pela API (final 0004) responde 202 pending (T2=tkt_scmcm7kvelfi, C2=F3W5DNF6)
passo 6 OK      E1 na API com availableSeats 0
passo 7 OK      compra pela API com E1 lotado responde 409 sold_out
passo 7 OK      a vitrine exibe Ingressos esgotados para o participante
passo 7 OK      verificações feitas 106 ms depois do passo 6 (antes de 30 s)
        … esperando 45 s desde o passo 6 (gateway lento)
passo 8 OK      T2 está declined depois de 45 s
passo 8 OK      E1 volta a ter availableSeats 1
passo 8 OK      compra de T3 pela API responde 202
passo 8 OK      T3 confirmed em 3929 ms (limite 5000)
passo 9 OK      reduzir a lotação de E1 para 1 é rejeitado
passo 9 OK      preço R$ 150,00 e lotação 3 são aceitos
passo 9 OK      T4 confirmed em 3649 ms
passo 9 OK      painel de E1
passo 10 OK      check-in de C1
passo 10 OK      check-in de C1 de novo
passo 10 OK      check-in de C2
passo 10 OK      check-in de ZZZZZZZZ
passo 10 OK      painel de E1 mostra Check-ins 1
passo 11 OK      login do organizador B
passo 11 OK      lista de eventos de B não mostra E1 (status, nome, id)
passo 11 OK      B no endereço de E1: 404 sem dados de E1 (Evento não encontrado, nome, painel, C1)
passo 11 OK      B publica E2 (evt_vbujkkzrzyir)
passo 11 OK      E2 aparece na listagem da API
passo 11 OK      compra de E2 pela API responde 202 (C3=6NH66QJX)
passo 11 OK      participante da seed no endereço de E1: 403 sem dados de E1
passo 11 OK      visitante no endereço de E1: redirecionado (3xx) para /entrar sem dados de E1
passo 11 OK      A: C3 (de E2) no check-in de E1
passo 12 OK      E3 publicado (evt_xmcwga35v7ow)
passo 12 OK      T6 confirmed (C6=TWZRNDHT) 2597 ms depois da compra de T5
passo 12 OK      T5 ainda pending antes do cancelamento
passo 12 OK      E3 cancelado 2641 ms depois da compra de T5
passo 12 OK      cancelamento antes de 30 s da compra de T5
passo 13 OK      E3 sai da vitrine
passo 13 OK      E3 sai da listagem da API
passo 13 OK      compra de E3 pela API responde 404 event_not_available
passo 13 OK      T6 refunded em 82 ms depois do cancelamento (limite 10000)
passo 13 OK      T5 cancelled
passo 13 OK      a gestão de E3 não tem o formulário de edição nem o de publicação
passo 13 OK      edição forjada de E3 é recusada
        … esperando 45 s desde a compra de T5 (gateway lento)
passo 14 OK      T5 continua cancelled depois de 45 s
passo 14 OK      T6 continua refunded
passo 14 OK      check-in de C6 em E3
passo 14 OK      painel de E3
passo 15 OK      E4 publicado (evt_yvqdm24o6ogh)
passo 15 OK      E4: 30 compras simultâneas pela API
passo 15 OK      E4: painel com Confirmados 5 e Vagas disponíveis 0 em até 10 s (5085 ms)
passo 15 OK      E5 publicado (evt_rcu6kxd7hylz)
passo 15 OK      E5: 30 compras simultâneas pela API
passo 15 OK      E5: painel com Confirmados 5 e Vagas disponíveis 0 em até 10 s (4047 ms)
passo 16 OK      GET /api/partner/events sem chave e com chave errada
passo 16 OK      POST /api/partner/events/evt_2uvq3htiiku5/purchases sem chave e com chave errada
passo 16 OK      GET /api/partner/tickets/tkt_lsoudvbyrjvx sem chave e com chave errada
passo 16 OK      compra com cardNumber 123 responde 422 invalid_request
passo 16 OK      ticketId inexistente responde 404 ticket_not_found

resumo: 66 verificações, todas OK (passos 2 a 16)
```
