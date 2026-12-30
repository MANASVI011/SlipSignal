import { DatabaseSync } from 'node:sqlite'
import { Pool } from 'pg'
import { seed } from '../src/domain.ts'
import type { Order } from '../src/domain.ts'

export type Store = {
  read: () => Promise<Order[]>
  write: (fn: (orders: Order[]) => Order[]) => Promise<Order[]>
  close: () => Promise<void>
}
// Single-shop pilot: one serialized snapshot. Transactions are short; no model calls inside.
export async function openStore(
  path = 'slipsignal.sqlite',
  url?: string,
  samples = true,
): Promise<Store> {
  const initial = JSON.stringify(samples ? seed() : [])
  const schema =
    'CREATE TABLE IF NOT EXISTS dispatch_desk (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)'
  if (!url) {
    const db = new DatabaseSync(path)
    db.exec('PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL;' + schema)
    db.prepare('INSERT OR IGNORE INTO dispatch_desk VALUES(1,?)').run(initial)
    const snapshot = () =>
      JSON.parse(
        db.prepare('SELECT payload FROM dispatch_desk WHERE id=1').get()!.payload as string,
      ) as Order[]
    return {
      read: async () => snapshot(),
      write: async (fn) => {
        db.exec('BEGIN IMMEDIATE')
        try {
          const orders = fn(snapshot())
          db.prepare('UPDATE dispatch_desk SET payload=? WHERE id=1').run(JSON.stringify(orders))
          db.exec('COMMIT')
          return orders
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
      },
      close: async () => db.close(),
    }
  }
  const pool = new Pool({ connectionString: url, max: 4 })
  await pool.query(schema)
  await pool.query('INSERT INTO dispatch_desk VALUES(1,$1) ON CONFLICT (id) DO NOTHING', [initial])
  return {
    read: async () =>
      JSON.parse((await pool.query('SELECT payload FROM dispatch_desk WHERE id=1')).rows[0].payload),
    write: async (fn) => {
      const conn = await pool.connect()
      try {
        await conn.query('BEGIN')
        const orders = fn(
          JSON.parse(
            (await conn.query('SELECT payload FROM dispatch_desk WHERE id=1 FOR UPDATE')).rows[0]
              .payload,
          ),
        )
        await conn.query('UPDATE dispatch_desk SET payload=$1 WHERE id=1', [JSON.stringify(orders)])
        await conn.query('COMMIT')
        return orders
      } catch (e) {
        await conn.query('ROLLBACK')
        throw e
      } finally {
        conn.release()
      }
    },
    close: () => pool.end(),
  }
}
