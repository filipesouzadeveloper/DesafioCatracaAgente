# Catraca

MVP de venda de ingressos para eventos pequenos (shows em bar, workshops, meetups), construído em modo agente com SDD: PRD, spec, plano e contrato por feature, avaliação independente e entrega em waves.

> Em construção: as seções **Mapa dos artefatos** e **Decisões** serão completadas ao longo das waves e no fechamento.

## Como rodar

**Pré-requisitos:** Linux, macOS ou WSL, com **Docker e Compose v2.20+**, Git, bash e curl. Não é preciso ter Node instalado: tudo roda em container. A porta 3000 precisa estar livre.

| Ação | Comando |
|---|---|
| Subir (a partir de um clone limpo, com a seed carregada) | `./scripts/up.sh` |
| Derrubar (tudo que a subida iniciou) | `./scripts/down.sh` (apagar os dados: `./scripts/down.sh --volumes`) |
| Gates (lint, typecheck e testes automatizados) | `./scripts/gates.sh` |

A primeira subida baixa as imagens e faz o build, o que pode levar alguns minutos. O produto sobe no modo padrão, com o gateway de pagamento simulado e sem nenhuma chave real.

## Endereços

- Produto (`$WEB`): http://localhost:3000
- API de parceiros (`$API`): http://localhost:3000 (rotas em `/api/partner/*`)

## Credenciais

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `orga@catraca.dev` | `Catraca@123` |
| Organizador B | `orgb@catraca.dev` | `Catraca@123` |
| Participante (seed) | `participante@catraca.dev` | `Catraca@123` |

Chave de parceiro (cabeçalho `X-Api-Key`): `catraca-parceiro-dev`

## Mapa dos artefatos

- Porta de entrada dos agentes: [AGENTS.md](AGENTS.md) (o [CLAUDE.md](CLAUDE.md) aponta para ele)
- Enunciado: [docs/brief.md](docs/brief.md) · Plano de execução: [docs/plano-execucao.md](docs/plano-execucao.md)
- PRD: [docs/PRD.md](docs/PRD.md)
- Features (spec, plano, contrato e relatórios): [docs/features/](docs/features/)
- Estado do projeto: [project-state.json](project-state.json)
- PRs da wave paralela: *a preencher na Wave 2*

## Decisões

*A preencher no fechamento:* stack e por quê, como R07 foi garantida sob concorrência, como a resposta assíncrona do gateway foi implementada e como a avaliação foi isolada do implementador.
