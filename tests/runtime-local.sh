#!/usr/bin/env bash
# From the repository root: bash tests/runtime-local.sh
# Requires Node 24, npm ci in database/, PostgreSQL 16+ tools, Python 3 and OpenSSL.
# No shared service: private temporary cluster, TLS, no listening interfaces beyond loopback.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(id -u)" = 0 ]]; then echo 'Run this fixture as a regular local user.' >&2; exit 2; fi
for f in openssl python3 node initdb pg_ctl; do command -v "$f" >/dev/null || exit 2; done
unset PGHOST PGPORT PGUSER PGSERVICE PGSERVICEFILE PGPASSWORD PGDATABASE PGOPTIONS PGSSLMODE PGSSLKEY PGSSLCERT PGSSLROOTCERT PGPASSFILE DATABASE_URL NEON_SETUP_URL NODE_OPTIONS
umask 077;export LC_ALL=C
TEMP=$(mktemp -d /tmp/ss-test.XXXXXX)
finish() {
  if [[ -e "$TEMP/storage/postmaster.pid" ]]; then
    pg_ctl -D "$TEMP/storage" -m fast -w stop >/dev/null || return 1
  fi
  rm -rf -- "$TEMP"
}
trap finish EXIT
# Disposable, synthetic local fixture on loopback only.
port=$(python3 -c 'import socket; c=socket.socket(); c.bind(("127.0.0.1",0));print(c.getsockname()[1]);c.close()')
node -e "console.log(require('node:crypto').randomUUID())" >"$TEMP/test-password"
openssl req -x509 -newkey rsa:2048 -sha256 -days 1 -nodes -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" -keyout "$TEMP/dev.key" -out "$TEMP/dev.crt" > /dev/null 2>&1
initdb --no-locale -D "$TEMP/storage" -U checker -E UTF8 -A scram-sha-256 --pwfile="$TEMP/test-password" >/dev/null
pg_ctl -D "$TEMP/storage" -o "-h 127.0.0.1 -p $port -k '' -c ssl=on -c ssl_cert_file=$TEMP/dev.crt -c ssl_key_file=$TEMP/dev.key" -l "$TEMP/start.log" -w start >/dev/null || { tail -3 "$TEMP/start.log"; exit 1;}
export FIXTURE="$TEMP" LOCALPORT="$port"
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {Client,Pool}=createRequire(new URL('./database/package.json',import.meta.url))('pg')
const temp=process.env.FIXTURE
const fixture={user:'checker',database:'postgres',password:readFileSync(temp+'/test-password','utf8').trim(),host:'127.0.0.1',port:Number(process.env.LOCALPORT),connectionTimeoutMillis:8000,ssl:{rejectUnauthorized:true,ca:readFileSync(temp+'/dev.crt')}}

import {verifyRuntime} from './database/runtime.mjs'
import {serverPool} from './database/pool.mjs'
import {randomUUID} from 'node:crypto'
const a=new Client(fixture)
await a.connect()
assert.ok(Number((await a.query('SHOW server_version_num')).rows[0].server_version_num)>=160000,'Use PostgreSQL 16 or newer')
await a.query('CREATE DATABASE slipsignal')
const op=new Client({...fixture,database:'slipsignal'})
await op.connect()
await op.query(readFileSync('database/runtime.sql','utf8'))
const secret=randomUUID()
await op.query(`CREATE ROLE parcel_fixture LOGIN PASSWORD '${secret}'`)
await op.query('GRANT slipsignal_runtime TO parcel_fixture')
const svc={...fixture,database:'slipsignal',user:'parcel_fixture',password:secret}
const client=new Client(svc)
await client.connect()
const check=async(expected,name)=>{
 if(expected) await verifyRuntime(client)
 else await assert.rejects(verifyRuntime(client),/dedicated/)
 console.log(expected?'ACCEPT':'REJECT',name)
}
try{
 await op.query('CREATE SCHEMA fixture_schema')
 await check(true,'clean service')
 for (const [enable,undo,label] of [
  ['REVOKE USAGE ON SCHEMA slipsignal FROM slipsignal_runtime','GRANT USAGE ON SCHEMA slipsignal TO slipsignal_runtime','missing usage grant'],
  ['GRANT CREATE ON SCHEMA fixture_schema TO parcel_fixture','REVOKE CREATE ON SCHEMA fixture_schema FROM parcel_fixture','other writable schema'],
  ['GRANT USAGE ON SCHEMA slipsignal TO PUBLIC','REVOKE USAGE ON SCHEMA slipsignal FROM PUBLIC','private schema accidentally shared'],
  ['ALTER ROLE slipsignal_runtime LOGIN','ALTER ROLE slipsignal_runtime NOLOGIN','permission group became login'],
  ['ALTER ROLE slipsignal_runtime CREATEDB','ALTER ROLE slipsignal_runtime NOCREATEDB','administrative group flag'],
  ['GRANT CREATE ON SCHEMA slipsignal TO parcel_fixture','REVOKE CREATE ON SCHEMA slipsignal FROM parcel_fixture','schema creation by service user'],
  ['GRANT CREATE ON DATABASE slipsignal TO parcel_fixture','REVOKE CREATE ON DATABASE slipsignal FROM parcel_fixture','database creation grant'],
  ['GRANT CREATE ON SCHEMA public TO parcel_fixture','REVOKE CREATE ON SCHEMA public FROM parcel_fixture','public schema creation grant'],
 ]) {
    await op.query(enable)
    try{await check(false,label)}finally{await op.query(undo)}
 }
 await check(true,'after cleanup')
 // Create *another* connection once permissions have drifted. No external URL.
 const endpoint=new URL('postgresql://ep-unit.example.neon.tech/slipsignal?sslmode=require')
 endpoint.username='fixture';endpoint.password='synthetic'
 const probePool=serverPool(endpoint.href)
 // Use the production hook with a throw-away loopback transport. Never connect the URL above.
 const testPool=new Pool({...svc, onConnect:probePool.options.onConnect,max:2})
 await probePool.end()
 try{
    const first=await testPool.connect()
    try{
      await op.query('GRANT CREATE ON SCHEMA slipsignal TO parcel_fixture')
      try{
       await assert.rejects(async()=>{
         const second=await testPool.connect()
         second.release(true)
       },/dedicated/)
       console.log('REJECT second physical connection with excess privileges')
      }
      finally{await op.query('REVOKE CREATE ON SCHEMA slipsignal FROM parcel_fixture')}
      assert.equal((await testPool.query('SELECT 1 AS ok')).rows[0].ok,1)
      console.log('ACCEPT replacement after grants corrected')
    }finally{first.release()}
 }finally{await testPool.end()}
}finally{await client.end();await op.end();await a.end()}

JS
