# Plano de implementação — F04. Vitrine e Meus ingressos

**Pré-requisitos:**
- F01, F02 e F03 integradas e aprovadas na `main` (sessão e guards, login com retorno por `next`, `seats.ts`, `http.ts`, `time.ts`, `format.ts`, eventos do organizador, `purchaseTicket` e `listUserTickets` em `@/server/purchase`, worker do gateway e `scripts/compra.ts`).
- Mesmo ambiente das features anteriores: Docker com Compose v2.20+, Git, bash e curl; **sem Node no host** (npm só via `./scripts/npm.sh`). Nenhuma dependência nova, nenhuma variável de ambiente nova e nenhuma migração.
- **Wave paralela:** F04 é implementada ao mesmo tempo que F05 (API de parceiros) e F06 (check-in e painel), cada uma na sua worktree e branch. F04 não importa nada criado por F05 ou F06 e só altera os arquivos da própria pasta mais os listados na spec ("Arquivos fora da pasta da feature"). Gates na worktree: `GATES_PROJECT=catraca-test-f04 ./scripts/gates.sh`. Só uma worktree sobe o produto por vez: antes de `./scripts/up.sh`, confira `docker ps` e combine com o usuário. Se a `main` receber F05 ou F06 antes do PR do F04, atualize a branch com a `main`; o único conflito esperado é em `project-state.json`, resolvido mantendo os blocos de cada feature.
- Detalhes técnicos de cada passo: [spec.md](spec.md). Itens que o avaliador vai exercitar: [contract.md](contract.md).

Os documentos (spec, plano e contrato) já estão na `main` quando a branch é criada. A implementação acontece na branch `feat/F04-vitrine`, criada a partir da `main` e integrada por PR em rascunho depois da avaliação independente. Cada etapa termina com os gates rodados (saída mostrada) e um commit próprio nessa branch; os testes de cada componente entram no commit da etapa correspondente.

### Etapa 1: Domínio da vitrine

Commit: `feat(F04): domínio da vitrine`.

**1. Catálogo de textos** - Criar o catálogo da vitrine com os rótulos dos status de ingresso em português, os textos exatos exigidos pelo PRD (esgotado, evento indisponível, aviso para organizadores e mensagem de compra registrada) e as mensagens de cada código de erro da página do evento.

**2. Consultas da vitrine e de "Meus ingressos"** - Criar as consultas de eventos à venda e de evento da vitrine, com as vagas disponíveis calculadas pelo módulo de vagas do F01, a regra que decide entre formulário, esgotado e aviso de organizador, e a lista de ingressos do participante a partir da consulta do F03.

**3. Compra pela vitrine** - Criar a autorização da compra pelo cookie da requisição, a chamada ao serviço de compra do F03 com os dados da conta e o canal da vitrine, e a tradução dos erros do serviço em redirecionamentos PRG, conforme o mapeamento da spec.

### Etapa 2: Rota de compra

Commit: `feat(F04): rota de compra`.

**4. Rota de compra do evento** - Criar o Route Handler de compra no padrão PRG, que leva o visitante ao login com retorno ao evento, recusa organizadores, registra a compra do participante e devolve o resultado por redirecionamento, além da resposta para acessos por GET.

### Etapa 3: Páginas do participante

Commit: `feat(F04): páginas da vitrine e meus ingressos`.

**5. Vitrine** - Substituir a vitrine provisória do F01 pela lista dos eventos à venda, ordenada por data, com os dados de cada evento, as vagas disponíveis e o aviso de esgotado.

**6. Página do evento** - Criar a página do evento com os detalhes, a faixa de erro e a seção de compra conforme as vagas e o papel do usuário, e a página de evento indisponível do segmento, que não mostra nenhum dado do evento.

**7. "Meus ingressos"** - Criar a página de ingressos do participante logado, com a mensagem de compra registrada e uma linha por ingresso com evento, data, status e código, protegida para participantes.

### Etapa 4: Estado do projeto

Commit: `chore(F04): estado do projeto`.

**8. Estado e conferência final** - Rodar de verdade a subida, a derrubada e os gates a partir da branch e atualizar, no arquivo de estado, apenas o bloco do F04 (status, pasta de documentos, branch e PR), deixando a feature em revisão até o relatório de avaliação aprovar todos os itens.
