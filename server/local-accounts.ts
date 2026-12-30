// Local development only. Hosted builds use api/[action].ts, never this entry.
import { makeApp } from './app.ts'
import { serverPool } from '../database/pool.mjs'
const db=serverPool(process.env.SLIPSIGNAL_DATABASE_URL || '')
const app=makeApp(null,'',false,{secure:false,database:()=>db})
app.listen(Number(process.env.PORT||4317),'127.0.0.1',()=>console.log('Account desk ready on loopback.'))
