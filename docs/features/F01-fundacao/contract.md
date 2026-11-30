# Contrato de avaliação — F01. Fundação e harness

Este contrato é o acordo entre quem implementa e quem avalia o F01. O avaliador é um agente de contexto separado do implementador. Ele executa **todos** os itens abaixo no commit indicado e registra, para cada item, o veredito (APROVADO ou REPROVADO) e a evidência (saída do comando ou resposta HTTP). Cada item define um resultado esperado objetivo; qualquer divergência reprova o item.

Convenções: `$WEB = http://localhost:3000`. Os comandos são bash e rodam na raiz do clone avaliado, salvo indicação contrária. `jar_*` são arquivos de cookie do `curl`.

## Pré-requisitos de ambiente

- **P1.** Host com Linux, macOS ou WSL, Docker com Compose v2+, Git, bash e curl. Node **não** é necessário no host.
- **P2.** Nenhum container do projeto rodando antes de começar: `docker ps --filter label=com.docker.compose.project=catraca -q` vazio. Se houver algum, rode `./scripts/down.sh --volumes` num clone do projeto.
- **P3.** Porta 3000 livre: `curl -s -o /dev/null $WEB` precisa falhar (código de saída 7).
- **P4.** Clone limpo do commit avaliado numa pasta vazia:
  ```bash
  git clone https://github.com/filipesouzadeveloper/DesafioCatracaAgente.git /tmp/catraca-f01 && cd /tmp/catraca-f01 && git checkout <commit>
  ```
  O clone precisa ter o commit avaliado acessível (branch enviada ao GitHub).

## Itens verificáveis

### Ambiente e harness

**C01. Subida a partir de um clone limpo**
```bash
./scripts/up.sh; echo "exit=$?"
curl -s -o /dev/null -w "%{http_code}\n" $WEB/
curl -s $WEB/api/health
```
Esperado: `exit=0`, sem nenhum outro passo antes; `/` responde `200`; `/api/health` responde `{"status":"ok"}`.

**C02. Seed carregada na primeira subida**
```bash
for u in orga orgb participante; do
  curl -s -o /dev/null -w "$u %{http_code} %{redirect_url}\n" -d "email=$u@catraca.dev&password=Catraca@123" $WEB/api/auth/login
done
```
Esperado: as 3 linhas com `303`; `orga` e `orgb` redirecionam para `…/organizador`; `participante` redireciona para `…/`.

**C03. Derrubar encerra tudo**
```bash
./scripts/down.sh; echo "exit=$?"
docker ps
docker ps --filter label=com.docker.compose.project=catraca -q | wc -l
curl -s -o /dev/null $WEB/; echo "curl_exit=$?"
```
Esperado: `exit=0`; a saída de `docker ps` não lista nenhum container do projeto (nenhum nome com prefixo `catraca-`); contagem `0`; `curl_exit=7` (conexão recusada).

**C04. Subir de novo, com a seed idempotente**
```bash
./scripts/up.sh; echo "exit=$?"
docker compose exec -T db psql -U catraca -d catraca -tAc "select email, role from users where email like '%@catraca.dev' order by email"
docker compose exec -T db psql -U catraca -d catraca -tAc "select count(*) from (select email from users group by email having count(*) > 1) d"
```
Esperado: `exit=0`; exatamente as 3 linhas `orga@catraca.dev|ORGANIZER`, `orgb@catraca.dev|ORGANIZER`, `participante@catraca.dev|PARTICIPANT`; contagem de duplicados `0`. Repetir o comando de C02: as 3 linhas com `303`.

**C05. Seed roda de novo com o ambiente no ar**
```bash
docker compose exec -T app npx prisma db seed; echo "exit1=$?"
docker compose exec -T app npx prisma db seed; echo "exit2=$?"
```
Esperado: `exit1=0` e `exit2=0`; a consulta de duplicados de C04 continua `0`.

**C06. Os gates passam e rodam testes automatizados**
```bash
./scripts/gates.sh; echo "exit=$?"
```
Esperado: `exit=0`. A saída mostra a execução do ESLint, do `tsc --noEmit` e do Vitest, com os arquivos `tests/unit/*.test.ts` e `tests/integration/*.test.ts` listados e 0 falhas. Ao final, `docker ps --filter label=com.docker.compose.project=catraca-test -q` está vazio.

**C07. Os gates falham quando um teste falha**
```bash
printf 'import { it, expect } from "vitest";\nit("quebrado", () => expect(1).toBe(2));\n' > tests/unit/zz-quebrado.test.ts
./scripts/gates.sh; echo "exit=$?"
rm tests/unit/zz-quebrado.test.ts
```
Esperado: `exit` diferente de 0 e a saída aponta o teste `quebrado` como falho.

**C08. Modo simulado sem chave de pagamento**
```bash
ls -a | grep -E '^\.env' || echo "sem .env"
docker compose config | grep -iE 'GATEWAY_DELAY_SCALE|STRIPE|PAGARME|MERCADOPAGO|PAYMENT|CARD_KEY|SECRET_KEY'
```
Esperado: nenhum `.env` necessário (C01 subiu sem ele); a única linha encontrada é `GATEWAY_DELAY_SCALE: "1"`, e nenhuma variável de chave de pagamento existe.

**C09. AGENTS.md e CLAUDE.md**
```bash
grep -nE 'scripts/up\.sh|scripts/down\.sh|scripts/gates\.sh' AGENTS.md
grep -niE '^#+ .*(regras|mapa)' AGENTS.md
grep -n 'AGENTS.md' CLAUDE.md
```
Esperado: os três comandos aparecem no AGENTS.md; existem seções de regras e de mapa dos artefatos (com os caminhos do PRD, de `docs/features/`, do `project-state.json` e dos scripts); o CLAUDE.md referencia o AGENTS.md.

### Autenticação e papéis

**C10. Cadastro de participante**
```bash
curl -s -i -c jar_ana -d 'name=Ana Teste&email=Ana.Teste@Example.com&password=segredo123' $WEB/api/auth/register | grep -iE '^(HTTP|location|set-cookie)'
curl -s -b jar_ana $WEB/ | grep -oE 'Ana Teste|Sair|Meus ingressos' | sort -u
docker compose exec -T db psql -U catraca -d catraca -tAc "select email, role from users where email='ana.teste@example.com'"
```
Esperado: `HTTP/1.1 303`, `location: /`, `set-cookie: catraca_session=…; … HttpOnly`; a vitrine logada mostra `Ana Teste`, `Sair` e `Meus ingressos`; o banco tem `ana.teste@example.com|PARTICIPANT`.

**C11. E-mail duplicado (sem diferenciar maiúsculas e minúsculas) é recusado**
```bash
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" -d 'name=Outra&email=ANA.TESTE@example.com&password=segredo123' $WEB/api/auth/register
curl -s "$WEB/cadastro?erro=email_em_uso" | grep -o 'E-mail já cadastrado'
```
Esperado: `303` para `…/cadastro?erro=email_em_uso…`; a página mostra `E-mail já cadastrado`; nenhum usuário novo criado.

**C12. Validações do cadastro**
```bash
curl -s -o /dev/null -w "%{redirect_url}\n" -d 'name=Bia&email=bia@example.com&password=1234567' $WEB/api/auth/register
curl -s "$WEB/cadastro?erro=senha_curta" | grep -o 'A senha deve ter pelo menos 8 caracteres'
```
Esperado: redirecionamento com `erro=senha_curta`; a página mostra a mensagem exata.

**C13. Credenciais erradas**
```bash
curl -s -i -d 'email=orga@catraca.dev&password=errada' $WEB/api/auth/login | grep -iE '^(HTTP|location|set-cookie)'
curl -s "$WEB/entrar?erro=credenciais" | grep -o 'E-mail ou senha inválidos'
```
Esperado: `303` para `/entrar?erro=credenciais…`, **sem** `set-cookie` de sessão; a página mostra `E-mail ou senha inválidos`.

**C14. Logout invalida a sessão no servidor**
```bash
curl -s -c jar_a -o /dev/null -d 'email=orga@catraca.dev&password=Catraca@123' $WEB/api/auth/login
cp jar_a jar_a_antigo
curl -s -o /dev/null -w "%{http_code}\n" -b jar_a $WEB/organizador
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" -b jar_a -c jar_a -X POST $WEB/api/auth/logout
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" -b jar_a_antigo $WEB/organizador
```
Esperado: `200` antes do logout; o logout responde `303` para `…/`; o cookie antigo (reaproveitado) leva a um redirecionamento (`307`) para `…/entrar?next=%2Forganizador`.

**C15. Login do organizador da seed, sem cadastro de organizador**
```bash
curl -s -c jar_a -o /dev/null -w "%{http_code} %{redirect_url}\n" -d 'email=orga@catraca.dev&password=Catraca@123' $WEB/api/auth/login
curl -s -b jar_a $WEB/organizador | grep -o 'Meus eventos' | head -1
curl -s -o /dev/null -w "%{http_code}\n" -d 'name=Fake&email=fakeorg@example.com&password=segredo123&role=ORGANIZER' $WEB/api/auth/register
docker compose exec -T db psql -U catraca -d catraca -tAc "select role from users where email='fakeorg@example.com'"
curl -s -o /dev/null -w "%{http_code}\n" $WEB/cadastro/organizador
```
Esperado: `303` para `…/organizador`; a página mostra `Meus eventos`; o cadastro com `role=ORGANIZER` cria `PARTICIPANT`; `/cadastro/organizador` responde `404`.

**C16. Guard da área do organizador (lado provedor de CF-02)**
```bash
curl -s -c jar_p -o /dev/null -d 'email=participante@catraca.dev&password=Catraca@123' $WEB/api/auth/login
curl -s -o /tmp/p.html -w "%{http_code}\n" -b jar_p $WEB/organizador; grep -o 'Acesso restrito a organizadores' /tmp/p.html
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" $WEB/organizador
```
Esperado: o participante recebe `403` com `Acesso restrito a organizadores`; o visitante recebe `307` para `…/entrar?next=%2Forganizador`.

### Núcleo de domínio (verificado pelos testes dos gates)

O avaliador confere na saída de C06 (reporter verbose do Vitest) que os testes abaixo existem e passaram, e lê os arquivos para confirmar que as asserções correspondem à descrição.

**C17. Regra de vagas (R05)**: `tests/unit/seats.test.ts` e `tests/integration/seats.db.test.ts` passam e cobrem:
- ocupadas = `pending` + `confirmed`;
- `declined`, `cancelled` e `refunded` não ocupam vaga;
- disponíveis = lotação − ocupadas;
- evento cancelado tem 0 vagas disponíveis;
- o valor nunca fica negativo.

**C18. Trava por evento**: `tests/integration/event-lock.test.ts` passa e cobre:
- serialização de duas transações no mesmo evento (a segunda só entra após o commit da primeira e enxerga o que ela gravou);
- ausência de bloqueio entre eventos diferentes;
- `EventNotFoundError` para id inexistente;
- rollback quando a função lança erro.

**C19. Serviços de autenticação**: `tests/integration/auth.service.test.ts` e `tests/integration/auth.routes.test.ts` passam e cobrem:
- e-mail em minúsculas e duplicado sem diferenciar maiúsculas e minúsculas;
- credenciais inválidas;
- sessão expirada e logout;
- campo `role` ignorado;
- `next` externo (`//evil.com`) descartado;
- `authorizeRequest` com respostas 303, 403 e usuário.

**C20. Seed idempotente e arquivo de estado**: `tests/integration/seed.test.ts` e `tests/unit/project-state.test.ts` passam.
```bash
cat project-state.json
```
Esperado: um JSON válido com F01 a F07; todo `latestReport` não nulo aponta para um arquivo que existe.

### Encerramento

**C21. Limpeza**
```bash
./scripts/down.sh --volumes; docker ps --filter label=com.docker.compose.project=catraca -q | wc -l
```
Esperado: `0`.

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F01-CA01: subida em clone limpo com a seed, sem outro passo | C01, C02 |
| F01-CA02: derrubar, com `docker ps` sem containers do projeto e porta sem resposta | C03, C21 |
| F01-CA03: subir de novo, seed sem erro e sem duplicar | C04, C05, C20 |
| F01-CA04: gates com lint, typecheck e testes, código 0; falham com teste quebrado | C06, C07 |
| F01-CA05: modo simulado sem chave de pagamento; `GATEWAY_DELAY_SCALE` padrão 1 | C08 |
| F01-CA06: AGENTS.md com comandos, regras e mapa; CLAUDE.md aponta | C09 |
| F01-CA07: cadastro de participante; e-mail duplicado recusado | C10, C11, C12, C19 |
| F01-CA08: credenciais erradas; logout encerra a sessão | C13, C14, C19 |
| F01-CA09: organizador da seed vai para `/organizador`; sem cadastro de organizador | C02, C15 |
| F01-CA10: cálculo de vagas (R05) | C17 |
| F01-CA11: trava serializa transações concorrentes | C18 |
| CF-01 (F01 → F02), **lado provedor**: cálculo de vagas ocupadas e modelo de dados prontos para a validação de lotação | C17, C02 (contas de organizador da seed). Verificação completa no contrato do F02 |
| CF-02 (F01 → F02), **lado provedor**: papel de sessão bloqueia participante e redireciona visitante | C16, C19. Verificação completa no contrato do F02 |
| CF-03 (F01 → F03), **lado provedor**: trava por evento e cálculo de vagas usados pela compra | C17, C18. Verificação completa (rajada de 30 compras) no contrato do F03 |
| CF-19 (F01 → F04), **lado provedor**: conta criada no `/cadastro` fica logada como participante; visitante é redirecionado para `/entrar` | C10, C16, C19. Verificação completa (compra e "Meus ingressos") no contrato do F04 |

## Formato do relatório de avaliação

O relatório fica em `docs/features/F01-fundacao/reports/AAAA-MM-DD-eval-NN.md`. É um arquivo novo a cada avaliação, commitado sozinho e **nunca editado** depois. Ele contém:
- data e hora;
- commit avaliado (hash completo);
- ferramenta e modelo do avaliador;
- os pré-requisitos conferidos;
- uma tabela com item, veredito e evidência (trecho da saída do comando);
- o veredito final (APROVADO somente se todos os itens forem aprovados).
