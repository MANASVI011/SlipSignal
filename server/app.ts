import express from 'express'
import { z } from 'zod'
import { Conflict, create, createSchema, actionSchema, transition } from '../src/domain.ts'
import type { Store } from './store.ts'
import { analyze } from './model.ts'

const ref = z.object({ id: z.string().min(1).max(18), version: z.number().int().positive() })
export function makeApp(store: Store, key = '', ai = Boolean(process.env.OPENAI_API_KEY)) {
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    })
    next()
  })
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (!key && !['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)) {
      res.status(403).json({ error: 'Set a server access code for non-local access.' })
      return
    }
    if (key && req.get('authorization') !== 'Bearer ' + key) {
      res.status(401).json({ error: 'Enter the store access code.' })
      return
    }
    if (req.method !== 'GET' && (!req.is('application/json') || req.get('x-slip-client') !== 'desk')) {
      res.status(415).json({ error: 'Expected a desk JSON request.' })
      return
    }
    next()
  })
  app.use(express.json({ limit: '24kb' }))
  app.get('/api/orders', async (_req, res) => {
    res.json({ orders: await store.read(), ai })
  })
  app.post('/api/new', async (req, res) => {
    const order = create(createSchema.parse(req.body))
    const orders = await store.write((list) => {
      if (list.some((o) => o.id === order.id)) throw new Conflict('Order number already in use.')
      return [order, ...list]
    })
    res.status(201).json({ orders })
  })
  app.post('/api/update', async (req, res) => {
    const { id, version, action } = ref.extend({ action: actionSchema }).parse(req.body)
    const orders = await store.write((list) => {
      const idx = list.findIndex((o) => o.id === id)
      if (idx < 0) throw new Conflict('Order missing. Reload the queue.')
      list[idx] = transition(list[idx], version, action)
      return list
    })
    res.json({ orders })
  })
  let lastCalls: number[] = []
  app.post('/api/suggest', async (req, res) => {
    const { id, version } = ref.parse(req.body)
    if (!ai) {
      res.status(503).json({ error: 'AI is not configured. Local review remains available.' })
      return
    }
    const order = (await store.read()).find((o) => o.id === id)
    if (!order?.messages.length || order.version !== version)
      throw new Conflict('Review the current request first.')
    lastCalls = lastCalls.filter((t) => Date.now() - t < 60000)
    if (lastCalls.length >= 12) {
      res.status(429).json({ error: 'AI request limit. Review manually or try again in a minute.' })
      return
    }
    lastCalls.push(Date.now())
    try {
      res.json({ proposal: await analyze(order) })
    } catch {
      res.status(502).json({ error: 'AI unavailable. The hold remains active. Use manual review.' })
    }
  })
  app.use(express.static('dist'))
  app.use(((err: unknown, _req, res, _next) => {
    if (err instanceof Conflict) res.status(409).json({ error: err.message })
    else if (err instanceof z.ZodError || err instanceof SyntaxError)
      res.status(400).json({ error: 'Invalid input. Check the fields and try again.' })
    else
      res.status(500).json({ error: 'Could not complete this operation. Refresh before trying again.' })
  }) as express.ErrorRequestHandler)
  return app
}
