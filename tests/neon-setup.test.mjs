import test from 'node:test'
import assert from 'node:assert/strict'
import {setupSettings,ensureDatabase,roundTrip} from '../database/setup.mjs'
import {serverPool} from '../database/pool.mjs'
const host = 'ep-fixture.eu.example.neon.tech'
const url = 'postgresql://fixture:fake@'+host+'/neondb?sslmode=verify-full'
const unit = {owned:true,available:true}

test('Setup only accepts a direct, separately confirmed neondb endpoint',()=>{
  const cfg = setupSettings(url,host)
  assert.equal(cfg.database,'neondb')
  assert.equal(cfg.ssl.rejectUnauthorized,true)
  const pooled=host.replace('fixture','fixture-pooler')
  for(const pair of [[undefined,host],[url,'other'],[url.replace(host,pooled),pooled],
    [url.replace('neondb','slipsignal'),host],[url.replace('verify-full','disable'),host]]) {
    assert.throws(()=>setupSettings(...pair))
  }
})
test('Runtime pool only accepts the app database, not the operator database',async()=>{
  assert.throws(()=>serverPool(url))
  const pool=serverPool(url.replace('neondb','slipsignal'))
  assert.equal(pool.options.database,'slipsignal')
  assert.equal(pool.options.ssl.rejectUnauthorized,true)
  assert.equal(pool.options.max,4)
  await pool.end()
})
function fixture({db='neondb',ro='off',tls=true,before=[],after=[unit],fail,collision=false}={}) {
  const log=[]
  let created=false
  return {log,connection:{stream:{encrypted:tls,authorized:tls}},
    async connect(){log.push('connect')},
    async query(sql,params){
      log.push(sql)
      if (fail && sql.startsWith(fail)) throw Error('simulated connection error')
      if (sql.includes('FROM pg_catalog.pg_database')) {
        assert.deepEqual(params,['slipsignal'])
        return {rows:created?after:before}
      }
      if (sql==='CREATE DATABASE slipsignal'){
        created=true
        if (collision) throw Object.assign(Error('duplicate'),{code:'42P04'})
        return {rows:[]}
      }
      if (sql.startsWith('UPDATE pg_temp.')) return {rowCount:1,rows:[{revision:2}]}
      return {rows:[{db,ro}]}
    },async end(){log.push('close')}
  }
}
test('Bootstrap creates only the fixed database, rechecks ownership and never resets an existing one',async()=>{
  for (const [options,expected,creates] of [[{},'created',1],[{before:[unit]},'existing',0],[{collision:true},'existing',1]]) {
    const f=fixture(options)
    assert.equal(await ensureDatabase(f),expected)
    assert.equal(f.log.filter(x=>x==='CREATE DATABASE slipsignal').length,creates)
    assert.ok(f.log.every(q=>!/DROP|DELETE|GRANT|ALTER|TRUNCATE|BEGIN|UPDATE|INSERT/i.test(q)))
    assert.equal(f.log.at(-1),'close')
  }
})
test('Wrong owner, disabled database, different database, plaintext and read-only endpoints cannot provision',async()=>{
  for (const opts of [{before:[{...unit,owned:false}]},{before:[{...unit,available:false}]},{db:'another'},{ro:'on'},{tls:false}]) {
    const f=fixture(opts)
    await assert.rejects(ensureDatabase(f))
    assert.equal(f.log.includes('CREATE DATABASE slipsignal'),false)
    assert.equal(f.log.at(-1),'close')
  }
  await assert.rejects(ensureDatabase(fixture({collision:true,after:[{...unit,owned:false}]})))
})
test('Round trip rolls back on success and failure and refuses a wrong target',async()=>{
  for (const options of [{},{fail:'INSERT'},{fail:'CREATE TEMP'},{db:'other'}]){
    const f=fixture({db:'slipsignal',...options})
    if (options.fail || options.db) await assert.rejects(roundTrip(f))
    else await roundTrip(f)
    assert.deepEqual(f.log.slice(-2),['ROLLBACK','close'])
    assert.ok(!f.log.includes('COMMIT'))
    assert.ok(!f.log.some(q=>/dispatch_desk|orders|staff|customers/i.test(q)))
    if (options.db) assert.ok(!f.log.some(q=>q.startsWith('CREATE')))
  }
})

test('Verify a dashboard-created slipsignal directly; never recreate it or switch branches', () => {
  const direct=url.replace('neondb','slipsignal')
  assert.equal(setupSettings(direct,host,'--verify').database,'slipsignal')
  assert.equal(setupSettings(url,host,'--verify').database,'neondb')
  assert.throws(()=>setupSettings(direct,host,'--create'))
  assert.throws(()=>setupSettings(direct,host,'--reset'))
  assert.throws(()=>setupSettings(direct,'ep-other.eu.example.neon.tech','--verify'))
  assert.throws(()=>setupSettings(direct.replace('slipsignal','unrelated'),host,'--verify'))
  const pooled=host.replace('fixture','fixture-pooler')
  assert.throws(()=>setupSettings(direct.replace(host,pooled),pooled,'--verify'))
})
