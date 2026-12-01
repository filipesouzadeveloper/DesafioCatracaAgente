# Plano de implementação — F07. Cancelamento de evento

**Pré-requisitos:**
- F01 a F06 integradas e aprovadas na `main`: `withEventLock`, `seats.ts`, `http.ts`, os guards de evento do dono e a área reservada `_secoes/CancelamentoSection.tsx` (F02), `purchaseTicket` e o worker com `applyDueGatewayResponses` (F03), a vitrine e "Meus ingressos" (F04), a API de parceiros (F05), o check-in e o painel (F06), e o utilitário `scripts/compra.ts`.
- Mesmo ambiente das features anteriores: Docker com Compose v2.20+, Git, bash e curl; **sem Node no host** (npm só via `./scripts/npm.sh`). Nenhuma dependência nova, nenhuma variável de ambiente nova e nenhuma migração.
- **Feature única da Wave 4:** implementada direto no repositório principal, sem worktree, na branch `feat/F07-cancelamento`. Gates com `GATES_PROJECT=catraca-test-f07 ./scripts/gates.sh`. Antes de subir o produto (`up.sh`), confira `docker ps` e combine com o usuário.
- **Contrato:** depois que a implementação começar, qualquer mudança no `contract.md` precisa de autorização do usuário antes do commit e é listada no corpo do PR com o commit e o motivo (regra do AGENTS.md).
- Detalhes técnicos de cada passo: [spec.md](spec.md). Itens que o avaliador vai exercitar: [contract.md](contract.md).

Os documentos (spec, plano e contrato) já estão na `main` quando a branch é criada. A implementação acontece na branch `feat/F07-cancelamento`, criada a partir da `main` e integrada por PR em rascunho depois da avaliação independente. Cada etapa termina com os gates rodados (saída mostrada) e **um commit próprio** nessa branch; os testes de cada componente (seção 7 da spec) entram no commit da etapa correspondente.

### Etapa 1: Domínio do cancelamento

Commit: `feat(F07): domínio do cancelamento`.

**1. Erros e catálogo** - Criar os erros de domínio de evento em rascunho e de evento já cancelado, com as mensagens exatas do PRD, e o catálogo dos resultados, dos textos da seção e da leitura segura dos parâmetros de query de confirmação e de resultado.

**2. Serviço de cancelamento** - Implementar o caso de uso que, dentro da trava do evento, confere o dono e o status e, para um evento publicado, muda os ingressos confirmados e pendentes com um único comando e marca o evento como cancelado, tudo numa só transação, repetindo a transação inteira apenas em deadlock ou falha de serialização. Expor a interface pública do módulo.

**3. Provas de concorrência e de rollback** - Cobrir a janela com o worker de forma determinística, a espera pela trava do evento, a rajada de compras com cancelamento no meio, o rollback completo e a repetição em deadlock, como descrito na estratégia de testes da spec.

### Etapa 2: Rota de cancelamento

Commit: `feat(F07): rota de cancelamento`.

**4. Rota PRG** - Criar a rota irmã de cancelamento da página de gestão, no padrão das rotas da F02, que autoriza o organizador, delega ao serviço e devolve o resultado para a página pela query string, respondendo como inexistente para evento de outro organizador e redirecionando o dono no acesso por GET.

### Etapa 3: Seção na página de gestão e integrações

Commit: `feat(F07): cancelamento na página de gestão`.

**5. Seção de cancelamento** - Substituir o conteúdo provisório da área de cancelamento pelo botão que leva à confirmação na própria página, pela confirmação com o botão de envio, pelos textos de rascunho e de evento cancelado e pela faixa com o resultado, com a marcação estável descrita na spec.

**6. Integrações com as outras features** - Cobrir com testes que, depois do cancelamento, a edição e a publicação são recusadas, a compra e o worker não reativam nada, o evento some da vitrine e da API, "Meus ingressos" e a consulta da API mostram os novos status, o check-in responde "Evento cancelado" e o painel zera, além do fluxo de check-in refletido na consulta de ingresso da API.

### Etapa 4: Estado do projeto

Commit: `chore(F07): estado do projeto`.

**7. Estado e conferência final** - Rodar de verdade a subida, a derrubada e os gates a partir da branch e atualizar, no arquivo de estado, apenas o bloco do F07 (status, pasta de documentos, branch e PR), deixando a feature em revisão até o relatório de avaliação aprovar todos os itens.
