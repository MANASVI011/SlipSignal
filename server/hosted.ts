import type { Pool } from 'pg'
import { serverPool } from '../database/pool.mjs'
import { makeApp } from './app.ts'
let active: Pool | undefined
export function online() {
  return makeApp(null, '', false, {
    secure: true,
    vercel: true,
    database: () => {
      if (active) return active
      if (!process.env.SLIPSIGNAL_DATABASE_URL) throw Error('No restricted application database.')
      active=serverPool(process.env.SLIPSIGNAL_DATABASE_URL)
      active.on('error',()=>console.warn('Closed an idle database connection.'))
      return active
    },
  })
}
