# Plano de implementação — F02. Gestão de eventos do organizador

**Pré-requisitos:**
- F01 integrada na `main` (schema completo, autenticação e guards, `seats.ts`, `event-lock.ts`, `http.ts`, `time.ts`, `format.ts` e as fábricas de `tests/helpers/db.ts`).
- Mesmo ambiente do F01: Docker com Compose v2.20+, Git, bash e curl; **sem Node no host** (npm só via `./scripts/npm.sh`). Nenhuma dependência nova: Next.js 15, Prisma 6, Zod 3 e Vitest 3 já estão no `package.json`.
- Nenhuma variável de ambiente nova e nenhuma migração.
- **Wave paralela:** F02 é implementada ao mesmo tempo que F03, numa worktree própria e na branch `feat/F02-eventos`, criada a partir da `main`. F02 não importa nada criado por F03 e não altera os arquivos compartilhados listados na spec ("Arquivos fora da pasta da feature"). Se a `main` receber F03 antes do PR do F02, atualize a branch com a `main` antes de abrir o PR; o único conflito esperado é em `project-state.json`, resolvido mantendo os dois blocos.
- Detalhes técnicos de cada passo: [spec.md](spec.md). Itens que o avaliador vai exercitar: [contract.md](contract.md).

Os documentos (spec, plano e contrato) já estão na `main` quando a branch é criada. A implementação acontece na branch `feat/F02-eventos`, criada a partir da `main` e integrada por PR em rascunho depois da avaliação independente. Cada etapa termina com os gates rodados (saída mostrada) e um commit próprio nessa branch.

### Etapa 1: Domínio de eventos

Commit: `feat(F02): domínio de eventos`.

**1. Validação e mensagens** - Criar a validação dos cinco campos do evento, com os parsers de preço e de lotação nas regras exatas do PRD e das premissas da spec, e o catálogo de mensagens de erro, de sucesso e de rótulos de status usado pelas páginas e pelas rotas.

**2. Erros e serviço de eventos** - Criar os erros de domínio da feature e o serviço que cria, lista, obtém por dono, edita e publica eventos. A edição e a publicação rodam dentro da trava do evento do F01, e a regra de lotação usa o cálculo de vagas ocupadas do F01, sem recalcular vagas.

**3. Guards e respostas de evento do dono** - Criar os helpers que combinam o guard de organizador do F01 com a checagem de dono, para páginas e para Route Handlers, além da resposta 404 "Evento não encontrado" e da tradução de erros de domínio em redirecionamentos PRG. F06 e F07 vão reaproveitar esses helpers.

**4. Apoio aos testes de eventos** - Criar um arquivo de apoio próprio para os testes do F02 (requisições de formulário, sessão de teste, datas locais relativas e sinais de sincronização), sem alterar o apoio compartilhado do F01.

### Etapa 2: Rotas de mutação

Commit: `feat(F02): rotas de criação, edição e publicação`.

**5. Criação de evento** - Criar o Route Handler de criação no padrão PRG, protegido para organizadores, que redireciona para a página de gestão do novo evento ou volta ao formulário com o código de erro e os valores digitados.

**6. Edição e publicação** - Criar os Route Handlers de edição e de publicação do evento, com a ordem de checagens da spec (autenticação, dono, cancelado, campos e lotação) e respostas de guarda também para acessos por GET.

### Etapa 3: Páginas do organizador

Commit: `feat(F02): páginas do organizador`.

**7. Lista de eventos** - Substituir a página provisória do organizador pela lista dos eventos do organizador logado, com status e link para a gestão, e pelo acesso ao formulário de novo evento.

**8. Formulário de criação** - Criar o componente de formulário compartilhado entre criação e edição, que mostra o erro junto ao campo e preserva os valores digitados, e a página de novo evento que o utiliza.

**9. Página de gestão** - Criar a página de gestão com URL própria por evento, com cabeçalho, mensagens, formulário de edição e botão de publicar conforme o status, a página de evento não encontrado e as três áreas reservadas (Check-in, Painel e Cancelamento) em arquivos próprios, para F06 e F07 preencherem.

**10. Proteção de toda a área do organizador** - Criar a rota coringa que mantém qualquer caminho inexistente sob a área do organizador atrás do mesmo guard de papel.

### Etapa 4: Estado do projeto

Commit: `chore(F02): estado do projeto`.

**11. Estado e conferência final** - Rodar de verdade a subida, a derrubada e os gates a partir da branch e atualizar, no arquivo de estado, apenas o bloco do F02 (status, pasta de documentos, branch e PR), deixando a feature em revisão até o relatório de avaliação aprovar todos os itens.
