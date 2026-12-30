import test from 'node:test'
import assert from 'node:assert/strict'
import {neonSettings,checkConnection} from '../scripts/check-neon.mjs'
const url='postgresql://fiction:only%40fixture@ep-unit-pooler.eu.example.neon.tech/example?sslmode=require&channel_binding=require'
test('Neon pooled and direct URLs require certificate checks; no arbitrary driver settings',()=>{
  for(const s of [url,url.replace('-pooler','').replace('mode=require','mode=verify-full')]){
    const cfg=neonSettings(s)
    assert.equal(cfg.ssl.rejectUnauthorized,true)
    assert.equal(cfg.enableChannelBinding,true)
    assert.equal(cfg.password,'only@fixture')
    assert.equal(cfg.database,'example')
    assert.equal(cfg.connectionString,undefined)
  }
})
test('Reject missing settings, wrong domains, disabled TLS and duplicate or unsafe options',()=>{
  for(const value of [undefined,'',url.split('?')[0],url.replace('neon.tech','neon.tech.example.org'),url.replace('require','disable'),url.replace('fiction:only%40fixture','fiction'),url+'&sslmode=require',url+'&host=elsewhere',url+'&sslcert=something',url.replace('postgresql:','http:'),url+'#x',url.replace('example?', 'example%00?')]){
    assert.throws(()=>neonSettings(value), /server-side DATABASE_URL/)
  }
})
function stub(rows,fail=false){
  const log=[]
  return {log,connection:{stream:{encrypted:true,authorized:rows[0]?.tls!==false}},async connect(){log.push('connect')},async query(text){log.push(text);if(fail)throw Error('mock failure');return {rows}},async end(){log.push('closed')}}
}
test('Read-only check does not query orders and always disconnects', async()=>{
  const good=stub([{ok:1,ro:'on',tls:true}])
  assert.match(await checkConnection(good),/passed/)
  assert.deepEqual(good.log.slice(0,2),['connect','BEGIN READ ONLY'])
  assert.match(good.log[2],/^SELECT 1 AS ok/)
  assert.doesNotMatch(good.log[2],/INSERT|UPDATE|DELETE|ALTER|CREATE|orders|dispatch_desk/i)
  assert.deepEqual(good.log.slice(-2),['ROLLBACK','closed'])
  for(const bad of [stub([]),stub([{ok:1,ro:'on',tls:false}]),stub([{ok:1,ro:'off',tls:true}]),stub([],true)]){
    await assert.rejects(checkConnection(bad))
    assert.equal(bad.log.at(-1),'closed')
  }
})
