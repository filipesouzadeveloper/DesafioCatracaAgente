# Contrato de avaliação — F04. Vitrine e Meus ingressos

Este contrato é o acordo entre quem implementa e quem avalia o F04. O avaliador é um agente de contexto separado do implementador. Ele executa **todos** os itens abaixo, na ordem, no commit indicado, e registra para cada item o veredito (APROVADO ou REPROVADO) e a evidência (saída do comando ou resposta HTTP). Cada item define um resultado esperado objetivo; qualquer divergência reprova o item.

Os eventos são criados e publicados pelas rotas reais do F02 (como organizador A); as compras de parceiro usam o utilitário `scripts/compra.ts` do F03, porque a API de parceiros (F05) é desenvolvida em paralelo e não existe nesta branch. O cancelamento de evento (F07) ainda não existe: quando um item precisa de um evento cancelado, ele é simulado por SQL com o mesmo efeito definido no PRD (evento `CANCELLED`, `confirmed` → `refunded`, `pending` → `cancelled`). O worker do F03 roda no modo padrão (`GATEWAY_DELAY_SCALE=1`).

## Convenções

Os comandos são bash e rodam na raiz do clone avaliado, todos no **mesmo shell** (os itens reaproveitam variáveis como `$E1` e `$C1`). Defina o bloco abaixo **uma vez, antes de P3 e de C01**; ele só declara variáveis e funções e não depende do produto no ar. `jar_*` são arquivos de cookie do `curl`; para o visitante, use `/dev/null` como jar.

```bash
WEB=http://localhost:3000
FUTURO="2030-12-05T21:00"
CEDO="2030-12-01T20:00"
sql() { docker compose exec -T db psql -U catraca -d catraca -tAc "$1"; }
cli() { docker compose exec -T app npx tsx scripts/compra.ts "$@"; }

# req <jar ou cookie> <caminho> [args do curl…] → imprime "<status HTTP> <header Location cru>"
req() { local jar=$1 path=$2; shift 2
  curl -s -o /dev/null -D - -b "$jar" "$@" "$WEB$path" | tr -d '\r' \
    | awk 'NR==1{s=$2} tolower($1)=="location:"{l=$2} END{print s, l}'; }
# pagina <jar> <caminho>: salva o corpo, sem quebras de linha, em /tmp/f04.html e imprime o status
pagina() { curl -s -o /tmp/f04.raw -w "%{http_code}\n" -b "$1" "$WEB$2"; tr -d '\r\n' < /tmp/f04.raw > /tmp/f04.html; }
# item <evento>: o <li> desse evento na última página salva, ou AUSENTE
item() { grep -q "<li data-evento=\"$1\"" /tmp/f04.html || { echo AUSENTE; return; }
  sed -E "s|.*(<li data-evento=\"$1\")|\1|" /tmp/f04.html | sed -E 's|</li>.*|</li>|'; }
# linha <código>: a linha de "Meus ingressos" desse código na última página salva, ou AUSENTE
linha() { grep -q "<tr data-codigo=\"$1\"" /tmp/f04.html || { echo AUSENTE; return; }
  sed -E "s|.*(<tr data-codigo=\"$1\")|\1|" /tmp/f04.html | sed -E 's|</tr>.*|</tr>|'; }
# primeiro_codigo: código da primeira linha de "Meus ingressos" na última página salva (o ingresso mais recente)
primeiro_codigo() { grep -oE 'data-codigo="[A-Z2-9]{8}"' /tmp/f04.html | head -1 | cut -d'"' -f2; }
# comprar <jar ou cookie> <evento> <cartão>: envia o formulário de compra da vitrine
comprar() { req "$1" "/eventos/$2/comprar" --data-urlencode "cardNumber=$3"; }
# criar_evento <nome> <data> <local> <lotação> <preço>: cria pelo F02 como organizador A;
# imprime a resposta da rota no stderr e o id do evento no stdout
criar_evento() { local r; r=$(req jar_a /organizador/eventos --data-urlencode "name=$1" --data-urlencode "startsAt=$2" \
    --data-urlencode "venue=$3" --data-urlencode "capacity=$4" --data-urlencode "price=$5"); echo "$r" >&2
  echo "$r" | grep -oE 'evt_[a-z2-7]{12}'; }
# publicar <evento>: publica pelo F02 como organizador A
publicar() { req jar_a "/organizador/eventos/$1/publicar" -d ''; }
# cancelar_sql <evento>: simula o cancelamento do F07 (evento CANCELLED; confirmed → refunded; pending → cancelled)
cancelar_sql() { sql "update events set status='CANCELLED', cancelled_at=now(), updated_at=now() where id='$1'" >/dev/null
  sql "update tickets set status = case status when 'confirmed' then 'refunded'::ticket_status else 'cancelled'::ticket_status end, updated_at = now() where event_id='$1' and status in ('pending','confirmed')" >/dev/null; }
```

O `grep -c` conta linhas; como `/tmp/f04.html` é uma linha só, ele imprime `1` (presente) ou `0` (ausente). Códigos de ingresso usam o alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`.

O Next repete o texto renderizado no payload RSC da própria página (`self.__next_f.push(...)` dentro de `<script>`), então uma mesma frase pode aparecer mais de uma vez no HTML. Nos comandos com `grep -o`, o que vale é a **presença** da frase esperada, não o número de linhas impresso (ex.: `Vagas disponíveis: 1` impresso duas vezes conta como presente). Os comandos com `grep -c` não são afetados, porque `/tmp/f04.html` é uma linha só.

## Pré-requisitos de ambiente

- **P1.** Host com Linux, macOS ou WSL, Docker com Compose v2.20+, Git, bash, curl, `awk`, `sed`, `grep`, `find`, `xargs` e `diff`. Node **não** é necessário no host.
- **P2.** Nenhum container do projeto rodando antes de começar: `docker ps --filter label=com.docker.compose.project=catraca -q` vazio. Se houver algum, rode `./scripts/down.sh --volumes` no clone que o subiu.
- **P3.** Porta 3000 livre: `curl -s -o /dev/null $WEB` precisa falhar (código de saída 7).
- **P4.** Clone limpo do commit avaliado numa pasta que não existe:
  ```bash
  git clone https://github.com/filipesouzadeveloper/DesafioCatracaAgente.git /tmp/catraca-f04 && cd /tmp/catraca-f04 && git checkout <commit>
  ```
  O commit `<commit>` precisa estar na branch `feat/F04-vitrine` enviada ao GitHub (`git ls-remote origin feat/F04-vitrine` mostra o hash ou um descendente dele).
- **P5.** Banco zerado: dentro do clone, `./scripts/down.sh --volumes` antes de C01 (remove um volume `catraca-db` que tenha sobrado de execuções anteriores).

## Itens verificáveis

### Ambiente e gates

**C01. Subida a partir do clone**
```bash
./scripts/up.sh; echo "exit=$?"
curl -s $WEB/api/health; echo
docker compose ps --format '{{.Service}} {{.State}} {{.Health}}' | sort
```
Esperado: `exit=0`; `{"status":"ok"}`; exatamente as linhas `app running healthy`, `db running healthy` e `worker running healthy`.

**C02. Os gates passam com os testes do F04**
```bash
./scripts/gates.sh 2>&1 | tee /tmp/f04_gates.log; echo "exit=${PIPESTATUS[0]}"
grep -oE 'tests/(unit|integration)/[^ ]*storefront[^ ]*\.test\.ts' /tmp/f04_gates.log | sort -u
grep -E 'Test Files|Tests ' /tmp/f04_gates.log
docker ps --filter label=com.docker.compose.project=catraca-test -q | wc -l
```
Esperado: `exit=0` e `GATES: OK`; a saída mostra ESLint e `tsc --noEmit` sem erros; aparecem os 4 arquivos `tests/integration/storefront.catalog.test.ts`, `tests/integration/storefront.flow.test.ts`, `tests/integration/storefront.routes.test.ts` e `tests/unit/storefront-messages.test.ts`; as linhas do Vitest mostram 0 falhas; contagem final `0`.

### Contas da seed

**C03. Login do organizador A e do participante da seed**
```bash
req /dev/null /api/auth/login -c jar_a -d 'email=orga@catraca.dev&password=Catraca@123'
req /dev/null /api/auth/login -c jar_p -d 'email=participante@catraca.dev&password=Catraca@123'
```
Esperado: `303 /organizador` e `303 /`.

### Vitrine e eventos do F02 (CF-04)

**C04. Vitrine vazia; rascunho criado no F02 não aparece**
```bash
pagina /dev/null /; grep -oE 'Eventos à venda|Nenhum evento à venda no momento\.' /tmp/f04.html | sort -u
E1=$(criar_evento "Show F04 Vitrine" "$FUTURO" "Bar da Vitrine" 2 "100,00"); echo "E1=$E1"
sql "select status, price_cents, capacity from events where id='$E1'"
for j in /dev/null jar_p jar_a; do pagina $j / >/dev/null; echo "$j $(item "$E1") $(grep -c 'Show F04 Vitrine' /tmp/f04.html)"; done
for j in /dev/null jar_p jar_a; do echo "$j $(pagina $j "/eventos/$E1") $(grep -c 'Evento indisponível' /tmp/f04.html) $(grep -cE 'Show F04 Vitrine|Bar da Vitrine|R\$ 100,00|cardNumber' /tmp/f04.html)"; done
```
Esperado:
- a vitrine responde `200` e mostra `Eventos à venda` e `Nenhum evento à venda no momento.`;
- a criação (stderr) responde `303 /organizador/eventos/<E1>?ok=criado` e `E1=` tem o formato `evt_` + 12 caracteres de `[a-z2-7]`; o banco tem `DRAFT|10000|2`;
- as três linhas do primeiro laço terminam em `AUSENTE 0` (visitante, participante e organizador não veem o rascunho na vitrine);
- as três linhas do segundo laço terminam em `404 1 0`: a página do rascunho mostra `Evento indisponível` sem nome, local, preço nem formulário.

**C05. Depois de publicado no F02, o evento aparece com os dados do F02 (R02)**
```bash
publicar "$E1"
sql "select status, name, venue, price_cents, to_char(starts_at at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI') from events where id='$E1'"
pagina /dev/null /; item "$E1"
item "$E1" | grep -oE 'data-vagas="[0-9]+"|Show F04 Vitrine|Data: 05/12/2030 21:00|Local: Bar da Vitrine|Preço: R\$ 100,00|Vagas disponíveis: 2'
item "$E1" | grep -c "href=\"/eventos/$E1\""; grep -c 'Nenhum evento à venda' /tmp/f04.html
pagina /dev/null "/eventos/$E1"
grep -oE 'Show F04 Vitrine|Data: 05/12/2030 21:00|Local: Bar da Vitrine|Preço: R\$ 100,00|Vagas disponíveis: 2|Número do cartão|Comprar ingresso|name="cardNumber"|method="post"' /tmp/f04.html | sort -u
grep -c "action=\"/eventos/$E1/comprar\"" /tmp/f04.html; grep -cE 'Ingressos esgotados|Compras disponíveis apenas para participantes' /tmp/f04.html
```
Esperado:
- `303 /organizador/eventos/<E1>?ok=publicado`; o banco tem `PUBLISHED|Show F04 Vitrine|Bar da Vitrine|10000|05/12/2030 21:00`;
- a vitrine responde `200` e o item de E1 existe (não é `AUSENTE`); dentro dele aparecem, em qualquer ordem, as 6 ocorrências `data-vagas="2"`, `Show F04 Vitrine`, `Data: 05/12/2030 21:00`, `Local: Bar da Vitrine`, `Preço: R$ 100,00` e `Vagas disponíveis: 2`; o link para `/eventos/<E1>` está no item (`1`); `Nenhum evento à venda` some (`0`);
- a página do evento responde `200` para o visitante, com as 9 ocorrências (nome, data, local, preço, `Vagas disponíveis: 2`, `Número do cartão`, `Comprar ingresso`, `name="cardNumber"` e `method="post"`); o formulário aponta para `/eventos/<E1>/comprar` (`1`); nenhum aviso de esgotado ou de organizador (`0`).

**C06. Vitrine ordenada por data e filtrada por status (rascunho e cancelado fora)**
```bash
E2=$(criar_evento "Show F04 Cedo" "$CEDO" "Bar Cedo" 10 "50,00"); publicar "$E2"
E3=$(criar_evento "Show F04 Rascunho" "$CEDO" "Bar Rascunho" 10 "50,00")
E4=$(criar_evento "Show F04 Cancelado" "$CEDO" "Bar Cancelado" 10 "50,00"); publicar "$E4"
echo "E2=$E2 E3=$E3 E4=$E4"; cancelar_sql "$E4"; sql "select status from events where id='$E4'"
pagina /dev/null /
grep -oE 'data-evento="evt_[a-z2-7]{12}"' /tmp/f04.html | grep -nE "$E1|$E2|$E3|$E4" | sed -e "s/$E1/<E1>/" -e "s/$E2/<E2>/" -e "s/$E3/<E3>/" -e "s/$E4/<E4>/"
grep -cE 'Show F04 Rascunho|Show F04 Cancelado' /tmp/f04.html
for e in "$E3" "$E4"; do echo "$(pagina /dev/null "/eventos/$e") $(grep -c 'Evento indisponível' /tmp/f04.html) $(grep -cE 'Show F04|cardNumber' /tmp/f04.html)"; done
```
Esperado: as criações e publicações respondem `303 …?ok=criado` e `303 …?ok=publicado`; `CANCELLED`; a vitrine (`200`) tem exatamente as linhas `1:data-evento="<E2>"` e `2:data-evento="<E1>"` (E2, de 01/12/2030, antes de E1, de 05/12/2030; rascunho e cancelado ausentes); contagem `0`; duas linhas `404 1 0`.

### Compra na vitrine

**C07. Visitante que tenta comprar vai para `/entrar` e volta ao evento depois do login (CF-19)**
```bash
N0=$(sql "select count(*) from tickets")
comprar /dev/null "$E1" 4000000000000001
comprar 'catraca_session=sessao-expirada-ou-forjada' "$E1" 4000000000000001
[ "$N0" = "$(sql "select count(*) from tickets")" ] && echo "nenhum ingresso criado"
pagina /dev/null "/entrar?next=%2Feventos%2F$E1"; grep -o "name=\"next\" value=\"/eventos/$E1\"" /tmp/f04.html
req /dev/null /api/auth/login -c jar_p2 --data-urlencode 'email=participante@catraca.dev' --data-urlencode 'password=Catraca@123' --data-urlencode "next=/eventos/$E1"
pagina jar_p2 "/eventos/$E1"; grep -c "action=\"/eventos/$E1/comprar\"" /tmp/f04.html
```
Esperado: as duas tentativas (visitante e sessão inválida) respondem exatamente `303 /entrar?next=%2Feventos%2F<E1>` (`Location` relativo); `nenhum ingresso criado`; a página de login responde `200` com o campo oculto `name="next" value="/eventos/<E1>"`; o login responde `303 /eventos/<E1>`; a página do evento, já logado, responde `200` com o formulário de compra (`1`).

**C08. Cartão inválido não cria ingresso e mostra a mensagem exata**
```bash
N0=$(sql "select count(*) from tickets")
for c in 400000000000001 40000000000000011 400000000000000A 4000-0000-0000-0001 ""; do comprar jar_p "$E1" "$c"; done
[ "$N0" = "$(sql "select count(*) from tickets")" ] && echo "nenhum ingresso criado"
pagina jar_p "/eventos/$E1?erro=invalid_card"
grep -oE 'O número do cartão deve ter 16 dígitos|Show F04 Vitrine|Comprar ingresso' /tmp/f04.html | sort -u
grep -oE '<input[^>]*name="cardNumber"[^>]*>' /tmp/f04.html | grep -ciE 'pattern=|required|minlength'
```
Esperado: 5 linhas exatamente `303 /eventos/<E1>?erro=invalid_card` (15 e 17 dígitos, letra, hífens e vazio; o número nunca aparece no `Location`); `nenhum ingresso criado`; a página responde `200` e mostra `O número do cartão deve ter 16 dígitos`, `Show F04 Vitrine` e `Comprar ingresso` (a página é preservada, com o formulário); contagem `0` (o campo não tem validação no navegador que esconda a mensagem do servidor).

**C09. Conta nova do `/cadastro` compra e vê pendente → confirmado em até 5 s (CF-05, CF-19)**
```bash
pagina /dev/null /cadastro; grep -oE 'action="/api/auth/register"|name="(name|email|password)"' /tmp/f04.html | sort -u
req /dev/null /api/auth/register -c jar_n --data-urlencode 'name=Ana Vitrine' --data-urlencode 'email=ana.f04@exemplo.com' --data-urlencode 'password=SenhaF04@123'
comprar jar_n "$E1" 4000000000000001; pagina jar_n '/meus-ingressos?ok=compra'
C1=$(primeiro_codigo); echo "C1=$C1"
grep -o 'Compra registrada! Aguardando confirmação do pagamento.' /tmp/f04.html
linha "$C1"
for i in $(seq 1 10); do pagina jar_n /meus-ingressos >/dev/null; s=$(linha "$C1" | grep -oE 'data-status="[a-z]+"'); echo "$i $s"; [ "$s" = 'data-status="confirmed"' ] && break; sleep 0.5; done
linha "$C1"
sql "select t.status, t.channel, t.buyer_email, t.user_id = u.id, t.price_paid_cents, length(t.code) = 8 and not (t.code ~ '[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]'), t.gateway_outcome, round(extract(epoch from t.updated_at - t.created_at)::numeric, 2) from tickets t join users u on u.email = 'ana.f04@exemplo.com' where t.code = '$C1'"
```
Esperado:
- `/cadastro` responde `200` com `action="/api/auth/register"` e os campos `email`, `name` e `password`; o cadastro responde `303 /` (conta criada e logada);
- a compra responde `303 /meus-ingressos?ok=compra`; a página responde `200`, `C1=` tem 8 caracteres do alfabeto e a mensagem `Compra registrada! Aguardando confirmação do pagamento.` aparece;
- a primeira `linha` começa com `<tr data-codigo="<C1>" data-status="pending">` e contém `Show F04 Vitrine`, `05/12/2030 21:00`, `pendente` e `<C1>`;
- o laço chega a `data-status="confirmed"` em no máximo 10 iterações;
- a última `linha` tem `data-status="confirmed"` e contém `confirmado`, `Show F04 Vitrine` e `<C1>`;
- o banco tem `confirmed|web|ana.f04@exemplo.com|t|10000|t|approved|x` com x ≤ 5,00 (ingresso criado pelo serviço do F03, vinculado à conta nova, confirmado pelo worker em até 5 s).

**C10. "Meus ingressos" só da própria conta; papéis na vitrine (CF-19)**
```bash
pagina jar_p /meus-ingressos; grep -c "$C1" /tmp/f04.html; grep -o 'Você ainda não tem ingressos.' /tmp/f04.html; grep -c 'href="/meus-ingressos"' /tmp/f04.html
sql "select count(*) from tickets t join users u on u.id = t.user_id where u.email = 'participante@catraca.dev'"
req /dev/null /meus-ingressos
req jar_a /meus-ingressos
pagina jar_a "/eventos/$E1"; grep -o 'Compras disponíveis apenas para participantes' /tmp/f04.html | head -1; grep -c "action=\"/eventos/$E1/comprar\"" /tmp/f04.html
N0=$(sql "select count(*) from tickets"); comprar jar_a "$E1" 4000000000000001
[ "$N0" = "$(sql "select count(*) from tickets")" ] && echo "nenhum ingresso criado"
pagina jar_a "/eventos/$E1?erro=apenas_participantes"; grep -c 'Compras disponíveis apenas para participantes' /tmp/f04.html
```
Esperado:
- o participante da seed recebe `200`, contagem `0` do código `<C1>`, `Você ainda não tem ingressos.` e o link `href="/meus-ingressos"` no cabeçalho (`1`); o banco confirma `0` ingressos dele;
- o visitante recebe `307` com `Location` terminando em `/entrar?next=%2Fmeus-ingressos`;
- o organizador recebe `307` com `Location` terminando em `/organizador`;
- na página do evento, o organizador vê `Compras disponíveis apenas para participantes` e nenhum formulário (`0`);
- a compra forjada do organizador responde `303 /eventos/<E1>?erro=apenas_participantes`, `nenhum ingresso criado`, e a página de volta responde `200` com a mensagem (`1`).

**C11. Cartão final 0002 termina recusado e libera a vaga**
```bash
comprar jar_p "$E1" 4000000000000002; pagina jar_p /meus-ingressos
C2=$(primeiro_codigo); echo "C2=$C2"; linha "$C2"
for i in $(seq 1 16); do pagina jar_p /meus-ingressos >/dev/null; s=$(linha "$C2" | grep -oE 'data-status="[a-z]+"'); echo "$i $s"; [ "$s" = 'data-status="declined"' ] && break; sleep 0.5; done
linha "$C2"
pagina /dev/null /; item "$E1" | grep -oE 'data-vagas="[0-9]+"|Vagas disponíveis: [0-9]+'
```
Esperado: `303 /meus-ingressos?ok=compra`; `200`; a primeira `linha` tem `data-status="pending"` e `pendente`; o laço chega a `data-status="declined"` em no máximo 16 iterações; a última `linha` tem `data-status="declined"` e contém `recusado`, `Show F04 Vitrine` e `<C2>`; a vitrine mostra `data-vagas="1"` e `Vagas disponíveis: 1`.

**C12. Pendente de parceiro esgota o evento: "Ingressos esgotados" no lugar do formulário e como resposta (CF-06)**

Rode o bloco inteiro de uma vez (a compra do parceiro com final 0004 fica pendente por 30–40 s).
```bash
pagina jar_p "/eventos/$E1"; grep -oE 'Vagas disponíveis: [0-9]+' /tmp/f04.html; grep -c "action=\"/eventos/$E1/comprar\"" /tmp/f04.html
cli comprar --evento "$E1" --email parceiro.f04@exemplo.com --cartao 4000000000000004 --canal partner | grep -oE '"status":"pending"|"channel":"partner"'
cli vagas --evento "$E1"
N0=$(sql "select count(*) from tickets where event_id='$E1'")
comprar jar_p "$E1" 4000000000000001
[ "$N0" = "$(sql "select count(*) from tickets where event_id='$E1'")" ] && echo "nenhum ingresso criado"
pagina jar_p "/eventos/$E1?erro=sold_out"; grep -c 'Ingressos esgotados' /tmp/f04.html; grep -c "action=\"/eventos/$E1/comprar\"" /tmp/f04.html; grep -o 'Vagas disponíveis: 0' /tmp/f04.html
pagina jar_p "/eventos/$E1"; grep -c 'Ingressos esgotados' /tmp/f04.html; grep -c "action=\"/eventos/$E1/comprar\"" /tmp/f04.html
pagina /dev/null /; item "$E1" | grep -oE 'data-vagas="[0-9]+"|Vagas disponíveis: [0-9]+|Ingressos esgotados'
sql "select channel, status, count(*) from tickets where event_id='$E1' group by channel, status order by channel::text, status::text"
```
Esperado:
- ao abrir, a página responde `200` com `Vagas disponíveis: 1` e o formulário (`1`);
- o utilitário mostra `"status":"pending"` e `"channel":"partner"`; `vagas` contém `"capacity":2,"occupied":2,"available":0`;
- a compra do participante, enviada pela página já aberta, responde exatamente `303 /eventos/<E1>?erro=sold_out`, e `nenhum ingresso criado`;
- a resposta à tentativa responde `200` com `Ingressos esgotados` (`1`), sem formulário (`0`) e com `Vagas disponíveis: 0`;
- a página recarregada sem `?erro=` também responde `200` com `Ingressos esgotados` (`1`) no lugar do formulário (`0`);
- na vitrine, o item de E1 mostra `data-vagas="0"`, `Vagas disponíveis: 0` e `Ingressos esgotados`;
- o banco tem exatamente `partner|pending|1`, `web|confirmed|1` e `web|declined|1`.

**C13. Corrida pela última vaga na vitrine**
```bash
E5=$(criar_evento "Show F04 Corrida" "$FUTURO" "Bar da Corrida" 1 "30,00"); publicar "$E5"
comprar jar_p "$E5" 4000000000000003 > /tmp/f04_r1 & comprar jar_n "$E5" 4000000000000003 > /tmp/f04_r2 & wait
cat /tmp/f04_r1 /tmp/f04_r2 | sed "s/$E5/<E5>/" | sort
sql "select count(*), count(distinct user_id), min(channel::text) from tickets where event_id='$E5'"
```
Esperado: criação e publicação `303 …?ok=criado` / `303 …?ok=publicado`; exatamente as linhas `303 /eventos/<E5>?erro=sold_out` e `303 /meus-ingressos?ok=compra`; o banco tem `1|1|web`.

### Status atual e evento cancelado (lado provedor de CF-16)

**C14. Evento cancelado sai da vitrine, fica indisponível, recusa compras, e "Meus ingressos" mostra estornado e cancelado**
```bash
E6=$(criar_evento "Show F04 Encerrado" "$FUTURO" "Bar Encerrado" 3 "40,00"); publicar "$E6"
comprar jar_p "$E6" 4000000000000003; pagina jar_p /meus-ingressos
C6=$(primeiro_codigo); echo "C6=$C6"; linha "$C6" | grep -oE 'data-status="[a-z]+"'
cancelar_sql "$E6"; cancelar_sql "$E1"
sql "select code, status from tickets where event_id in ('$E1','$E6') and channel = 'web' order by created_at" | sed -e "s/^$C1|/C1|/" -e "s/^$C2|/C2|/" -e "s/^$C6|/C6|/"
pagina /dev/null /; echo "$(item "$E1" | head -c 7) $(item "$E6" | head -c 7)"; grep -cE 'Show F04 Vitrine|Show F04 Encerrado' /tmp/f04.html
for e in "$E1" "$E6"; do echo "$(pagina jar_p "/eventos/$e") $(grep -c 'Evento indisponível' /tmp/f04.html) $(grep -cE 'Show F04|cardNumber' /tmp/f04.html)"; done
pagina jar_n /meus-ingressos; linha "$C1"
pagina jar_p /meus-ingressos; linha "$C6"; echo; linha "$C2" | grep -oE 'data-status="[a-z]+"|recusado'
N0=$(sql "select count(*) from tickets")
for e in "$E1" "$E3" evt_naoexiste0000; do comprar jar_p "$e" 4000000000000001 | sed "s/$e/<id>/"; done
[ "$N0" = "$(sql "select count(*) from tickets")" ] && echo "nenhum ingresso criado"
pagina jar_p "/eventos/$E1?erro=event_not_available"; grep -c 'Evento indisponível' /tmp/f04.html
```
Esperado:
- `303 …?ok=criado`, `303 …?ok=publicado` e `303 /meus-ingressos?ok=compra`; `C6=` com 8 caracteres e `data-status="pending"`;
- o banco tem exatamente `C1|refunded`, `C2|declined` e `C6|cancelled` (o recusado não muda);
- a vitrine (`200`) imprime `AUSENTE AUSENTE` e contagem `0`;
- as duas páginas de evento respondem `404 1 0` (`Evento indisponível`, sem nome nem formulário);
- em "Meus ingressos" da conta nova, a linha de `<C1>` tem `data-status="refunded"` e `estornado`; na do participante da seed, a linha de `<C6>` tem `data-status="cancelled"` e `cancelado`, e a de `<C2>` continua `data-status="declined"` e `recusado`;
- as três compras (cancelado, rascunho e inexistente) respondem exatamente `303 /eventos/<id>?erro=event_not_available`; `nenhum ingresso criado`; a página de volta responde `404` com `Evento indisponível` (`1`).

**C15. "Meus ingressos" do mais recente para o mais antigo, com os rótulos em português**
```bash
P=$(sql "select id from users where email='participante@catraca.dev'")
pagina jar_p /meus-ingressos
grep -oE 'data-codigo="[A-Z2-9]{8}"' /tmp/f04.html | cut -d'"' -f2 > /tmp/f04_ordem_pagina
sql "select code from tickets where user_id='$P' order by created_at desc, id desc" > /tmp/f04_ordem_banco
wc -l < /tmp/f04_ordem_pagina; diff /tmp/f04_ordem_pagina /tmp/f04_ordem_banco && echo "ordem ok"
grep -oE '<td>(pendente|confirmado|recusado|cancelado|estornado)</td>' /tmp/f04.html | sort -u
grep -cE '<td>(pending|confirmed|declined|cancelled|refunded)</td>' /tmp/f04.html
```
Esperado: `200`; pelo menos `2` linhas; `ordem ok`; os rótulos em português da página (ao menos `<td>cancelado</td>` e `<td>recusado</td>`); contagem `0` de status em inglês dentro das células.

### Regras técnicas e escopo da wave paralela

**C16. Regras do AGENTS.md no código da feature**
```bash
find src/app/page.tsx src/app/eventos src/app/meus-ingressos \( -name page.tsx -o -name route.ts \) -print0 | xargs -0 grep -L "export const dynamic = ['\"]force-dynamic['\"]"; echo "--1"
grep -rnE "NextResponse\.redirect|req\.url|request\.url" src/app/page.tsx src/app/eventos src/app/meus-ingressos src/server/storefront; echo "--2"
grep -rnE "purchaseTicket\(|channel: ['\"]web['\"]" src/server/storefront src/app/eventos; echo "--3"
grep -rnE "ticket\.(create|createMany|upsert|update|updateMany|delete|deleteMany)\(|executeRaw|queryRaw" src/app/page.tsx src/app/eventos src/app/meus-ingressos src/server/storefront; echo "--4"
grep -rnE "OCCUPYING_STATUSES|ticket\.(count|groupBy|aggregate)\(" src/app/page.tsx src/app/eventos src/app/meus-ingressos src/server/storefront; echo "--5"
grep -rlE "countOccupiedSeats|computeAvailableSeats|getSeatSummary" src/server/storefront src/app/page.tsx src/app/eventos; echo "--6"
grep -rlE "formatBRL|formatDateTime" src/app/page.tsx src/app/eventos src/app/meus-ingressos src/server/storefront; echo "--7"
grep -oE "['\"]?(pending|confirmed|declined|cancelled|refunded)['\"]?: *['\"](pendente|confirmado|recusado|cancelado|estornado)['\"]" src/server/storefront/messages.ts; echo "--8"
grep -rhoE "Ingressos esgotados|Evento indisponível|Compras disponíveis apenas para participantes|Compra registrada! Aguardando confirmação do pagamento\." src/server/storefront | sort -u; echo "--9"
find src/app/eventos src/app/meus-ingressos -name 'loading.tsx'
```
Esperado:
- bloco 1 vazio: `src/app/page.tsx`, toda `page.tsx` e todo `route.ts` do F04 declaram `force-dynamic`;
- bloco 2 vazio;
- bloco 3 mostra ao menos uma chamada `purchaseTicket(` e o canal literal `channel: "web"` (toda compra passa pelo serviço do F03);
- bloco 4 vazio: o F04 não grava ingressos por conta própria;
- bloco 5 vazio: a regra de vagas não é reimplementada;
- bloco 6 lista ao menos um arquivo (vagas pelo módulo do F01);
- bloco 7 lista ao menos um arquivo (dinheiro e data pelos utilitários do F01);
- bloco 8 mostra exatamente 5 linhas, uma por status, com o par `pending`/`pendente`, `confirmed`/`confirmado`, `declined`/`recusado`, `cancelled`/`cancelado` e `refunded`/`estornado`;
- bloco 9 mostra os 4 textos exatos;
- o último comando não imprime nada.

**C17. F04 não toca arquivos compartilhados nem depende de F05 ou F06**
```bash
git fetch -q origin main
git diff --name-only origin/main...HEAD
git diff --name-only origin/main...HEAD | grep -vE '^(src/app/page\.tsx$|src/app/eventos/|src/app/meus-ingressos/|src/server/storefront/|tests/(unit|integration)/[^/]*storefront[^/]*$|docs/features/F04-vitrine/|project-state\.json$)' || echo "nenhum arquivo fora do escopo"
git diff origin/main...HEAD -- project-state.json
grep -rhoE "from ['\"][^'\"]+['\"]" src/app/page.tsx src/app/eventos src/app/meus-ingressos src/server/storefront | sort -u
grep -rhoE "from ['\"][^'\"]+['\"]" src/app/page.tsx src/app/eventos src/app/meus-ingressos src/server/storefront | grep -vE "^from ['\"](@/server/(db|http|errors|seats|purchase)|@/server/auth/(guards|session)|@/server/storefront/[a-z-]+|\./[A-Za-z0-9_/-]+|@/lib/(time|format)|next(/[a-z/]+)?|react|@prisma/client)['\"]$" || echo "imports dentro da lista"
```
Esperado:
- `nenhum arquivo fora do escopo`: nada em `docker-compose*.yml`, `Dockerfile`, `package*.json`, `prisma/`, `tests/helpers/`, `src/server/errors.ts`, `src/server/purchase/`, `src/server/events/`, `src/server/auth/`, `src/app/organizador/`, `src/app/api/`, `src/app/layout.tsx`, `AGENTS.md` ou `README.md`;
- o diff de `project-state.json` altera só linhas do bloco `"F04"`;
- `imports dentro da lista`: os imports se limitam a `@/server/{db,http,errors,seats}`, `@/server/purchase` (o barril, sem subcaminho), `@/server/auth/{guards,session}`, `@/server/storefront/…`, caminhos `./` da própria pasta, `@/lib/{time,format}`, `next/…`, `react` e `@prisma/client`; nenhum módulo de F05 (`/api/partner`) ou F06 (check-in, painel), nenhum módulo interno do F03 (`@/server/purchase/…`, `@/server/gateway/…`) e nada de `@/server/events/…`.

**C18. Testes automatizados do F04 (na saída de C02)**

O avaliador confere na saída verbose de C02 que os testes abaixo existem e passaram, e lê os arquivos para confirmar que as asserções correspondem à descrição:
- `tests/unit/storefront-messages.test.ts`: os 5 rótulos de status; os textos exatos (`Ingressos esgotados`, `Evento indisponível`, `Compras disponíveis apenas para participantes`, `Compra registrada! Aguardando confirmação do pagamento.`, `O número do cartão deve ter 16 dígitos`); precedência do modo de compra (0 vagas → esgotado para todos; organizador → aviso; visitante e participante → formulário); mapeamento dos erros (`invalid_card`, `sold_out`, `event_not_available`; `invalid_buyer_email`, `invalid_channel` e `ticket_code_exhausted` → `falha_compra`; erro genérico → relançado).
- `tests/integration/storefront.catalog.test.ts`: só eventos publicados (rascunho e cancelado fora, também na consulta por id); rascunho aparece depois de publicado com os mesmos dados; ordem por data; vagas = lotação − (pendentes + confirmados), iguais a `getSeatSummary`; "Meus ingressos" só do participante, do mais recente para o mais antigo.
- `tests/integration/storefront.routes.test.ts`: visitante e sessão inexistente → `303 /entrar?next=%2Feventos%2F{id}` sem ingresso; organizador → `?erro=apenas_participantes`; compra aceita com canal `web`, e-mail e id da conta e campos forjados ignorados; `Location` relativo com `req.url` em `0.0.0.0`; cartão inválido, esgotado, evento indisponível e `falha_compra` sem ingresso; `GET` volta ao evento.
- `tests/integration/storefront.flow.test.ts`: cadastro → compra → worker (`applyDueGatewayResponses`) → "pendente" e depois "confirmado", invisível para outro participante; final 0002 → "recusado" e vaga liberada; `sold_out` causado por pendente do canal `partner`; corrida pela última vaga com sinal explícito (`createSignal`, sem `sleep` como sincronização) → um sucesso e um `sold_out`; evento cancelado por SQL some do catálogo e os ingressos aparecem "estornado" e "cancelado".
```bash
grep -nE "createSignal|applyDueGatewayResponses|partner" tests/integration/storefront.flow.test.ts | head -5
grep -nE "0\.0\.0\.0|BASE" tests/integration/storefront.routes.test.ts | head -3
```
Esperado: o primeiro comando mostra `createSignal`, `applyDueGatewayResponses` e `partner`; o segundo mostra o uso do host `0.0.0.0` (ou do `BASE` de `tests/helpers/events.ts`).

### Encerramento

**C19. Derrubar e limpar**
```bash
./scripts/down.sh; echo "exit=$?"
docker ps --filter label=com.docker.compose.project=catraca -q | wc -l
curl -s -o /dev/null $WEB/; echo "curl_exit=$?"
./scripts/down.sh --volumes; docker ps --filter label=com.docker.compose.project=catraca -q | wc -l
```
Esperado: `exit=0`; `0`; `curl_exit=7`; `0`.

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F04-CA01: deslogado, a vitrine lista publicados e não cancelados com nome, data, local, preço e vagas; rascunhos fora (R02, R05) | C04, C05, C06, C11 (vagas após recusa), C12 (vagas 0), C18 |
| F04-CA02: visitante que tenta comprar vai para `/entrar` e volta ao evento depois do login | C07, C18 |
| F04-CA03: compra com `4000000000000001`; "Meus ingressos" mostra pendente e, recarregando em até 5 s, confirmado, com evento, status e código (R06, R08, R09) | C09, C18 |
| F04-CA04: com `4000000000000002`, o ingresso termina recusado (R08) | C11, C18 |
| F04-CA05: 0 vagas → "Ingressos esgotados" no lugar do formulário; vaga acabando entre abrir e enviar → mesma mensagem como resposta (R07) | C12, C13, C18 |
| F04-CA06: cartão com menos de 16 dígitos → "O número do cartão deve ter 16 dígitos", sem ingresso | C08, C18 |
| F04-CA07: "Meus ingressos" só do participante logado; outro participante não vê (R09) | C10, C15, C18 |
| **CF-04 (F02 → F04)**, verificação completa: evento criado no F02 fica fora da vitrine como rascunho e aparece depois de publicado, com nome, data, local e preço do F02 (R02) | C04 e C05 (criação e publicação pelas rotas do F02, conferidas no banco e na vitrine), C06 (rascunho continua fora), C18 |
| **CF-05 (F03 → F04)**, verificação completa: a compra pela vitrine cria o ingresso pelo serviço do F03, e a confirmação do worker aparece em "Meus ingressos" ao recarregar em até 5 s (R06, R08, R09) | C09 (canal `web`, `gateway_outcome`, código do alfabeto, confirmado ≤ 5 s), C11, C16 (blocos 3 e 4: só `purchaseTicket` grava), C18 |
| **CF-06 (F03 → F04)**, verificação completa: `sold_out` do F03, inclusive por um pendente de canal `partner`, aparece como "Ingressos esgotados" (R05, R07) | C12 (pendente de parceiro via `scripts/compra.ts`), C13, C18 |
| **CF-19 (F01 → F04)**, verificação completa: conta criada no `/cadastro` compra na vitrine e o ingresso aparece só em "Meus ingressos" dessa conta; visitante que tenta comprar vai para `/entrar` (R06, R09) | C07, C09, C10, C18 |
| CF-16 (F04 → F07), **lado provedor**: a vitrine filtra pelo status do evento e "Meus ingressos" mostra o status atual (estornado, cancelado) | C06 (cancelado fora da vitrine), C14 (cancelamento simulado por SQL: fora da vitrine, "Evento indisponível", compra recusada, "estornado" e "cancelado"), C18. Verificação completa (cancelamento real) no contrato do F07 |
| Regras técnicas do AGENTS.md e isolamento da wave paralela | C16, C17 |
| Ambiente e gates | C01, C02, C19 |

## Formato do relatório de avaliação

O relatório fica em `docs/features/F04-vitrine/reports/AAAA-MM-DD-eval-NN.md`. É um arquivo novo a cada avaliação, commitado sozinho e **nunca editado** depois. Ele contém:
- data e hora;
- commit avaliado (hash completo) e branch `feat/F04-vitrine`;
- ferramenta e modelo do avaliador;
- local de execução (clone limpo em `/tmp/catraca-f04`);
- os pré-requisitos conferidos (P1 a P5);
- uma tabela com item, veredito e evidência (trecho da saída do comando);
- o veredito final (APROVADO somente se todos os itens C01 a C19 forem aprovados).
