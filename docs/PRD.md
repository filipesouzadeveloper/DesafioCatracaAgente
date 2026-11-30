# Catraca

## 1. Resumo executivo

A Catraca é uma plataforma de venda de ingressos para eventos pequenos (shows em bar, workshops, meetups). O organizador cria e opera os próprios eventos; o participante cria uma conta, compra ingressos na vitrine e acompanha os próprios ingressos; parceiros externos vendem ingressos pela API de parceiros, autenticados por chave. Na porta do evento, o organizador faz o check-in pelo código do ingresso, e um painel por evento mostra vendas, check-ins, vagas e receita.

O valor central é a **consistência entre as partes do produto**: a mesma regra de vagas vale para a vitrine e para a API, inclusive sob compras simultâneas; o cancelamento de um evento chega à vitrine, à API, ao check-in e ao painel; e o painel nunca soma estorno como receita. A primeira tentativa de MVP falhou exatamente nesses encontros (um show de 100 lugares vendeu 112 ingressos, evento cancelado continuou deixando gente entrar e o painel somava estorno como receita), e este PRD trata cada um desses encontros como critério de aceite explícito.

Em alto nível, uma única aplicação web (Next.js, TypeScript, Prisma, PostgreSQL) serve a interface e a API de parceiros em `http://localhost:3000`. A compra é registrada como pendente numa transação que trava o evento (o que garante a lotação) e é respondida na hora. Um processo `worker` aplica depois a resposta do gateway de pagamento simulado, que depende do final do número do cartão. Tudo sobe com um único comando em Docker Compose, com a seed carregada.

## 2. Problema e oportunidade

### O problema

**Venda acima da lotação**
- Na primeira tentativa, um show de 100 lugares vendeu 112 ingressos num pico de vendas (12% acima da capacidade).
- A checagem de vagas era feita fora de qualquer trava: duas compras simultâneas liam o mesmo saldo e as duas passavam.
- Vitrine e API calculavam as vagas cada uma do seu jeito, então uma não enxergava as reservas da outra.

**Cancelamento que não se propaga**
- Evento cancelado continuava liberando entrada no check-in.
- Ingressos confirmados não viravam estornados, e uma resposta tardia do gateway podia confirmar um ingresso de evento já cancelado.
- O evento cancelado seguia visível ou comprável por algum canal.

**Painel financeiro errado**
- O painel somava estorno como receita.
- Mudanças de preço reprecificavam retroativamente compras já feitas.
- As vendas da API não apareciam nos mesmos números das vendas da vitrine.

**Features verdes que não se integram**
- Cada feature foi dada como pronta pelo próprio agente que a implementou, sem nenhum teste no ponto em que as features se encontram.
- Não havia especificação de quais dados uma feature fornece para outra.

**Ambiente não reprodutível**
- Sem um comando único de subida, cada avaliação dependia de passos manuais e de chaves externas.

### A oportunidade

- **Venda acima da lotação → regra de vagas única e travada:** um único módulo calcula as vagas (pendentes + confirmados), e toda compra, edição de lotação e cancelamento passa pela mesma trava do evento no banco (`SELECT … FOR UPDATE`). A prova são testes de rajada repetidos (30 compras simultâneas, várias rodadas, em eventos novos).
- **Cancelamento que não se propaga → cancelamento transacional e worker condicional:** o cancelamento muda evento e ingressos numa só transação; o worker só altera ingressos que ainda estão `pending`; vitrine, API e check-in consultam o status do evento.
- **Painel errado → preço congelado por ingresso:** cada ingresso guarda o preço vigente na compra; a receita soma apenas ingressos `confirmed`; estornados têm contador próprio.
- **Features que não se integram → contratos Provê/Consome e critérios cross-feature:** cada dependência do grafo tem critérios que provam que o dado provido chega e funciona na feature consumidora, e cada feature é aprovada por um avaliador independente.
- **Ambiente não reprodutível → harness mínimo:** comandos `up`, `down` e `gates`, seed idempotente e gateway simulado por padrão, sem nenhuma chave real.

## 3. Público-alvo

### Usuários principais

**Visitante**
- Navega sem login e quer ver os eventos à venda, com data, local, preço e disponibilidade.
- Precisa ser levado ao login ou ao cadastro quando tenta comprar.
- Não pode acessar nenhuma tela de organizador.

**Participante**
- Cria a própria conta (nome, e-mail e senha), entra e sai.
- Compra um ingresso por vez na vitrine com cartão e quer saber rapidamente se a compra foi confirmada.
- Consulta em "Meus ingressos" o evento, o status e o código de cada ingresso, para apresentar na entrada.

**Organizador**
- Recebe a conta pela seed (não há cadastro de organizador pelo produto) e opera só os próprios eventos.
- Cria, edita, publica e cancela eventos numa página de gestão com URL própria.
- Faz o check-in na porta digitando o código do ingresso e acompanha o painel do evento (confirmados, pendentes, check-ins, vagas, receita, estornados).

**Parceiro (sistema externo)**
- Integra por HTTP com a API de parceiros, autenticado pelo cabeçalho `X-Api-Key`.
- Precisa de um contrato fixo e previsível: campos, status HTTP e códigos de erro estáveis.
- Dispara compras em volume, inclusive simultâneas, e consulta o status de cada ingresso por polling.

**Agente de desenvolvimento e avaliador**
- Implementa ou avalia features a partir de um ambiente que não depende de ninguém.
- Precisa subir, derrubar e rodar os gates com um comando cada, com a seed e as credenciais documentadas.
- Lê o AGENTS.md como porta de entrada e o arquivo de estado como memória do projeto.

### Perfil comportamental

- Usam o produto em contextos curtos e objetivos: comprar um ingresso, validar uma entrada, conferir um número.
- Toleram uma interface simples e funcional; recarregar a página para ver um status novo é aceitável.
- Esperam que o mesmo fato (um ingresso, uma vaga, um cancelamento) apareça igual em todos os canais.

## 4. Objetivos

### Objetivos do produto

1. **Garantir** que as vagas ocupadas nunca passem da lotação, em qualquer canal e sob compras simultâneas.
2. **Propagar** o cancelamento de um evento para a vitrine, a API, o check-in, o painel e os ingressos, de forma irreversível.
3. **Calcular** o painel de cada evento de forma exata, com a receita baseada no preço vigente em cada compra e sem estornos.
4. **Expor** a API de parceiros exatamente conforme o contrato fixo.
5. **Reproduzir** o ambiente completo a partir de um clone limpo, com um único comando e sem chaves externas.

### Métricas de sucesso

| Objetivo | Métrica | Condição de medição |
|---|---|---|
| 1 | 0 vendas acima da lotação; exatamente 5 respostas `202` e 25 `409` | 10 rodadas de 30 compras simultâneas pela API, cada uma num evento novo com lotação 5 (teste de integração nos gates e `scripts/rajada.sh`) |
| 2 | 100% dos ingressos confirmados viram `refunded` e 100% dos pendentes viram `cancelled` em ≤ 10 s; 0 mudanças de status após resposta tardia do gateway | Cancelamento com ingressos nos dois estados, consultando pela API 10 s depois do cancelamento e de novo 45 s depois da compra pendente |
| 3 | 100% dos 6 números do painel batem com o estado dos ingressos | Cenários dos passos 9, 10, 14 e 15 do Fluxo do avaliador |
| 4 | 100% das 3 rotas com campos, status HTTP e códigos de erro do contrato; 401 em 100% das chamadas sem chave ou com chave errada | Bateria de `curl` do contrato de F05 e passo 16 do Fluxo do avaliador |
| 5 | 1 comando de subida com a seed carregada; 0 containers e 0 portas do produto ativas após o comando de derrubar; gates com saída 0 na main | Clone limpo numa máquina com Linux/macOS, Docker, Git e Node LTS |

## 5. Histórias de usuário

### F01. Fundação e harness
- Como agente ou avaliador, quero subir o produto inteiro com `./scripts/up.sh` a partir de um clone limpo para não depender de nenhum passo manual.
- Como agente ou avaliador, quero derrubar tudo com `./scripts/down.sh` para que nenhuma porta ou container do projeto continue ativo.
- Como agente, quero rodar `./scripts/gates.sh` para executar lint, checagem de tipos e testes automatizados antes de dar uma feature como pronta.
- Como agente, quero ler o AGENTS.md para saber os comandos, as regras do projeto e onde fica cada artefato.
- Como visitante, quero criar uma conta de participante com nome, e-mail e senha para poder comprar ingressos.
- Como participante ou organizador, quero entrar com e-mail e senha e sair da conta.
- Como organizador da seed, quero entrar com a conta já criada, sem precisar me cadastrar.
- Como sistema, quero um cálculo único de vagas ocupadas e disponíveis, e uma trava por evento, para que todas as features apliquem a mesma regra de lotação.

### F02. Gestão de eventos do organizador
- Como organizador, quero criar um evento com nome, data e hora de início, local, lotação e preço para começar a vendê-lo depois.
- Como organizador, quero que o evento nasça como rascunho para revisá-lo antes de abrir as vendas.
- Como organizador, quero publicar um rascunho para que ele apareça na vitrine e na API de parceiros.
- Como organizador, quero editar o evento (inclusive lotação e preço) e ser impedido de reduzir a lotação abaixo das vagas ocupadas.
- Como organizador, quero uma página de gestão com URL própria por evento para concentrar edição, publicação, cancelamento, check-in e painel.
- Como organizador, quero ver na minha lista apenas os meus eventos e ser impedido de abrir os eventos de outro organizador, mesmo pela URL direta.

### F03. Motor de compra e gateway simulado
- Como sistema, quero registrar cada compra como um ingresso pendente, com código único e preço congelado, e responder sem esperar o gateway.
- Como sistema, quero recusar a compra quando não houver vaga, mesmo com dezenas de compras simultâneas, para que as vagas ocupadas nunca passem da lotação.
- Como sistema, quero simular o gateway pelo final do cartão (aprovação ou recusa, com tempos de 2–5 s ou 30–40 s) para que o produto rode sem nenhuma chave real.
- Como sistema, quero aplicar a resposta do gateway apenas a ingressos ainda pendentes, para que uma resposta tardia não altere um ingresso cancelado ou estornado.
- Como agente, quero reduzir o atraso do gateway nos testes com `GATEWAY_DELAY_SCALE`, sem alterar o modo padrão.

### F04. Vitrine e Meus ingressos
- Como visitante, quero ver na vitrine os eventos publicados e não cancelados, com data, local, preço e disponibilidade.
- Como participante, quero comprar um ingresso de um evento da vitrine informando o número do cartão.
- Como participante, quero ver "Ingressos esgotados" quando não houver vaga, no lugar do formulário de compra ou como resposta à minha tentativa.
- Como participante, quero ver em "Meus ingressos" o evento, o status e o código de cada ingresso que comprei, e ver o status novo ao recarregar a página.

### F05. API de parceiros
- Como parceiro, quero listar os eventos à venda com `availableSeats` e `priceCents` para mostrar a oferta no meu sistema.
- Como parceiro, quero comprar um ingresso por evento informando o e-mail do comprador e o cartão, e receber `202` com o ingresso pendente.
- Como parceiro, quero consultar um ingresso pelo `ticketId` para saber o status e se ele já passou pelo check-in.
- Como parceiro, quero receber erros com códigos estáveis (`unauthorized`, `invalid_request`, `event_not_available`, `sold_out`, `ticket_not_found`) para tratar cada caso.

### F06. Check-in e painel
- Como organizador, quero informar o código de um ingresso na página de gestão e ver exatamente uma das cinco mensagens de check-in.
- Como organizador, quero que um ingresso só libere a entrada uma vez, mesmo com duas tentativas simultâneas.
- Como organizador, quero ver no painel do evento os números de Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados, somando vitrine e API.

### F07. Cancelamento de evento
- Como organizador, quero cancelar um evento publicado, de forma irreversível, para que ele pare de vender.
- Como organizador, quero que, ao cancelar, os ingressos confirmados virem estornados e os pendentes virem cancelados em até 10 segundos.
- Como sistema, quero que o evento cancelado saia da vitrine e da API, recuse compras, não possa ser editado nem republicado e responda "Evento cancelado" no check-in.

## 6. Funcionalidades

### F01. Fundação e harness

**Provê:**
- Modelo de dados completo: usuário (nome, e-mail único, senha com hash, papel organizador ou participante); evento (id `evt_…`, nome, início, local, lotação, preço em centavos, status rascunho, publicado ou cancelado, dono); ingresso (id `tkt_…`, evento, código de 8 caracteres, status `pending`, `confirmed`, `declined`, `cancelled` ou `refunded`, preço pago em centavos, `checkedIn`, canal `web` ou `partner`, e-mail do comprador, participante opcional, resultado e momento previstos do gateway) (usado por F02, F03)
- Cálculo de vagas: vagas ocupadas (pendentes + confirmados) e vagas disponíveis (lotação − ocupadas, ou zero se o evento estiver cancelado) por evento (usado por F02, F03)
- Trava por evento: execução de uma operação dentro de uma transação que bloqueia a linha do evento, serializando compra, edição de lotação e cancelamento (usado por F02, F03)
- Contas de organizador da seed: organizador A e organizador B (usado por F02)
- Autenticação, sessão e papéis: usuário logado (id, nome, e-mail e papel organizador ou participante) e bloqueio por papel nas páginas e nas rotas (visitante vai para o login; papel errado recebe acesso negado) (usado por F02, F04)

**Capacidades:**
- `./scripts/up.sh` executa `docker compose up -d --build --wait` com o nome de projeto fixo `catraca`; o entrypoint aplica as migrações e roda a seed; o healthcheck só fica verde quando `http://localhost:3000` responde `200`.
- `./scripts/down.sh` executa `docker compose down --remove-orphans` no projeto `catraca`; depois dele, nenhum container do projeto fica rodando e a porta 3000 não responde.
- `./scripts/gates.sh` sobe um compose de testes isolado (banco próprio), roda lint, checagem de tipos e testes automatizados (unitários e de integração com PostgreSQL real), derruba esse compose e sai com código 0 apenas se tudo passar.
- O host precisa apenas de Docker, Git, Node LTS, bash e curl; Node, PostgreSQL e testes rodam em container (nenhum `npm install` no host).
- Seed idempotente (upsert), executável quantas vezes for preciso sem erro:
  - Organizador A: `orga@catraca.dev`, senha `Catraca@123`
  - Organizador B: `orgb@catraca.dev`, senha `Catraca@123`
  - Participante: `participante@catraca.dev`, senha `Catraca@123`
- Chave de parceiro padrão definida no compose (`PARTNER_API_KEY=catraca-parceiro-dev`), documentada no README.
- Cadastro de participante: nome (1–100 caracteres), e-mail (formato válido, único, sem diferenciar maiúsculas e minúsculas), senha (mínimo 8 caracteres), armazenada com bcrypt.
- Sessão por cookie HTTP-only assinado, com validade de 7 dias; o logout invalida o cookie.
- O AGENTS.md na raiz traz os comandos de subir, derrubar e gates, as regras do projeto (PT-BR, uma feature por vez, avaliador independente, relatórios imutáveis) e o mapa dos artefatos; o CLAUDE.md aponta para o AGENTS.md.
- `project-state.json` na raiz registra, por feature, o status e o caminho do relatório de avaliação mais recente.
- Fuso fixo `America/Sao_Paulo`; datas expostas em ISO 8601 com offset `-03:00`.
- Arquivos em LF (`.gitattributes`) e scripts com permissão de execução.

**Experiência:**
- `/cadastro`: campos Nome, E-mail e Senha, mais o botão "Criar conta". Com sucesso, o participante entra logado e vai para a vitrine (`/`).
- `/entrar`: campos E-mail e Senha, mais o botão "Entrar". Organizador vai para `/organizador`; participante volta para a página de origem ou para `/`.
- O cabeçalho mostra "Entrar" e "Criar conta" para visitantes; para usuários logados, mostra o nome e o botão "Sair" (mais "Meus ingressos" para participantes e "Meus eventos" para organizadores).
- Não existe tela de cadastro de organizador.

**Tratamento de erros:**
- E-mail já cadastrado → "E-mail já cadastrado".
- Credenciais erradas → "E-mail ou senha inválidos" (mensagem genérica, sem revelar qual campo errou).
- Senha com menos de 8 caracteres → "A senha deve ter pelo menos 8 caracteres".
- Banco indisponível na subida → o healthcheck não fica verde e `up.sh` sai com código diferente de 0, mostrando os logs do container.
- Seed rodada sobre dados existentes → não duplica contas nem falha (upsert por e-mail).

### F02. Gestão de eventos do organizador

**Consome:**
- F01: modelo de dados de usuário e evento, contas de organizador da seed, cálculo de vagas ocupadas, trava por evento; autenticação, sessão e papéis (usuário logado com papel organizador; bloqueio por papel)

**Provê:**
- Eventos com id, nome, início, local, lotação, preço em centavos, status (rascunho, publicado ou cancelado) e dono (usado por F04, F05, F06, F07)
- Página de gestão do evento em `/organizador/eventos/{id}`, restrita ao dono, com áreas reservadas para check-in, painel e cancelamento (usado por F06, F07)
- Regra de edição: bloqueio de qualquer edição ou publicação de evento cancelado (usado por F07)

**Capacidades:**
- Campos obrigatórios: nome (1–120 caracteres), data e hora de início (`datetime-local`, interpretadas em `America/Sao_Paulo`), local (1–200 caracteres), lotação (inteiro ≥ 1, até 100.000) e preço em reais (> 0, até R$ 100.000,00).
- O preço aceita só inteiro ou vírgula decimal ("150", "150,00", "150,5") e é armazenado em centavos (15000); ponto (ex.: "150.00" ou "1.500,00") e mais de 2 casas decimais são rejeitados.
- A data de início precisa estar no futuro, ao criar e ao editar (R01).
- Todo evento nasce como rascunho (R02); "Publicar" muda rascunho para publicado; não existe despublicar.
- Edição de lotação dentro da trava do evento: a nova lotação precisa ser ≥ vagas ocupadas no momento (R03); aumentar é sempre aceito.
- Mudança de preço vale só para compras posteriores: ingressos já existentes mantêm o preço pago (R03).
- Edição e publicação permitidas para rascunho e publicado; recusadas para cancelado, na interface e no servidor.
- Página de gestão com URL própria por evento (R04).
- Isolamento (R13): toda leitura e escrita da área de organizador filtra pelo dono da sessão; evento de outro organizador ou inexistente responde 404 com "Evento não encontrado", sem nenhum dado do evento. Participante logado que acessa `/organizador/**` recebe 403 com "Acesso restrito a organizadores"; visitante é redirecionado para `/entrar`.

**Experiência:**
- `/organizador`: lista dos eventos do organizador logado, com nome, data, status (Rascunho, Publicado ou Cancelado) e link para a gestão. O botão "Novo evento" leva a `/organizador/eventos/novo`.
- Formulário de criação com os 5 campos; ao salvar, o organizador vai para a página de gestão do novo evento com a mensagem "Evento criado como rascunho".
- Página de gestão `/organizador/eventos/{id}`: cabeçalho com nome, status e data; formulário de edição preenchido; botão "Publicar" (só em rascunho); áreas de Check-in, Painel e Cancelamento (preenchidas por F06 e F07).
- Ao salvar uma edição válida: "Evento atualizado". Os erros aparecem junto ao campo, com os valores digitados preservados.

**Tratamento de erros:**
- Data no passado → "A data de início precisa estar no futuro".
- Lotação abaixo das ocupadas → "A lotação não pode ser menor que as vagas ocupadas (N)", com N = vagas ocupadas atuais.
- Lotação não inteira ou < 1 → "A lotação deve ser um número inteiro maior ou igual a 1"; preço ≤ 0 ou mal formado → "Informe um preço maior que zero (ex.: 150,00)".
- Edição ou publicação de evento cancelado (inclusive por requisição forjada) → recusada com "Evento cancelado não pode ser editado".
- Operação sobre evento de outro organizador → 404 "Evento não encontrado", sem alterar nada.

### F03. Motor de compra e gateway simulado

**Consome:**
- F01: modelo de dados de evento e ingresso, cálculo de vagas ocupadas e disponíveis, trava por evento

**Provê:**
- Serviço de compra: recebe evento, e-mail do comprador, número do cartão, canal e participante opcional; devolve ingresso (id, código, status `pending`) ou um destes erros: `invalid_card`, `event_not_available`, `sold_out` (usado por F04, F05)
- Ciclo de vida do ingresso: status `pending` → `confirmed` ou `declined`, código único, preço pago e `checkedIn`, consultáveis por ingresso, por evento e por participante (usado por F04, F05, F06, F07)
- Vagas disponíveis por evento, sempre refletindo os ingressos criados pela compra e atualizados pelo worker (usado por F04, F05, F06)
- Regra do worker: o resultado do gateway só é aplicado a ingressos ainda `pending` (usado por F07)

**Capacidades:**
- A compra roda numa transação com a trava do evento: verifica se o evento está publicado e não cancelado (R02), conta as vagas ocupadas (R05), insere o ingresso `pending` ou devolve `sold_out` (R07). As vagas ocupadas nunca passam da lotação, mesmo com compras simultâneas.
- O cartão precisa ter exatamente 16 dígitos numéricos; fora disso, a compra é rejeitada antes de criar o ingresso.
- O ingresso nasce `pending`, ocupa vaga imediatamente e a compra é respondida sem esperar o gateway (R06); a resposta é devolvida em menos de 1 s com o banco ocioso.
- Código único de 8 caracteres do alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, gerado aleatoriamente e protegido por índice único, com nova tentativa em caso de colisão (R09).
- O preço pago é congelado no ingresso com o preço vigente no momento da compra (R03).
- Gateway simulado, decidido no momento da compra a partir do final do cartão e gravado no ingresso (resultado e momento da resposta):

  | Final | Resultado | Atraso |
  |---|---|---|
  | 0001 | aprovado | 2,0–4,5 s |
  | 0002 | recusado | 2–5 s |
  | 0003 | aprovado | 30–40 s |
  | 0004 | recusado | 30–40 s |
  | outro | recusado | 2–5 s |

  O atraso do final 0001 é sorteado entre 2,0 e 4,5 s (dentro da faixa de 2–5 s do brief) para que, somado ao ciclo do worker, a confirmação fique visível em até 5 s.
- Todos os atrasos são multiplicados por `GATEWAY_DELAY_SCALE`, que vale 1 por padrão; o compose padrão nunca altera esse valor, e os testes usam, por exemplo, 0,01.
- O worker (container separado, mesma imagem) consulta a cada 250 ms os ingressos `pending` com resposta vencida e aplica `UPDATE … WHERE status = 'pending'`: aprovado vira `confirmed`, recusado vira `declined` (R08). Um ingresso `declined` deixa de ocupar vaga (R05).
- Como o estado fica persistido, pendências sobrevivem a um restart do app ou do worker.
- O pool de conexões do banco é dimensionado para 30 compras simultâneas sem timeout.

**Experiência:**
- Feature de serviço, sem tela própria. O efeito é visível pela vitrine e por "Meus ingressos" (F04), pela API (F05) e pelo painel (F06).
- Uma compra com o final 0001 aparece `pending` logo após a resposta e `confirmed` em até 5 s; com o final 0004, fica `pending` por 30–40 s e depois vira `declined`.

**Tratamento de erros:**
- Cartão sem 16 dígitos → `invalid_card`, nenhum ingresso criado.
- Evento inexistente, em rascunho ou cancelado → `event_not_available`, nenhum ingresso criado.
- Sem vaga → `sold_out`, nenhum ingresso criado.
- Colisão de código → nova tentativa com outro código (até 5 vezes) dentro da mesma compra.
- Resposta do gateway para ingresso que já não está `pending` (cancelado ou estornado) → descartada, sem alterar o status.

### F04. Vitrine e Meus ingressos

**Consome:**
- F01: autenticação, sessão e papéis (usuário logado com papel participante: id, nome e e-mail; visitante vai para o login)
- F02: eventos com id, nome, início, local, preço em centavos, lotação e status
- F03: serviço de compra (erros `invalid_card`, `event_not_available`, `sold_out`); ingressos do participante com status, código e evento; vagas disponíveis por evento

**Provê:**
- Vitrine pública (`/` e `/eventos/{id}`) que lista e vende apenas eventos publicados e não cancelados, e "Meus ingressos" com o status atual de cada ingresso (usado por F07)

**Capacidades:**
- A vitrine é acessível sem login e lista só eventos publicados e não cancelados (R02), ordenados por data de início crescente, com nome, data e hora, local, preço ("R$ 100,00") e vagas disponíveis (R05).
- Compra na vitrine: um ingresso por compra, apenas por participante logado (R06); o e-mail do comprador é o da conta e o ingresso fica vinculado ao participante.
- Com vagas disponíveis = 0, o formulário de compra é trocado pelo texto **Ingressos esgotados** (R07); se a compra falhar por `sold_out` (corrida), a mesma mensagem aparece como resposta.
- "Meus ingressos" (`/meus-ingressos`) lista só os ingressos do participante logado, do mais recente para o mais antigo, com evento, data, status pelo rótulo (pendente, confirmado, recusado, cancelado, estornado) e código (R09).
- O status não se atualiza em tempo real: basta recarregar a página.

**Experiência:**
- `/eventos/{id}`: detalhes do evento e o formulário "Número do cartão" (16 dígitos) com o botão "Comprar ingresso".
- Visitante que clica em comprar vai para `/entrar` e volta ao evento depois do login. Organizador logado vê "Compras disponíveis apenas para participantes".
- Com sucesso, o participante vai para `/meus-ingressos` com a mensagem "Compra registrada! Aguardando confirmação do pagamento." e o ingresso aparece como **pendente**.
- Evento rascunho, cancelado ou inexistente em `/eventos/{id}` → página "Evento indisponível".

**Tratamento de erros:**
- Cartão inválido → "O número do cartão deve ter 16 dígitos", sem criar ingresso e preservando a página.
- Sem vaga → "Ingressos esgotados".
- Evento cancelado ou despublicado entre abrir a página e comprar → "Evento indisponível".
- Sessão expirada ao comprar → redirecionamento para `/entrar`, sem criar ingresso.

### F05. API de parceiros

**Consome:**
- F02: eventos com id, nome, início, preço em centavos, lotação e status
- F03: serviço de compra (erros `invalid_card`, `event_not_available`, `sold_out`); ingressos com id, código, evento, status e `checkedIn`; vagas disponíveis por evento

**Provê:**
- Listagem de eventos à venda, compra pela API e consulta de ingresso nas rotas `/api/partner/*` (usado por F07)

**Capacidades:**
- Toda rota exige `X-Api-Key` igual a `PARTNER_API_KEY`; sem o cabeçalho ou com chave inválida → `401 {"error":"unauthorized"}`, verificado antes de qualquer outra validação, inclusive para ids inexistentes.
- `GET /api/partner/events` → `200` com um array de `{id, name, startsAt, priceCents, availableSeats}` apenas de eventos publicados e não cancelados (R02); `startsAt` em ISO 8601 com offset `-03:00`; `priceCents` inteiro; `availableSeats` conforme R05.
- `POST /api/partner/events/{eventId}/purchases` com `{"buyerEmail","cardNumber"}` → `202 {"ticketId","code","status":"pending"}` (R06). Erros, nesta ordem:
  1. corpo inválido (JSON mal formado, campo faltando, e-mail mal formado, cartão sem 16 dígitos) → `422 {"error":"invalid_request"}`
  2. evento inexistente, em rascunho ou cancelado → `404 {"error":"event_not_available"}`
  3. sem vaga → `409 {"error":"sold_out"}` (R07)
- `GET /api/partner/tickets/{ticketId}` → `200 {"ticketId","code","eventId","status","checkedIn"}` para ingressos de qualquer canal; inexistente → `404 {"error":"ticket_not_found"}`.
- Compras pela API não ficam vinculadas a contas de participante, mas valem para lotação, painel, check-in e cancelamento exatamente como as da vitrine.
- Respostas sempre com `Content-Type: application/json`.

**Experiência:**
- Uso por linha de comando (`curl`), conforme o Fluxo do avaliador. Exemplo: depois de uma compra com o final 0004, `GET /tickets/{id}` mostra `pending` por 30–40 s e depois `declined`, e `availableSeats` volta a subir.

**Tratamento de erros:**
- Chave ausente ou errada → `401 unauthorized` nas 3 rotas.
- `cardNumber: "123"` → `422 invalid_request`, nenhum ingresso criado.
- Evento cancelado → `404 event_not_available`.
- 30 compras simultâneas num evento com 5 vagas → exatamente 5 × `202` e 25 × `409`, sem nenhum `5xx`.
- Erro inesperado → `500 {"error":"internal_error"}`, sem stack trace no corpo.

### F06. Check-in e painel

**Consome:**
- F02: página de gestão do evento restrita ao dono; id, status e lotação do evento
- F03: ingressos do evento com código, status, preço pago e `checkedIn`; vagas disponíveis do evento

**Provê:**
- Check-in e painel na página de gestão, que consultam o status do evento e dos ingressos a cada requisição (usado por F07)

**Capacidades:**
- Check-in (R10): campo "Código do ingresso" e botão "Validar"; o código é normalizado (espaços removidos, letras em maiúsculas). A primeira condição verdadeira define a mensagem:
  1. código inexistente ou de outro evento → **Ingresso inválido para este evento**
  2. evento cancelado → **Evento cancelado**
  3. ingresso não `confirmed` → **Ingresso não confirmado**
  4. ingresso já com check-in → **Ingresso já utilizado**
  5. caso contrário → **Entrada liberada**, marcando `checkedIn = true` com `UPDATE … WHERE checked_in = false` atômico (duas tentativas simultâneas: só uma recebe "Entrada liberada").
- Em evento cancelado, o campo de check-in continua disponível e vale a lista acima.
- Painel (R12), contando as vendas da vitrine e da API:
  - **Confirmados:** ingressos `confirmed`, inclusive os com check-in
  - **Pendentes:** ingressos `pending`
  - **Check-ins:** ingressos `confirmed` com `checkedIn = true`
  - **Vagas disponíveis:** conforme R05 (zero em evento cancelado)
  - **Receita:** soma do preço pago (congelado na compra) dos ingressos `confirmed`, em "R$ 1.234,56" (R03); estornados nunca entram
  - **Estornados:** ingressos `refunded`
- Os números são calculados a cada carregamento da página (sem cache).
- Check-in e painel ficam disponíveis só para o dono do evento (R13).

**Experiência:**
- Na página de gestão, a seção "Check-in" mostra o campo, o botão e, depois de cada validação, a mensagem exata numa faixa de destaque, com o campo limpo para o próximo código.
- A seção "Painel" mostra os 6 rótulos acima com seus valores; recarregar a página atualiza os números.

**Tratamento de erros:**
- Código vazio → "Informe o código do ingresso", sem consulta.
- Duas validações simultâneas do mesmo código → uma "Entrada liberada" e uma "Ingresso já utilizado".
- Check-in no evento de outro organizador (inclusive por requisição forjada) → 404 "Evento não encontrado", sem marcar nada.
- Código de outro evento do mesmo organizador → "Ingresso inválido para este evento".

### F07. Cancelamento de evento

**Consome:**
- F02: página de gestão do evento restrita ao dono; status do evento; regra de bloqueio de edição de evento cancelado
- F03: ingressos do evento com status; regra do worker de só alterar ingressos `pending`
- F04: vitrine filtrada por status do evento; "Meus ingressos" com status atual
- F05: listagem e compra da API filtradas por status do evento; consulta de ingresso
- F06: check-in e painel que consultam o status do evento e dos ingressos

**Capacidades:**
- Só evento **publicado** pode ser cancelado; rascunho não mostra o botão e o servidor recusa.
- O cancelamento roda numa única transação com a trava do evento: o evento vira cancelado, os ingressos `confirmed` viram `refunded` e os `pending` viram `cancelled` (R11). Tudo acontece de forma síncrona, bem dentro do limite de 10 s.
- É irreversível: não há republicar nem editar (interface e servidor recusam) (R11).
- Efeitos observáveis: o evento sai da vitrine e da listagem da API; a compra pela API responde `404 event_not_available`; a vitrine mostra "Evento indisponível"; o painel mostra Vagas disponíveis 0 e Receita sem os estornados; o check-in de um código válido responde "Evento cancelado".
- Uma resposta do gateway que chegue depois não muda o status de nenhum ingresso (o worker só altera `pending`) (R11).
- Como a compra usa a mesma trava, nenhuma compra concorrente cria um ingresso `pending` depois que o cancelamento foi confirmado.

**Experiência:**
- Na página de gestão de um evento publicado, a seção "Cancelamento" tem o botão "Cancelar evento". O clique leva a uma confirmação na própria página ("Esta ação é irreversível. Confirmar cancelamento?") com o botão "Confirmar cancelamento".
- Depois de confirmar, a página mostra o status **Cancelado**, a mensagem "Evento cancelado. Ingressos confirmados foram estornados e pendentes foram cancelados.", e o formulário de edição e o botão "Publicar" deixam de aparecer.

**Tratamento de erros:**
- Cancelar um rascunho → "Apenas eventos publicados podem ser cancelados".
- Cancelar de novo um evento já cancelado → "Este evento já foi cancelado", sem efeito.
- Cancelar o evento de outro organizador → 404 "Evento não encontrado".
- Falha no meio da transação → rollback completo: o evento continua publicado e nenhum ingresso muda.

## 7. Fora de escopo

**Infraestrutura**
- Deploy e qualquer ambiente além do local.
- Mais de uma instância do app ou do worker.

**Pagamentos e comunicação**
- Gateway de pagamento real, chaves de pagamento, estorno financeiro real (o estorno é só uma mudança de status).
- E-mail, SMS, push e qualquer notificação.

**Contas**
- Cadastro de organizador pelo produto (as contas de organizador vêm só da seed).
- Recuperação de senha, edição de perfil, exclusão de conta.
- Vínculo entre compras feitas pela API e contas de participante.

**Ingressos e eventos**
- Mais de um ingresso por compra, mapa de assentos, tipos de ingresso ou lotes.
- Cancelamento ou transferência de ingresso pelo participante.
- Despublicar, excluir ou duplicar eventos; reverter um cancelamento.
- Busca, filtros e paginação na vitrine e na API.

**Experiência**
- App mobile e qualidade visual (a interface é simples e funcional; nenhum critério avalia design).
- Atualização em tempo real (basta recarregar a página).
- Múltiplos fusos horários (fuso fixo `America/Sao_Paulo`).
- Internacionalização (a interface é só em português).

## 8. Grafo de dependências

### Parte 1: Tabela de dependências

| # | Feature | Prioridade | Dependências |
|---|---------|------------|--------------|
| F01 | Fundação e harness | 1 | Nenhuma |
| F02 | Gestão de eventos do organizador | 1 | F01 |
| F03 | Motor de compra e gateway simulado | 1 | F01 |
| F04 | Vitrine e Meus ingressos | 1 | F01, F02, F03 |
| F05 | API de parceiros | 1 | F02, F03 |
| F06 | Check-in e painel | 1 | F02, F03 |
| F07 | Cancelamento de evento | 1 | F02, F03, F04, F05, F06 |

### Parte 2: Features de fundação

Estas features montam a infraestrutura compartilhada do projeto. Num projeto do zero, elas precisam ser implementadas em sequência, antes de qualquer feature que dependa delas (ou junto com ela):
- **F01 Fundação e harness:** scaffolding do Next.js, Docker Compose e scripts `up`, `down` e `gates`; schema Prisma completo e migrações; autenticação, sessão e papéis; seed; AGENTS.md; módulo de vagas (R05) e trava por evento.

### Parte 3: Waves de execução

Features da mesma wave podem ser construídas em paralelo. Uma wave só começa depois que todas as features das waves anteriores estiverem concluídas.

**Nota:** features de fundação (veja "Features de fundação" acima) não podem rodar em paralelo num projeto do zero, mesmo que estejam na mesma wave: elas compartilham arquivos de scaffolding e precisam ser implementadas em sequência até a base existir.

- **Wave 1**: F01
- **Wave 2**: F02, F03 (wave executada em paralelo: uma branch e uma worktree por feature, com sessões de agente simultâneas, integradas à main por PRs)
- **Wave 3**: F04, F05, F06
- **Wave 4**: F07

### Parte 4: Níveis de prioridade

- **1** = Essencial: o produto não funciona sem ela
- **2** = Importante: agrega valor significativo
- **3** = Desejável: melhoria incremental

### Parte 5: Diagrama

```mermaid
graph TD
  F01[F01 Fundação] --> F02[F02 Eventos]
  F01 --> F03[F03 Compra]
  F01 --> F04[F04 Vitrine]
  F02 --> F04
  F03 --> F04
  F02 --> F05[F05 API]
  F03 --> F05
  F02 --> F06[F06 Check-in/Painel]
  F03 --> F06
  F02 --> F07[F07 Cancelamento]
  F03 --> F07
  F04 --> F07
  F05 --> F07
  F06 --> F07
```

## 9. Critérios de aceite

Cada critério tem um ID para ser rastreado nos contratos. As regras do brief (R01–R13) citadas aparecem entre parênteses.

### F01. Fundação e harness
- [ ] **F01-CA01**: Num clone limpo, `./scripts/up.sh` termina com código 0 e `http://localhost:3000` responde `200`, com a seed carregada, sem nenhum outro passo.
- [ ] **F01-CA02**: Depois de `./scripts/down.sh`, `docker ps` não lista nenhum container do projeto (`docker ps --filter label=com.docker.compose.project=catraca -q` não retorna nada) e `curl http://localhost:3000` falha na conexão.
- [ ] **F01-CA03**: Depois de derrubar, `./scripts/up.sh` sobe de novo sem erro, a seed roda de novo sem erro e sem duplicar contas, e as 3 contas da seed continuam entrando.
- [ ] **F01-CA04**: `./scripts/gates.sh` roda lint, checagem de tipos e testes automatizados (unitários e de integração) e sai com código 0 na main; com um teste quebrado de propósito, sai com código diferente de 0.
- [ ] **F01-CA05**: O produto sobe e o gateway simulado é usado sem nenhuma variável de chave de pagamento definida; o compose padrão tem `GATEWAY_DELAY_SCALE=1` ou não define a variável.
- [ ] **F01-CA06**: O AGENTS.md da raiz contém os comandos de subir, derrubar e gates, as regras do projeto e o mapa dos artefatos; o CLAUDE.md aponta para o AGENTS.md.
- [ ] **F01-CA07**: Um visitante cria uma conta de participante com nome, e-mail e senha válidos e fica logado; outro cadastro com o mesmo e-mail (em qualquer combinação de maiúsculas e minúsculas) é recusado com "E-mail já cadastrado".
- [ ] **F01-CA08**: Login com credenciais erradas mostra "E-mail ou senha inválidos"; o logout encerra a sessão e páginas restritas voltam a pedir login.
- [ ] **F01-CA09**: O organizador A da seed entra e é levado a `/organizador`; não existe rota de cadastro de organizador.
- [ ] **F01-CA10**: Testes unitários do cálculo de vagas confirmam que ocupadas = pendentes + confirmados, que recusados, cancelados e estornados não ocupam vaga, que disponíveis = lotação − ocupadas e que disponíveis = 0 em evento cancelado (R05).
- [ ] **F01-CA11**: Um teste de integração mostra que duas transações concorrentes com a trava do mesmo evento são serializadas (a segunda só lê o estado depois do commit da primeira).

### F02. Gestão de eventos do organizador
- [ ] **F02-CA01**: O organizador cria um evento com nome, data futura, local, lotação 2 e preço "100,00"; ele aparece em `/organizador` com status Rascunho e preço armazenado de 10000 centavos (R01, R02).
- [ ] **F02-CA02**: Criar ou editar um evento com data de início no passado (ex.: ontem) é recusado com "A data de início precisa estar no futuro" (R01).
- [ ] **F02-CA03**: Lotação 0, negativa ou não inteira e preço 0, negativo ou mal formado são recusados com as mensagens de validação; "150" e "150,00" são aceitos como 15000 centavos, e "150.00" é recusado (R01).
- [ ] **F02-CA04**: "Publicar" muda o evento de rascunho para publicado; não existe ação de despublicar (R02).
- [ ] **F02-CA05**: Com 2 vagas ocupadas, reduzir a lotação para 1 é recusado com "A lotação não pode ser menor que as vagas ocupadas (2)"; aumentar para 3 é aceito (R03, R05).
- [ ] **F02-CA06**: Depois de mudar o preço de R$ 100,00 para R$ 150,00, os ingressos já existentes mantêm o preço pago de 10000 centavos (R03).
- [ ] **F02-CA07**: Cada evento tem a página de gestão em `/organizador/eventos/{id}`, com edição e publicação, acessível diretamente pela URL pelo dono (R04).
- [ ] **F02-CA08**: O organizador B não vê os eventos de A em `/organizador`, e abrir a URL de gestão de um evento de A mostra "Evento não encontrado" sem nome, números nem ingressos do evento; uma edição forjada de B sobre o evento de A é recusada e não altera nada (R13).
- [ ] **F02-CA09**: O participante logado recebe "Acesso restrito a organizadores" em `/organizador/**`, e o visitante é redirecionado para `/entrar` (R13).

### F03. Motor de compra e gateway simulado
- [ ] **F03-CA01**: Uma compra válida num evento publicado cria um ingresso `pending` com código de 8 caracteres do alfabeto definido e preço pago igual ao preço vigente, e é respondida em menos de 1 s, sem esperar o gateway (R06, R09, R03).
- [ ] **F03-CA02**: 1.000 ingressos gerados num teste têm códigos todos distintos (R09).
- [ ] **F03-CA03**: Um ingresso `pending` ocupa vaga: num evento com lotação 1 e uma compra pendente, a segunda compra devolve `sold_out` (R05, R06, R07).
- [ ] **F03-CA04**: Um cartão com menos ou mais de 16 dígitos, ou com caracteres não numéricos, devolve `invalid_card` e não cria ingresso.
- [ ] **F03-CA05**: Uma compra em evento inexistente, rascunho ou cancelado devolve `event_not_available` e não cria ingresso (R02).
- [ ] **F03-CA06**: Num teste de integração com PostgreSQL real, 10 rodadas de 30 compras simultâneas, cada uma num evento novo com lotação 5, resultam em exatamente 5 ingressos e 25 `sold_out` por rodada, e as vagas ocupadas nunca passam da lotação (R07).
- [ ] **F03-CA07**: Com `GATEWAY_DELAY_SCALE` baixo, os finais 0001 e 0003 terminam `confirmed` e os finais 0002, 0004 e outros terminam `declined` (R08).
- [ ] **F03-CA08**: No modo padrão (escala 1), uma compra com o final 0001 fica `confirmed` em até 5 s, e uma com o final 0004 continua `pending` aos 25 s e vira `declined` até 45 s (R08).
- [ ] **F03-CA09**: Quando um ingresso vira `declined`, a vaga é liberada: as vagas disponíveis do evento sobem em 1 (R05, R08).
- [ ] **F03-CA10**: Um ingresso cujo status mudou para `cancelled` ou `refunded` antes do vencimento do gateway mantém esse status depois que o worker processa a resposta (R11).
- [ ] **F03-CA11**: Um ingresso `pending` criado antes de um restart do worker é processado depois que o worker volta.

### F04. Vitrine e Meus ingressos
- [ ] **F04-CA01**: Deslogado, a vitrine lista eventos publicados e não cancelados, com nome, data, local, preço e vagas disponíveis, e não lista rascunhos (R02, R05).
- [ ] **F04-CA02**: O visitante que tenta comprar é redirecionado para `/entrar` e, depois do login como participante, volta ao evento.
- [ ] **F04-CA03**: O participante compra na vitrine com o cartão `4000000000000001`; em "Meus ingressos" o ingresso aparece **pendente** e, ao recarregar em até 5 s, **confirmado**, com o nome do evento, o status e o código (R06, R08, R09).
- [ ] **F04-CA04**: Com o cartão `4000000000000002`, o ingresso termina **recusado** em "Meus ingressos" (R08).
- [ ] **F04-CA05**: Num evento com 0 vagas disponíveis, a página do evento mostra **Ingressos esgotados** no lugar do formulário; se a vaga acabar entre abrir a página e enviar, a resposta à tentativa também é **Ingressos esgotados** (R07).
- [ ] **F04-CA06**: Um cartão com menos de 16 dígitos mostra "O número do cartão deve ter 16 dígitos" e nenhum ingresso é criado.
- [ ] **F04-CA07**: "Meus ingressos" mostra só os ingressos do participante logado; outro participante não vê esses ingressos (R09).

### F05. API de parceiros
- [ ] **F05-CA01**: Sem o cabeçalho `X-Api-Key`, ou com uma chave errada, as 3 rotas respondem `401 {"error":"unauthorized"}`, inclusive com ids inexistentes.
- [ ] **F05-CA02**: `GET /api/partner/events` responde `200` com um array cujos itens têm exatamente `id`, `name`, `startsAt` (ISO com offset), `priceCents` e `availableSeats`, apenas de eventos publicados e não cancelados (R02, R05).
- [ ] **F05-CA03**: Uma compra válida responde `202 {"ticketId","code","status":"pending"}` (R06).
- [ ] **F05-CA04**: Os erros da compra seguem a ordem do contrato: um corpo inválido para um evento inexistente responde `422 invalid_request`; um corpo válido para um evento rascunho, cancelado ou inexistente responde `404 event_not_available`; um corpo válido para um evento sem vaga responde `409 sold_out` (R07).
- [ ] **F05-CA05**: `{"cardNumber":"123"}`, e-mail mal formado, campo faltando ou JSON inválido respondem `422 {"error":"invalid_request"}`.
- [ ] **F05-CA06**: `GET /api/partner/tickets/{id}` responde `200` com exatamente `ticketId`, `code`, `eventId`, `status` e `checkedIn`, para ingressos comprados pela API e pela vitrine; um id inexistente responde `404 {"error":"ticket_not_found"}`.
- [ ] **F05-CA07**: Em duas rodadas, cada uma num evento novo com lotação 5, 30 compras simultâneas pela API resultam em exatamente 5 respostas `202` e 25 `409` (R07).
- [ ] **F05-CA08**: Depois de uma compra com o final 0004, `availableSeats` cai em 1 enquanto o ingresso está `pending` e volta a subir quando ele vira `declined` (R05, R06, R08).

### F06. Check-in e painel
- [ ] **F06-CA01**: No check-in, um código inexistente (ex.: `ZZZZZZZZ`) ou de outro evento resulta em **Ingresso inválido para este evento** (R10).
- [ ] **F06-CA02**: Um código de um ingresso `pending` ou `declined` resulta em **Ingresso não confirmado** (R10).
- [ ] **F06-CA03**: Um código confirmado resulta em **Entrada liberada** na primeira vez e em **Ingresso já utilizado** na segunda (R10).
- [ ] **F06-CA04**: Num evento cancelado, um código válido do evento resulta em **Evento cancelado**, e um código de outro evento continua resultando em **Ingresso inválido para este evento** (R10).
- [ ] **F06-CA05**: Duas validações simultâneas do mesmo código confirmado produzem exatamente uma **Entrada liberada** (R10).
- [ ] **F06-CA06**: O painel mostra Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados conforme as definições, e Confirmados inclui os ingressos com check-in (R12, R05).
- [ ] **F06-CA07**: Com dois ingressos confirmados a R$ 100,00 e um a R$ 150,00 (preço alterado entre as compras), o painel mostra Receita R$ 350,00 (R03, R12).
- [ ] **F06-CA08**: Ingressos `refunded` contam em Estornados e não entram na Receita; ingressos `declined` e `cancelled` não entram em nenhum dos números de venda (R12).
- [ ] **F06-CA09**: O check-in e o painel do evento de outro organizador não são acessíveis: a página responde "Evento não encontrado" e uma validação forjada não marca nenhum ingresso (R13).

### F07. Cancelamento de evento
- [ ] **F07-CA01**: Na página de gestão de um evento publicado, "Cancelar evento" e "Confirmar cancelamento" mudam o status para Cancelado; num rascunho, o botão não aparece e o servidor recusa com "Apenas eventos publicados podem ser cancelados" (R11).
- [ ] **F07-CA02**: Depois do cancelamento, o formulário de edição e o botão "Publicar" não aparecem, e uma edição ou republicação forjada é recusada com "Evento cancelado não pode ser editado" (R11).
- [ ] **F07-CA03**: Em até 10 s depois do cancelamento, todos os ingressos `confirmed` do evento estão `refunded` e todos os `pending` estão `cancelled` (R11).
- [ ] **F07-CA04**: Um ingresso `pending` com o cartão `4000000000000003`, cancelado junto com o evento, continua `cancelled` 45 s depois da compra (R11).
- [ ] **F07-CA05**: Durante uma rajada de compras simultâneas com um cancelamento no meio, depois do commit do cancelamento não existe nenhum ingresso `pending` ou `confirmed` no evento (R07, R11).
- [ ] **F07-CA06**: O organizador B não consegue cancelar o evento de A: a requisição responde "Evento não encontrado" e o evento continua publicado (R13).

### Integração entre features

Pelo menos um critério por aresta do grafo (Consome → Provê).

- [ ] **CF-01 (F01 → F02)**: O organizador A da seed (F01) entra e cria um evento (F02); a validação de redução de lotação de F02 usa o cálculo de vagas ocupadas de F01, contando ingressos pendentes e confirmados inseridos no modelo de F01 (R03, R05).
- [ ] **CF-02 (F01 → F02)**: O papel de sessão de F01 é respeitado na área de organizador de F02: o participante da seed recebe "Acesso restrito a organizadores" e o visitante é redirecionado (R13).
- [ ] **CF-03 (F01 → F03)**: A compra de F03 roda dentro da trava por evento de F01 e usa o cálculo de vagas de F01: a rajada de 30 compras em lotação 5 resulta em exatamente 5 ingressos (R05, R07).
- [ ] **CF-04 (F02 → F04)**: Um evento criado em F02 não aparece na vitrine de F04 enquanto é rascunho e aparece depois de publicado, com o nome, a data, o local e o preço definidos em F02 (R02).
- [ ] **CF-05 (F03 → F04)**: A compra pela vitrine (F04) cria o ingresso pelo serviço de F03, e a confirmação aplicada pelo worker de F03 aparece em "Meus ingressos" ao recarregar em até 5 s (R06, R08, R09).
- [ ] **CF-06 (F03 → F04)**: Um `sold_out` devolvido por F03, inclusive por causa de um ingresso pendente comprado pela API, aparece na vitrine como **Ingressos esgotados** (R05, R07).
- [ ] **CF-07 (F02 → F05)**: Um rascunho de F02 não aparece em `GET /api/partner/events`; depois de publicado, aparece com o `id` do evento, `priceCents` 10000 e `availableSeats` 2; depois de mudar a lotação para 3 em F02, `availableSeats` reflete a nova lotação (R02, R03, R05).
- [ ] **CF-08 (F03 → F05)**: Uma compra pela API (F05) com o final 0004 cria pelo serviço de F03 um ingresso `pending` que ocupa vaga e, depois da resposta do worker, aparece como `declined` em `GET /tickets/{id}`, com a vaga liberada na listagem (R05, R06, R08).
- [ ] **CF-09 (F03 → F05)**: Um ingresso criado pelo serviço de compra de F03 com canal `web` (como o da vitrine) pode ser consultado em `GET /api/partner/tickets/{id}`, com o mesmo código e status (R09).
- [ ] **CF-10 (F02 → F06)**: O check-in e o painel de F06 aparecem na página de gestão de F02 e respeitam o dono: o organizador B não vê o painel de E1, e o código de um ingresso do evento de B informado no check-in de E1 resulta em **Ingresso inválido para este evento** (R04, R10, R13).
- [ ] **CF-11 (F02 → F06)**: A mudança de preço feita em F02 aparece corretamente na Receita de F06: compras a R$ 100,00 (2 ingressos) e a R$ 150,00 (1 ingresso), todas confirmadas, somam R$ 350,00 (R03, R12).
- [ ] **CF-12 (F03 → F06)**: Os ingressos criados por F03 pelos dois canais (vitrine e API) entram no painel de F06: depois de uma rajada de 30 compras num evento com lotação 5, o painel mostra Confirmados 5 e Vagas disponíveis 0 em até 10 s (R07, R12).
- [ ] **CF-13 (F03 → F06)**: O status atualizado pelo worker de F03 muda o resultado do check-in de F06: um ingresso `pending` dá **Ingresso não confirmado**, e o mesmo ingresso depois de `confirmed` dá **Entrada liberada** (R08, R10).
- [ ] **CF-14 (F02 → F07)**: O cancelamento de F07 é acionado na página de gestão de F02, que fica aberta desde antes do cancelamento; depois dele, os formulários de edição e publicação de F02 ficam indisponíveis e o servidor de F02 recusa edições (R04, R11).
- [ ] **CF-15 (F03 → F07)**: Depois do cancelamento de F07, o serviço de compra de F03 devolve `event_not_available` para o evento, e o worker de F03 não altera ingressos `cancelled` nem `refunded` quando a resposta tardia do gateway chega (R11).
- [ ] **CF-16 (F04 → F07)**: O evento cancelado em F07 sai da vitrine de F04, `/eventos/{id}` mostra "Evento indisponível", e em "Meus ingressos" o ingresso confirmado do participante aparece como **estornado** (R02, R11).
- [ ] **CF-17 (F05 → F07)**: O evento cancelado em F07 sai de `GET /api/partner/events`, `POST …/purchases` responde `404 event_not_available` e `GET /tickets/{id}` mostra `refunded` para o confirmado e `cancelled` para o pendente em até 10 s (R11).
- [ ] **CF-18 (F06 → F07)**: Depois do cancelamento de F07, um código confirmado do evento resulta em **Evento cancelado** no check-in de F06, e o painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados 1, com o estorno fora da receita (R05, R10, R11, R12).
- [ ] **CF-19 (F01 → F04)**: Uma conta criada no `/cadastro` de F01 compra na vitrine de F04, e o ingresso aparece em "Meus ingressos" dessa conta (e não na de outro participante); o visitante que tenta comprar vai para `/entrar` (R06, R09).

### Rastreabilidade das regras do brief

| Regra | Critérios que a citam |
|---|---|
| R01 | F02-CA01, F02-CA02, F02-CA03 |
| R02 | F02-CA01, F02-CA04, F03-CA05, F04-CA01, F05-CA02, CF-04, CF-07, CF-16 |
| R03 | F02-CA05, F02-CA06, F03-CA01, F06-CA07, CF-01, CF-07, CF-11 |
| R04 | F02-CA07, CF-10, CF-14 |
| R05 | F01-CA10, F02-CA05, F03-CA03, F03-CA09, F04-CA01, F05-CA02, F05-CA08, F06-CA06, CF-01, CF-03, CF-06, CF-07, CF-08, CF-18 |
| R06 | F03-CA01, F03-CA03, F04-CA03, F05-CA03, F05-CA08, CF-05, CF-08, CF-19 |
| R07 | F03-CA03, F03-CA06, F04-CA05, F05-CA04, F05-CA07, F07-CA05, CF-03, CF-06, CF-12 |
| R08 | F03-CA07, F03-CA08, F03-CA09, F04-CA03, F04-CA04, F05-CA08, CF-05, CF-08, CF-13 |
| R09 | F03-CA01, F03-CA02, F04-CA03, F04-CA07, CF-05, CF-09, CF-19 |
| R10 | F06-CA01 a F06-CA05, CF-10, CF-13, CF-18 |
| R11 | F03-CA10, F07-CA01 a F07-CA05, CF-14, CF-15, CF-16, CF-17, CF-18 |
| R12 | F06-CA06, F06-CA07, F06-CA08, CF-11, CF-12, CF-18 |
| R13 | F02-CA08, F02-CA09, F06-CA09, F07-CA06, CF-02, CF-10 |
