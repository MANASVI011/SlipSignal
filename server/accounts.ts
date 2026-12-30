import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Pool, PoolClient, QueryResultRow } from 'pg'
import type { Express, Request, Response } from 'express'
import { z } from 'zod'
import { Conflict } from '../src/domain.ts'
import type { Order } from '../src/domain.ts'
import type { Store } from './store.ts'

// Injected only by server code. Never accept a desk ID from a query string or body.
export type Accounts = { database: () => Pool; secure: boolean; vercel?: boolean }
type User = { id:string; shop:string; email:string }
const hash=(value:string)=>createHash('sha256').update(value).digest('hex')
const token=()=>randomBytes(32).toString('hex')
const login=z.object({email:z.string().trim().max(254).email().toLowerCase(),password:z.string().min(1).max(128)}).strict()
const register=login.extend({
  shop:z.string().trim().min(1).max(70).regex(/^[^\x00-\x1f\x7f]+$/),
  password:z.string().min(15).max(128)
})
const missingSalt=randomBytes(16).toString('hex')
let inFlight=0
async function derive(value:string,salt:string) {
  if (inFlight>=4) throw new Busy()
  inFlight++
  try {
    return await new Promise<Buffer>((resolve,reject)=>
      scrypt(value,Buffer.from(salt,'hex'),64,{N:32768,r:8,p:3,maxmem:64*1024*1024},
        (err,key)=>err?reject(err):resolve(key)))
  } finally {inFlight--}
}
class Busy extends Error {}
async function inTransaction<T>(pool:Pool,work:(c:PoolClient)=>Promise<T>):Promise<T>{
  const c=await pool.connect()
  let broken=false
  try {
    await c.query('BEGIN')
    const result=await work(c)
    await c.query('COMMIT')
    return result
  } catch(e){
    try {await c.query('ROLLBACK')} catch {broken=true}
    throw e
  } finally { c.release(broken) }
}
function scoped(pool:Pool,id:string):Store {
  const access=(fn?:(orders:Order[])=>Order[])=>inTransaction(pool,async c=>{
    // SET LOCAL only: a pooled connection cannot retain another shop's context.
    await c.query("SELECT set_config('slipsignal.shop_id',$1,true)",[id])
    const q=await c.query("SELECT orders FROM slipsignal.desks WHERE owner_id=$1"+(fn?" FOR UPDATE":""),[id])
    if(q.rowCount!==1 || !Array.isArray(q.rows[0].orders)) throw Error("Missing desk")
    const orders:Order[]=q.rows[0].orders
    if(!fn) return orders
    const rows=fn(orders)
    const payload=JSON.stringify(rows)
    if(rows.length>500 || Buffer.byteLength(payload)>1_500_000)
      throw new Conflict('This pilot workspace is full. Contact the owner before adding orders.')
    const written=await c.query("UPDATE slipsignal.desks SET orders=$2::jsonb,changed_at=now() WHERE owner_id=$1",[id,payload])
    if(written.rowCount!==1) throw Error("Write failed")
    return rows
  })
  return {read:()=>access(),write:fn=>access(fn),close:async()=>{}}
}
async function ticket(pool:Pool,key:string,limit:number) {
  const r=await pool.query(`INSERT INTO slipsignal.throttle AS t(bucket,attempts,until_at) VALUES($1,1,now()+interval '10 minutes')
    ON CONFLICT(bucket) DO UPDATE SET
      attempts=CASE WHEN t.until_at<=now() THEN 1 ELSE t.attempts+1 END,
      until_at=CASE WHEN t.until_at<=now() THEN EXCLUDED.until_at ELSE t.until_at END
    WHERE t.until_at<=now() OR t.attempts<$2 RETURNING attempts`,[hash(key),limit])
  return r.rowCount===1
}
async function clean(pool:Pool){
  await pool.query('DELETE FROM slipsignal.throttle WHERE bucket IN (SELECT bucket FROM slipsignal.throttle WHERE until_at<=now() LIMIT 250)')
  await pool.query('DELETE FROM slipsignal.sessions WHERE digest IN (SELECT digest FROM slipsignal.sessions WHERE expires_at<=now() LIMIT 250)')
}
export function withAccounts(app:Express, cfg:Accounts){
  const cookie = cfg.secure ? '__Host-slip_session' : 'test_slip_session'
  const options={path:'/',httpOnly:true,sameSite:'strict' as const,secure:cfg.secure}
  function key(req:Request) {
    const pair=(req.get('Cookie')||'').split(';').map(x=>x.trim()).find(v=>v.startsWith(cookie+'='))
    const v=pair?.slice(cookie.length+1) || ''
    return /^[a-f0-9]{64}$/.test(v)?hash(v):''
  }
  const identity=(u:User,k:string)=>({shop:u.shop,email:u.email,desk:hash('desk:'+k).slice(0,32)})
  const fail=(res:Response)=>res.status(503).json({error:'Account service unavailable. Please try again shortly.'})
  app.get('/api/health',async(_req,res)=>{
    try {
      const result=await cfg.database().query(`SELECT current_database()='slipsignal' AND current_user='slipsignal_web'
        AND has_table_privilege(current_user,'slipsignal.accounts','INSERT')
        AND has_table_privilege(current_user,'slipsignal.sessions','DELETE')
        AND has_table_privilege(current_user,'slipsignal.throttle','UPDATE')
        AND row_security_active('slipsignal.desks') AS ready`)
      if(!result.rows[0].ready) return void fail(res)
      res.json({status:'ok',accounts:true,revision:process.env.VERCEL_GIT_COMMIT_SHA?.slice(0,8) || 'local'})
    } catch {fail(res)}
  })
  app.use('/api',(req,res,next)=>{
    const origin=req.get('Origin')
    if((req.get('Sec-Fetch-Site') && !['same-origin','none'].includes(req.get('Sec-Fetch-Site')!)) ||
        (req.method!=='GET' && origin && origin!==((cfg.secure?'https://':'http://')+req.get('host')))){
      res.status(403).json({error:'Use this desk directly.'});return
    }
    next()
  })
  const enter=(signup:boolean)=>async(req:Request,res:Response)=>{
    try {
      const data=signup?register.parse(req.body):login.parse(req.body)
      if('shop' in data && data.password.trim().length<15){
        res.status(400).json({error:'Use a password with at least 15 characters.'});return
      }
      const pool=cfg.database()
      const ip=cfg.vercel ? req.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() : req.socket.remoteAddress
      if(!await ticket(pool,'ip:'+(ip||'unknown'),36) || !await ticket(pool,'address:'+data.email,12)) throw new Busy()
      await clean(pool)
      let existing:QueryResultRow | undefined
      if(!signup) existing=(await pool.query('SELECT id,shop,email,verifier FROM slipsignal.accounts WHERE email=$1',[data.email])).rows[0]
      const salt=signup ? randomBytes(16).toString('hex') : existing?.verifier.split(':')[1] || missingSalt
      const derived=await derive(data.password,salt)
      if(!signup && (!existing || !timingSafeEqual(derived,Buffer.from(existing.verifier.split(':')[2],'hex')))){
        res.status(401).json({error:'Email or password is incorrect.'});return
      }
      const secret=token(), digest=hash(secret), old=key(req)
      const user=await inTransaction(pool,async c=>{
        let u=existing
        if('shop' in data){
          const r=await c.query(`INSERT INTO slipsignal.accounts(shop,email,verifier)
            VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING RETURNING id,email,shop`,
            [data.shop,data.email,'s1:'+salt+':'+derived.toString('hex')])
          if(!r.rowCount)return null
          u=r.rows[0]
          await c.query("SELECT set_config('slipsignal.shop_id',$1,true)",[u!.id])
          await c.query("INSERT INTO slipsignal.desks(owner_id) VALUES ($1)",[u!.id])
        }
        if(!u) throw Error('No user')
        if(old) await c.query("DELETE FROM slipsignal.sessions WHERE digest=$1",[old])
        await c.query("INSERT INTO slipsignal.sessions(digest,owner_id,expires_at) VALUES($1,$2,now()+interval '7 days')",[digest,u.id])
        return identity(u as User,digest)
      })
      if(!user){res.status(409).json({error:'Could not create this account. Try signing in instead.'});return}
      res.cookie(cookie,secret,{...options,maxAge:7*24*60*60*1000})
      res.status(signup?201:200).json({user})
    } catch(err) {
      if(err instanceof z.ZodError)res.status(400).json({error:'Check your email, shop name and password.'})
      else if(err instanceof Busy)res.status(429).json({error:'Too many attempts. Please try again in 10 minutes.'})
      else fail(res)
    }
  }
  app.post('/api/signup',enter(true))
  app.post('/api/login',enter(false))
  app.post('/api/logout',async(req,res)=>{
    const digest=key(req)
    if(digest)await cfg.database().query('DELETE FROM slipsignal.sessions WHERE digest=$1',[digest])
    res.clearCookie(cookie,options)
    res.json({user:null})
  })
  app.use('/api',async(req,res,next)=>{
    const digest=key(req)
    const session=req.path==='/session' && req.method==='GET'
    const deny=()=>session?res.json({user:null}):res.status(401).json({error:'Sign in again.'})
    if(!digest){deny();return}
    const pool=cfg.database()
    const {rows}=await pool.query(`SELECT a.id,a.shop,a.email FROM slipsignal.sessions AS s
      JOIN slipsignal.accounts AS a ON a.id=s.owner_id WHERE s.digest=$1 AND s.expires_at>now()`,[digest])
    if(!rows[0]){deny();return}
    const current=identity(rows[0],digest)
    if(session){res.json({user:current});return}
    if(req.get('x-slip-session')!==current.desk){deny();return}
    res.locals.store=scoped(pool,rows[0].id)
    next()
  })
}
