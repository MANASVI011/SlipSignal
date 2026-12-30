import { seed, transition, create, Conflict } from './domain.ts'
import type { Action, Order, Proposal, createSchema } from './domain.ts'
import type { z } from 'zod'
export const portable =
  location.protocol === 'file:' || document.documentElement.dataset.mode === 'portable'
const storeKey = 'slipsignal:pilot:v1'
let fallback: Order[] | undefined
export let volatile = false
export let password = ''
export const unlock = (key: string) => {
  password = key
}
export class AuthError extends Error {}
async function api(path: string, body?: unknown) {
  const r = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    signal: AbortSignal.timeout(23500),
    headers: {
      'Content-Type': 'application/json',
      'X-Slip-Client': 'desk',
      ...(password ? { Authorization: 'Bearer ' + password } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (r.status === 401) throw new AuthError('This desk is locked.')
  const d = await r.json()
  if (!r.ok) throw new Error(d.error || 'Desk unavailable.')
  return d
}
function save(rows: Order[]) {
  try {
    localStorage.setItem(storeKey, JSON.stringify(rows))
  } catch {
    volatile = true
  }
  fallback = rows
  return rows
}
function local(): Order[] {
  if (volatile && fallback) return fallback
  let raw: string | null = null
  try {
    raw = localStorage.getItem(storeKey)
  } catch {
    volatile = true
  }
  return raw ? (JSON.parse(raw) as Order[]) : save(seed())
}
export async function getAll(): Promise<{ orders: Order[]; ai: boolean }> {
  return portable ? { orders: local(), ai: false } : api('orders')
}
export async function send(order: Order, action: Action): Promise<Order[]> {
  if (!portable) return (await api('update', { id: order.id, version: order.version, action })).orders
  const rows = local(),
    idx = rows.findIndex((o) => o.id === order.id && o.slips[0].code === order.slips[0].code)
  if (idx < 0) throw new Conflict('Order missing. Reload the desk.')
  rows[idx] = transition(rows[idx], order.version, action)
  return save(rows)
}
export async function add(data: z.infer<typeof createSchema>): Promise<Order[]> {
  if (!portable) return (await api('new', data)).orders
  const rows = local()
  if (rows.some((o) => o.id === data.id)) throw new Error('Order number already in use.')
  return save([create(data), ...rows])
}
export async function ask(o: Order): Promise<Proposal> {
  return (await api('suggest', { id: o.id, version: o.version })).proposal
}
export function reset() {
  if (!portable) throw new Error('Reset only available in demo.')
  return save(seed())
}
