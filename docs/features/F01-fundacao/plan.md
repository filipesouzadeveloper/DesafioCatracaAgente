# Plano de implementação — F01. Fundação e harness

**Pré-requisitos:**
- Host com Linux, macOS ou WSL, Docker Engine com Compose v2+, Git, bash e curl. **Não há Node no host**: todo comando npm roda via `scripts/npm.sh` (container `node:22-bookworm-slim`).
- Imagens: `node:22-bookworm-slim` e `postgres:16-alpine`.
- Versões: Next.js 15, React 19, TypeScript 5, Prisma 6, Zod 3, bcryptjs, Vitest 3, ESLint 9 e tsx.
- Variáveis (todas com padrão no compose, sem `.env` obrigatório): `DATABASE_URL`, `PARTNER_API_KEY`, `GATEWAY_DELAY_SCALE`.
- A porta 3000 está livre no host.
- Detalhes técnicos de cada passo: [spec.md](spec.md). Itens que o avaliador vai exercitar: [contract.md](contract.md).

A implementação acontece na branch `feat/F01-fundacao`, criada a partir da `main` e integrada por PR depois da avaliação independente. Cada etapa termina com um commit `feat(F01): <etapa>` nessa branch.

### Etapa 1: Scaffolding e harness de desenvolvimento

**1. Script de npm em container** - Criar o script que executa npm num container Node 22 com o repositório montado e o usuário do host, para que dependências e lockfile sejam gerados sem Node instalado localmente.

**2. Projeto Next.js e configurações** - Criar o `package.json` com as dependências e os scripts da spec, gerar o lockfile pelo script de npm e adicionar as configurações de TypeScript, Next, ESLint e Vitest, além de um layout raiz mínimo e da rota de health.

**3. Imagem Docker** - Escrever o Dockerfile multi-stage com os alvos de desenvolvimento (usado pelos gates) e de execução (build de produção), mais o `.dockerignore`.

**4. Compose de testes e script de gates** - Criar o compose isolado de testes, com banco efêmero, e o script de gates, que sobe esse ambiente, roda lint, typecheck e testes, propaga o código de saída e sempre derruba o que subiu.

### Etapa 2: Modelo de dados e núcleo de domínio

**5. Schema e migração inicial** - Modelar no Prisma usuários, sessões, eventos e ingressos com os enums, índices e mapeamentos da spec, gerar a migração inicial em container e acrescentar as constraints de verificação.

**6. Módulos utilitários compartilhados** - Criar o cliente do banco, o gerador de IDs com prefixo, os erros de domínio e os utilitários de data (fuso fixo de São Paulo) e de formatação em reais.

**7. Regra de vagas e trava por evento** - Implementar o cálculo de vagas ocupadas e disponíveis de R05 e a função que executa uma operação dentro de uma transação com o evento travado, que F02, F03 e F07 vão usar.

**8. Apoio aos testes de integração** - Criar o utilitário que limpa o banco entre testes e as fábricas de usuário, evento e ingresso, para reaproveitamento pelas features seguintes.

### Etapa 3: Autenticação e papéis

**9. Senha, validação e sessão** - Implementar o hash de senha, os schemas de cadastro e login com as mensagens em PT-BR e o ciclo de vida da sessão armazenada no banco, com cookie HTTP-only.

**10. Casos de uso e guards** - Implementar o cadastro de participante e a autenticação, mais os guards de papel para páginas (redirecionamento ao login ou 403) e para Route Handlers.

**11. Rotas de autenticação** - Criar os Route Handlers de cadastro, login e logout no padrão de formulário e redirecionamento 303, com o tratamento seguro do parâmetro de retorno.

**12. Páginas e cabeçalho** - Criar as páginas de cadastro e login, o cabeçalho com o estado da sessão, as páginas provisórias da vitrine e da área do organizador e as páginas de 403 e 404.

### Etapa 4: Ambiente do produto e seed

**13. Seed idempotente** - Escrever a seed que cria ou atualiza os dois organizadores e o participante com as credenciais documentadas, podendo rodar repetidas vezes sem erro.

**14. Compose do produto e entrypoint** - Criar o compose do produto com nome de projeto fixo, banco com volume e app com healthcheck, e o entrypoint que aplica migrações, roda a seed e inicia o servidor de produção.

**15. Scripts de subir e derrubar** - Criar os scripts de subida (que esperam o ambiente ficar saudável e mostram os logs em caso de falha) e de derrubada (que remove tudo o que a subida criou, com opção de apagar os dados).

### Etapa 5: Documentação de agentes e estado do projeto

**16. AGENTS.md e CLAUDE.md** - Escrever a porta de entrada dos agentes com os comandos, as regras do projeto, as convenções de código, as credenciais e o mapa dos artefatos, e o arquivo da ferramenta apontando para ele.

**17. Arquivo de estado** - Criar o `project-state.json` com as sete features, os status e os caminhos dos relatórios, refletindo o estado atual do projeto.

**18. README inicial** - Atualizar o README com as seções Como rodar, Endereços e Credenciais, deixando reservadas as seções de mapa dos artefatos e de decisões para o fechamento.
