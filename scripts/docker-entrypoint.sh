#!/bin/sh
# Entrypoint do app: aplica migrações, roda a seed (idempotente) e inicia o servidor de produção.
set -e

echo "==> Aplicando migrações"
npx prisma migrate deploy

echo "==> Rodando a seed"
npx prisma db seed

echo "==> Iniciando o Catraca em http://0.0.0.0:3000"
exec ./node_modules/.bin/next start -H 0.0.0.0 -p 3000
