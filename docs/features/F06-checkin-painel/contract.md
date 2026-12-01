# Contrato de avaliação — F06. Check-in e painel

Este contrato é o acordo entre quem implementa e quem avalia o F06. O avaliador é um agente de contexto separado do implementador. Ele executa **todos** os itens abaixo, na ordem, no commit indicado, e registra para cada item o veredito (APROVADO ou REPROVADO) e a evidência (saída do comando ou resposta HTTP). Cada item define um resultado esperado objetivo; qualquer divergência reprova o item.

O F06 é exercitado no ambiente real (modo padrão, `GATEWAY_DELAY_SCALE=1`): os eventos são criados e editados pelas rotas da F02, os ingressos "da vitrine" e "da API" são comprados pelo utilitário do F03 (`scripts/compra.ts`, com `--canal web` e `--canal partner`, e `rajada`) e confirmados pelo worker real. A F04 (vitrine) e a F05 (API de parceiros) são desenvolvidas em paralelo e **não** são usadas aqui. O cancelamento é da F07: evento cancelado e ingressos `refunded`/`cancelled` são simulados por SQL.

## Pré-requisitos de ambiente

- **P1.** Host com Linux, macOS ou WSL, Docker com Compose v2.20+, Git, bash, curl, `awk`, `sed`, `grep` e `paste`. Node **não** é necessário no host.
- **P2.** Nenhum container do projeto rodando antes de começar: `docker ps --filter label=com.docker.compose.project=catraca -q` vazio. Se houver algum, rode `./scripts/down.sh --volumes` no clone que o subiu.
- **P3.** Porta 3000 livre: `curl -s -o /dev/null http://localhost:3000` precisa falhar (código de saída 7).
- **P4.** Clone limpo do commit avaliado numa pasta que não existe:
  ```bash
  git clone https://github.com/filipesouzadeveloper/DesafioCatracaAgente.git /tmp/catraca-f06 && cd /tmp/catraca-f06 && git checkout <commit>
  ```
  O commit `<commit>` precisa estar na branch `feat/F06-checkin-painel` enviada ao GitHub (`git ls-remote origin feat/F06-checkin-painel` mostra o hash ou um descendente dele).
- **P5.** Banco zerado: dentro do clone, `./scripts/down.sh --volumes` antes de C01.

## Variáveis e funções auxiliares

Os comandos são bash e rodam na raiz do clone avaliado, todos no **mesmo shell** (os itens reaproveitam variáveis como `$E1` e `$C1`). Defina uma vez, **antes de C01**:

```bash
export WEB=http://localhost:3000
FUTURO="2030-12-05T21:00"
sql() { docker compose exec -T db psql -U catraca -d catraca -tAc "$1"; }
cli() { docker compose exec -T app npx tsx scripts/compra.ts "$@"; }
tid() { grep -oE 'tkt_[a-z2-7]{12}' | head -1; }

# req <jar> <caminho> [args do curl…]: imprime "<status HTTP> <header Location cru>"
req() { local jar=$1 path=$2; shift 2
  curl -s -o /dev/null -D - -b "$jar" "$@" "$WEB$path" | tr -d '\r' \
    | awk 'NR==1{s=$2} tolower($1)=="location:"{l=$2} END{print s, l}'; }
# pagina <jar> <caminho>: salva o corpo em /tmp/f06.html e imprime o status
pagina() { curl -s -o /tmp/f06.html -w "%{http_code}\n" -b "$1" "$WEB$2"; }
# criar <jar> <nome> <lotação> <preço>: cria pela rota da F02 e imprime só o id do evento
criar() { req "$1" /organizador/eventos --data-urlencode "name=$2" --data-urlencode "startsAt=$FUTURO" \
    --data-urlencode "venue=Bar F06" --data-urlencode "capacity=$3" --data-urlencode "price=$4" | grep -oE 'evt_[a-z2-7]{12}'; }
publicar() { req "$1" "/organizador/eventos/$2/publicar" -d ''; }
# editar <jar> <evento> <nome> <lotação> <preço>: edição pela rota da F02
editar() { req "$1" "/organizador/eventos/$2/editar" --data-urlencode "name=$3" --data-urlencode "startsAt=$FUTURO" \
    --data-urlencode "venue=Bar F06" --data-urlencode "capacity=$4" --data-urlencode "price=$5"; }
# comprar <evento> <e-mail> <cartão> <web|partner> [usr_id]: compra pelo serviço do F03 e imprime o id do ingresso
comprar() { cli comprar --evento "$1" --email "$2" --cartao "$3" --canal "$4" ${5:+--participante "$5"} | tid; }
cod() { sql "select code from tickets where id='$1'"; }
st() { sql "select status from tickets where id='$1'"; }
snapt() { sql "select status, checked_in, checked_in_at, updated_at from tickets where id='$1'"; }
# espera <segundos> <tkt>=<status> …: espera todos os ingressos chegarem ao status; imprime "ok <n>s" ou "timeout"
espera() { local max=$1; shift; local t0; t0=$(date +%s)
  while :; do local ok=1; for p in "$@"; do [ "$(st "${p%%=*}")" = "${p#*=}" ] || ok=0; done
    [ $ok = 1 ] && { echo "ok $(( $(date +%s) - t0 ))s"; return 0; }
    [ $(( $(date +%s) - t0 )) -ge "$max" ] && { echo "timeout"; return 1; }; sleep 0.5; done; }
# checkin <jar> <evento> <código>: imprime "<status> <Location>" e, se voltou para a gestão, a faixa de resultado
checkin() { local r; r=$(req "$1" "/organizador/eventos/$2/checkin" --data-urlencode "code=$3"); echo "$r"
  case "$r" in "303 /organizador/eventos/"*) curl -s -b "$1" "$WEB${r#* }" | grep -oE 'data-checkin-resultado="[a-z_]+">[^<]*';; esac; }
# painel <jar> <evento>: os seis números do painel numa linha
painel() { curl -s -b "$1" "$WEB/organizador/eventos/$2" | grep -oE 'data-metrica="[a-z]+">[^<]*' \
    | sed -E 's/^data-metrica="([a-z]+)">/\1=/' | paste -sd' '; }
```

Formato esperado de `painel`: `confirmados=N pendentes=N checkins=N vagas=N receita=R$ X,YY estornados=N`. Formato esperado de `checkin` para um resultado: duas linhas, `303 /organizador/eventos/<id>?checkin=<resultado>` e `data-checkin-resultado="<resultado>">Mensagem exata`. Para o visitante, use `/dev/null` como jar. Cartões: `4000000000000001` aprova em 2,0–4,5 s, `4000000000000002` recusa em 2–5 s, `4000000000000003` aprova em 30–40 s (fica `pending` nesse intervalo).

## Itens verificáveis

### Ambiente e gates

**C01. Subida a partir do clone**
```bash
./scripts/up.sh; echo "exit=$?"
curl -s $WEB/api/health; echo
docker compose ps --format '{{.Service}} {{.State}} {{.Health}}' | sort
```
Esperado: `exit=0`; `{"status":"ok"}`; exatamente `app running healthy`, `db running healthy` e `worker running healthy`.

**C02. Os gates passam com os testes do F06**
```bash
GATES_PROJECT=catraca-test-f06 ./scripts/gates.sh 2>&1 | tee /tmp/f06_gates.log; echo "exit=${PIPESTATUS[0]}"
grep -oE 'tests/(unit|integration)/(checkin|dashboard)[^ ]*\.test\.ts' /tmp/f06_gates.log | sort -u
grep -E 'Test Files|Tests |GATES' /tmp/f06_gates.log
docker ps --filter label=com.docker.compose.project=catraca-test-f06 -q | wc -l
```
Esperado: `exit=0` e `GATES: OK`; ESLint e `tsc --noEmit` sem erros; os 5 arquivos `tests/integration/checkin.routes.test.ts`, `tests/integration/checkin.service.test.ts`, `tests/integration/dashboard.service.test.ts`, `tests/unit/checkin-messages.test.ts` e `tests/unit/dashboard-view.test.ts` aparecem; 0 falhas; contagem final `0`.

**C03. Teste de concorrência do check-in repetido isoladamente (CA05)**
```bash
grep -nE 'createSignal|Promise\.all|allSettled|pg_stat_activity|rodada|ROUNDS|20|10' tests/integration/checkin.service.test.ts | head -20
for n in 1 2; do
  docker compose -p catraca-test-f06 -f docker-compose.test.yml run --rm tests sh -c "npx prisma migrate deploy >/dev/null && npx vitest run tests/integration/checkin.service.test.ts"; echo "run$n=$?"
done
docker compose -p catraca-test-f06 -f docker-compose.test.yml down -v --remove-orphans
```
Esperado: lendo o arquivo, há (a) um teste com **20 rodadas**, cada uma com um ingresso `confirmed` novo e **duas** validações disparadas juntas por um sinal explícito (`createSignal`, sem `sleep` como sincronização), afirmando exatamente um `liberada` e um `utilizado` por rodada; (b) um teste com **10** validações simultâneas do mesmo código (1 `liberada`, 9 `utilizado`); (c) um teste em que o `UPDATE` do check-in fica bloqueado pelo lock da linha (observado em `pg_stat_activity`) e responde `utilizado` depois do commit da outra transação; as duas execuções isoladas terminam com `run1=0` e `run2=0`.

### Página de gestão com check-in e painel (CF-10)

**C04. Seções do F06 na página de gestão da F02**
```bash
req /dev/null /api/auth/login -c jar_a -d 'email=orga@catraca.dev&password=Catraca@123'
req /dev/null /api/auth/login -c jar_b -d 'email=orgb@catraca.dev&password=Catraca@123'
req /dev/null /api/auth/login -c jar_p -d 'email=participante@catraca.dev&password=Catraca@123'
P=$(sql "select id from users where email='participante@catraca.dev'"); echo "P=$P"
E1=$(criar jar_a "Show F06 Principal" 2 "100,00"); echo "E1=$E1"
painel jar_a "$E1"
checkin jar_a "$E1" ZZZZZZZZ
publicar jar_a "$E1"
pagina jar_a "/organizador/eventos/$E1"
grep -oE 'id="(checkin|painel)"' /tmp/f06.html | sort -u
grep -oE '>(Check-in|Painel|Código do ingresso|Validar)<' /tmp/f06.html | sort -u
grep -oE "action=\"/organizador/eventos/$E1/checkin\"|name=\"code\"" /tmp/f06.html | sort -u
grep -oE '<dt>[^<]+</dt>' /tmp/f06.html
grep -o '<p>Disponível em breve\.</p>' /tmp/f06.html | wc -l
grep -c 'data-checkin-resultado' /tmp/f06.html
painel jar_a "$E1"
req jar_a "/organizador/eventos/$E1/checkin"
```
Esperado:
- os três logins respondem `303 /organizador`, `303 /organizador` e `303 /`; `P=usr_…`; `E1=evt_…`;
- no rascunho, `painel` mostra `confirmados=0 pendentes=0 checkins=0 vagas=2 receita=R$ 0,00 estornados=0` e `checkin` responde `303 /organizador/eventos/<E1>?checkin=invalido` com `data-checkin-resultado="invalido">Ingresso inválido para este evento`;
- a publicação responde `303 /organizador/eventos/<E1>?ok=publicado`; a gestão responde `200`;
- `id="checkin"` e `id="painel"`; os textos `>Check-in<`, `>Código do ingresso<`, `>Painel<` e `>Validar<`; o form aponta para `/organizador/eventos/<E1>/checkin` e tem `name="code"`;
- exatamente 6 linhas `<dt>`, nesta ordem: `Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`;
- `<p>Disponível em breve.</p>` aparece **1** vez (só na área de Cancelamento, que é da F07). A contagem procura o `<p>` do HTML porque o Next embute no mesmo documento o payload RSC (`self.__next_f.push(...)`), que repete o texto `Disponível em breve.` sem a tag; contar a string solta daria 2 sem que haja duas áreas provisórias na página; sem resultado na URL, `data-checkin-resultado` aparece `0` vezes;
- `painel` publicado: `confirmados=0 pendentes=0 checkins=0 vagas=2 receita=R$ 0,00 estornados=0`;
- `GET …/checkin` do dono responde `303 /organizador/eventos/<E1>`.

### Painel: compras dos dois canais e mudança de preço (CA06, CA07, CF-11)

**C05. Duas compras confirmadas a R$ 100,00 (vitrine e API)**
```bash
T1=$(comprar "$E1" participante@catraca.dev 4000000000000001 web "$P"); C1=$(cod "$T1")
T2=$(comprar "$E1" parceiro1@exemplo.com 4000000000000001 partner); C2=$(cod "$T2")
echo "T1=$T1 C1=$C1 T2=$T2 C2=$C2"
espera 10 "$T1=confirmed" "$T2=confirmed"
painel jar_a "$E1"
```
Esperado: dois ids `tkt_…` com códigos de 8 caracteres; `ok <n>s` com n ≤ 10; `confirmados=2 pendentes=0 checkins=0 vagas=0 receita=R$ 200,00 estornados=0`.

**C06. Preço mudado pela F02 entre as compras: Receita R$ 350,00; recusado fora de tudo**
```bash
editar jar_a "$E1" "Show F06 Principal" 5 "150,00"
sql "select price_cents, capacity from events where id='$E1'"
T3=$(comprar "$E1" parceiro3@exemplo.com 4000000000000001 partner); C3=$(cod "$T3")
T5=$(comprar "$E1" parceiro5@exemplo.com 4000000000000002 partner); C5=$(cod "$T5")
echo "T3=$T3 C3=$C3 T5=$T5 C5=$C5"
espera 10 "$T3=confirmed" "$T5=declined"
sql "select channel, status, price_paid_cents from tickets where event_id='$E1' order by created_at"
painel jar_a "$E1"
```
Esperado:
- a edição responde `303 /organizador/eventos/<E1>?ok=atualizado`; o banco mostra `15000|5`;
- `ok <n>s` com n ≤ 10;
- os ingressos são, na ordem, `web|confirmed|10000`, `partner|confirmed|10000`, `partner|confirmed|15000` e `partner|declined|15000`;
- `painel`: `confirmados=3 pendentes=0 checkins=0 vagas=2 receita=R$ 350,00 estornados=0` (o recusado não entra em nenhum número e libera a vaga).

### Check-in no ambiente real (CA01, CA02, CA03, CF-13)

**C07. As mensagens de R10, a normalização e o pendente do worker**
```bash
T4=$(comprar "$E1" participante@catraca.dev 4000000000000003 web "$P"); C4=$(cod "$T4"); echo "T4=$T4 C4=$C4"
checkin jar_a "$E1" "$C4"; st "$T4"
checkin jar_a "$E1" "  ${C1,,}  "
checkin jar_a "$E1" "$C1"
checkin jar_a "$E1" "$C5"
checkin jar_a "$E1" ZZZZZZZZ
checkin jar_a "$E1" ""
checkin jar_a "$E1" "   "
sql "select id, status, checked_in, checked_in_at is not null from tickets where event_id='$E1' order by created_at"
painel jar_a "$E1"
pagina jar_a "/organizador/eventos/$E1?checkin=liberada"; grep -c "$C1" /tmp/f06.html; grep -oE 'name="code"[^>]*' /tmp/f06.html
```
Esperado:
- `C4` (pendente, cartão 0003): `303 /organizador/eventos/<E1>?checkin=nao_confirmado` e `data-checkin-resultado="nao_confirmado">Ingresso não confirmado`; `st` mostra `pending` (CF-13, primeira metade);
- `C1` em minúsculas com espaços: `?checkin=liberada` e `data-checkin-resultado="liberada">Entrada liberada`;
- `C1` de novo: `?checkin=utilizado` e `data-checkin-resultado="utilizado">Ingresso já utilizado`;
- `C5` (recusado): `?checkin=nao_confirmado` e `Ingresso não confirmado`;
- `ZZZZZZZZ`: `?checkin=invalido` e `Ingresso inválido para este evento`;
- vazio e só espaços: `?checkin=vazio` e `data-checkin-resultado="vazio">Informe o código do ingresso`, nas duas;
- no banco, só `T1` tem `checked_in = t` e `checked_in_at` preenchido (`confirmed|t|t`); `T2` e `T3` `confirmed|f|f`, `T4` `pending|f|f` (ou `confirmed|f|f` se o worker já respondeu), `T5` `declined|f|f`;
- `painel`: `confirmados=3 pendentes=1 checkins=1 vagas=1 receita=R$ 350,00 estornados=0` (Confirmados inclui o ingresso com check-in; o pendente não entra na receita). Se o worker já tiver confirmado `T4`, o esperado é `confirmados=4 pendentes=0 checkins=1 vagas=1 receita=R$ 500,00 estornados=0`;
- o código `C1` aparece `0` vezes na página e o input `name="code"` não tem `value` preenchido com código algum.

**C08. O mesmo ingresso, depois de confirmado pelo worker, libera a entrada (CF-13)**
```bash
espera 45 "$T4=confirmed"
checkin jar_a "$E1" "$C4"
checkin jar_a "$E1" "$C4"
painel jar_a "$E1"
```
Esperado: `ok <n>s`; a primeira validação responde `?checkin=liberada` com `Entrada liberada`; a segunda, `?checkin=utilizado` com `Ingresso já utilizado`; `painel`: `confirmados=4 pendentes=0 checkins=2 vagas=1 receita=R$ 500,00 estornados=0`.

**C09. Validações simultâneas liberam uma única vez (CA05)**
```bash
rm -f /tmp/f06_par_*
for i in 1 2; do req jar_a "/organizador/eventos/$E1/checkin" --data-urlencode "code=$C2" > /tmp/f06_par_a$i & done; wait
cat /tmp/f06_par_a* | sort | uniq -c
for i in $(seq 1 10); do req jar_a "/organizador/eventos/$E1/checkin" --data-urlencode "code=$C3" > /tmp/f06_par_b$i & done; wait
cat /tmp/f06_par_b* | sort | uniq -c
sql "select id, checked_in, checked_in_at is not null from tickets where id in ('$T2','$T3') order by created_at"
painel jar_a "$E1"
```
Esperado: na rodada de 2, exatamente `1 303 /organizador/eventos/<E1>?checkin=liberada` e `1 303 /organizador/eventos/<E1>?checkin=utilizado`; na rodada de 10, exatamente `1 …?checkin=liberada` e `9 …?checkin=utilizado`; `T2` e `T3` com `t|t`; `painel`: `confirmados=4 pendentes=0 checkins=4 vagas=1 receita=R$ 500,00 estornados=0`.

**C10. Código de outro evento do mesmo organizador (CA01)**
```bash
E2=$(criar jar_a "Show F06 Outro" 3 "30,00"); echo "E2=$E2"; publicar jar_a "$E2"
T6=$(comprar "$E2" parceiro6@exemplo.com 4000000000000001 partner); C6=$(cod "$T6"); echo "T6=$T6 C6=$C6"
espera 10 "$T6=confirmed"
checkin jar_a "$E1" "$C6"
sql "select checked_in from tickets where id='$T6'"
checkin jar_a "$E2" "$C6"
painel jar_a "$E2"; painel jar_a "$E1"
```
Esperado: a publicação responde `303 …?ok=publicado`; `ok <n>s`; `C6` no check-in de E1 responde `?checkin=invalido` com `Ingresso inválido para este evento`, e `T6` continua `f`; no check-in de E2 responde `?checkin=liberada`; `painel` de E2: `confirmados=1 pendentes=0 checkins=1 vagas=2 receita=R$ 30,00 estornados=0`; `painel` de E1 inalterado (`confirmados=4 pendentes=0 checkins=4 vagas=1 receita=R$ 500,00 estornados=0`).

### Isolamento entre organizadores e papéis (CA09, CF-10, R13)

**C11. B não vê o painel de E1, não opera o check-in de E1, e o código de B é inválido em E1**
```bash
EB=$(criar jar_b "Show F06 do B" 1 "20,00"); echo "EB=$EB"; publicar jar_b "$EB"
TB=$(comprar "$EB" parceirob@exemplo.com 4000000000000001 partner); CB=$(cod "$TB"); echo "TB=$TB CB=$CB"
T7=$(comprar "$E1" parceiro7@exemplo.com 4000000000000001 partner); C7=$(cod "$T7"); echo "T7=$T7 C7=$C7"
espera 10 "$TB=confirmed" "$T7=confirmed"
checkin jar_a "$E1" "$CB"
S7=$(snapt "$T7"); SB=$(snapt "$TB")
pagina jar_b "/organizador/eventos/$E1"; grep -o 'Evento não encontrado' /tmp/f06.html | head -1
grep -cE "data-metrica|data-checkin-resultado|id=\"checkin\"|id=\"painel\"|Validar|Show F06 Principal|$C1|$C7" /tmp/f06.html
curl -s -o /tmp/f06.txt -w "%{http_code} " -b jar_b --data-urlencode "code=$C7" "$WEB/organizador/eventos/$E1/checkin"; cat /tmp/f06.txt; echo
curl -s -o /tmp/f06.txt -w "%{http_code} " -b jar_b --data-urlencode "code=$CB" "$WEB/organizador/eventos/$E1/checkin"; cat /tmp/f06.txt; echo
req jar_b "/organizador/eventos/$E1/checkin"
checkin jar_b "$EB" "$C7"
painel jar_b "$EB"
echo "participante: $(pagina jar_p "/organizador/eventos/$E1") $(grep -c 'Acesso restrito a organizadores' /tmp/f06.html) $(grep -cE 'data-metrica|id="checkin"' /tmp/f06.html)"
curl -s -w " %{http_code}\n" -b jar_p --data-urlencode "code=$C7" "$WEB/organizador/eventos/$E1/checkin"
req /dev/null "/organizador/eventos/$E1"
req /dev/null "/organizador/eventos/$E1/checkin" --data-urlencode "code=$C7"
[ "$S7" = "$(snapt "$T7")" ] && echo "T7 inalterado"; [ "$SB" = "$(snapt "$TB")" ] && echo "TB inalterado"
painel jar_a "$E1"
```
Esperado:
- publicação de EB `303 …?ok=publicado`; `ok <n>s`;
- A informa o código de B no check-in de E1: `?checkin=invalido` com `Ingresso inválido para este evento`;
- B abre a gestão de E1: `404`, `Evento não encontrado`, e contagem `0` de qualquer dado do evento (números, faixa, seções, botão, nome, códigos);
- as duas validações forjadas por B em E1 respondem `404 Evento não encontrado`; o `GET …/checkin` de B responde `404` sem `Location`;
- B validando o código de A no próprio evento EB: `?checkin=invalido`; `painel` de EB: `confirmados=1 pendentes=0 checkins=0 vagas=0 receita=R$ 20,00 estornados=0`;
- participante: a linha começa com `participante: 403`, seguida da contagem da mensagem (≥ 1) e da contagem de dados do painel/check-in (`0`); o POST responde `Acesso restrito a organizadores 403`;
- visitante: a página responde `307 /entrar?next=%2Forganizador%2Feventos%2F<E1>` e o POST `303 /entrar?next=%2Forganizador%2Feventos%2F<E1>`;
- `T7 inalterado` e `TB inalterado` (status, `checked_in`, `checked_in_at` e `updated_at` idênticos);
- `painel` de E1: `confirmados=5 pendentes=0 checkins=4 vagas=0 receita=R$ 650,00 estornados=0`.

### Evento cancelado e estornos simulados (CA04, CA08, lado provedor de CF-18)

**C12. Evento cancelado: "Evento cancelado" antes de qualquer outra condição; depois dos estornos, painel zerado e estornos fora da receita**

O cancelamento é da F07; aqui ele é simulado por SQL em dois passos, no mesmo bloco de comandos (para o ingresso de cartão 0003 ainda estar `pending`).
```bash
E3=$(criar jar_a "Show F06 Cancelado" 3 "80,00"); echo "E3=$E3"; publicar jar_a "$E3"
T8=$(comprar "$E3" parceiro8@exemplo.com 4000000000000001 partner); C8=$(cod "$T8")
T9=$(comprar "$E3" parceiro9@exemplo.com 4000000000000001 web); C9=$(cod "$T9")
espera 10 "$T8=confirmed" "$T9=confirmed"
checkin jar_a "$E3" "$C9"
T10=$(comprar "$E3" parceiro10@exemplo.com 4000000000000003 partner); C10=$(cod "$T10"); echo "T8=$T8 T9=$T9 T10=$T10"
painel jar_a "$E3"
# passo 1: só o evento cancelado (ingressos ainda confirmed/pending)
sql "update events set status='CANCELLED', cancelled_at=now(), updated_at=now() where id='$E3'"
for c in "$C8" "$C9" "$C10" "$C6" "$CB" ZZZZZZZZ; do checkin jar_a "$E3" "$c" | tail -1; done
sql "select status, checked_in from tickets where event_id='$E3' order by created_at"
painel jar_a "$E3"
pagina jar_a "/organizador/eventos/$E3"; grep -oE "Status: Cancelado|action=\"/organizador/eventos/$E3/checkin\"|>Código do ingresso<|>Validar<" /tmp/f06.html | sort -u
# passo 2: estornos como a F07 fará (confirmed → refunded, pending → cancelled)
sql "update tickets set status='refunded', updated_at=now() where event_id='$E3' and status='confirmed'"
sql "update tickets set status='cancelled', updated_at=now() where event_id='$E3' and status='pending'"
checkin jar_a "$E3" "$C8" | tail -1; checkin jar_a "$E3" "$C10" | tail -1; checkin jar_a "$E3" "$C6" | tail -1
painel jar_a "$E3"
```
Esperado:
- `ok <n>s`; o check-in de `C9` antes do cancelamento responde `?checkin=liberada`;
- antes do cancelamento, `painel` de E3: `confirmados=2 pendentes=1 checkins=1 vagas=0 receita=R$ 160,00 estornados=0`;
- passo 1: `UPDATE 1`; as seis linhas são, na ordem, `…="evento_cancelado">Evento cancelado` (C8, confirmado sem check-in), `…="evento_cancelado">Evento cancelado` (C9, já com check-in), `…="evento_cancelado">Evento cancelado` (C10, pendente), `…="invalido">Ingresso inválido para este evento` (C6, outro evento de A), `…="invalido">Ingresso inválido para este evento` (CB, evento de B) e `…="invalido">Ingresso inválido para este evento` (ZZZZZZZZ);
- os ingressos de E3 continuam `confirmed|f`, `confirmed|t` e `pending|f` (nada marcado);
- `painel` no passo 1: `confirmados=2 pendentes=1 checkins=1 vagas=0 receita=R$ 160,00 estornados=0` (vagas 0 em evento cancelado, R05);
- a página do evento cancelado mostra `Status: Cancelado` e **continua** com o campo de check-in (`action=…/checkin`, `>Código do ingresso<`, `>Validar<`);
- passo 2: `UPDATE 2` e `UPDATE 1`; `C8` e `C10` respondem `Evento cancelado`; `C6` responde `Ingresso inválido para este evento`;
- `painel` final: `confirmados=0 pendentes=0 checkins=0 vagas=0 receita=R$ 0,00 estornados=2` (estornos fora da receita; o `cancelled` não entra em nenhum número).

**C13. Cada número do painel bate com o estado dos ingressos (R12)**
```bash
for e in "$E1" "$E2" "$E3"; do
  echo "$e painel: $(painel jar_a "$e")"
  echo "$e banco:  $(sql "select 'confirmados='||count(*) filter (where status='confirmed')||' pendentes='||count(*) filter (where status='pending')||' checkins='||count(*) filter (where status='confirmed' and checked_in)||' receita_centavos='||coalesce(sum(price_paid_cents) filter (where status='confirmed'),0)||' estornados='||count(*) filter (where status='refunded') from tickets where event_id='$e'") $(cli vagas --evento "$e" | grep -oE '"available":[0-9]+')"
done
```
Esperado: para cada evento, os números do painel são iguais aos do banco (receita em reais = `receita_centavos` / 100, no formato `R$ X,YY`) e `vagas` igual a `"available"` do utilitário (R05). Valores: E1 `confirmados=5 pendentes=0 checkins=4 receita_centavos=65000 estornados=0` com `"available":0`; E2 `confirmados=1 pendentes=0 checkins=1 receita_centavos=3000 estornados=0` com `"available":2`; E3 `confirmados=0 pendentes=0 checkins=0 receita_centavos=0 estornados=2` com `"available":0`.

### Rajada e dois canais no painel (CF-12)

**C14. Rajada de 30 compras em lotação 5: Confirmados 5 e Vagas 0 em até 10 s**
```bash
E4=$(criar jar_a "Show F06 Rajada" 5 "100,00"); echo "E4=$E4"; publicar jar_a "$E4"
cli rajada --evento "$E4" --compras 30 --cartao 4000000000000001; t0=$(date +%s)
painel jar_a "$E4"
for i in $(seq 1 40); do p=$(painel jar_a "$E4"); case "$p" in "confirmados=5 pendentes=0 "*) break;; esac; sleep 0.25; done
echo "$p | $(( $(date +%s) - t0 ))s"
E5=$(criar jar_a "Show F06 Canais" 5 "50,00"); echo "E5=$E5"; publicar jar_a "$E5"
W1=$(comprar "$E5" participante@catraca.dev 4000000000000001 web "$P"); W2=$(comprar "$E5" visitante.web@exemplo.com 4000000000000001 web)
cli rajada --evento "$E5" --compras 30 --cartao 4000000000000001; t0=$(date +%s)
for i in $(seq 1 40); do p=$(painel jar_a "$E5"); case "$p" in "confirmados=5 pendentes=0 "*) break;; esac; sleep 0.25; done
echo "$p | $(( $(date +%s) - t0 ))s"
sql "select channel, status, count(*) from tickets where event_id='$E5' group by channel, status order by channel::text, status::text"
```
Esperado:
- a rajada de E4 contém `"compras":30,"sucesso":5,"sold_out":25,"outros":0,"capacity":5,"occupied":5`;
- o primeiro `painel` de E4 já mostra `vagas=0`, com `confirmados` + `pendentes` = 5;
- a linha final de E4 é `confirmados=5 pendentes=0 checkins=0 vagas=0 receita=R$ 500,00 estornados=0 | <n>s` com n ≤ 10;
- em E5, a rajada contém `"compras":30,"sucesso":3,"sold_out":27,"outros":0,"capacity":5,"occupied":5`; a linha final é `confirmados=5 pendentes=0 checkins=0 vagas=0 receita=R$ 250,00 estornados=0 | <n>s` com n ≤ 10;
- o banco de E5 mostra exatamente `partner|confirmed|3` e `web|confirmed|2` (os dois canais contam no painel).

### Inspeção de código e escopo da wave paralela

**C15. Regras técnicas do AGENTS.md e decisões da spec no código da feature**
```bash
R="src/app/organizador/eventos/[id]/checkin/route.ts"
grep -c "export const dynamic = ['\"]force-dynamic['\"]" "$R"
grep -nE "NextResponse\.redirect|req\.url|request\.url" "$R" src/server/checkin/*.ts src/server/dashboard/*.ts; echo "--"
grep -nE "authorizeOwnedEventRequest|redirect303" "$R"
grep -rnE "from ['\"]@/server/event-lock['\"]" src/server/checkin src/server/dashboard "src/app/organizador/eventos/[id]/checkin"; echo "--"
grep -nE "updateMany|checkedIn: false|status: ['\"]confirmed['\"]|count" src/server/checkin/service.ts
grep -rnE "import .*(OCCUPYING_STATUSES|computeAvailableSeats|countOccupiedSeats)" src/server/checkin src/server/dashboard "src/app/organizador/eventos/[id]/_secoes"; echo "--"
grep -nE "getSeatSummary|RepeatableRead" src/server/dashboard/service.ts
grep -nE "formatBRL" src/server/dashboard/view.ts
grep -rhoE "from ['\"][^'\"]+['\"]" src/server/checkin src/server/dashboard "src/app/organizador/eventos/[id]/checkin" "src/app/organizador/eventos/[id]/_secoes/CheckinSection.tsx" "src/app/organizador/eventos/[id]/_secoes/PainelSection.tsx" | sort -u
```
Esperado:
- `1` (a rota declara `force-dynamic`);
- o bloco de `NextResponse.redirect`/`req.url` é vazio;
- a rota usa `authorizeOwnedEventRequest` e `redirect303`;
- nenhum import de `@/server/event-lock` no F06 (decisão da spec: o check-in não usa a trava do evento);
- `service.ts` mostra `updateMany` com `checkedIn: false` e `status: "confirmed"` no filtro e a decisão pelo `count` de linhas afetadas (o avaliador lê o trecho e confirma que a marcação é um único `UPDATE` condicional, sem leitura seguida de escrita incondicional);
- nenhum import de `OCCUPYING_STATUSES`, `computeAvailableSeats` ou `countOccupiedSeats` (R05 não é recalculado);
- `dashboard/service.ts` usa `getSeatSummary` e `RepeatableRead`; `view.ts` usa `formatBRL`;
- os imports se limitam a: `@/server/{db,errors,http,seats}`, `@/server/events/guards`, `@/server/events/http`, `@/lib/format`, os próprios módulos `@/server/checkin`/`@/server/dashboard` (ou caminhos relativos deles), `./types`, `next/server`, `react` e `@prisma/client`. Nenhum import de `@/app/eventos`, `@/app/meus-ingressos`, `@/app/api` ou de qualquer módulo criado por F04/F05.

**C16. F06 não toca arquivos compartilhados nem depende de F04/F05**
```bash
git fetch -q origin main
git diff --name-only origin/main...HEAD
git diff --name-only origin/main...HEAD | grep -vE '^(src/server/(checkin|dashboard)/|src/app/organizador/eventos/\[id\]/checkin/|src/app/organizador/eventos/\[id\]/_secoes/(CheckinSection|PainelSection)\.tsx$|tests/unit/(checkin|dashboard)-[^/]*\.test\.ts$|tests/integration/(checkin|dashboard)\.[^/]*\.test\.ts$|docs/features/F06-checkin-painel/|project-state\.json$)' || echo "nenhum arquivo fora do escopo"
git diff origin/main...HEAD -- project-state.json | grep -E '^[-+] ' 
git diff --stat origin/main...HEAD -- "src/app/organizador/eventos/[id]/page.tsx" "src/app/organizador/eventos/[id]/_secoes/types.ts" "src/app/organizador/eventos/[id]/_secoes/CancelamentoSection.tsx" src/server/events src/server/purchase src/server/auth src/server/errors.ts src/server/seats.ts src/app/api src/app/page.tsx src/app/eventos src/app/meus-ingressos src/app/layout.tsx prisma tests/helpers docker-compose.yml docker-compose.test.yml Dockerfile package.json package-lock.json AGENTS.md README.md | wc -l
grep -rnE "from ['\"]@/(app/(eventos|meus-ingressos|api)|server/partner)" src/server/checkin src/server/dashboard "src/app/organizador/eventos/[id]" tests/unit/checkin-*.test.ts tests/unit/dashboard-*.test.ts tests/integration/checkin.*.test.ts tests/integration/dashboard.*.test.ts; echo "--"
```
Esperado:
- `nenhum arquivo fora do escopo`;
- as linhas alteradas de `project-state.json` pertencem só ao bloco `"F06"` (o avaliador confere no diff completo, se precisar, com `git diff origin/main...HEAD -- project-state.json`);
- `0` (nenhuma alteração em página de gestão, `types.ts`, `CancelamentoSection.tsx`, módulos de eventos, compra, autenticação, erros, vagas, API, vitrine, layout, Prisma, helpers de teste, compose, Dockerfile, pacotes, AGENTS.md ou README.md);
- a última busca é vazia (antes do `--`).

**C17. Testes automatizados do F06 (na saída de C02)**

O avaliador confere na saída verbose de C02 que os testes abaixo existem e passaram, e lê os arquivos para confirmar que as asserções correspondem à descrição:
- `tests/unit/checkin-messages.test.ts`: normalização (espaços nas pontas e no meio, minúsculas, não string → vazio), as 6 mensagens exatas e a leitura do resultado da query (desconhecido → nulo).
- `tests/unit/dashboard-view.test.ts`: seis linhas na ordem do PRD; receita "R$ 0,00", "R$ 350,00" e "R$ 1.234,56".
- `tests/integration/checkin.service.test.ts`:
  - vazio sem consulta; inexistente; de outro evento do mesmo dono; de evento de outro organizador (CA01, CF-10), sem marcar nada;
  - `pending` e `declined` → não confirmado (CA02);
  - liberada e depois utilizado, com `checked_in_at` gravado uma vez (CA03);
  - evento `CANCELLED` com ingressos `confirmed`, com check-in, `pending`, `refunded` e `cancelled` → todos "evento cancelado", e código de outro evento → inválido (CA04);
  - as três provas de concorrência de C03 (CA05);
  - corrida com uma transação que cancela o evento e estorna o ingresso → "evento cancelado", sem marcar (lado provedor de CF-18);
  - `purchaseTicket` → `pending` → não confirmado; `applyDueGatewayResponses` → `confirmed` → liberada (CF-13);
  - outro dono → `EventNotFoundError`, linha idêntica (CA09);
  - o check-in termina com o evento travado por `withEventLock` em outra transação.
- `tests/integration/checkin.routes.test.ts`: 303 com `?checkin=<resultado>` para o dono; `evento_cancelado`; 404 "Evento não encontrado" para outro organizador e evento inexistente, sem marcar; 403 para participante; 303 `/entrar?next=…` para visitante; `GET`; `Location` relativo com host `0.0.0.0`.
- `tests/integration/dashboard.service.test.ts`: definições de R12 com todos os status (CA06); estornados, recusados e cancelados fora da receita (CA08); evento cancelado zerado com estornos (lado provedor de CF-18); preço mudado por `updateEvent` da F02 entre compras de `purchaseTicket` → 35000 centavos e "R$ 350,00" (CA07, CF-11); dois canais + rajada de 30 e rajada pura em lotação 5 → `confirmed 5`, `available 0` (CF-12); snapshot consistente.
```bash
grep -ohE "purchaseTicket|applyDueGatewayResponses|updateEvent|makeTicket" tests/integration/checkin.service.test.ts tests/integration/dashboard.service.test.ts | sort -u
grep -rnE "INSERT INTO tickets|insert into tickets" tests/unit/checkin-*.test.ts tests/unit/dashboard-*.test.ts tests/integration/checkin.*.test.ts tests/integration/dashboard.*.test.ts; echo "--"
```
Esperado: a primeira busca imprime exatamente as 4 palavras: `applyDueGatewayResponses`, `makeTicket`, `purchaseTicket` e `updateEvent`; a segunda é vazia (ingressos só por `purchaseTicket` ou pela fábrica `makeTicket`).

### Encerramento

**C18. Derrubar e limpar**
```bash
./scripts/down.sh; echo "exit=$?"
docker ps --filter label=com.docker.compose.project=catraca --format '{{.Names}}' | wc -l
curl -s -o /dev/null $WEB/; echo "curl_exit=$?"
./scripts/down.sh --volumes; docker ps --filter label=com.docker.compose.project=catraca -q | wc -l
```
Esperado: `exit=0`; contagem `0`; `curl_exit=7`; contagem final `0`.

## Mapeamento critério → itens

| Critério do PRD | Itens |
|---|---|
| F06-CA01: código inexistente (`ZZZZZZZZ`) ou de outro evento → "Ingresso inválido para este evento" | C04, C07, C10, C11, C12, C17 |
| F06-CA02: `pending` ou `declined` → "Ingresso não confirmado" | C07, C17 |
| F06-CA03: confirmado → "Entrada liberada" na primeira vez e "Ingresso já utilizado" na segunda | C07, C08, C17 |
| F06-CA04: evento cancelado → código válido do evento dá "Evento cancelado"; código de outro evento continua inválido (cancelamento simulado por `UPDATE`) | C12, C17 |
| F06-CA05: duas validações simultâneas do mesmo código confirmado → exatamente uma "Entrada liberada" | C09, C03, C15, C17 |
| F06-CA06: painel com os 6 números conforme as definições; Confirmados inclui check-in (R12, R05) | C04, C05, C06, C07, C08, C13, C14, C17 |
| F06-CA07: 2 confirmados a R$ 100,00 e 1 a R$ 150,00 → Receita R$ 350,00 | C06, C13, C17 |
| F06-CA08: `refunded` em Estornados e fora da Receita; `declined` e `cancelled` em nenhum número (estorno simulado por `UPDATE`) | C06, C12, C13, C17 |
| F06-CA09: check-in e painel de evento de outro organizador inacessíveis; "Evento não encontrado"; validação forjada não marca nada | C11, C17 |
| **CF-10 (F02 → F06)**, verificação completa: check-in e painel aparecem na página de gestão da F02 e respeitam o dono; B não vê o painel de E1; código de ingresso do evento de B no check-in de E1 → "Ingresso inválido para este evento" (R04, R10, R13) | C04 (seções na página da F02), C11 (B: 404 sem painel; forjada sem efeito; código de B inválido em E1; participante e visitante), C12 (código de B em evento cancelado continua inválido), C17 |
| **CF-11 (F02 → F06)**, verificação completa: mudança de preço feita pela rota de edição da F02 aparece na Receita: 2 × R$ 100,00 + 1 × R$ 150,00 confirmados = R$ 350,00 (R03, R12) | C05, C06 (edição pela rota da F02, preços pagos conferidos no banco), C13, C17 (`updateEvent` nos gates) |
| **CF-12 (F03 → F06)**, verificação completa: ingressos dos dois canais (web e partner) entram no painel; rajada de 30 compras em lotação 5 (`scripts/compra.ts rajada`) → Confirmados 5 e Vagas disponíveis 0 em até 10 s (R07, R12) | C14 (rajada pura em E4 e canais mistos em E5, com tempo medido), C05/C06 (web e partner somados), C17 |
| **CF-13 (F03 → F06)**, verificação completa: `pending` → "Ingresso não confirmado"; o mesmo ingresso, depois de `confirmed` pelo worker, → "Entrada liberada" (R08, R10) | C07 (pendente com cartão 0003), C08 (mesmo ingresso confirmado pelo worker real), C17 (`applyDueGatewayResponses` nos gates) |
| CF-18 (F06 → F07), **lado provedor**: com o evento `CANCELLED` e os ingressos `refunded`/`cancelled` (simulados), código do evento → "Evento cancelado" e painel `confirmados=0 pendentes=0 checkins=0 vagas=0 receita=R$ 0,00` com os estornos em Estornados; corrida com a transação de cancelamento resolvida a favor de "Evento cancelado" | C12, C17. Verificação completa (depois do cancelamento real pela F07) no contrato do F07 |

## Formato do relatório de avaliação

O relatório fica em `docs/features/F06-checkin-painel/reports/AAAA-MM-DD-eval-NN.md`. É um arquivo novo a cada avaliação, commitado sozinho e **nunca editado** depois. Ele contém:
- data e hora;
- commit avaliado (hash completo) e branch `feat/F06-checkin-painel`;
- ferramenta e modelo do avaliador;
- local de execução (clone limpo em `/tmp/catraca-f06`);
- os pré-requisitos conferidos (P1 a P5);
- uma tabela com item, veredito e evidência (trecho da saída do comando);
- o veredito final (APROVADO somente se todos os itens C01 a C18 forem aprovados).
