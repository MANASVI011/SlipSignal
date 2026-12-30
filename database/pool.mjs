// Server-side only. Staff authorization is a separate application check.
import {Pool} from 'pg'
import {neonSettings} from '../scripts/check-neon.mjs'

export function serverPool(url = process.env.DATABASE_URL) {
  const cfg = neonSettings(url)
  if (cfg.database !== 'slipsignal' || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    throw new Error('A verified app connection to slipsignal is required.')
  return new Pool({...cfg, application_name:'slipsignal-server', max:4, idleTimeoutMillis:15000})
}
