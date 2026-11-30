# Plano de implementação — F03. Motor de compra e gateway simulado

**Pré-requisitos:**
- F01 implementado e aprovado na `main` (schema completo, `withEventLock`, `countOccupiedSeats`, fábricas de teste, compose do produto e dos gates).
- Host com Linux, macOS ou WSL, Docker com Compose v2.20+, Git, bash e curl. **Não há Node no host**: npm só via `./scripts/npm.sh`. Nenhuma dependência nova é necessária (Prisma 6, Vitest 3 e `tsx` já estão no projeto).
- Variáveis já existentes: `DATABASE_URL` e `GATEWAY_DELAY_SCALE` (`"1"` no compose do produto, `"0.01"` nos gates).
- **Wave paralela:** a F02 é implementada ao mesmo tempo, em outra branch e worktree. O F03 não depende de nada da F02 (eventos vêm de fábricas ou de SQL direto) e não altera `src/app/**`, `src/server/errors.ts` nem `prisma/**`. A lista completa de arquivos fora da pasta da feature está na spec (seção 3, "Arquivos fora da pasta da feature").
- Detalhes técnicos de cada passo: [spec.md](spec.md). Itens que o avaliador vai exercitar: [contract.md](contract.md).

A implementação acontece na branch `feat/F03-compra`, criada a partir da `main` e integrada por PR em rascunho depois da avaliação independente. Cada etapa termina com os gates passando e um commit `feat(F03): <etapa>` nessa branch; os testes de cada componente (seção 7 da spec) entram no commit da etapa correspondente.

### Etapa 1: Núcleo do domínio de compra

**1. Erros da compra e validação do cartão** - Criar os erros de domínio próprios da compra, com os três códigos estáveis do PRD, e a validação estrita do número do cartão, sem alterar o arquivo de erros compartilhado.

**2. Gerador oficial de códigos** - Implementar o gerador de códigos de ingresso com o alfabeto definido e passar a fábrica de ingressos dos testes a usá-lo no lugar do gerador provisório, preservando o nome antigo como apelido.

**3. Gateway simulado e escala de atraso** - Implementar a tabela de finais de cartão com resultado e faixa de atraso, e a leitura da escala de atraso a partir do ambiente com o valor padrão do modo do avaliador.

### Etapa 2: Serviço de compra sob a trava do evento

**4. Apoio à sincronização de testes e pool dos gates** - Criar os utilitários de sinal explícito e de espera por condição para os testes concorrentes e ajustar o ambiente dos gates para usar o mesmo tamanho de pool de conexões do produto.

**5. Serviço de compra** - Implementar o caso de uso de compra que valida o cartão antes de tocar no banco e, dentro da trava do evento, confere o status, calcula as vagas com o módulo do F01, congela o preço e grava o ingresso pendente com o resultado previsto do gateway e nova tentativa em colisão de código.

**6. Consultas do ciclo de vida e interface pública** - Implementar as consultas de ingresso por id, por evento e por participante e expor o contrato de saída da feature num único ponto de importação para F04, F05, F06 e F07.

### Etapa 3: Worker do gateway

**7. Aplicação das respostas vencidas** - Implementar a aplicação atômica das respostas do gateway que já venceram, restrita a ingressos ainda pendentes, com a contagem de confirmados e recusados.

**8. Loop e processo do worker** - Implementar o loop periódico com heartbeat, tolerância a falhas e parada limpa, e o ponto de entrada do processo, que trata os sinais de término do container.

**9. Serviço worker no compose do produto** - Acrescentar ao compose do produto o serviço do worker com a mesma imagem do app, subindo só depois do app saudável, com a escala do modo padrão, pool próprio e healthcheck pelo heartbeat, mantendo a subida e a derrubada pelos scripts existentes.

### Etapa 4: Utilitário de linha de comando e documentação

**10. Lógica do utilitário de compra** - Implementar os subcomandos de compra, consulta de ingresso, consulta de vagas e rajada, com saída em uma linha JSON e códigos de saída distintos para sucesso, erro de domínio e uso incorreto.

**11. Script executável do utilitário** - Criar o ponto de entrada em `scripts/` que executa o utilitário no container do app e encerra a conexão com o banco ao terminar.

**12. Documentação para agentes** - Atualizar o AGENTS.md com o serviço do worker, o utilitário de compra e a regra de que toda compra passa pelo serviço de compra, com acréscimos pontuais para não conflitar com a F02.
