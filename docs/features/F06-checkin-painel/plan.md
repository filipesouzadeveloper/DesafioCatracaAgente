# Plano de implementação — F06. Check-in e painel

**Pré-requisitos:**
- F01, F02 e F03 integradas e aprovadas na `main`: schema completo (inclusive `checked_in` e `checked_in_at`), `seats.ts`, `formatBRL`, `http.ts`, os guards de evento do dono da F02 (`requireOwnedEvent`, `authorizeOwnedEventRequest`), as áreas reservadas `_secoes/CheckinSection.tsx` e `_secoes/PainelSection.tsx`, o serviço de compra (`purchaseTicket`), o worker do gateway e o utilitário `scripts/compra.ts`.
- Mesmo ambiente das features anteriores: Docker com Compose v2.20+, Git, bash e curl; **sem Node no host** (npm só via `./scripts/npm.sh`). Nenhuma dependência nova, nenhuma variável de ambiente nova e nenhuma migração.
- **Wave paralela:** F06 é implementada ao mesmo tempo que F04 (vitrine) e F05 (API de parceiros), cada uma na sua worktree e branch. F06 não importa nada criado por F04 ou F05 e só altera, fora da própria pasta, os arquivos listados na spec ("Arquivos fora da pasta da feature"). Rode os gates com `GATES_PROJECT=catraca-test-f06 ./scripts/gates.sh` e combine com o usuário antes de subir o produto (`up.sh`), porque o projeto `catraca` e a porta 3000 são compartilhados. Se a `main` receber F04 ou F05 antes do PR do F06, atualize a branch com a `main`; o único conflito esperado é em `project-state.json`, resolvido mantendo os blocos de cada feature.
- Detalhes técnicos de cada passo: [spec.md](spec.md). Itens que o avaliador vai exercitar: [contract.md](contract.md).

Os documentos (spec, plano e contrato) já estão na `main` quando a branch é criada. A implementação acontece na branch `feat/F06-checkin-painel`, criada a partir da `main` e integrada por PR em rascunho depois da avaliação independente. Cada etapa termina com os gates rodados (saída mostrada) e **um commit próprio** nessa branch; os testes de cada componente (seção 7 da spec) entram no commit da etapa correspondente.

### Etapa 1: Domínio do check-in

Commit: `feat(F06): domínio do check-in`.

**1. Catálogo de resultados e normalização** - Criar o catálogo dos resultados do check-in com as mensagens exatas de R10 e a do código vazio, a normalização do código digitado e a leitura segura do resultado vindo da query string.

**2. Serviço de check-in** - Implementar o caso de uso que confere o dono do evento, aplica as condições de R10 na ordem definida e, só quando nenhuma delas vale, marca o ingresso de forma atômica para que duas validações simultâneas liberem a entrada uma única vez, reclassificando quando outra transação mudou o ingresso no meio. Expor a interface pública do módulo.

### Etapa 2: Domínio do painel

Commit: `feat(F06): domínio do painel`.

**3. Serviço do painel** - Implementar o cálculo dos seis números do painel a partir dos ingressos do evento, numa leitura consistente, com as vagas disponíveis vindas do módulo de vagas do F01 e a receita somando só o preço congelado dos ingressos confirmados.

**4. Linhas de apresentação** - Criar a transformação dos números do painel nas seis linhas com rótulo e valor formatado, na ordem do PRD, com a receita no formato de reais do projeto, e expor a interface pública do módulo.

### Etapa 3: Check-in e painel na página de gestão

Commit: `feat(F06): check-in e painel na página de gestão`.

**5. Rota de check-in** - Criar a rota irmã de check-in da página de gestão, no padrão PRG das rotas da F02, autorizando só o dono do evento e devolvendo o resultado da validação para a página pela query string.

**6. Seção de check-in** - Substituir o conteúdo provisório da área de check-in pelo formulário com o campo "Código do ingresso" e o botão "Validar" e pela faixa com a mensagem do último resultado, mantendo o campo vazio e a seção disponível também em evento cancelado.

**7. Seção do painel** - Substituir o conteúdo provisório da área do painel pelos seis números calculados a cada carregamento da página, com a marcação estável descrita na spec.

**8. Estado do projeto** - Atualizar somente a chave do F06 em `project-state.json` conforme o status avança (em implementação, em revisão e, depois do relatório aprovado, concluída), sem tocar nas chaves das outras features.
