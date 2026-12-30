import { z } from 'zod'

export const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const
const sizeSchema = z.enum(sizes)
export type Size = (typeof sizes)[number]
const short = z.string().trim().min(1).max(70)
const codeSchema = z.string().trim().toUpperCase().min(1).max(60)
export const createSchema = z
  .object({
    id: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{2,18}$/),
    name: short,
    item: short,
    base: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{1,25}$/),
    bin: z.string().trim().toUpperCase().min(1).max(18),
    size: sizeSchema,
  })
  .strict()
type Input = z.infer<typeof createSchema>
export const decision = z.object({
  size: sizeSchema,
  wrap: z.boolean(),
  note: z.string().trim().max(100),
})
export type Spec = z.infer<typeof decision>
export const messageSchema = z.string().trim().min(1).max(1200)
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('beginEntry') }).strict(),
  z.object({ type: z.literal('cancelEntry'), reason: short }).strict(),
  z.object({ type: z.literal('message'), text: messageSchema }),
  z.object({ type: z.literal('approve'), spec: decision, reviewed: z.literal(true) }),
  z.object({ type: z.literal('dismiss'), reason: short }),
  z.object({
    type: z.literal('verify'),
    part: z.enum(['sku', 'wrap', 'note']),
    value: z.string().max(120),
  }),
  z.object({ type: z.literal('release'), code: codeSchema }),
])
export type Action = z.infer<typeof actionSchema>
export type Slip = Spec & { code: string }
export type Log = { at: string; title: string; detail: string }
export type Order = Omit<Input, 'size'> & {
  version: number
  slips: Slip[]
  checked: string[]
  messages: string[]
  enteringMessage?: boolean
  released: boolean
  log: Log[]
}
export type Proposal = {
  spec: Spec
  reason: string
  quotes: string[]
  uncertain: boolean
  source: string
}
export const latest = (o: Order) => o.slips.at(-1)!
export const sku = (o: Order, s = latest(o)) => o.base + '-' + s.size
export const specOf = (o: Order): Spec => {
  const { size, wrap, note } = latest(o)
  return { size, wrap, note }
}
export const parts = (o: Order) => [
  'sku',
  ...(latest(o).wrap ? ['wrap'] : []),
  ...(latest(o).note ? ['note'] : []),
]
export function stage(o: Order) {
  if (o.released) return 'Sent'
  if (o.enteringMessage || o.messages.length) return 'On hold'
  if (parts(o).every((p) => o.checked.includes(p))) return 'Ready'
  return 'Packing'
}
export function changes(old: Spec, s: Spec) {
  const fields: [string, string, string][] = []
  if (old.size !== s.size) fields.push(['Size', old.size, s.size])
  if (old.wrap !== s.wrap) fields.push(['Gift wrap', old.wrap ? 'Yes' : 'No', s.wrap ? 'Yes' : 'No'])
  if (old.note !== s.note) fields.push(['Gift note', old.note || 'None', s.note || 'None'])
  return fields
}
export function slipCode() {
  return (
    'SS-' +
    Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => x.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}
export class Conflict extends Error {}
function ensure(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Conflict(why)
}
export function create(data: Input, at = new Date().toISOString(), code = slipCode()): Order {
  const { size, ...info } = createSchema.parse(data)
  return {
    ...info,
    slips: [{ size, wrap: false, note: '', code }],
    version: 1,
    checked: [],
    messages: [],
    released: false,
    log: [
      {
        at,
        title: 'Order created',
        detail: 'Slip 01 issued · ' + info.base + '-' + size + ' · ' + info.bin,
      },
    ],
  }
}
export function inspect(
  orders: Order[],
  raw: string,
): { order?: Order; index?: number; ok: boolean; headline: string; reason: string } {
  const code = raw.trim().toUpperCase()
  const order = orders.find((o) => o.slips.some((s) => s.code === code))
  if (!order)
    return {
      ok: false,
      headline: 'Unknown slip',
      reason: 'Check the code. This slip does not belong to this store.',
    }
  const index = order.slips.findIndex((s) => s.code === code)
  const info = { order, index }
  if (order.released)
    return {
      ...info,
      ok: false,
      headline: 'Already dispatched',
      reason: 'This parcel has already been handed over. Do not send it again.',
    }
  if (index !== order.slips.length - 1)
    return {
      ...info,
      ok: false,
      headline: 'Stop · outdated slip',
      reason:
        'Replace slip ' +
        (index + 1) +
        ' with slip ' +
        order.slips.length +
        '. Check the latest instructions before dispatch.',
    }
  if (order.enteringMessage)
    return {
      ...info,
      ok: false,
      headline: 'Stop · message not saved',
      reason: 'Set the parcel aside. Finish recording the message at the order desk.',
    }
  if (order.messages.length)
    return {
      ...info,
      ok: false,
      headline: 'Stop · change pending',
      reason: 'Review the customer message before handing over the parcel.',
    }
  if (stage(order) !== 'Ready')
    return {
      ...info,
      ok: false,
      headline: 'Packing incomplete',
      reason: 'Verify the item and all required extras before dispatch.',
    }
  return {
    ...info,
    ok: true,
    headline: 'Ready for handover',
    reason: 'Current slip and packing checks match. Confirm the physical handover below.',
  }
}
// The server calls this again under a transaction. Neither the UI nor an LLM can authorize dispatch.
export function transition(
  input: Order,
  expected: number,
  action: Action,
  at = new Date().toISOString(),
): Order {
  const o = structuredClone(input),
    a = actionSchema.parse(action)
  ensure(o.version === expected, 'Order changed on another screen. Refresh and check the latest slip.')
  ensure(!o.released, 'This order has already been dispatched.')
  const before = latest(o)
  const record = (title: string, detail: string) => o.log.unshift({ at, title, detail })
  // The entry hold lives on the order, not in a textarea. Only a successful save
  // or an explicit, explained cancellation can end it. No timer clears a hold.
  if (o.enteringMessage)
    ensure(a.type === 'message' || a.type === 'cancelEntry', 'Finish recording the message first.')
  if (a.type === 'beginEntry') {
    ensure(o.messages.length < 12, 'This batch is full. Set the parcel aside and resolve earlier requests first.')
    o.enteringMessage = true
    record('Message entry started', 'Handover paused until the message is recorded or the hold is explained.')
  } else if (a.type === 'cancelEntry') {
    ensure(o.enteringMessage, 'No unfinished message entry.')
    delete o.enteringMessage
    record('Message entry cancelled', a.reason)
  } else if (a.type === 'message') {
    ensure(o.messages.length < 12, 'Resolve this batch of changes before adding more.')
    delete o.enteringMessage
    o.messages.push(a.text)
    record('Change received · dispatch paused', a.text)
  } else if (a.type === 'approve') {
    ensure(o.messages.length, 'There is no request to review.')
    const diff = changes(before, a.spec)
    ensure(diff.length, 'Choose a change or dismiss the request with a reason.')
    o.checked = o.checked.filter((p) =>
      p === 'sku'
        ? a.spec.size === before.size
        : p === 'wrap'
          ? before.wrap === a.spec.wrap
          : before.note === a.spec.note,
    )
    o.slips.push({ ...a.spec, code: slipCode() })
    o.messages = []
    record(
      'Slip ' + (o.slips.length - 1) + ' voided · slip ' + o.slips.length + ' issued',
      diff.map(([k, x, y]) => k + ' ' + x + ' → ' + y).join(' · '),
    )
  } else if (a.type === 'dismiss') {
    ensure(o.messages.length, 'There is no request to dismiss.')
    o.messages = []
    record('Request dismissed', a.reason)
  } else if (a.type === 'verify') {
    ensure(!o.messages.length, 'A change is waiting for review.')
    ensure(parts(o).includes(a.part), 'That check is not required.')
    ensure(!o.checked.includes(a.part), 'Already confirmed.')
    if (a.part === 'sku')
      ensure(
        a.value.trim().toUpperCase() === sku(o),
        'Wrong SKU. Set that item aside and check the new slip.',
      )
    if (a.part === 'note')
      ensure(a.value === before.note, 'Gift note changed. Please check the wording again.')
    if (a.part === 'wrap') ensure(a.value === 'wrapped', 'Check the wrapping first.')
    o.checked.push(a.part)
    record(
      a.part === 'sku'
        ? 'Item matched'
        : a.part === 'wrap'
          ? 'Gift wrap confirmed'
          : 'Gift note confirmed',
      a.value,
    )
  } else {
    const result = inspect([o], a.code)
    ensure(result.ok, result.reason)
    o.released = true
    record('Handover confirmed', 'Slip ' + o.slips.length + ' · ' + a.code)
  }
  o.version++
  return o
}
// Intentionally limited parser for a disconnected demo. Unknowns never remove a hold.
export function suggest(o: Order): Proposal {
  const text = o.messages.at(-1) || '',
    spec = specOf(o),
    quotes: string[] = []
  const note = text.match(/(?:note|card|write)\s*(?:saying|with|:)?\s*["“]([^"”]{1,100})["”]/i)
  const request = note ? text.replace(note[0], ' ') : text
  const size =
    request.match(
      /\b(?:size(?:\s+to)?|to|instead\s+send|send|make it|bhejo|beku|chahiye)\s*[:=-]?\s*(XXL|XL|XS|[SML])\b/i,
    ) || request.match(/\b(XXL|XL|XS|[SML])\s+(?:please|beku|chahiye|bhejo|kodi|ಮಾಡಿ)(?=\s|[,.!?]|$)/i)
  const noWrap = request.match(
    /\b(?:no|without|remove|don't|do not|skip)\s+(?:the\s+)?(?:gift[ -]?)?wrap(?:ping)?\b/i,
  )
  const wrap = noWrap || request.match(/\bgift[ -]?wrap(?:ped|ping)?\b/i)
  const plain = request.replace(/[’‘]/g, "'").replace(/\b(\w+)'s\b/gi, '$1')
  const ambiguous =
    o.messages.length !== 1 ||
    /["“”]/.test(request) ||
    /\b(or|maybe|if|unless|address|cancel|instead of|don't|not|colour|color|actually|ignore|price|refund|payment|qty|quantity|change back|never|do not|dont|without|hold|wait|wrong|nahi|beda|unsure|dispatch|deliver|discount)\b/i.test(
      plain,
    ) ||
    /\b(?:XS|XXL|XL|S|M|L)\b.*\b(?:XS|XXL|XL|S|M|L)\b/i.test(plain)
  if (size) {
    spec.size = size[1].toUpperCase() as Size
    quotes.push(size[0])
  }
  if (wrap) {
    spec.wrap = !noWrap
    quotes.push(wrap[0])
  }
  if (note) {
    spec.note = note[1]
    quotes.push(note[0])
  }
  const uncertain = ambiguous || !changes(latest(o), spec).length
  return {
    spec: uncertain ? specOf(o) : spec,
    quotes: uncertain ? [] : quotes,
    uncertain,
    source: 'Local rules',
    reason: uncertain
      ? 'Confirm the final request with the buyer. Only size, wrapping and a gift note can be changed here.'
      : 'Check the suggested changes against the message before approval.',
  }
}
export function seed(): Order[] {
  const now = Date.now(),
    stamp = (m: number) => new Date(now - m * 60000).toISOString()
  const sample = (
    id: string,
    name: string,
    item: string,
    base: string,
    size: Size,
    bin: string,
    mins: number,
    packed = false,
  ) => {
    let o = create({ id, name, item, base, bin, size }, stamp(mins))
    if (packed)
      o = transition(o, o.version, { type: 'verify', part: 'sku', value: sku(o) }, stamp(mins - 2))
    return o
  }
  const a = sample('1048', 'Anika Rao', 'Essential tee · Sage', 'TEE-SG', 'M', 'A-07', 26, true)
  const b = sample('1047', 'Ishaan Shah', 'Studio hoodie · Ink', 'HD-INK', 'XL', 'A-11', 35)
  const c = sample('1046', 'Diya Mehta', 'Rib tank · Clay', 'RT-CL', 'S', 'B-03', 43, true)
  const d = sample('1045', 'Kabir Jain', 'Oxford shirt · Sky', 'OX-SKY', 'L', 'B-09', 51, true)
  const e = sample('1044', 'Maya Iyer', 'Everyday tee · Sand', 'TEE-SD', 'XS', 'C-02', 67, true)
  return [
    transition(
      a,
      a.version,
      {
        type: 'message',
        text: 'Hey! Can you change my tee to L please? And gift wrap it, it’s for my sister.',
      },
      stamp(2),
    ),
    b,
    c,
    transition(
      d,
      d.version,
      {
        type: 'message',
        text: 'Actually, can you change the address? I might need a different size too.',
      },
      stamp(12),
    ),
    transition(e, e.version, { type: 'release', code: latest(e).code }, stamp(19)),
  ]
}
