import test from 'node:test'
import assert from 'node:assert/strict'
import {verifyRuntime,openServerPool} from '../database/runtime.mjs'

const pass={target:true,limited:true,dedicated:true,access:true,group_ok:true,private_schema:true}
function fixture(rows,authorized=true) {
  const log=[]
  return {log,connection:{stream:{encrypted:true,authorized}},
    async query(sql){log.push(sql);return {rows}}}
}
test('Service verification reads permission metadata only; every condition must pass',async()=>{
  const app=fixture([pass])
  await verifyRuntime(app)
  assert.equal(app.log.length,1)
  assert.match(app.log[0],/pg_has_role/)
  assert.doesNotMatch(app.log[0],/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE ROLE|orders|staff)\b/i)
  for(const flag of Object.keys(pass)){
    for(const value of [false,null,undefined,'t'])
      await assert.rejects(verifyRuntime(fixture([{...pass,[flag]:value}])),/dedicated/)
  }
  for(const rows of [[],[pass,pass]]) await assert.rejects(verifyRuntime(fixture(rows)))
})
test('Unverified TLS, a blank URL and a different database fail before any query', async()=>{
  const bad=fixture([pass],false)
  await assert.rejects(verifyRuntime(bad))
  assert.deepEqual(bad.log,[])
  const other=new URL('postgresql://ep-test.example.neon.tech/other?sslmode=require')
  other.username='fixture';other.password='example'
  for (const url of ['', other.href]) {
    await assert.rejects(openServerPool(url),e=>!e.message.includes('example'))
  }
})

test('Every physical connection uses the same read-only check, not just the startup probe',async()=>{
  const {serverPool}=await import('../database/pool.mjs')
  const endpoint=new URL('postgresql://ep-test.example.neon.tech/slipsignal?sslmode=require')
  endpoint.username='fixture'; endpoint.password='example'
  const pool=serverPool(endpoint.href)
  try {
    const gate=pool.options.onConnect
    assert.equal(gate,verifyRuntime)
    const first=fixture([pass])
    await gate(first)
    assert.equal(first.log.length,1)
    await assert.rejects(gate(fixture([{...pass,limited:false}])),/dedicated/)
    await assert.rejects(gate(fixture([pass],false)))
  } finally { await pool.end() }
})

test('Verify the private schema, group flags and alternate writable schemas too',async()=>{
  const probe=fixture([pass])
  await verifyRuntime(probe)
  for (const rule of [/aclexplode/,/grantee\s*=\s*0/,/g\.rolcanlogin/,/pg_auth_members/,/other_schema\.oid/])
    assert.match(probe.log[0],rule)
})
