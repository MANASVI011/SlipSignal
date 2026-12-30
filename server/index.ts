import { makeApp } from './app.ts'
import { openStore } from './store.ts'
if (process.env.VERCEL || process.env.SLIPSIGNAL_DATABASE_URL)
  throw Error('The pilot cannot run on a hosted account database. Use the accounts entry point.')
const port = Number(process.env.PORT || 4317),
  host = process.env.HOST || '127.0.0.1',
  key = process.env.DESK_KEY || ''
if (host !== '127.0.0.1' && key.length < 16)
  throw Error('Set DESK_KEY to at least 16 characters before allowing remote access.')
const db = await openStore(process.env.DB_PATH, process.env.DATABASE_URL, process.env.SAMPLES !== 'off')
const server = makeApp(db, key).listen(port, host, () =>
  console.log('SlipSignal on http://' + host + ':' + port),
)
for (const event of ['SIGINT', 'SIGTERM'])
  process.once(event, () =>
    server.close(() => {
      void db.close()
    }),
  )
