# Plano de implementação — F05. API de parceiros

**Pré-requisitos:**
- F01, F02 e F03 implementadas, aprovadas e integradas na `main` (schema completo, `seats.ts`, `time.ts`, serviço de eventos, `purchaseTicket`/`getTicket` em `@/server/purchase`, worker do gateway, `tests/helpers/async.ts` e as fábricas de `tests/helpers/db.ts`).
- Host com Linux, macOS ou WSL, Docker com Compose v2.20+, Git, bash e curl. **Sem Node no host**: npm só via `./scripts/npm.sh`. Nenhuma dependência nova (Next.js 15, Zod 3, Prisma 6 e Vitest 3 já estão no projeto).
- Variáveis já existentes, sem alteração: `PARTNER_API_KEY` (`catraca-parceiro-dev` no compose do produto, `test-key` no compose dos gates), `DATABASE_URL` e `GATEWAY_DELAY_SCALE`. Nenhuma migração.
- **Wave paralela:** F05 é implementada ao mesmo tempo que F04 (vitrine) e F06 (check-in e painel), cada uma na sua branch e worktree. A F05 não importa nada que F04 ou F06 criam e só cria ou altera arquivos da própria pasta (`src/app/api/partner/**`, `src/server/partner/**`, `tests/**/*partner*`), mais `scripts/rajada.sh` e a chave `F05` de `project-state.json` (spec, seção 2, "Arquivos fora da pasta da feature"). Rode os gates com `GATES_PROJECT=catraca-test-f05 ./scripts/gates.sh` e combine com o usuário antes de subir o produto (`up.sh`), porque o projeto `catraca` e a porta 3000 são compartilhados. Se a `main` receber F04 ou F06 antes do PR da F05, atualize a branch com a `main`; o único conflito esperado é em `project-state.json`, resolvido mantendo os blocos de cada feature.
- Detalhes técnicos de cada passo: [spec.md](spec.md). Itens que o avaliador vai exercitar: [contract.md](contract.md).

Os documentos (spec, plano e contrato) já estão na `main` quando a branch é criada. A implementação acontece na branch `feat/F05-api-parceiros`, criada a partir da `main` e integrada por PR em rascunho depois da avaliação independente. Cada etapa termina com os gates rodados (saída mostrada ao usuário) e **um commit por etapa** nessa branch; os testes de cada componente (seção 7 da spec) entram no commit da etapa correspondente.

### Etapa 1: Fundamentos do módulo de parceiros

Commit: `feat(F05): autenticação, respostas e validação da API de parceiros`.

**1. Autenticação por chave** - Criar a verificação da chave de parceiro recebida no cabeçalho contra a chave configurada no ambiente, em tempo constante e recusando tudo quando a chave não estiver configurada, conforme as premissas da spec.

**2. Respostas JSON e mapeamento de erros** - Criar o helper de respostas JSON com os códigos de erro estáveis do contrato, a tradução dos erros do serviço de compra para esses códigos e o envoltório comum das rotas, que verifica a chave antes de qualquer outra coisa e converte erros inesperados em resposta genérica com registro no log do servidor.

**3. Validação do corpo da compra** - Criar a validação do corpo da compra do parceiro (JSON, objeto, e-mail e cartão), que devolve os dados normalizados ou a indicação de corpo inválido, sem chamar o serviço de compra.

### Etapa 2: Casos de uso e rotas

Commit: `feat(F05): rotas de eventos, compra e consulta de ingresso`.

**4. Casos de uso do parceiro** - Implementar a listagem de eventos à venda com vagas disponíveis pelo módulo de vagas do F01, a compra pelo canal de parceiro sempre por meio do serviço de compra do F03 e a consulta de ingresso de qualquer canal, expostas num único ponto de importação do módulo.

**5. Rota de eventos à venda** - Criar a rota de listagem de eventos do parceiro, dinâmica, protegida pela chave e com a resposta exatamente no formato do contrato fixo.

**6. Rota de compra** - Criar a rota de compra de ingresso, dinâmica e protegida pela chave, que valida o corpo antes de chamar o serviço e responde com os status e códigos de erro na ordem definida pelo contrato.

**7. Rota de consulta de ingresso** - Criar a rota de consulta de ingresso por id, dinâmica e protegida pela chave, com a resposta do contrato e o erro de ingresso inexistente.

### Etapa 3: Rajada repetida pela API

Commit: `feat(F05): script de rajada pela API de parceiros`.

**8. Script de rajada** - Criar em `scripts/` o utilitário que, a cada rodada, cria e publica um evento novo pelas rotas do organizador, dispara as compras simultâneas pela API e confere o resultado esperado, com a saída e os códigos de saída descritos na spec.
