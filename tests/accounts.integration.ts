// Only run against an empty disposable local cluster owned by the test runner.
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { Pool, Client } from 'pg'
import { verifyRuntime } from '../database/pool.mjs'
import { makeApp } from '../server/app.ts'
const path=process.env.FIXTURE!
const port=Number(process.env.LOCALPORT)
assert.ok(path && port && path.startsWith('/tmp/ss-test.'))
const owner={host:'127.0.0.1',port,user:'checker',database:'postgres',
  password:readFileSync(path+'/test-password','utf8').trim(),
  ssl:{ca:readFileSync(path+'/dev.crt','utf8'),rejectUnauthorized:true}}
const root=new Client(owner)
await root.connect()
await root.query('CREATE DATABASE slipsignal')
await root.end()
const db=new Client({...owner,database:'slipsignal'})
await db.connect()
await db.query(readFileSync('database/runtime.sql','utf8'))
const migration=readFileSync('database/accounts.sql','utf8')
await db.query(migration)
await assert.rejects(db.query(migration),/Login exists/)
const webpass=randomBytes(24).toString('hex')
await db.query("ALTER ROLE slipsignal_web PASSWORD '"+webpass+"'")
const dbPool=new Pool({...owner,database:'slipsignal',user:'slipsignal_web',password:webpass,onConnect:verifyRuntime,max:3})
const web=makeApp(null,'',false,{secure:false,database:()=>dbPool}).listen(0,'127.0.0.1')
await once(web,'listening')
const address=web.address()
assert.ok(address && typeof address==='object')
const site='http://127.0.0.1:'+address.port
const req=async(path:string, data?:object,cookie='',pin='',status=200,origin=site)=>{
  const r=await fetch(site+'/api/'+path,{method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,
    headers:{cookie,origin,'X-Slip-Client':'desk','X-Slip-Session':pin,'Content-Type':'application/json'}})
  const json=await r.json()
  assert.equal(r.status,status,path+': '+(json?.error||'Unexpected status'))
  assert.match(r.headers.get('cache-control')||'',/no-store/)
  const header=r.headers.get('set-cookie')||''
  return {json,cookie:header.split(';')[0],pin:json.user?.desk||'',header}
}
try{
  const input={id:'SS-42',name:'Test',item:'Jacket',base:'JACK',bin:'G-47',size:'L'}
  const a={email:'desk-a@example.invalid',shop:'Parcel One',password:randomBytes(30).toString('base64url')}
  const b={email:'desk-b@example.invalid',shop:'Parcel Two',password:randomBytes(30).toString('base64url')}
  assert.equal((await req('health')).json.status,'ok')
  await req('orders',undefined,'','',401)
  await req('new',input,'','',401)
  await req('signup',{...a,password:'short'},'','',400)
  await req('signup',a,'','',403,'https://other.invalid')
  const original=await req('signup',a,'','',201)
  assert.ok(original.cookie)
  assert.match(original.header,/HttpOnly/i)
  assert.match(original.header,/SameSite=Strict/i)
  const one=await req('signup',b,'','',201)
  await req('signup',{...a,email:a.email.toUpperCase()},'','',409)
  assert.equal((await req('session',undefined,original.cookie)).json.user.shop,a.shop)
  await req('new',input,one.cookie,original.pin,401)
  const made=await req('new',input,original.cookie,original.pin,201)
  assert.equal(made.json.orders.length,1)
  assert.deepEqual((await req('orders',undefined,one.cookie,one.pin)).json.orders,[])
  await req('update',{id:input.id,version:1,action:{type:'beginEntry'}},one.cookie,one.pin,409)
  const next=await req('new',{...input,name:'Second'},one.cookie,one.pin,201)
  assert.equal(next.json.orders[0].name,'Second')
  assert.equal((await req('orders',undefined,original.cookie,original.pin)).json.orders[0].name,'Test')
  const checks=await db.query('SELECT verifier FROM slipsignal.accounts')
  assert.ok(checks.rows.length===2 && checks.rows.every(r=>r.verifier.startsWith('s1:')&&!r.verifier.includes(a.password)&&!r.verifier.includes(b.password)))
  assert.equal((await dbPool.query('SELECT * FROM slipsignal.desks')).rows.length,0)
  await assert.rejects(dbPool.query('CREATE TABLE slipsignal.fail_if_created(id integer)'))
  const query={id:input.id,version:1,action:{type:'beginEntry'}}
  const result=await Promise.all([200,409].map(()=>fetch(site+'/api/update',{method:'POST',headers:{'x-slip-client':'desk','x-slip-session':original.pin,cookie:original.cookie,'content-type':'application/json'},body:JSON.stringify(query)})))
  assert.deepEqual(result.map(r=>r.status).sort(),[200,409])
  assert.equal((await req('orders',undefined,one.cookie,one.pin)).json.orders[0].version,1)
  await req('logout',{},original.cookie)
  await req('orders',undefined,original.cookie,original.pin,401)
  await req('login',{email:a.email,password:'wrong'},'','',401)
  const logged=await req('login',{email:a.email.toUpperCase(),password:a.password})
  assert.notEqual(original.cookie,logged.cookie)
  assert.equal((await req('orders',undefined,logged.cookie,logged.pin)).json.orders[0].version,2)
  await db.query("UPDATE slipsignal.sessions SET expires_at=now()-interval '30 seconds'")
  await req('orders',undefined,logged.cookie,logged.pin,401)
  console.log('PASS: DB permissions + new account + sign in + duplicate + invalid input + two shops + stale tab + one edit + logout + expiry')
  if(process.env.ACCOUNT_BROWSER==='yes'){
    const cp=await import('node:child_process')
    await new Promise<void>((ok,fail)=>{
      const proc=cp.spawn('python3',['tests/accounts.py',site],{stdio:'inherit'})
      proc.on('exit',code=>code===0?ok():fail(Error('Account browser check failed')))
    })
  }
} finally{
  web.closeAllConnections()
  web.close()
  await dbPool.end()
  await db.end()
}
