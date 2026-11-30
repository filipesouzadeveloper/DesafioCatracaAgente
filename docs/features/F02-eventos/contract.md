# Contrato de avaliação — F02. Gestão de eventos do organizador

Este contrato é o acordo entre quem implementa e quem avalia o F02. O avaliador é um agente de contexto separado do implementador. Ele executa **todos** os itens abaixo, na ordem, no commit indicado, e registra para cada item o veredito (APROVADO ou REPROVADO) e a evidência (saída do comando ou resposta HTTP). Cada item define um resultado esperado objetivo; qualquer divergência reprova o item.

Convenções: `$WEB = http://localhost:3000`. Os comandos são bash e rodam na raiz do clone avaliado, todos no **mesmo shell** (os itens reaproveitam variáveis como `$E1`). `jar_*` são arquivos de cookie do `curl`. Os ingressos necessários são inseridos direto no banco via psql, porque o motor de compra é da F03 (desenvolvida em paralelo, ausente nesta branch). Também não há worker nesta branch, então ingressos `pending` continuam `pending`.

## Pré-requisitos de ambiente

- **P1.** Host com Linux, macOS ou WSL, Docker com Compose v2.20+, Git, bash, curl, `awk`, `grep` e `find`. Node **não** é necessário no host.
- **P2.** Nenhum container do projeto rodando antes de começar: `docker ps --filter label=com.docker.compose.project=catraca -q` vazio. Se houver algum, rode `./scripts/down.sh --volumes` num clone do projeto.
- **P3.** Porta 3000 livre: `curl -s -o /dev/null $WEB` precisa falhar (código de saída 7).
- **P4.** Clone limpo do commit avaliado numa pasta que não existe:
  ```bash
  git clone https://github.com/filipesouzadeveloper/DesafioCatracaAgente.git /tmp/catraca-f02 && cd /tmp/catraca-f02 && git checkout <commit>
  ```
  O commit `<commit>` precisa estar na branch `feat/F02-eventos` enviada ao GitHub (`git ls-remote origin feat/F02-eventos` mostra o hash ou um descendente dele).
- **P5.** Banco zerado: dentro do clone, `./scripts/down.sh --volumes` antes de C01 (remove um volume `catraca-db` que tenha sobrado de execuções anteriores).

## Variáveis e funções auxiliares

Defina uma vez, no shell da avaliação, **depois de C01** (as funções `req`, `form` e `editar` imprimem `<status HTTP> <header Location cru>`):

```bash
WEB=http://localhost:3000
PSQL="docker compose exec -T db psql -U catraca -d catraca -tAc"
FUTURO="2030-12-05T21:00"
ONTEM=$($PSQL "select to_char((now() at time zone 'America/Sao_Paulo') - interval '1 day', 'YYYY-MM-DD\"T\"HH24:MI')")
echo "ONTEM=$ONTEM"

# req <jar> <caminho> [args do curl…]
req() { local jar=$1 path=$2; shift 2
  curl -s -o /dev/null -D - -b "$jar" "$@" "$WEB$path" | tr -d '\r' \
    | awk 'NR==1{s=$2} tolower($1)=="location:"{l=$2} END{print s, l}'; }
# form <jar> <caminho> <nome> <data> <local> <lotação> <preço> [args extras do curl…]
form() { local jar=$1 path=$2 n=$3 d=$4 v=$5 c=$6 p=$7; shift 7
  req "$jar" "$path" --data-urlencode "name=$n" --data-urlencode "startsAt=$d" \
    --data-urlencode "venue=$v" --data-urlencode "capacity=$c" --data-urlencode "price=$p" "$@"; }
# editar <jar> <evento> <lotação> <preço> [data]  (nome "Show do Contrato", local "Bar do Avaliador")
editar() { form "$1" "/organizador/eventos/$2/editar" "Show do Contrato" "${5:-$FUTURO}" "Bar do Avaliador" "$3" "$4"; }
# pagina <jar> <caminho>: salva o corpo em /tmp/f02.html e imprime o status
pagina() { curl -s -o /tmp/f02.html -w "%{http_code}\n" -b "$1" "$WEB$2"; }
# snap <evento>: estado completo da linha do evento
snap() { $PSQL "select name, venue, starts_at, capacity, price_cents, status, published_at, cancelled_at, updated_at from events where id='$1'"; }
```

Esperado: `ONTEM=` mostra a data de ontem no formato `AAAA-MM-DDTHH:MM`. Para o visitante, use `/dev/null` como jar.

## Itens verificáveis

### Ambiente e gates

**C01. Subida a partir do clone**
```bash
./scripts/up.sh; echo "exit=$?"
curl -s $WEB/api/health
```
Esperado: `exit=0`; `{"status":"ok"}`.

**C02. Os gates passam com os testes do F02**
```bash
./scripts/gates.sh; echo "exit=$?"
```
Esperado: `exit=0` e `GATES: OK`. A saída mostra o ESLint e o `tsc --noEmit` sem erros e o Vitest com 0 falhas, listando, além dos arquivos do F01, `tests/unit/events-schemas.test.ts`, `tests/integration/events.service.test.ts` e `tests/integration/events.routes.test.ts`. Ao final, `docker ps --filter label=com.docker.compose.project=catraca-test -q` está vazio.

### Contas da seed

**C03. Login dos três papéis da seed**
```bash
req /dev/null /api/auth/login -c jar_a -d 'email=orga@catraca.dev&password=Catraca@123'
req /dev/null /api/auth/login -c jar_b -d 'email=orgb@catraca.dev&password=Catraca@123'
req /dev/null /api/auth/login -c jar_p -d 'email=participante@catraca.dev&password=Catraca@123'
```
Esperado: `303 /organizador`, `303 /organizador` e `303 /`.

### Criação

**C04. Organizador A cria um evento, que nasce rascunho**
```bash
form jar_a /organizador/eventos "Show do Contrato" "$FUTURO" "Bar do Avaliador" 2 "100,00"
E1=$($PSQL "select id from events where name='Show do Contrato'"); echo "E1=$E1"
$PSQL "select e.status, e.price_cents, e.capacity, to_char(e.starts_at at time zone 'America/Sao_Paulo','YYYY-MM-DD HH24:MI'), u.email from events e join users u on u.id = e.owner_id where e.id='$E1'"
pagina jar_a "/organizador/eventos/$E1?ok=criado"; grep -o 'Evento criado como rascunho' /tmp/f02.html
pagina jar_a /organizador; grep -oE 'Show do Contrato|Rascunho' /tmp/f02.html | sort -u; grep -c "href=\"/organizador/eventos/$E1\"" /tmp/f02.html
```
Esperado:
- a criação responde `303 /organizador/eventos/<E1>?ok=criado`, com `Location` relativo e `<E1>` no formato `evt_` + 12 caracteres de `[a-z2-7]`;
- o banco tem `DRAFT|10000|2|2030-12-05 21:00|orga@catraca.dev`;
- a gestão responde `200` com `Evento criado como rascunho`;
- `/organizador` responde `200`, mostra `Rascunho` e `Show do Contrato`, e a contagem do link para a gestão é ≥ 1.

**C05. Botão "Novo evento" e formulário de criação**
```bash
pagina jar_a /organizador; grep -o 'Novo evento' /tmp/f02.html | head -1; grep -o 'href="/organizador/eventos/novo"' /tmp/f02.html | head -1
pagina jar_a /organizador/eventos/novo
grep -oE 'name="(name|startsAt|venue|capacity|price)"' /tmp/f02.html | sort -u
grep -o 'type="datetime-local"' /tmp/f02.html | head -1; grep -o 'action="/organizador/eventos"' /tmp/f02.html; grep -o 'method="post"' /tmp/f02.html | head -1
```
Esperado: `Novo evento` e o link para `/organizador/eventos/novo`; a página do formulário responde `200` e tem os 5 campos (`capacity`, `name`, `price`, `startsAt`, `venue`), um input `datetime-local`, `action="/organizador/eventos"` e `method="post"`.

**C06. Status e dono forjados no formulário são ignorados**
```bash
ORGB=$($PSQL "select id from users where email='orgb@catraca.dev'")
form jar_a /organizador/eventos "Rascunho Forjado" "$FUTURO" "Bar Y" 10 "50,00" --data-urlencode "status=PUBLISHED" --data-urlencode "ownerId=$ORGB"
E2=$($PSQL "select id from events where name='Rascunho Forjado'"); echo "E2=$E2"
$PSQL "select e.status, u.email from events e join users u on u.id = e.owner_id where e.id='$E2'"
```
Esperado: `303 /organizador/eventos/<E2>?ok=criado`; o banco tem `DRAFT|orga@catraca.dev`.

### Validações

**C07. Data de início no passado na criação**
```bash
N0=$($PSQL "select count(*) from events")
L=$(form jar_a /organizador/eventos "Evento no Passado" "$ONTEM" "Bar Z" 2 "100,00"); echo "$L"
pagina jar_a "${L#* }"; grep -o 'A data de início precisa estar no futuro' /tmp/f02.html; grep -oE 'value="(Evento no Passado|Bar Z)"' /tmp/f02.html | sort -u
[ "$N0" = "$($PSQL "select count(*) from events")" ] && echo "nenhum evento criado"
```
Esperado: a resposta começa com `303 /organizador/eventos/novo?erro=data_passada`; a página de volta responde `200`, mostra `A data de início precisa estar no futuro` e preserva `value="Bar Z"` e `value="Evento no Passado"`; `nenhum evento criado`.

**C08. Lotação 0, negativa, não inteira ou acima do limite**
```bash
for c in 0 -1 2.5 abc 100001; do form jar_a /organizador/eventos "Lotação Inválida" "$FUTURO" "Bar X" "$c" "100,00" | grep -oE '^[0-9]+ [^?]+\?erro=[a-z_]+'; done
pagina jar_a "/organizador/eventos/novo?erro=lotacao"; grep -o 'A lotação deve ser um número inteiro maior ou igual a 1' /tmp/f02.html
$PSQL "select count(*) from events where name='Lotação Inválida'"
```
Esperado: 4 linhas `303 /organizador/eventos/novo?erro=lotacao` (para 0, -1, 2.5 e abc) e 1 linha `303 /organizador/eventos/novo?erro=lotacao_maxima` (para 100001); a página mostra a mensagem exata; contagem `0`.

**C09. Preço 0, negativo ou mal formado**
```bash
for p in 0 0,00 -10 150.00 1.500,00 150,555 abc 100000,01; do printf '%-10s ' "$p"; form jar_a /organizador/eventos "Preço Inválido" "$FUTURO" "Bar X" 10 "$p" | grep -oE '^[0-9]+ [^?]+\?erro=[a-z_]+'; done
pagina jar_a "/organizador/eventos/novo?erro=preco"; grep -o 'Informe um preço maior que zero (ex.: 150,00)' /tmp/f02.html
$PSQL "select count(*) from events where name='Preço Inválido'"
```
Esperado: as 7 primeiras linhas (`0`, `0,00`, `-10`, `150.00`, `1.500,00`, `150,555`, `abc`) terminam em `303 /organizador/eventos/novo?erro=preco`; a linha `100000,01` termina em `303 /organizador/eventos/novo?erro=preco_maximo`; a página mostra a mensagem exata; contagem `0`.

**C10. Formatos de preço aceitos**
```bash
form jar_a /organizador/eventos "Preço A" "$FUTURO" "Bar P" 10 "150"
form jar_a /organizador/eventos "Preço B" "$FUTURO" "Bar P" 10 "150,00"
form jar_a /organizador/eventos "Preço C" "$FUTURO" "Bar P" 10 "150,5"
$PSQL "select name, price_cents from events where name like 'Preço _' order by name"
```
Esperado: 3 × `303 /organizador/eventos/evt_…?ok=criado`; `Preço A|15000`, `Preço B|15000`, `Preço C|15050`.

### Página de gestão e edição

**C11. Página de gestão com URL própria (rascunho)**
```bash
pagina jar_a "/organizador/eventos/$E1"
grep -oE 'Show do Contrato|Rascunho|05/12/2030 21:00|Publicar' /tmp/f02.html | sort -u
grep -oE 'value="(Bar do Avaliador|100,00|2|2030-12-05T21:00)"' /tmp/f02.html | sort -u
grep -o "action=\"/organizador/eventos/$E1/editar\"" /tmp/f02.html; grep -o "action=\"/organizador/eventos/$E1/publicar\"" /tmp/f02.html
grep -oE 'id="(checkin|painel|cancelamento)"' /tmp/f02.html | sort -u; grep -oE '>(Check-in|Painel|Cancelamento)<' /tmp/f02.html | sort -u
grep -o 'Vagas ocupadas: 0' /tmp/f02.html
```
Esperado: `200`; nome, `Rascunho`, a data `05/12/2030 21:00` e `Publicar`; formulário de edição preenchido com os 4 valores (`value="2"`, `value="100,00"`, `value="2030-12-05T21:00"`, `value="Bar do Avaliador"`); os forms de edição e de publicação apontando para o evento; as três áreas reservadas (`id="cancelamento"`, `id="checkin"`, `id="painel"`) com os títulos `Cancelamento`, `Check-in` e `Painel`; `Vagas ocupadas: 0`.

**C12. Edição válida**
```bash
editar jar_a "$E1" 2 "100,00" "2030-12-06T22:00"
$PSQL "select to_char(starts_at at time zone 'America/Sao_Paulo','YYYY-MM-DD HH24:MI') from events where id='$E1'"
pagina jar_a "/organizador/eventos/$E1?ok=atualizado"; grep -oE 'Evento atualizado|06/12/2030 22:00' /tmp/f02.html | sort -u
```
Esperado: `303 /organizador/eventos/<E1>?ok=atualizado`; `2030-12-06 22:00` (data interpretada em −03:00); a página mostra `06/12/2030 22:00` e `Evento atualizado`.

**C13. Data de início no passado na edição**
```bash
L=$(editar jar_a "$E1" 2 "100,00" "$ONTEM"); echo "$L"
$PSQL "select to_char(starts_at at time zone 'America/Sao_Paulo','YYYY-MM-DD HH24:MI') from events where id='$E1'"
pagina jar_a "${L#* }"; grep -o 'A data de início precisa estar no futuro' /tmp/f02.html; grep -o "value=\"$ONTEM\"" /tmp/f02.html
```
Esperado: a resposta começa com `303 /organizador/eventos/<E1>?erro=data_passada`; o banco continua com `2030-12-06 22:00`; a página mostra a mensagem e preserva a data digitada (`value="<ONTEM>"`).

### Publicação

**C14. Publicar muda rascunho para publicado; não há despublicar**
```bash
req jar_a "/organizador/eventos/$E1/publicar" -d ''
$PSQL "select status, published_at is not null from events where id='$E1'"
pagina jar_a "/organizador/eventos/$E1?ok=publicado"; grep -oE 'Evento publicado|Publicado' /tmp/f02.html | sort -u
grep -c "action=\"/organizador/eventos/$E1/publicar\"" /tmp/f02.html; grep -c "action=\"/organizador/eventos/$E1/editar\"" /tmp/f02.html
req jar_a "/organizador/eventos/$E1/publicar" -d ''
grep -rniE 'despublic|unpublish' src/ | wc -l
req jar_a "/organizador/eventos/$E1/despublicar" -d ''
$PSQL "select status from events where id='$E1'"
```
Esperado:
- `303 /organizador/eventos/<E1>?ok=publicado`; banco `PUBLISHED|t`;
- a página mostra `Evento publicado` e `Publicado`; contagem do form de publicação `0` e do form de edição `1`;
- a segunda publicação responde `303 /organizador/eventos/<E1>?erro=ja_publicado`;
- nenhuma ocorrência de despublicar no código (`0`);
- `POST …/despublicar` responde `404` ou `405`, sem `Location`;
- o status final continua `PUBLISHED`.

### Lotação e vagas ocupadas (regra de F01 usada por F02)

**C15. Redução de lotação abaixo das vagas ocupadas (pendentes + confirmados)**
```bash
$PSQL "insert into tickets (id, event_id, code, status, price_paid_cents, channel, buyer_email, gateway_outcome, gateway_respond_at, updated_at) values
 ('tkt_ctrpend00001','$E1','CTRPEND1','pending',  10000,'partner','p@teste.dev','approved',now() + interval '1 day',now()),
 ('tkt_ctrconf00001','$E1','CTRCONF1','confirmed',10000,'web',    'c@teste.dev','approved',now() - interval '1 minute',now()),
 ('tkt_ctrdecl00001','$E1','CTRDECL1','declined', 10000,'web',    'd@teste.dev','declined',now() - interval '1 minute',now()),
 ('tkt_ctrcanc00001','$E1','CTRCANC1','cancelled',10000,'partner','x@teste.dev','approved',now() - interval '1 minute',now()),
 ('tkt_ctrrefu00001','$E1','CTRREFU1','refunded', 10000,'web',    'r@teste.dev','approved',now() - interval '1 minute',now())"
$PSQL "select status, count(*) from tickets where event_id='$E1' group by status order by status"
L=$(editar jar_a "$E1" 1 "100,00"); echo "$L"
$PSQL "select capacity from events where id='$E1'"
pagina jar_a "${L#* }"; grep -o 'A lotação não pode ser menor que as vagas ocupadas (2)' /tmp/f02.html
editar jar_a "$E1" 2 "100,00"
editar jar_a "$E1" 3 "100,00"
$PSQL "select capacity from events where id='$E1'"
pagina jar_a "/organizador/eventos/$E1"; grep -o 'Vagas ocupadas: 2' /tmp/f02.html
```
Esperado:
- `INSERT 0 5`; a contagem por status mostra `pending|1`, `confirmed|1`, `declined|1`, `cancelled|1` e `refunded|1`;
- a redução para 1 responde começando com `303 /organizador/eventos/<E1>?erro=lotacao_ocupadas&ocupadas=2`, e a lotação continua `2`;
- a página mostra exatamente `A lotação não pode ser menor que as vagas ocupadas (2)`;
- lotação 2 (igual às ocupadas; recusados, cancelados e estornados não contam) e lotação 3 respondem `303 /organizador/eventos/<E1>?ok=atualizado`;
- lotação final `3`; a página mostra `Vagas ocupadas: 2`.

**C16. Mudança de preço não reprecifica ingressos existentes**
```bash
editar jar_a "$E1" 3 "150,00"
$PSQL "select price_cents from events where id='$E1'"
$PSQL "select count(*), min(price_paid_cents), max(price_paid_cents) from tickets where event_id='$E1'"
pagina jar_a "/organizador/eventos/$E1"; grep -o 'value="150,00"' /tmp/f02.html
```
Esperado: `303 /organizador/eventos/<E1>?ok=atualizado`; `15000`; `5|10000|10000`; o formulário mostra `value="150,00"`.

### Isolamento entre organizadores (R13)

**C17. Organizador B não vê nem abre os eventos de A**
```bash
pagina jar_b /organizador; grep -cE 'Show do Contrato|Rascunho Forjado|Preço A' /tmp/f02.html
pagina jar_b "/organizador/eventos/$E1"; grep -o 'Evento não encontrado' /tmp/f02.html | head -1
grep -cE 'Show do Contrato|Bar do Avaliador|CTRPEND|CTRCONF|150,00|Publicado|Vagas ocupadas|name="capacity"' /tmp/f02.html
pagina jar_b /organizador/eventos/evt_naoexiste0000; grep -o 'Evento não encontrado' /tmp/f02.html | head -1
pagina jar_a /organizador/eventos/evt_naoexiste0000; grep -o 'Evento não encontrado' /tmp/f02.html | head -1
```
Esperado: a lista de B responde `200` com contagem `0`; a gestão de E1 aberta por B responde `404` com `Evento não encontrado` e contagem `0` de qualquer dado do evento (nome, local, códigos, preço, status, números, formulário); um id inexistente responde `404` com `Evento não encontrado` para B e para A.

**C18. Edição e publicação forjadas por B são recusadas sem alterar nada**
```bash
A1=$(snap "$E1"); A2=$(snap "$E2")
curl -s -o /tmp/f02.txt -w "%{http_code} " -b jar_b --data-urlencode "name=Hackeado" --data-urlencode "startsAt=$FUTURO" --data-urlencode "venue=Bar B" -d capacity=999 --data-urlencode "price=1,00" "$WEB/organizador/eventos/$E1/editar"; cat /tmp/f02.txt; echo
curl -s -o /tmp/f02.txt -w "%{http_code} " -b jar_b -d '' "$WEB/organizador/eventos/$E2/publicar"; cat /tmp/f02.txt; echo
[ "$A1" = "$(snap "$E1")" ] && echo "E1 inalterado"; [ "$A2" = "$(snap "$E2")" ] && echo "E2 inalterado"
$PSQL "select count(*) from events where name='Hackeado'"
```
Esperado: `404 Evento não encontrado` nas duas requisições; `E1 inalterado`; `E2 inalterado` (continua `DRAFT`); contagem `0`.

### Papéis da sessão (R13)

**C19. Participante recebe "Acesso restrito a organizadores" em `/organizador/**`**
```bash
for p in /organizador /organizador/eventos/novo "/organizador/eventos/$E1" /organizador/eventos/evt_naoexiste0000 /organizador/qualquer/coisa; do
  echo "$p $(pagina jar_p "$p") $(grep -c 'Acesso restrito a organizadores' /tmp/f02.html)"; done
N1=$($PSQL "select count(*) from events"); A1=$(snap "$E1"); A2=$(snap "$E2")
curl -s -w " %{http_code}\n" -b jar_p --data-urlencode "name=Do Participante" --data-urlencode "startsAt=$FUTURO" --data-urlencode "venue=Bar" -d capacity=5 --data-urlencode "price=10" "$WEB/organizador/eventos"
curl -s -w " %{http_code}\n" -b jar_p --data-urlencode "name=Do Participante" --data-urlencode "startsAt=$FUTURO" --data-urlencode "venue=Bar" -d capacity=5 --data-urlencode "price=10" "$WEB/organizador/eventos/$E1/editar"
curl -s -w " %{http_code}\n" -b jar_p -d '' "$WEB/organizador/eventos/$E2/publicar"
[ "$N1" = "$($PSQL "select count(*) from events")" ] && [ "$A1" = "$(snap "$E1")" ] && [ "$A2" = "$(snap "$E2")" ] && echo "nada mudou"
```
Esperado: as 5 páginas respondem `403` e a contagem da mensagem é ≥ 1 em todas (inclusive o evento inexistente e o caminho qualquer); as 3 rotas respondem `Acesso restrito a organizadores 403`; `nada mudou`.

**C20. Visitante é redirecionado para `/entrar`**
```bash
for p in /organizador /organizador/eventos/novo "/organizador/eventos/$E1" /organizador/qualquer/coisa; do echo "$p -> $(req /dev/null "$p")"; done
N1=$($PSQL "select count(*) from events"); A1=$(snap "$E1"); A2=$(snap "$E2")
form /dev/null /organizador/eventos "Do Visitante" "$FUTURO" "Bar" 5 "10"
editar /dev/null "$E1" 5 "10"
req /dev/null "/organizador/eventos/$E2/publicar" -d ''
[ "$N1" = "$($PSQL "select count(*) from events")" ] && [ "$A1" = "$(snap "$E1")" ] && [ "$A2" = "$(snap "$E2")" ] && echo "nada mudou"
```
Esperado:
- páginas: `307` com `Location` terminando em `/entrar?next=%2Forganizador` (para `/organizador` e para o caminho qualquer), `/entrar?next=%2Forganizador%2Feventos%2Fnovo` e `/entrar?next=%2Forganizador%2Feventos%2F<E1>`;
- rotas: `303 /entrar?next=%2Forganizador%2Feventos%2Fnovo`, `303 /entrar?next=%2Forganizador%2Feventos%2F<E1>` e `303 /entrar?next=%2Forganizador%2Feventos%2F<E2>` (Location relativo);
- `nada mudou`.

### Evento cancelado (regra provida para F07)

**C21. Evento cancelado não pode ser editado nem publicado (interface e servidor)**

O cancelamento é da F07; aqui ele é simulado direto no banco.
```bash
form jar_a /organizador/eventos "Show Encerrado" "$FUTURO" "Bar C" 5 "80,00"
E3=$($PSQL "select id from events where name='Show Encerrado'"); echo "E3=$E3"
req jar_a "/organizador/eventos/$E3/publicar" -d ''
$PSQL "update events set status='CANCELLED', cancelled_at=now(), updated_at=now() where id='$E3'"
A3=$(snap "$E3")
pagina jar_a "/organizador/eventos/$E3"
grep -oE 'Cancelado|Este evento foi cancelado e não pode mais ser editado\.' /tmp/f02.html | sort -u
grep -cE 'name="capacity"|/publicar"|/editar"' /tmp/f02.html
grep -oE 'id="(checkin|painel|cancelamento)"' /tmp/f02.html | sort -u
L=$(form jar_a "/organizador/eventos/$E3/editar" "Show Encerrado" "$FUTURO" "Bar C" 10 "90,00"); echo "$L"
form jar_a "/organizador/eventos/$E3/editar" "" "$ONTEM" "" 0 "abc"
req jar_a "/organizador/eventos/$E3/publicar" -d ''
pagina jar_a "${L#* }"; grep -o 'Evento cancelado não pode ser editado' /tmp/f02.html
curl -s -w " %{http_code}\n" -b jar_b -d '' "$WEB/organizador/eventos/$E3/publicar"
[ "$A3" = "$(snap "$E3")" ] && echo "E3 inalterado"
```
Esperado:
- criação `303 …?ok=criado`, publicação `303 …?ok=publicado` e `UPDATE 1`;
- a gestão responde `200`, mostra `Cancelado` e `Este evento foi cancelado e não pode mais ser editado.`;
- contagem `0` de formulário de edição ou de publicação;
- as três áreas reservadas continuam presentes;
- a edição válida, a edição com dados inválidos e a publicação respondem exatamente `303 /organizador/eventos/<E3>?erro=cancelado`;
- a página de volta mostra `Evento cancelado não pode ser editado`;
- B recebe `Evento não encontrado 404`;
- `E3 inalterado`.

### Regras técnicas e escopo da wave paralela

**C22. Regras do AGENTS.md no código da feature**
```bash
grep -L "export const dynamic = ['\"]force-dynamic['\"]" $(find src/app/organizador -name page.tsx -o -name route.ts) ; echo "--"
grep -rnE "NextResponse\.redirect|req\.url|request\.url" src/app/organizador src/server/events; echo "--"
grep -nE "withEventLock|countOccupiedSeats|newId\(\"evt\"\)" src/server/events/service.ts; echo "--"
grep -rnE "OCCUPYING_STATUSES|['\"](pending|confirmed)['\"]" src/server/events src/app/organizador; echo "--"
grep -rlE "parseLocalDateTime|formatDateTime|formatBRL" src/server/events src/app/organizador; echo "--"
find src/app/organizador -name 'loading.tsx'
```
Esperado:
- o primeiro bloco é vazio: toda `page.tsx` e todo `route.ts` declaram `force-dynamic`;
- o segundo é vazio;
- o terceiro mostra `withEventLock` (na edição e na publicação), `countOccupiedSeats` e `newId("evt")`;
- o quarto é vazio: não há regra de vagas reimplementada;
- o quinto lista ao menos um arquivo: as datas e o dinheiro usam os utilitários do F01;
- o sexto é vazio.

**C23. F02 não toca arquivos compartilhados nem depende da F03**
```bash
git fetch -q origin main
git diff --name-only origin/main...HEAD
git diff --name-only origin/main...HEAD | grep -vE '^(src/app/organizador/|src/server/events/|tests/(unit|integration|helpers)/[^/]*events[^/]*$|docs/features/F02-eventos/|project-state\.json$)' || echo "nenhum arquivo fora do escopo"
git diff origin/main...HEAD -- project-state.json
grep -rhoE "from ['\"][^'\"]+['\"]" src/app/organizador src/server/events | sort -u
```
Esperado:
- `nenhum arquivo fora do escopo`: nada em `docker-compose*.yml`, `Dockerfile`, `package*.json`, `prisma/`, `tests/helpers/db.ts`, `src/server/errors.ts`, `src/app/layout.tsx` ou `AGENTS.md`;
- o diff de `project-state.json` altera só linhas do bloco `"F02"`;
- os imports se limitam a `@/server/{db,ids,http,errors,seats,event-lock}`, `@/server/auth/…`, `@/server/events/…`, caminhos relativos da própria feature, `@/lib/{time,format}`, `next/…`, `react`, `zod` e `@prisma/client`. Nenhum módulo de compra, código de ingresso, gateway ou worker.

**C24. Testes automatizados do F02 (na saída de C02)**

O avaliador confere na saída verbose de C02 que os testes abaixo existem e passaram, e lê os arquivos para confirmar que as asserções correspondem à descrição:
- `tests/unit/events-schemas.test.ts`:
  - preço: "150", "150,00" → 15000 e "150,5" → 15050; "150.00", "1.500,00", "150,555", zero e negativo recusados;
  - lotação: 0, negativa, decimal e texto recusados;
  - data no passado recusada;
  - mensagens exatas do PRD.
- `tests/integration/events.service.test.ts`:
  - criação como `DRAFT` em centavos;
  - lista só do dono;
  - redução de lotação abaixo das ocupadas com ingressos criados por `makeTicket` (`pending` + `confirmed` contam; `declined`, `cancelled` e `refunded` não), com `occupied = 2`;
  - igual e maior aceitas;
  - preço novo sem reprecificar `price_paid_cents`;
  - outro organizador → `EventNotFoundError` sem mudança;
  - cancelado → `EventCancelledError`;
  - publicação e publicação repetida;
  - teste de concorrência em que a redução de lotação espera a trava de uma transação que inseriu um ingresso e enxerga esse ingresso (sincronizado por sinais, sem `sleep` curto).
- `tests/integration/events.routes.test.ts`:
  - `Location` relativo com `req.url` em `0.0.0.0`;
  - erros por `?erro=` com eco dos valores;
  - visitante 303 para `/entrar`, participante 403, outro organizador 404 "Evento não encontrado";
  - evento cancelado → `?erro=cancelado`.
```bash
grep -rnE "makeTicket" tests/integration/events.service.test.ts | head -3
grep -rnE "purchase|gateway|worker" tests/unit/events-schemas.test.ts tests/integration/events.*.test.ts tests/helpers/events.ts
```
Esperado: `makeTicket` aparece; a segunda busca é vazia.

### Encerramento

**C25. Limpeza**
```bash
./scripts/down.sh --volumes; docker ps --filter label=com.docker.compose.project=catraca -q | wc -l
```
Esperado: `0`.

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F02-CA01: cria evento com lotação 2 e preço "100,00"; aparece em `/organizador` como Rascunho, com 10000 centavos | C04, C05, C06, C24 |
| F02-CA02: data no passado recusada na criação e na edição | C07, C13, C24 |
| F02-CA03: lotação e preço inválidos recusados com as mensagens; "150" e "150,00" = 15000; "150.00" recusado | C08, C09, C10, C24 |
| F02-CA04: "Publicar" leva rascunho a publicado; não há despublicar | C14, C24 |
| F02-CA05: com 2 ocupadas, lotação 1 recusada com "(2)"; 3 aceita | C15, C24 |
| F02-CA06: preço de R$ 100,00 para R$ 150,00 mantém 10000 centavos nos ingressos | C16, C24 |
| F02-CA07: página de gestão em `/organizador/eventos/{id}` com edição e publicação, acessível pela URL | C11, C12, C14 |
| F02-CA08: B não vê os eventos de A; gestão mostra "Evento não encontrado" sem dados; edição forjada recusada | C17, C18, C24 |
| F02-CA09: participante recebe "Acesso restrito a organizadores"; visitante vai para `/entrar` | C19, C20, C24 |
| **CF-01 (F01 → F02)**, verificação completa: organizador A da seed entra e cria evento; a redução de lotação usa o cálculo de vagas ocupadas do F01, contando pendentes e confirmados inseridos no modelo do F01 | C03, C04, C15 (ingressos inseridos via psql), C22 (`withEventLock` + `countOccupiedSeats`, sem regra reimplementada), C24 (teste com `makeTicket` e teste de concorrência) |
| **CF-02 (F01 → F02)**, verificação completa: o papel da sessão do F01 vale na área do F02; participante da seed recebe "Acesso restrito a organizadores" e visitante é redirecionado | C03, C19, C20 |
| CF-04 (F02 → F04), **lado provedor**: evento nasce rascunho e só vira publicado pela publicação, com nome, data, local e preço gravados | C04, C06, C14. Verificação completa (vitrine) no contrato do F04 |
| CF-07 (F02 → F05), **lado provedor**: rascunho/publicado, `price_cents` 10000 e lotação alterada para 3 gravados no evento | C04, C14, C15. Verificação completa (`GET /api/partner/events`) no contrato do F05 |
| CF-10 (F02 → F06), **lado provedor**: página de gestão com áreas de Check-in e Painel, restrita ao dono | C11, C17, C19. Verificação completa (check-in e painel) no contrato do F06 |
| CF-11 (F02 → F06), **lado provedor**: mudança de preço vale só para compras posteriores | C16. Verificação completa (Receita R$ 350,00) no contrato do F06 |
| CF-14 (F02 → F07), **lado provedor**: área de Cancelamento na gestão; evento cancelado sem formulários de edição e publicação, e servidor recusa com "Evento cancelado não pode ser editado" | C11, C21. Verificação completa (cancelamento pela página aberta) no contrato do F07 |

## Formato do relatório de avaliação

O relatório fica em `docs/features/F02-eventos/reports/AAAA-MM-DD-eval-NN.md`. É um arquivo novo a cada avaliação, commitado sozinho e **nunca editado** depois. Ele contém:
- data e hora;
- commit avaliado (hash completo) e branch `feat/F02-eventos`;
- ferramenta e modelo do avaliador;
- os pré-requisitos conferidos (P1 a P5);
- uma tabela com item, veredito e evidência (trecho da saída do comando);
- o veredito final (APROVADO somente se todos os itens C01 a C25 forem aprovados).
