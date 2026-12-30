#!/usr/bin/env bash
bin=${PG_BINDIR:-$(pg_config --bindir)}
set -euo pipefail
umask 077;export LC_ALL=C
TEMP=$(mktemp -d /tmp/ss-test.XXXXXX)
finish() { if [ -e "$TEMP/storage/postmaster.pid" ];then "$bin/pg_ctl" -D "$TEMP/storage" -w stop >/dev/null;fi;rm -rf -- "$TEMP"; }
trap finish EXIT
# Disposable, synthetic local fixture on loopback only.
port=$(python3 -c 'import socket; c=socket.socket(); c.bind(("127.0.0.1",0));print(c.getsockname()[1]);c.close()')
node -e "console.log(require('node:crypto').randomUUID())" >"$TEMP/test-password"
openssl req -x509 -newkey rsa:2048 -sha256 -days 1 -nodes -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" -keyout "$TEMP/dev.key" -out "$TEMP/dev.crt" > /dev/null 2>&1
"$bin/initdb" --no-locale -D "$TEMP/storage" -U checker -E UTF8 -A scram-sha-256 --pwfile="$TEMP/test-password" >/dev/null
"$bin/pg_ctl" -D "$TEMP/storage" -o "-h 127.0.0.1 -p $port -k '' -c ssl=on -c ssl_cert_file=$TEMP/dev.crt -c ssl_key_file=$TEMP/dev.key" -l "$TEMP/start.log" -w start >/dev/null || { tail -3 "$TEMP/start.log"; exit 1;}
export FIXTURE="$TEMP" LOCALPORT="$port"
node tests/accounts.integration.ts
