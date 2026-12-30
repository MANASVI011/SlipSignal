import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { makeApp } from '../server/app.ts'
import { openStore } from '../server/store.ts'
import { latest, sku } from '../src/domain.ts'
import type { Order } from '../src/domain.ts'
const fresh = () => ({
  id: randomUUID().slice(0, 12).toUpperCase(),
  name: 'Test',
  item: 'Tee',
  base: 'TEE',
  size: 'S',
  bin: 'A-9',
})
const key = 'temporary-test-key-1'
async function fixture(pg?: string) {
  const store = await openStore(':memory:', pg, false),
    server = makeApp(store, key, false).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Cannot open test port')
  const req = (path: string, body?: unknown, auth = key, source = 'desk') =>
    fetch('http://127.0.0.1:' + address.port + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + auth,
        'x-slip-client': source,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  return {
    req,
    close: async () => {
      server.close()
      await store.close()
    },
  }
}
test('store code and desk request header are enforced, invalid payloads rejected', async (t) => {
  const { req, close } = await fixture()
  t.after(close)
  assert.equal((await req('orders', undefined, 'wrong')).status, 401)
  assert.equal((await req('new', fresh(), key, '')).status, 415)
  assert.equal((await req('new', { id: 'x' })).status, 400)
  assert.equal((await req('suggest', { id: 'sample', version: 1 })).status, 503)
})
test('create rejects duplicate IDs and missing orders', async (t) => {
  const { req, close } = await fixture()
  t.after(close)
  const a = fresh()
  assert.equal((await req('new', a)).status, 201)
  assert.equal((await req('new', a)).status, 409)
  assert.equal(
    (await req('update', { id: 'missing', version: 1, action: { type: 'message', text: 'Wait' } }))
      .status,
    409,
  )
})
for (const [label, url] of [
  ['SQLite', undefined],
  ...(process.env.TEST_POSTGRES_URL ? [['PostgreSQL', process.env.TEST_POSTGRES_URL]] : []),
]) {
  test(label + ' · two simultaneous release attempts commit only once', async (t) => {
    const { req, close } = await fixture(url)
    t.after(close)
    const order = fresh()
    const o: Order = (await (await req('new', order)).json()).orders[0]
    const update = (version: number, action: unknown) => req('update', { id: o.id, version, action })
    assert.equal((await update(1, { type: 'verify', part: 'sku', value: sku(o) })).status, 200)
    const release = { type: 'release', code: latest(o).code }
    const both = await Promise.all([update(2, release), update(2, release)])
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 409])
    const sent: Order = (await (await req('orders')).json()).orders.find((x: Order) => x.id === o.id)
    assert.equal(sent.released, true)
    assert.equal(sent.log.filter((l) => l.title === 'Handover confirmed').length, 1)
  })
  test(
    label + ' · hold in another session blocks the old desk and stale paper after repack',
    async (t) => {
      const { req, close } = await fixture(url)
      t.after(close)
      const o: Order = (await (await req('new', fresh())).json()).orders[0]
      const update = (version: number, action: unknown) => req('update', { id: o.id, version, action })
      const release = { type: 'release', code: latest(o).code }
      await update(1, { type: 'verify', part: 'sku', value: sku(o) })
      await update(2, { type: 'message', text: 'Size XL please' })
      assert.equal((await update(2, release)).status, 409)
      assert.equal((await update(3, release)).status, 409)
      assert.equal(
        (
          await update(3, {
            type: 'approve',
            spec: { size: 'XL', wrap: false, note: '' },
            reviewed: true,
          })
        ).status,
        200,
      )
      assert.equal((await update(4, { type: 'verify', part: 'sku', value: 'TEE-XL' })).status, 200)
      assert.equal((await update(5, release)).status, 409)
      assert.equal((await update(5, { type: 'verify', part: 'wrap', value: 'wrapped' })).status, 409)
    },
  )
}

for (const [label, url] of [
  ['SQLite', undefined],
  ...(process.env.TEST_POSTGRES_URL ? [['PostgreSQL', process.env.TEST_POSTGRES_URL]] : []),
] as const) {
  test(label + ' · lost message after a confirmed hold blocks stale and refreshed pickup desks', async t => {
    const {req,close} = await fixture(url)
    t.after(close)
    const before:Order = (await (await req('new',fresh())).json()).orders[0]
    const update=(version:number,action:unknown)=>req('update',{id:before.id,version,action})
    const release={type:'release',code:latest(before).code}
    assert.equal((await update(1,{type:'verify',part:'sku',value:sku(before)})).status,200)
    assert.equal((await update(2,{type:'beginEntry'})).status,200)
    // The editor never saves any text. A fresh reader must still see an active hold.
    const held:Order = (await (await req('orders')).json()).orders.find((o:Order)=>o.id===before.id)
    assert.equal(held.enteringMessage,true)
    assert.equal(held.messages.length,0)
    assert.equal((await update(2,release)).status,409)
    assert.equal((await update(held.version,release)).status,409)
    assert.equal((await update(held.version,{type:'cancelEntry',reason:'  '})).status,400)
    assert.equal((await update(held.version,{type:'message',text:'Size L please'})).status,200)
    assert.equal((await update(held.version,{type:'message',text:'Size L please'})).status,409)
    assert.equal((await update(held.version+1,release)).status,409)
  })
}
