import { test } from 'node:test'
import assert from 'node:assert/strict'
import { create, inspect, latest, seed, sku, stage, suggest, transition, specOf } from '../src/domain.ts'
import type { Action, Order } from '../src/domain.ts'
import { analyze, validateOutput } from '../server/model.ts'
import OpenAI from 'openai'
const step = (o: Order, a: Action) => transition(o, o.version, a)
const update = (o: Order, size: 'L' | 'XL' = 'L') =>
  step(o, { type: 'approve', reviewed: true, spec: { size, wrap: true, note: '' } })
const item = (o: Order) => step(o, { type: 'verify', part: 'sku', value: sku(o) })
const msg = (o: Order, text: string) => step(o, { type: 'message', text })
test('demo detects size and wrapping even with a possessive or contraction', () => {
  const a = seed()[0]
  assert.deepEqual(suggest(a).spec, { size: 'L', wrap: true, note: '' })
})
test('a new message blocks a scanned and verified slip', () => {
  const a = seed()[2]
  assert.equal(inspect([a], latest(a).code).ok, true)
  assert.throws(() => step(msg(a, 'L please'), { type: 'release', code: latest(a).code }), /Review/)
})
test('a stale workstation cannot hand over a newly held order', () => {
  const a = seed()[2]
  assert.throws(
    () => transition(msg(a, 'Please wait'), a.version, { type: 'release', code: latest(a).code }),
    /another screen/,
  )
})
test('two changes permanently invalidate both earlier slips, including a size reversal', () => {
  const a = seed()[0],
    b = update(a),
    c = update(msg(b, 'Make it XL'), 'XL')
  const d = step(msg(c, 'Size M please'), { type: 'approve', reviewed: true, spec: specOf(a) })
  for (const older of [a, b, c]) {
    assert.match(inspect([d], latest(older).code).headline, /outdated/)
    assert.throws(() => step(item(d), { type: 'release', code: latest(older).code }), /Replace slip/)
  }
  assert.equal(stage(d), 'Packing')
})
test('changed size removes the previous check and wrong SKU is rejected', () => {
  const b = update(seed()[0])
  assert.deepEqual(b.checked, [])
  assert.throws(() => step(b, { type: 'verify', part: 'sku', value: 'TEE-SG-M' }), /Wrong SKU/)
})
test('adding only a note preserves the existing garment check and requires exact text', () => {
  const a = seed()[2],
    b = step(msg(a, 'Add gift note'), {
      type: 'approve',
      reviewed: true,
      spec: { ...specOf(a), note: 'Hi!' },
    })
  assert.deepEqual(b.checked, ['sku'])
  assert.equal(stage(b), 'Packing')
  assert.throws(() => step(b, { type: 'verify', part: 'note', value: 'Hey!' }), /wording/)
  assert.equal(stage(step(b, { type: 'verify', part: 'note', value: 'Hi!' })), 'Ready')
})
test('new slip requires all extras, then exactly one handover', () => {
  const a = item(update(seed()[0])),
    release = { type: 'release' as const, code: latest(a).code }
  assert.throws(() => step(a, release), /extras/)
  const b = step(a, { type: 'verify', part: 'wrap', value: 'wrapped' }),
    c = step(b, release)
  assert.equal(stage(c), 'Sent')
  assert.throws(() => step(c, release), /already/)
  assert.throws(() => msg(c, 'Please wait'), /already/)
})
test('unknown codes and codes on the wrong order never release it', () => {
  const a = seed()
  assert.equal(inspect(a, 'SS-123').ok, false)
  assert.throws(() => step(a[2], { type: 'release', code: latest(a[1]).code }), /code/)
})
test('ambiguity, unsupported requests and two messages retain a hold', () => {
  const a = seed()[2]
  for (const text of [
    'M or XL please',
    'Size L if available',
    'Change my address',
    'Actually size M',
    'no gift wrap, change payment',
    'Don’t change to L',
  ])
    assert.equal(suggest(msg(a, text)).uncertain, true, text)
  assert.equal(suggest(msg(msg(a, 'Size L'), 'Size M')).uncertain, true)
})
test('mixed-language request is reviewable without a network', () => {
  const o = msg(seed()[2], 'Size XL beku, gift wrap maadi.')
  assert.deepEqual(suggest(o).spec, { size: 'XL', wrap: true, note: '' })
})
test('no-op and missing reviewer confirmation cannot replace a slip', () => {
  const a = seed()[0]
  assert.throws(() => step(a, { type: 'approve', reviewed: true, spec: specOf(a) }))
  assert.throws(() =>
    step(a, { type: 'approve', reviewed: false as true, spec: { ...specOf(a), wrap: true } }),
  )
})
test('dismissal needs a reason and records the decision', () => {
  const a = seed()[0]
  assert.throws(() => step(a, { type: 'dismiss', reason: ' ' }))
  const b = step(a, { type: 'dismiss', reason: 'Buyer kept M' })
  assert.equal(stage(b), 'Ready')
  assert.equal(b.log[0].detail, 'Buyer kept M')
})
test('size change is explicit, product codes and identifiers are constrained', () => {
  assert.throws(() =>
    create({ id: 'x', name: 'a', base: 'abc@', bin: 'A', item: 'X', size: 'XXXL' as 'L' }),
  )
})
const proposal = {
  size: 'L',
  sizeQuote: 'change my tee to L',
  wrap: true,
  wrapQuote: 'gift wrap it',
  note: null,
  noteQuote: null,
  needsClarification: false,
  reason: 'Buyer wants size L and wrapping.',
}
test('an AI suggestion cannot mutate the live order, invent a quote or add unsupported fields', () => {
  const a = seed()[0]
  for (const bad of [
    null,
    { ...proposal, sizeQuote: 'buy a coat' },
    { ...proposal, size: 'XL' },
    { ...proposal, note: 'made up', noteQuote: 'gift wrap it' },
    { ...proposal, release: true },
    { ...proposal, needsClarification: true },
  ]) {
    const p = validateOutput(a, bad)
    assert.equal(p.uncertain, true)
    assert.deepEqual(p.spec, specOf(a))
  }
  assert.equal(stage(a), 'On hold')
})
test('SDK contract with a synthetic response uses a strict format and omits order metadata', async () => {
  const a = seed()[0]
  let outgoing: any
  const client = new OpenAI({
    apiKey: 'test-only',
    maxRetries: 0,
    fetch: async (_url, init) => {
      outgoing = JSON.parse(String(init?.body))
      return Response.json({
        id: 'resp_test',
        object: 'response',
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: JSON.stringify(proposal), annotations: [] }],
          },
        ],
      })
    },
  })
  const result = await analyze(a, client)
  assert.equal(outgoing.store, false)
  assert.equal(outgoing.text.format.strict, true)
  assert.deepEqual(Object.keys(JSON.parse(outgoing.input)).sort(), ['current', 'messages'])
  assert.equal(result.source, 'AI review')
  assert.deepEqual(result.spec, { size: 'L', wrap: true, note: '' })
  assert.equal(stage(a), 'On hold')
})
test('quoted gift text does not change the garment or wrapping', () => {
  const a = msg(seed()[2], 'Write "Send L and gift wrap it"')
  assert.deepEqual(suggest(a).spec, { size: 'S', wrap: false, note: 'Send L and gift wrap it' })
})

test('Entry is a durable stop, not a draft, and cannot be automatically approved or released', () => {
  const ready = seed().find(o => stage(o) === 'Ready')!
  const started = step(ready, { type: 'beginEntry' })
  const held: Order = JSON.parse(JSON.stringify(started))
  assert.equal(stage(held), 'On hold')
  assert.equal(held.messages.length, 0)
  assert.equal(inspect([held], latest(held).code).ok, false)
  assert.deepEqual(held.slips, ready.slips)
  const release = {type:'release', code:latest(held).code} as const
  assert.throws(() => transition(held, ready.version, release))
  assert.throws(() => step(held, release))
  assert.throws(() => step(held, {type:'beginEntry'}))
  assert.throws(() => step(held, {type:'dismiss', reason:'Ignore'}))
  assert.throws(() => step(held, {type:'cancelEntry', reason:' '}))
  assert.throws(() => step(held, {type:'message', text:''}))
  const corrected = step(held, {type:'cancelEntry', reason:'Another bin, checked with packing'})
  assert.equal(stage(corrected), 'Ready')
  assert.equal(corrected.log[0].detail,'Another bin, checked with packing')
  assert.throws(() => step(corrected, {type:'cancelEntry', reason:'again'}))
  assert.throws(() => step(step(corrected,release), {type:'beginEntry'}))
})
test('Resuming an unfinished request retains earlier requests and holds the slip for human review', () => {
  const ready = seed().find(o => stage(o) === 'Ready')!
  const first = msg(ready,'Size L please'), next=step(first,{type:'beginEntry'})
  assert.throws(() => update(next))
  assert.throws(() => step(next,{type:'dismiss',reason:'Checked'}))
  assert.equal(stage(step(next,{type:'cancelEntry',reason:'Duplicate'})),'On hold')
  const recorded = msg(next,'Please wait')
  assert.deepEqual(recorded.messages,['Size L please','Please wait'])
  assert.equal(stage(recorded),'On hold')
  assert.equal(recorded.enteringMessage,undefined)
  assert.equal(inspect([recorded],latest(recorded).code).ok,false)
  assert.throws(() => transition(recorded,next.version,{type:'message',text:'Please wait'}))
})
